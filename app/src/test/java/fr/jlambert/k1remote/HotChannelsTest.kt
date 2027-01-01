package fr.jlambert.k1remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HotChannelsTest {
    private fun memory(): RadioMemory {
        val m = RadioMemory(ByteArray(RadioMemory.SIZE) { 0xFF.toByte() }, "essai", 0L, "")
        for (i in 0 until RadioMemory.CHANNELS) m.deleteChannel(i)
        m.setChannel(0, ChannelEdit(name = "UN", rxHz = 446_006_250, scanList = 1))
        m.setChannel(1, ChannelEdit(name = "DEUX", rxHz = 446_018_750))
        return m
    }

    @Test fun ordreAjoutsModificationsEffacements() {
        val base = memory(); val d = base.copy()
        d.moveChannel(0, 9); d.setChannel(1, d.edit(d.channel(1)!!).copy(name = "BIS"))
        assertEquals(listOf(9, 1, 0), HotChannels.plan(base, d))
        assertTrue(HotChannels.deleted(d, 0)); assertFalse(HotChannels.deleted(d, 9))
    }

    @Test fun suiteDeDeplacements() {
        val base = memory()
        base.setChannel(2, ChannelEdit(name = "TROIS", rxHz = 446_031_250)); val d = base.copy()
        d.moveChannel(2, 3); d.moveChannel(1, 2); d.moveChannel(0, 1)          // 3 → 4, 2 → 3, 1 → 2
        assertEquals(listOf(3, 2, 1, 0), HotChannels.plan(base, d))
        assertEquals(HotChannels.record(base, 1).take(16), HotChannels.record(d, 2).take(16))
        // Même suite, le canal du milieu renommé au passage
        d.setChannel(2, d.edit(d.channel(2)!!).copy(name = "NEUF")); assertEquals(HotChannels.record(base, 1).take(16), HotChannels.record(d, 2).take(16)); assertEquals(listOf(3, 2, 1, 0), HotChannels.plan(base, d))
        val swap = base.copy(); swap.moveChannel(0, 9); swap.moveChannel(1, 0); swap.moveChannel(9, 1)
        assertEquals(setOf(0, 1), HotChannels.plan(base, swap)!!.toSet())
    }

    /** Deux canaux aux mêmes réglages et de noms différents (relecture 0.92) : une coupure ne perd aucun canal. */
    @Test fun canauxJumeauxDeplaces() {
        val base = memory(); base.setChannel(2, ChannelEdit(name = "TROIS", rxHz = 446_006_250, scanList = 1)); val d = base.copy()
        d.moveChannel(2, 3); d.moveChannel(1, 2); d.moveChannel(0, 1); d.setChannel(2, d.edit(d.channel(2)!!).copy(name = "BIS"))
        assertEquals(listOf(3, 2, 1, 0), HotChannels.plan(base, d))
        // Les deux derniers jumeaux (cas de la relecture 0.93), un seul puis les deux renommés au passage
        val b3 = memory(); b3.setChannel(2, ChannelEdit(name = "TROIS", rxHz = 446_018_750)); val d3 = b3.copy()
        d3.moveChannel(2, 3); d3.moveChannel(1, 2); d3.moveChannel(0, 1); d3.setChannel(2, d3.edit(d3.channel(2)!!).copy(name = "BIS"))
        assertEquals(listOf(3, 2, 1, 0), HotChannels.plan(b3, d3))
        d3.setChannel(3, d3.edit(d3.channel(3)!!).copy(name = "TER")); assertEquals(listOf(3, 2, 1, 0), HotChannels.plan(b3, d3))
        // Trois jumeaux avancés d'une case et tous renommés (relecture 0.94)
        fun trio() = memory().also { m -> for (i in 1..3) m.setChannel(i, ChannelEdit(name = "J$i", rxHz = 446_018_750)) }
        val b5 = trio(); val d5 = b5.copy()
        for (i in 3 downTo 0) { d5.moveChannel(i, i + 1); if (i > 0) d5.setChannel(i + 1, d5.edit(d5.channel(i + 1)!!).copy(name = "N$i")) }
        assertEquals(listOf(4, 3, 2, 1, 0), HotChannels.plan(b5, d5))
        d5.origin = null; assertNull("origine inconnue : rien n'est écrit", HotChannels.plan(b5, d5))
        // Jumeaux renommés sur place : rien ne bloque
        val two = memory(); two.setChannel(1, ChannelEdit(name = "DEUX", rxHz = 446_006_250, scanList = 1)); val e = two.copy()
        e.setChannel(0, e.edit(e.channel(0)!!).copy(name = "X")); e.setChannel(1, e.edit(e.channel(1)!!).copy(name = "Y"))
        assertEquals(listOf(0, 1), HotChannels.plan(two, e))
    }

    @Test fun lectureLieeALaBanque() =
        assertEquals(listOf(0x0F, 0x81, 0x23, 0x01, 2), HotChannels.read(0x123, 2).copyOfRange(4, 9).map { it.toInt() and 0xFF })

    @Test fun autreChoseQueDesCanauxDemandeLaSession() {
        val base = memory(); val d = base.copy()
        // Zones inscriptibles : rien d'autre que les canaux aujourd'hui ; si elles grandissent, ce cas le voit
        val other = RadioMemory.WRITE_ZONES.flatMap { it }.firstOrNull { it >= 0x8000 + 2 * RadioMemory.CHANNELS }
        if (other != null) { d.image[other] = 'X'.code.toByte(); assertNull(HotChannels.plan(base, d)) }
        val e = base.copy(); e.image[12] = (e.image[12].toInt() xor 0x40).toByte()
        assertNull("verrou TXLock", HotChannels.plan(base, e))
        assertEquals(emptyList<Int>(), HotChannels.plan(base, base.copy()))
    }

    @Test fun trames() {
        val m = memory(); val rec = HotChannels.record(m, 1)
        assertEquals(28, rec.size)
        val d = HotChannels.deposits(rec)
        assertEquals(4, d.size)
        // AA 55 08 longueur, puis op, position, 7 octets au plus
        assertEquals(listOf(0, 7, 14, 21), d.map { it[5].toInt() })
        assertEquals(rec.toList(), d.flatMap { it.copyOfRange(6, 13).toList() })
        val c = HotChannels.commit(0x123, rec, 2); val crc = ProgProtocol.crc16(rec)
        assertEquals(listOf(0x0F, 0x80, 0x23, 0x01, crc and 0xFF, crc shr 8, 2), c.copyOfRange(4, 11).map { it.toInt() and 0xFF })
    }

    @Test fun relecture() {
        val m = memory(); val rec = HotChannels.record(m, 0)
        val r = byteArrayOf(0x0F, 0, 0x81.toByte(), 0, 0) + rec
        assertTrue(HotChannels.parse(r, 0)!!.contentEquals(rec))
        assertNull(HotChannels.parse(r, 1)); assertNull(HotChannels.parse(r.copyOf(32), 0)); assertNull(HotChannels.parse(null, 0))
        val got = rec.copyOf(); got[12] = (got[12].toInt() xor 0x40).toByte(); got[26] = (got[26].toInt() and 0xF8 or 2).toByte()
        assertTrue("verrou et bande : ceux de la radio", HotChannels.same(rec, got))
        got[16] = 'Z'.code.toByte(); assertFalse(HotChannels.same(rec, got))
        val gone = rec.copyOf(); gone[26] = 7; assertFalse(HotChannels.same(rec, gone)); assertTrue(HotChannels.same(gone, ByteArray(28) { 0xFF.toByte() }))
        val copy = memory(); copy.deleteChannel(0); HotChannels.store(copy, 0, rec)
        assertTrue(copy.image.contentEquals(m.image))
    }

    @Test fun accueilOuvreDesReglagesExistants() {
        for (model in listOf(RadioModel.K10PRO, null)) for (n in listOf("Power", "RxCTCS", "TxCTCS", "RxDCS", "TxDCS", "W/N", "Mode", "ChList"))
            assertTrue(n, RadioMenu.settings(model).any { it.radio == n })
    }
}
