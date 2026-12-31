package fr.jlambert.k1remote

/**
 * Poste reconnu à la connexion (0.85), d'après l'octet « modèle » de la réponse de présence (0x04) du
 * firmware Fusion PTT. L'UV-K1 et l'UV-K5 V3 ont le même firmware : c'est leur réglage SetNav qui les
 * distingue. Les autres firmwares (Armel, origine) n'envoient pas cette réponse.
 */
enum class RadioModel(val label: String, val known: Boolean = true) {
    K1("UV-K1"),
    K5V3("UV-K5 V3"),
    K10PRO("UV-K10 Pro"),
    /** Modèle plus récent que l'appli : pilotage permis, écriture des canaux refusée. */
    UNKNOWN("Modèle inconnu", known = false);

    /** Les touches ◀ ▶ de l'UV-K1 ; ▲ ▼ sur l'UV-K5 V3. */
    val k1Arrows get() = this != K5V3

    companion object {
        /** null : la radio n'a pas annoncé de modèle (firmware Fusion PTT d'avant le protocole 2). */
        fun of(reply: ByteArray?): RadioModel? =
            if (reply == null || reply.size < 7) null else when (reply[6].toInt() and 0xFF) {
                0 -> K1
                1 -> K5V3
                2 -> K10PRO
                else -> UNKNOWN
            }
    }
}
