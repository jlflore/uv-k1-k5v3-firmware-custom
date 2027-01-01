package fr.jlambert.k1remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RadioLogTest {
    /** Réponse telle que la r40 l'envoie : 11 0 état case16, puis app_rflog_entry_t (28 octets). */
    private fun reply(flags: Int, meter: Int, batt: Int = 205, slot: Int = 5, name: String = "CANAL 1", ch: Int = 0): ByteArray {
        val b = ByteArray(33); b[0] = 0x11; b[2] = 3; b[3] = slot.toByte(); b[4] = (slot shr 8).toByte()
        val hz = 44_600_625; for (i in 0..3) b[5 + i] = (hz shr (8 * i)).toByte()
        b[9] = 3; b[11] = ch.toByte(); b[12] = (ch shr 8).toByte(); b[13] = flags.toByte(); b[14] = meter.toByte(); b[15] = batt.toByte()
        name.toByteArray().copyInto(b, 19); return b
    }

    @Test fun lignes() {
        val tx = RadioLog.decode(reply(1, 1))!!; assertTrue(tx.on)
        assertEquals("Émission", RadioLog.title(tx.row!!)); assertEquals("CANAL 1 (canal 1) · 446,00625\u00a0MHz · batterie 8,1 V".replace("8,1", String.format(java.util.Locale.FRANCE, "%.1f", 8.05)), RadioLog.detail(tx.row!!))
        val rx = RadioLog.decode(reply(0, 29, slot = 0x3FF))!!.row!!
        assertEquals(0x3FF, rx.slot); assertEquals(3, rx.seconds); assertEquals("CANAL 1 (canal 1) · 446,00625\u00a0MHz · S9 + 20 dB", RadioLog.detail(rx))
        assertEquals("446,00625\u00a0MHz · S7", RadioLog.detail(RadioLog.decode(reply(0, 7, name = "", ch = 0xFFFF))!!.row!!))
        assertTrue(RadioLog.decode(reply(8, 255, 255, name = "", ch = 0xFFFF))!!.row!!.powerOn)
    }

    @Test fun finEtErreurs() {
        assertNull(RadioLog.decode(byteArrayOf(0x11, 0, 1, -1, -1))!!.row)
        assertNull(RadioLog.decode(byteArrayOf(0x11, 9))); assertNull(RadioLog.decode(null)); assertNull(RadioLog.decode(reply(0, 1).copyOf(32)))
        assertEquals(listOf(0x11, 0x2C, 1), RadioLog.request(300).copyOfRange(4, 7).map { it.toInt() and 0xFF })
    }

    @Test fun lieuDansLeJournalDuTelephone() {
        CallLog.resetForTest(); val t = 1_000_000L
        CallLog.rxStart(t); CallLog.detail(CallLog.Kind.RX, 446_006_250, 1, null, -95); CallLog.detail(CallLog.Kind.RX, 446_006_250, 1, "Scorpio", -82)
        CallLog.detail(CallLog.Kind.RX, 446_043_750, 12, "PMR 4", -40)      // autre fréquence : ignorée pour cet appel
        CallLog.rxEnd(t + 3000)
        val e = CallLog.all().single()
        assertEquals("Scorpio (canal 1) · 446,00625\u00a0MHz · −82\u00a0dBm", CallLog.place(e))
        assertEquals(e, CallLog.Entry.parse(e.line()))
        // Une autre fréquence juste après : un second appel, pas une suite du premier
        CallLog.rxStart(t + 3500); CallLog.detail(CallLog.Kind.RX, 446_043_750, 12, null, null); CallLog.rxEnd(t + 6000)
        assertEquals(2, CallLog.all().size)
        // Ancien journal (avant 0.92) : toujours lisible
        assertEquals("", CallLog.place(CallLog.Entry.parse("1000\tRX\t3000\tBravo\tA2")!!))
    }
}
