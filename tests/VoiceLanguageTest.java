package org.shaper.mail;

import java.util.List;
import java.util.Objects;

class VoiceLanguageTest {
    private static void expect(String expected, String actual) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(expected + " != " + actual);
    }
    public static void main(String[] args) {
        List<String> none = List.of();
        for (String lang : List.of("fr", "en", "es")) {
            List<String> pack = List.of(VoiceLanguage.preferred(lang));
            expect("ready", VoiceLanguage.state(lang, pack, pack, pack));
            expect("pending", VoiceLanguage.state(lang, none, pack, pack));
            expect("missing", VoiceLanguage.state(lang, none, none, pack));
            expect("unknown", VoiceLanguage.state(lang, none, none, none));
        }
        expect("fr-FR", VoiceLanguage.installed("fr", List.of("fr-CA","fr_FR")));
        expect("es-MX", VoiceLanguage.installed("es", List.of("fr-FR","es-mx")));
        expect("en-GB", VoiceLanguage.installed("en", List.of("en_GB","es-ES")));
        expect(null, VoiceLanguage.installed("es", List.of("fr","en-GB")));
        expect("unknown", VoiceLanguage.state("fr", List.of("es"), none, List.of("en")));
        try {
            VoiceLanguage.preferred("de");
            throw new AssertionError("Unexpected fallback");
        } catch (IllegalArgumentException expected) {}
        if (!VoiceLanguage.canRequest("es-MX", "es-MX")
            || VoiceLanguage.canRequest("es-MX", "es-ES")
            || VoiceLanguage.canRequest(null, "en-US")
            || VoiceLanguage.canRequest("", "")
            || VoiceLanguage.canRequest("fr-FR", null)) throw new AssertionError("Invalid pack request");
        System.out.println("23 offline language checks passed");
    }
}
