package org.shaper.mail;

final class ModelPolicy {
    static final String PROOF = "proofbird-fr";
    static final String PROOF_EN = "proofbird-en";
    static final String PROOF_ES = "proofbird-es";
    static int vocabularySize(String id) {
        if (PROOF.equals(id)) return 24495;
        if (PROOF_EN.equals(id)) return 28996;
        if (PROOF_ES.equals(id)) return 31002;
        return 0;
    }
    static boolean isProofreader(String id) { return vocabularySize(id)>0; }
    static final String LIQUID = "lfm2.5-1.2b";
    static final String SMALL = "qwen2.5-0.5b";
    static final String LARGE = "qwen2.5-1.5b";
    static int writingRank(String id, String blockedReason) {
        if (!blockedReason.isEmpty()) return 0;
        if (LIQUID.equals(id)) return 3;
        if (LARGE.equals(id)) return 2;
        return SMALL.equals(id) ? 1 : 0;
    }
    // Skip weight repacking near the usable RAM floor. Android's reserve
    // has already been deducted. Never enable a model through this hint.
    static boolean lowMemory(String id, long usable) {
        return (LIQUID.equals(id) && usable < 1_600_000_000L)
            || (LARGE.equals(id) && usable < 2_100_000_000L);
    }
    static String blocked(String id, long total, long usable, boolean engine) {
        if (!engine) return "Moteur indisponible sur ce processeur";
        if (total <= 0 || usable < 0) return "Mémoire non détectée";
        boolean large = LARGE.equals(id);
        boolean proof = isProofreader(id), liquid = LIQUID.equals(id);
        if (!large && !proof && !liquid && !SMALL.equals(id)) return "Modèle inconnu";
        if (liquid && total < 3_500_000_000L) return "RAM insuffisante · 3,5 Go requis";
        if (total < (large ? 5_200_000_000L : 2_600_000_000L))
            return large ? "RAM insuffisante · 5,2 Go requis" : "RAM insuffisante · 2,6 Go requis";
        // LFM2.5 without weight repacking uses about 800 MB on the Redmi.
        long minimum = large ? 1_500_000_000L : (proof || liquid) ? 1_200_000_000L : 850_000_000L;
        if (usable < minimum)
            return "Mémoire disponible insuffisante. Fermez des applications puis réessayez.";
        return "";
    }
}
