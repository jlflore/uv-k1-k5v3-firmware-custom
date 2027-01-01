package fr.jlambert.k1remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.Executor
import fr.jlambert.k1remote.PttController.State
import fr.jlambert.k1remote.PttController.Stop

/** PTT à distance (0.85), sans Android ni radio : horloge, liaison et fil d'écriture simulés. */
class PttControllerTest {

    private class Link : RadioLink {
        override val label = "essai"
        val sent = mutableListOf<Boolean>()
        var fail = 0
        override fun write(bytes: ByteArray): Boolean {
            if (fail > 0) { fail--; return false }
            sent += bytes[3].toInt() == 1
            return true
        }
        override fun close() {}
    }

    /** Banc : le temps avance par pas ; [frozen] bloque le fil d'écriture. */
    private class Bench(var radio: Boolean? = true) {
        var t = 1_000L
        private val timers = mutableListOf<Pair<Long, () -> Unit>>()
        private val jobs = ArrayDeque<Runnable>()
        var frozen = false
        val link = Link()
        var alive = true
        var asked = 0
        val states = mutableListOf<Pair<State, Stop?>>()
        val ptt = PttController(
            exec = Executor { jobs.addLast(it); drain() },
            later = { ms, f -> timers += (t + ms) to f },
            now = { t },
            askRadio = { _, answer -> asked++; answer(radio) },
            pause = { t += it },
            onChange = { s, w -> states += s to w })

        fun drain() { while (!frozen && jobs.isNotEmpty()) jobs.removeFirst().run() }
        fun press(confirms: Boolean = true) = ptt.press(PttController.Session(link, confirms) { alive })
        fun run(ms: Long, eachStep: () -> Unit = {}) {
            val end = t + ms
            while (t < end) {
                t += 20
                timers.filter { it.first <= t }.also { timers.removeAll(it) }.forEach { it.second() }
                eachStep(); drain()
            }
        }
        val lastStop get() = states.last { it.first == State.CUT }.second
    }

    @Test fun relacheAvantChaqueMaintenu() {
        val b = Bench(); b.press()
        assertEquals(listOf(false, true), b.link.sent)
        b.run(1000); assertTrue(b.link.sent.drop(1).all { it }); assertTrue(b.link.sent.size in 6..7)
        b.ptt.release(); assertEquals(listOf(false, false), b.link.sent.takeLast(2))
        val n = b.link.sent.size; b.run(2000); assertEquals("rien ne part après le relâchement", n, b.link.sent.size)
        b.press(); assertEquals(listOf(false, true), b.link.sent.takeLast(2))
    }

    @Test fun emissionAnnonceeSeulementSiLaRadioConfirme() {
        val b = Bench(); b.press(); b.run(400) { b.ptt.onRadio(false) }
        assertEquals(State.ASKED, b.ptt.state)
        b.ptt.onRadio(true); assertEquals(State.ON_AIR, b.ptt.state)
    }

    @Test fun refusDeLaRadio() {
        val b = Bench(radio = false); b.press(); b.run(1000) { b.ptt.onRadio(false) }
        assertEquals(State.NO_TX, b.ptt.state)
        b.run(4000) { b.ptt.onRadio(false) }
        assertEquals(State.CUT, b.ptt.state); assertEquals(Stop.NOT_CONFIRMED, b.lastStop)
        assertEquals(listOf(false, false), b.link.sent.takeLast(2))
        val n = b.link.sent.size; b.press(); b.run(1000); assertEquals("bouton toujours tenu : aucun envoi", n, b.link.sent.size)
        b.ptt.release(); b.press(); assertEquals(State.ASKED, b.ptt.state)
    }

    @Test fun radioMuettePendantUnLongCodeDeDebut() {
        val b = Bench(); b.press(); b.run(11_500); assertEquals(State.ASKED, b.ptt.state)
        b.ptt.onRadio(true); assertEquals(State.ON_AIR, b.ptt.state)
        val c = Bench(); c.press(); c.run(13_000); assertEquals(State.CUT, c.ptt.state); assertEquals(Stop.NOT_CONFIRMED, c.lastStop)
    }

    /** Une seule image en retard pendant un long code DTMF : pas de coupure à 4 s si la radio émet ou se tait. */
    @Test fun imageEnRetardPendantLeCodeDeDebut() {
        val b = Bench(radio = null); b.press(); b.run(900); b.ptt.onRadio(false); b.run(9_000)
        assertEquals(State.NO_TX, b.ptt.state); b.ptt.onRadio(true); assertEquals(State.ON_AIR, b.ptt.state)
        val c = Bench(radio = null); c.press(); c.run(900); c.ptt.onRadio(false); c.run(12_000); assertEquals(Stop.NOT_CONFIRMED, c.lastStop)
        val d = Bench(radio = true); d.press(); d.run(900); d.ptt.onRadio(false); d.run(5_000); assertEquals(State.ON_AIR, d.ptt.state)
    }

    @Test fun imageEnRetardNeCoupePas() {
        val b = Bench(radio = true); b.press(); b.ptt.onRadio(true); b.ptt.onRadio(false); b.run(3000)
        assertEquals(State.ON_AIR, b.ptt.state); assertTrue(b.asked >= 1)
        val c = Bench(radio = null); c.press(); c.ptt.onRadio(true); c.ptt.onRadio(false); c.run(3000)
        assertEquals("sans réponse : état gardé", State.ON_AIR, c.ptt.state); assertTrue(c.asked in 2..5)
    }

    @Test fun temoinEteintSansConfirmationPossible() {
        val b = Bench(radio = null); b.press(); b.ptt.onRadio(true); b.ptt.onRadio(false); b.run(5_500)
        assertEquals(State.CUT, b.ptt.state); assertEquals(Stop.RADIO_STOPPED, b.lastStop)
        fun r41(low: Int) = ByteArray(32).also { it[0] = 5; it[8] = 1; it[31] = low.toByte() }
        assertEquals(true, PttController.transmitting(r41(0xFE))); assertEquals(false, PttController.transmitting(r41(0xF1)))
    }

    /** Dernier témoin allumé puis silence complet (relecture 0.93). */
    @Test fun silenceApresConfirmation() {
        fun bench(r: Boolean?, answers: Boolean) = Bench(radio = r).also { b -> b.ptt.press(PttController.Session(b.link, true, answers) { true }); b.ptt.onRadio(true); b.run(8_000) }
        val mute = bench(null, true); assertEquals(State.CUT, mute.ptt.state); assertEquals(Stop.NOT_CONFIRMED, mute.lastStop)
        assertEquals(State.ON_AIR, bench(true, true).ptt.state); assertEquals(Stop.RADIO_STOPPED, bench(false, true).lastStop)
        assertEquals("avant la r41, comme avant", State.ON_AIR, bench(null, false).ptt.state)
        assertEquals(145_800_000L, PttController.txHz(ByteArray(32).also { it[0] = 5; for (i in 0..3) it[10 + i] = (14_580_000 shr (8 * i)).toByte() })); assertEquals(null, PttController.txHz(null))
    }

    @Test fun radioQuiArreteVraiment() {
        val b = Bench(radio = false); b.press(); b.ptt.onRadio(true); b.run(2000); assertEquals(State.ON_AIR, b.ptt.state)
        b.ptt.onRadio(false); b.run(1000)
        assertEquals(State.CUT, b.ptt.state); assertEquals(Stop.RADIO_STOPPED, b.lastStop)
    }

    @Test fun trenteSecondes() {
        val b = Bench(); b.press(); b.run(31_000) { if (b.ptt.asking) b.ptt.onRadio(true) }
        assertEquals(State.CUT, b.ptt.state); assertEquals(Stop.TIME_LIMIT, b.lastStop); assertFalse(b.link.sent.last())
    }

    @Test fun liaisonPerdue() {
        val b = Bench(); b.press(); b.run(500); b.alive = false; b.run(300)
        assertEquals(Stop.LINK_LOST, b.lastStop); assertFalse(b.link.sent.last())
        b.alive = true; val n = b.link.sent.size; b.run(3000); assertEquals("pas de reprise seule", n, b.link.sent.size)
    }

    @Test fun ecrituresRatees() {
        val b = Bench(); b.press(); b.run(500); b.link.fail = 5; b.run(1500)
        assertEquals(Stop.WRITE_FAILED, b.lastStop); assertEquals(listOf(false, false), b.link.sent.takeLast(2))
    }

    @Test fun relacheInitialRate() {
        val b = Bench(); b.link.fail = 2; b.press(); b.run(100); assertTrue("aucun maintenu avant le relâché", b.link.sent.isEmpty())
        b.run(600); assertEquals(listOf(false, true), b.link.sent.take(2))
    }

    /** Liaison lente : l'appui est fini avant que ses « maintenu » en attente ne partent. */
    @Test fun envoisEnAttenteJetes() {
        val b = Bench(); b.frozen = true; b.press(); b.run(1000); b.ptt.release(); b.frozen = false; b.drain()
        assertFalse("aucun maintenu après coup", b.link.sent.any { it })
        assertEquals(listOf(false, false), b.link.sent)
    }

    @Test fun boutonSortiDeLEcran() {
        val b = Bench(); b.press(); b.run(500); b.ptt.abandon()
        assertEquals(State.IDLE, b.ptt.state); assertEquals(listOf(false, false), b.link.sent.takeLast(2))
        b.ptt.abandon(); b.ptt.release(); val n = b.link.sent.size; b.run(1000); assertEquals(n, b.link.sent.size)
    }

    /** r34 de l'UV-K1 en furtif : témoin toujours éteint, l'émission ne doit pas être coupée à tort. */
    @Test fun sansConfirmationPossible() {
        val b = Bench(radio = false); b.press(confirms = false); b.run(20_000) { b.ptt.onRadio(false) }
        assertEquals(State.ASKED, b.ptt.state); assertTrue(b.link.sent.last())
    }

    @Test fun etatReelDeLaRadio() {
        fun reply(fn: Int, reg30: Int) = ByteArray(43).also { it[0] = 5; it[8] = fn.toByte(); it[37] = reg30.toByte(); it[38] = (reg30 shr 8).toByte() }
        // Valeurs relevées sur le firmware r34 en émulateur
        assertEquals(true, PttController.transmitting(reply(1, 0xC1FE)))
        assertEquals(false, PttController.transmitting(reply(0, 0xBFF1)))
        assertEquals("durée maximale atteinte : porteuse coupée", false, PttController.transmitting(reply(1, 0xBFF1)))
        assertEquals(null, PttController.transmitting(ByteArray(16).also { it[0] = 5 })); assertEquals(null, PttController.transmitting(null))
    }
}
