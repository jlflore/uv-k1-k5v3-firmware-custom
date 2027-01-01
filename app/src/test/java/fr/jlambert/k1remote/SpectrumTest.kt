package fr.jlambert.k1remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SpectrumTest {
    @Test fun touchesEtFrequenceLiees() {
        assertEquals(listOf(0x0B, 2, 18), Spectrum.key(K1Keys.SIDE1).copyOfRange(4, 7).map { it.toInt() })
        val f = K5ViewerProtocol.setFreq(446_100_000, 1); assertEquals(6, f[3].toInt()); assertEquals(1, f[9].toInt())
    }

    /** Trame relevée sur la r39 émulée (K10 Pro), 64 niveaux, correction −5 dB. */
    private val hex = "0b003f2cf0000001000070cbdc00c40940002079de007d874c0070cbdc00fb40" + "1e".repeat(23) + "27221f212428282a242b2928281f29202c2b282328222a242729222b1f282b1f1f262c26282028271e"
    private val raw = hex.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    @Test fun trameDeLaRadio() {
        assertEquals(32 + 64, raw.size)
        val f = Spectrum.decode(raw); assertNotNull(f); f!!
        assertTrue(f.listening); assertEquals(144_700_000L, f.freqHz); assertEquals(25_000, f.stepHz); assertEquals(64, f.steps)
        assertEquals(144_700_000L, f.startHz); assertEquals(1_600_000L, f.spanHz); assertEquals(144_700_000L + 25_000 * 10, f.hz(10)); assertEquals(10, f.index(f.hz(10)))
        assertEquals(30 - 165, f.levels[0]); assertEquals(0x4C / 2 - 165, f.thresholdDbm); assertEquals(0x2C - 165, f.levels[f.best!!])
    }

    @Test fun tramesAbimeesIgnorees() {
        assertNull(Spectrum.decode(raw.copyOf(raw.size - 1))); assertNull(Spectrum.decode(byteArrayOf(0x0B, 0)))
        assertNull(Spectrum.decode(raw.copyOf().also { it[31] = 0 })); assertNull(Spectrum.decode(raw.copyOf().also { it[14] = 0; it[15] = 0 }))
        assertFalse(Spectrum.isFrame(byteArrayOf(0x0B, 0))); assertTrue(Spectrum.isFrame(raw))
        assertNull("niveau FF = fréquence ignorée", Spectrum.decode(raw.copyOf().also { it[32] = -1 })!!.levels[0])
    }

    @Test fun finDeBalayage() {
        fun at(pos: Int, listening: Boolean = false) = Spectrum.decode(raw.copyOf().also { it[3] = pos.toByte(); it[7] = if (listening) 1 else 0 })!!
        val s = Spectrum.Sweeps()
        // Aller et retour : une fin à chaque demi-tour
        assertEquals(listOf(false, false, false, true, false, true), listOf(3, 20, 60, 40, 10, 30).map { s.ended(at(it)) })
        // L'écoute n'ajoute pas de ligne, et la reprise repart de zéro
        assertFalse(s.ended(at(30, true))); assertFalse(s.ended(at(5))); assertFalse(s.ended(at(20)))
    }

    @Test fun commandes() {
        assertEquals(listOf(0x0B, 1), Spectrum.START.copyOfRange(4, 6).map { it.toInt() })
        assertEquals("25 kHz", Spectrum.khz(25_000)); assertEquals("6,25 kHz", Spectrum.khz(6_250)); assertEquals("0,1 kHz", Spectrum.khz(100))
    }
}
