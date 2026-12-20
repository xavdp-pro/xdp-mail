package org.shaper.mail;

final class ModelPolicy {
    static final String PROOF = "proofbird-fr";
    static final String LIQUID = "lfm2.5-1.2b";
    static final String SMALL = "qwen2.5-0.5b";
    static final String LARGE = "qwen2.5-1.5b";
    static String blocked(String id, long total, long usable, boolean engine) {
        if (!engine) return "Moteur indisponible sur ce processeur";
        if (total <= 0 || usable < 0) return "Mémoire non détectée";
        boolean large = LARGE.equals(id);
        boolean proof = PROOF.equals(id), liquid = LIQUID.equals(id);
        if (!large && !proof && !liquid && !SMALL.equals(id)) return "Modèle inconnu";
        if (liquid && total < 3_500_000_000L) return "RAM insuffisante · 3,5 Go requis";
        if (total < (large ? 5_200_000_000L : 2_600_000_000L))
            return large ? "RAM insuffisante · 5,2 Go requis" : "RAM insuffisante · 2,6 Go requis";
        if (usable < (large ? 1_500_000_000L : proof ? 1_200_000_000L : liquid ? 1_100_000_000L : 850_000_000L))
            return "Mémoire disponible insuffisante. Fermez des applications puis réessayez.";
        return "";
    }
}
