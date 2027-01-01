package fr.jlambert.k1remote

/**
 * Couleur de l'écran de l'UV-K10 Pro (0.86), commande 0x0C du firmware Fusion PTT r36.
 * Seules les proportions comptent : la radio règle la force de la lumière avec BLMax (menu 38 de l'appli),
 * pas avec ces valeurs. (128, 0, 0) et (255, 0, 0) donnent donc le même rouge.
 */
data class RgbColor(val r: Int, val g: Int, val b: Int) {
    val black get() = r == 0 && g == 0 && b == 0

    /** Teinte réellement affichée (la plus forte des trois ramenée à 255), en ARGB pour l'écran du téléphone. */
    fun shown(): Int {
        val m = maxOf(r, g, b)
        if (m == 0) return 0xFF000000.toInt()
        fun c(v: Int) = (v * 255 + m / 2) / m
        return (0xFF shl 24) or (c(r) shl 16) or (c(g) shl 8) or c(b)
    }

    /** [save] : gardée après extinction ; sinon simple aperçu. */
    fun command(save: Boolean): ByteArray = K5ViewerProtocol.command(OP, r, g, b, if (save) 1 else 0)

    companion object {
        const val OP = 0x0C
        const val MIN_REVISION = 36
        val READ: ByteArray get() = K5ViewerProtocol.command(OP)
        /** Couleur enregistrée, même pendant un aperçu (firmware r37). */
        val READ_SAVED: ByteArray get() = K5ViewerProtocol.command(OP, 1)

        val PRESETS = listOf(
            "Jaune" to RgbColor(255, 255, 0),          // couleur d'usine
            "Blanc" to RgbColor(255, 255, 255),
            "Orange" to RgbColor(255, 90, 0),
            "Rouge" to RgbColor(255, 0, 0),
            "Vert" to RgbColor(0, 255, 0),
            "Bleu" to RgbColor(0, 60, 255))

        /** Réponse à [READ] : 0C 0 R V B ; null si la radio n'a pas répondu ou a refusé. */
        fun parse(reply: ByteArray?): RgbColor? =
            if (reply == null || reply.size < 5 || reply[0].toInt() != OP || reply[1].toInt() != 0) null
            else RgbColor(reply[2].toInt() and 0xFF, reply[3].toInt() and 0xFF, reply[4].toInt() and 0xFF)

        fun refusal(status: Int?): String? = when (status) {
            0 -> null
            null -> "pas de réponse de la radio"
            2 -> "montez au moins une des trois couleurs"
            4 -> "spectre ou appli ouverte sur la radio : fermez-la, puis réessayez"
            5 -> "le menu SetRGB est ouvert sur la radio : fermez-le, puis réessayez"
            6 -> "la radio émet : réessayez une fois l'émission terminée"
            else -> "couleur refusée (code $status)"
        }
    }
}
