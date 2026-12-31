package fr.jlambert.k1remote

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 0.85 : poste reconnu, refus expliqués, bornes des menus, déplacement de canal, réponses hors norme. */
class Robustesse085Test {

    private fun presence(model: Int) = byteArrayOf(4, 0, 'K'.code.toByte(), '1'.code.toByte(), 'R'.code.toByte(), 7, model.toByte()) + "v8.0.0 r35".toByteArray()

    @Test fun modele() {
        assertEquals(RadioModel.K1, RadioModel.of(presence(0)))
        assertEquals(RadioModel.K5V3, RadioModel.of(presence(1)))
        assertEquals(RadioModel.K10PRO, RadioModel.of(presence(2)))
        assertEquals(RadioModel.UNKNOWN, RadioModel.of(presence(3))); assertFalse(RadioModel.UNKNOWN.known)
        assertNull(RadioModel.of(byteArrayOf(4, 0, 75, 49, 82))); assertNull(RadioModel.of(null))
    }

    @Test fun refus() {
        assertTrue("limites" in RadioRefusal.text(1, 2, false)); assertTrue("émet" in RadioRefusal.text(1, 6, false))
        assertTrue("bandes" in RadioRefusal.text(2, 4, false)); assertTrue("spectre" in RadioRefusal.text(2, 4, true))
        assertTrue("pas de réponse" in RadioRefusal.text(1, null, false)); assertTrue("77" in RadioRefusal.text(1, 77, false))
    }

    @Test fun bornes() {
        assertNull(MenuNumbers.refusal(54, 35, 9)); assertNotNull(MenuNumbers.refusal(54, 35, 10))
        assertNull(MenuNumbers.refusal(49, 35, 3)); assertNotNull(MenuNumbers.refusal(49, 35, 2))
        assertNotNull(MenuNumbers.refusal(23, 35, 26, RadioModel.K1)); assertNull(MenuNumbers.refusal(23, 35, 26, RadioModel.K10PRO))
        assertNull("firmware v7 : rien ne change", MenuNumbers.refusal(54, 32, 10))
        assertNull("n° de canal, au clavier", MenuNumbers.refusal(44, 35, 5000, RadioModel.K1))
        assertNotNull(MenuNumbers.refusal(44, 35, 5, RadioModel.K10PRO)); assertNull(MenuNumbers.refusal(15, 35, 5, RadioModel.K10PRO))
    }

    /** Numéros relevés dans les deux firmwares (enum ACTION_OPT). */
    @Test fun touchesLaterales() {
        val k1 = SideKeys.functions(RadioModel.K1); val k10 = SideKeys.functions(RadioModel.K10PRO)
        assertEquals("Lampe torche", k1[1]); assertEquals("PTT (alternat)", k1[14]); assertEquals("Appel par tonalité", k1[24])
        assertEquals("Puissance suivante", k10[1]); assertEquals("PTT (alternat)", k10[13]); assertEquals("Appel par tonalité", k10[23])
        assertEquals("GPS marche / arrêt", k10[24]); assertEquals(26, k10.size)
        for ((_, d) in SideKeys.KEYS) assertEquals(k1[SideKeys.default(d, null)], k10[SideKeys.default(d, RadioModel.K10PRO)])
    }

    @Test fun deplacementDeCanal() {
        val img = ByteArray(RadioMemory.SIZE) { 0xFF.toByte() }
        for (i in 0 until RadioMemory.CHANNELS) { img[0x8000 + i * 2] = 7; img[0x8000 + i * 2 + 1] = 0; for (k in 0 until 16) img[0x4000 + i * 16 + k] = 0 }
        val m = RadioMemory(img, "essai", 0L, "")
        m.setChannel(4, ChannelEdit(name = "TEST", rxHz = 145_500_000))
        // Ce que l'éditeur n'affiche pas : TX Lock ôté, canal occupé et inversion posés, compander et exclusion du scan
        m.image[4 * 16 + 12] = ((m.image[4 * 16 + 12].toInt() and 0x40.inv()) or 0x21).toByte()
        m.image[0x8000 + 8] = (m.image[0x8000 + 8].toInt() or 0x98).toByte()
        val rec = m.image.copyOfRange(64, 80); val attr = m.image.copyOfRange(0x8008, 0x800A)
        m.moveChannel(4, 9)
        assertArrayEquals(rec, m.image.copyOfRange(144, 160)); assertArrayEquals(attr, m.image.copyOfRange(0x8012, 0x8014))
        assertNull(m.channel(4)); assertEquals("TEST", m.channel(9)!!.name)
        m.setChannel(9, m.edit(m.channel(9)!!)); assertArrayEquals("édition après déplacement", attr, m.image.copyOfRange(0x8012, 0x8014))
        assertTrue(runCatching { m.setChannel(4, m.edit(m.channel(9)!!)); m.moveChannel(9, 4) }.isFailure)
    }

    /** Envoi coupé après n'importe quel bloc : un canal déplacé reste lisible quelque part. */
    @Test fun deplacementInterrompu() {
        val img = ByteArray(RadioMemory.SIZE) { 0xFF.toByte() }
        for (i in 0 until RadioMemory.CHANNELS) { img[0x8000 + i * 2] = 7; img[0x8000 + i * 2 + 1] = 0; for (k in 0 until 16) img[0x4000 + i * 16 + k] = 0 }
        for ((from, to) in listOf(0 to 99, 99 to 0, 5 to 6, 6 to 5)) {
            val base = RadioMemory(img.copyOf(), "", 0L, "")
            base.setChannel(from, ChannelEdit(name = "RELAIS", rxHz = 145_600_000, shiftDir = 2, shiftHz = 600_000))
            base.setChannel(200, ChannelEdit(name = "SUPPR", rxHz = 146_000_000))
            val want = base.channel(from)!!.raw.toList()
            val draft = base.copy(); draft.moveChannel(from, to); draft.deleteChannel(200)
            if (from == 99) draft.setChannel(99, ChannelEdit(name = "NOUVEAU", rxHz = 144_800_000))   // ancienne case réutilisée
            val radio = base.copy()
            for ((off, d) in draft.blocks(base)) {
                d.copyInto(radio.image, off)
                assertTrue("$from vers $to", listOf(from, to).any { val c = radio.channel(it); c != null && c.name == "RELAIS" && c.raw.toList() == want })
            }
            assertArrayEquals(draft.image, radio.image)
        }
    }

    /** Déplacements en chaîne et au hasard : à chaque bloc, tout canal conservé existe encore dans la radio. */
    @Test fun deplacementsEnChaine() {
        val rnd = java.util.Random(85)
        repeat(300) { round ->
            val img = ByteArray(RadioMemory.SIZE) { 0xFF.toByte() }
            for (i in 0 until RadioMemory.CHANNELS) { img[0x8000 + i * 2] = 7; img[0x8000 + i * 2 + 1] = 0; for (k in 0 until 16) img[0x4000 + i * 16 + k] = 0 }
            val base = RadioMemory(img, "", 0L, "")
            // Peu de cases, voisines : les blocs regroupés mélangent les canaux
            for (i in 0 until 8) base.setChannel(i, ChannelEdit(name = "C$i", rxHz = 145_000_000L + i * 12_500))
            val draft = base.copy(); val at = (0 until 8).associateWith { it }.toMutableMap()
            if (round == 0) { draft.moveChannel(5, 20); at[5] = 20; draft.moveChannel(0, 5); at[0] = 5; draft.setChannel(0, ChannelEdit(name = "NEUF", rxHz = 144_800_000)) }
            else repeat(10) {
                val c = rnd.nextInt(8); val to = rnd.nextInt(14)
                // Vers des cases de plus en plus hautes : pas d'échange en boucle, seul cas sans ordre sûr
                if (to > at[c]!! && draft.channel(to) == null) { draft.moveChannel(at[c]!!, to); at[c] = to }
            }
            val radio = base.copy()
            for ((off, d) in draft.blocks(base)) {
                d.copyInto(radio.image, off)
                for (c in 0 until 8) assertTrue("essai $round, canal $c", (0 until 21).any { radio.channel(it)?.name == "C$c" && radio.channel(it)!!.rxHz == 145_000_000L + c * 12_500 })
            }
            assertArrayEquals(draft.image, radio.image)
        }
        // Relais déplacé et renommé, puis canal direct sur la même fréquence à son ancienne place
        val p = RadioMemory(ByteArray(RadioMemory.SIZE), "", 0L, ""); for (i in 0 until RadioMemory.CHANNELS) p.deleteChannel(i)
        p.setChannel(1, ChannelEdit(name = "RELAIS", rxHz = 145_600_000, shiftDir = 2, shiftHz = 600_000))
        val q = p.copy(); q.moveChannel(1, 100); q.setChannel(100, q.edit(q.channel(100)!!).also { it.name = "R LYON" })
        q.setChannel(1, ChannelEdit(name = "DIRECT", rxHz = 145_600_000))
        val w = p.copy(); for ((o, d) in q.blocks(p)) { d.copyInto(w.image, o); assertTrue(listOf(1, 100).any { w.channel(it)?.let { c -> c.txHz == 145_000_000L } == true }) }
        assertArrayEquals(q.image, w.image)
        // Échange en boucle : pas de blocage, résultat exact
        val m = RadioMemory(ByteArray(RadioMemory.SIZE), "", 0L, ""); for (i in 0 until RadioMemory.CHANNELS) m.deleteChannel(i)
        m.setChannel(1, ChannelEdit(name = "A", rxHz = 145_000_000)); m.setChannel(2, ChannelEdit(name = "B", rxHz = 146_000_000))
        val s = m.copy(); s.moveChannel(1, 9); s.moveChannel(2, 1); s.moveChannel(9, 2)
        val r = m.copy(); for ((o, d) in s.blocks(m)) d.copyInto(r.image, o); assertArrayEquals(s.image, r.image)
    }

    @Test fun decalage() {
        assertEquals(600_000L, RadioMemory.parseShift("0,6")); assertEquals(7_600_000L, RadioMemory.parseShift("7.6"))
        assertNull(RadioMemory.parseShift("")); assertNull(RadioMemory.parseShift("-0,6")); assertNull(RadioMemory.parseShift("abc"))
        assertNull("sous le pas de la radio", RadioMemory.parseShift("0,000001")); assertEquals(290_000_000L, RadioMemory.parseShift("290"))
    }

    @Test fun modeleInconnuEcriture() {
        for (m in 15..17) assertNotNull(MenuNumbers.refusal(m, 35, 1, RadioModel.UNKNOWN))
        assertNull(MenuNumbers.refusal(2, 35, 1, RadioModel.UNKNOWN))
    }

    /** Commande 0x0C, réponses relevées sur le firmware r36 émulé. */
    @Test fun couleurDeLEcran() {
        assertArrayEquals(byteArrayOf(0xAA.toByte(), 0x55, 8, 1, 0x0C, 0x05), RgbColor.READ)
        val c = RgbColor(255, 0, 64).command(true); assertEquals(5, c[3].toInt()); assertEquals(1, c[8].toInt())
        assertEquals(RgbColor(10, 200, 30), RgbColor.parse(byteArrayOf(0x0C, 0, 10, 200.toByte(), 30)))
        assertNull(RgbColor.parse(byteArrayOf(0x0C, 4))); assertNull(RgbColor.parse(null))
        assertNull(RgbColor.refusal(0)); for (s in listOf(null, 2, 4, 5, 6, 9)) assertNotNull(RgbColor.refusal(s))
        assertEquals("seules les proportions comptent", RgbColor(255, 0, 0).shown(), RgbColor(100, 0, 0).shown())
        assertEquals(0xFFFF8000.toInt(), RgbColor(100, 50, 0).shown()); assertTrue(RgbColor(0, 0, 0).black)
    }

    @Test fun reponseHorsNorme() {
        val got = mutableListOf<ByteArray>()
        val p = K5ViewerParser(onReply = { got += it }) { _, _ -> }
        val absurd = byteArrayOf(0xAA.toByte(), 0x55, 9, 0x7F, 0x7F); p.feed(absurd, absurd.size)
        val ok = byteArrayOf(0xAA.toByte(), 0x55, 9, 0, 2, 1, 0, 0x0A); p.feed(ok, ok.size)
        assertEquals("la réponse suivante est comprise tout de suite", 1, got.size); assertArrayEquals(byteArrayOf(1, 0), got[0])
    }
}
