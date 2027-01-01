package fr.jlambert.k1remote

/**
 * Journal tenu par la radio (RfLog, menu 79), lu ligne par ligne avec la commande 0x11 (firmware r40). Il contient
 * aussi ce qui s'est passé sans le téléphone. La radio n'a pas d'heure : seulement un ordre et ses allumages.
 */
object RadioLog {
    const val MIN_REVISION = 40
    const val OP = 0x11
    const val HEAD = 0xFFFF
    /** Réglage « Journal radio » de la radio. */
    const val MENU = 79
    const val PAGE = 30

    data class Row(val slot: Int, val tx: Boolean, val monitor: Boolean, val powerOn: Boolean, val hz: Long, val channel: Int?,
                   val name: String, val seconds: Int, val meter: Int?, val volts: Double?)

    /** [row] null = plus rien à lire ; [on] = la radio tient son journal. */
    class Reply(val on: Boolean, val row: Row?)

    fun request(slot: Int) = K5ViewerProtocol.command(OP, slot and 0xFF, slot shr 8)

    fun decode(r: ByteArray?): Reply? {
        if (r == null || r.size < 5 || r[0].toInt() != OP || r[1].toInt() != 0) return null
        fun u(i: Int) = r[i].toInt() and 0xFF
        fun u16(i: Int) = u(i) or (u(i + 1) shl 8)
        val on = u(2) and 1 != 0; val slot = u16(3)
        if (r.size == 5) return if (slot == HEAD) Reply(on, null) else null
        if (r.size != 33 || slot >= 1024) return null
        val flags = u(13); val tx = flags and 1 != 0; val session = flags and 8 != 0
        return Reply(on, Row(slot, tx, flags and 4 != 0, session, (u16(5).toLong() or (u16(7).toLong() shl 16)) * 10,
            u16(11).takeIf { it < RadioMemory.CHANNELS }?.plus(1),
            r.copyOfRange(19, 29).takeWhile { it in 32..126 }.map { it.toInt().toChar() }.joinToString("").trim(),
            u16(9), u(14).takeIf { !tx && !session && it != 0xFF }, u(15).takeIf { it != 0xFF && !session }?.let { 6.0 + it / 100.0 }))
    }

    /** « S7 », « S9 + 20 dB ». */
    fun meter(m: Int) = if (m <= 9) "S$m" else "S9 + ${m - 9} dB"

    fun title(r: Row) = when {
        r.powerOn -> "Radio allumée ou journal remis en marche"
        r.tx -> "Émission"
        r.monitor -> "Écoute forcée"
        else -> "Réception"
    }

    fun detail(r: Row): String = if (r.powerOn) "" else listOfNotNull(where(r.hz, r.channel, r.name),
        r.meter?.let { meter(it) }, r.volts?.takeIf { r.tx }?.let { String.format(java.util.Locale.FRANCE, "batterie %.1f V", it) }).joinToString(" · ")

    /** « Scorpio (canal 1) · 446,00625 MHz ». */
    fun where(hz: Long?, channel: Int?, name: String?): String? = listOfNotNull(
        if (!name.isNullOrEmpty()) name + (channel?.let { " (canal $it)" } ?: "") else channel?.let { "Canal $it" },
        hz?.takeIf { it > 0 }?.let { Spectrum.mhz(it) + "\u00a0MHz" }).joinToString(" · ").ifEmpty { null }
}
