package org.shaper.mail;

import java.util.List;
import java.util.Locale;

/** Never select an online-only language or silently switch to another language. */
final class VoiceLanguage {
    static String preferred(String language) {
        switch (language) {
            case "en": return "en-US";
            case "es": return "es-ES";
            case "fr": return "fr-FR";
            default: throw new IllegalArgumentException("Invalid language");
        }
    }

    static String installed(String language, List<String> tags) {
        String preferred = preferred(language);
        String fallback = null;
        for (String tag : tags) {
            if (tag == null || tag.isEmpty()) continue;
            Locale locale = Locale.forLanguageTag(tag.replace('_', '-'));
            if (!language.equals(locale.getLanguage())) continue;
            if (preferred.equals(locale.toLanguageTag())) return preferred;
            if (fallback == null) fallback = locale.toLanguageTag();
        }
        return fallback;
    }

    static boolean canRequest(String offered, String requested) {
        return offered != null && !offered.isEmpty() && offered.equals(requested);
    }

    static String state(String language, List<String> ready, List<String> pending, List<String> downloads) {
        if (installed(language, ready) != null) return "ready";
        if (installed(language, pending) != null) return "pending";
        if (installed(language, downloads) != null) return "missing";
        // Some providers return no local inventory, even when recognition works.
        return "unknown";
    }
}
