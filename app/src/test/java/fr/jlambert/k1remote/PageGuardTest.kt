package fr.jlambert.k1remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PageGuardTest {
    private var t = 1000L
    private val g = PageGuard { t }
    private val on = K5ViewerProtocol.ptt(true)
    private val off = K5ViewerProtocol.ptt(false)
    private fun bytes(vararg x: Int) = x.map { it.toByte() }.toByteArray()

    @Test fun ilFautUnRelacheAvantUnAppui() { assertFalse(g.allow(on)); assertTrue(g.allow(off)); assertTrue(g.allow(on)); assertTrue(g.held) }
    @Test fun trenteSecondesAuPlus() {
        g.allow(off); val from = t
        while (t - from < 29_400) { assertTrue(g.allow(on)); assertFalse(g.expired()); t += 200 }
        t = from + 29_500; assertTrue(g.expired()); assertFalse(g.held); assertFalse(g.allow(on)); t += 200; assertFalse(g.allow(on))
        assertTrue(g.allow(off)); assertTrue(g.allow(on))
    }
    @Test fun memeSansSurveillanceLaLimiteTient() { g.allow(off); val from = t; var n = 0; while (t - from < 40_000) { if (g.allow(on)) n++; t += 200 }; assertTrue(n * 200 <= 29_600) }
    @Test fun pageFigee() { g.allow(off); g.allow(on); t += 899; assertFalse(g.expired()); t += 1; assertTrue(g.expired()); assertFalse("le « maintenu » en retard ne reprend pas", g.allow(on)) }
    @Test fun fenetreParDessus() {
        g.allow(off); g.allow(on); assertTrue(g.visible(false)); assertFalse(g.allow(on)); assertTrue(g.allow(off)); assertFalse("caché : même un nouvel appui est refusé", g.allow(on))
        assertFalse(g.visible(true)); assertFalse("revenu : il faut un nouvel appui", g.allow(on)); g.allow(off); assertTrue(g.allow(on))
    }
    @Test fun trames() {
        assertEquals(1, PageGuard.frames(K5ViewerProtocol.PING)!!.size)
        assertEquals(3, PageGuard.frames(bytes(0x55, 0xAA, 0, 0) + off + K5ViewerProtocol.command(0x0A, 1, 54))!!.size)
        assertEquals(1, PageGuard.frames(bytes(0xAA, 0x55, 3, 5))!!.size)
        assertEquals(1, PageGuard.frames(K5ViewerProtocol.command(0x0D, 85, 0, 0, 0, 0xFF, 0xFF, 1, 0xA5))!!.size)
        for (x in listOf(bytes(1, 2, 3), bytes(0xAA, 0x55, 3, 16), bytes(0xAA, 0x55, 6, 1, 0), bytes(0xAA, 0x55, 6, 2, 0xA7), K5ViewerProtocol.command(0x42, 1), K5ViewerProtocol.command(0x04).copyOf(5), K5ViewerProtocol.command(0x04).also { it[5] = 0 })) { assertNull(PageGuard.frames(x)); assertFalse(g.allow(x)) }
    }
}
