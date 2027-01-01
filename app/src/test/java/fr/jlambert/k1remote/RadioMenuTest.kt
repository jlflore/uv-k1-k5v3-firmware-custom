package fr.jlambert.k1remote

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Menu de la radio (0.90) : numéros, bornes et trames, d'après les binaires r37 (MENU_GetLimits exécuté en émulateur). */
class RadioMenuTest {
    @Test fun policesDeLaRadio() {
        assertEquals("Terminus, textes normaux", RadioFonts.name(0)); assertEquals("D'origine, textes en bloc", RadioFonts.name(11)); assertEquals("Pochoir militaire, petites capitales", RadioFonts.name(13))
        val all = (0..14).map { v -> RadioFonts.sample(v).joinToString("") { r -> r.joinToString("") { if (it) "#" else "." } } }
        assertEquals("quinze exemples tous différents", 15, all.toSet().size)
    }

    private val k10 = mapOf(75 to null, 77 to 0..1, 79 to 0..1, 84 to 0..1, 85 to 0..1, 88 to 0..10, 89 to 0..1, 90 to 1500..3500, 92 to 0..1)
    private val k1 = mapOf(79 to 0..1, 80 to 0..10, 81 to 0..1, 82 to 1500..3500, 83 to 0..4, 84 to 0..1, 85 to 0..1)

    private fun bounds(pos: Int, m: RadioModel): IntRange? {
        val n = RadioMenu.number(pos, m)
        return when {
            m == RadioModel.K10PRO && (n in 27..28) -> 0..26
            m == RadioModel.K10PRO && n > 76 -> k10.getValue(n)
            m == RadioModel.K1 && n > 74 -> k1.getValue(n)
            else -> MenuNumbers.limits(pos, m)
        }
    }

    @Test fun bornesDuFirmware() {
        for (m in listOf(RadioModel.K1, RadioModel.K10PRO)) for (s in RadioMenu.settings(m)) {
            val want = bounds(s.pos, m)
            val got = when (val k = s.kind(m)) {
                is RadioMenu.Kind.Choice -> k.options.minOf { it.first }..k.options.maxOf { it.first }
                RadioMenu.Kind.Switch -> 0..1
                is RadioMenu.Kind.Range -> k.min..k.max
                is RadioMenu.Kind.ChannelNumber -> 0..1023
            }
            if (s.kind(m) !is RadioMenu.Kind.ChannelNumber) assertEquals("${s.radio} $m", want, got)
            (s.kind(m) as? RadioMenu.Kind.Choice)?.let { c -> assertEquals("${s.radio} : valeurs sans trou", got.count(), c.options.map { it.first }.distinct().size) }
        }
    }

    @Test fun numerosAffiches() {
        fun n(radio: String, m: RadioModel) = RadioMenu.settings(m).first { it.radio == radio }.let { RadioMenu.number(it.pos, m) }
        for ((r, a, b) in listOf(Triple("BLTime", 36, 38), Triple("Sql", 54, 56), Triple("SetFnt", 74, 76), Triple("RfLog", 79, 84), Triple("F Lock", 80, 88), Triple("BatCal", 82, 90), Triple("Reset", 85, 92), Triple("F2Long", 26, 26), Triple("M Long", 27, 29))) {
            assertEquals(r, a, n(r, RadioModel.K1)); assertEquals(r, b, n(r, RadioModel.K10PRO))
        }
        assertEquals(27, n("F3Shrt", RadioModel.K10PRO)); assertEquals(77, n("GPS", RadioModel.K10PRO)); assertEquals(85, n("KeyMap", RadioModel.K10PRO))
        for (m in listOf(RadioModel.K1, RadioModel.K10PRO)) { val l = RadioMenu.settings(m).map { RadioMenu.number(it.pos, m) }; assertEquals("un numéro, un réglage", l.size, l.distinct().size) }
        assertTrue(RadioMenu.settings(RadioModel.K1).none { it.pos > 0x80 }); assertTrue(RadioMenu.settings(RadioModel.K10PRO).none { it.radio == "SetNav" })
    }

    /** Les listes « All » du firmware F4HWN d'origine (v8.0.0 UV-K1, v8.0.1 UV-K10 Pro) : aucun numéro ne doit jamais bouger. */
    private val f4hwnK1 = "Step,Power,RxDCS,RxCTCS,TxDCS,TxCTCS,TxODir,TxOffs,W/N,BusyCL,Compnd,Mode,TXLock,ChList,ChSave,ChDele,ChName,ScList,ScPri,PriCh1,PriCh2,ScnRev,F1Shrt,F1Long,F2Shrt,F2Long,M Long,KeyLck,TxTOut,BatSav,BatTxt,Mic,MicBar,ChDisp,POnMsg,BLTime,BLMin,BLMax,BLTxRx,Beep,Roger,STE,RP STE,1 Call,UPCode,DWCode,PTT ID,D ST,D Prel,D Live,VOX,SysInf,RxMode,Sql,SetPwr,SetPTT,SetTOT,SetEOT,SetCtr,SetInv,SetLck,SetMet,SetGUI,SetRxA,SetRxG,SetTmr,SetOff,SetNFM,SetVol,SetKey,SetScn,SetSav,SetCfg,SetFnt,MyCall,AprsRx,AprsAk,AprsBn,RfLog,F Lock,350 En,BatCal,BatTyp,SetNav,Reset".split(',')
    private val f4hwnK10 = "Step,Power,RxDCS,RxCTCS,TxDCS,TxCTCS,TxODir,TxOffs,W/N,BusyCL,Compnd,Mode,TXLock,ChList,ChSave,ChDele,ChName,ScList,ScPri,PriCh1,PriCh2,ScnRev,F1Shrt,F1Long,F2Shrt,F2Long,F3Shrt,F3Long,M Long,KeyLck,TxTOut,BatSav,BatTxt,Mic,MicBar,ChDisp,POnMsg,BLTime,BLMin,BLMax,BLTxRx,Beep,Roger,STE,RP STE,1 Call,UPCode,DWCode,PTT ID,D ST,D Prel,D Live,VOX,SysInf,RxMode,Sql,SetPwr,SetPTT,SetTOT,SetEOT,SetCtr,SetInv,SetLck,SetMet,SetGUI,SetRxA,SetRxG,SetTmr,SetOff,SetNFM,SetVol,SetKey,SetScn,SetSav,SetCfg,SetFnt,GPS,GpsTZ,GpsDST,MyCall,AprsRx,AprsAk,AprsBn,RfLog,KeyMap,KeyInf,SetRGB,F Lock,350 En,BatCal,BatTyp,Reset".split(',')
    @Test fun numerosDuF4hwnDOrigine() {
        for ((m, want) in listOf(RadioModel.K1 to f4hwnK1, RadioModel.K10PRO to f4hwnK10 + "BlueTh")) {
            val got = RadioMenu.settings(m).map { RadioMenu.number(it.pos, m) to it.radio } + RadioMenu.fixed(m).map { it.number(m)!! to it.radio }
            assertEquals("$m", want.mapIndexed { i, n -> i + 1 to n }, got.sortedBy { it.first })
        }
    }

    @Test fun rechercheParNumeroOuNom() {
        assertEquals("BLTime", RadioMenu.search("38", RadioModel.K10PRO).single().radio)
        assertEquals("BLMax", RadioMenu.search("38", RadioModel.K1).single().radio)
        assertEquals("Beep", RadioMenu.search("bip des", RadioModel.K1).single().radio)
        assertTrue(RadioMenu.search("ecran", RadioModel.K1).any { it.radio == "SetInv" }); assertTrue(RadioMenu.search("  ", null).isEmpty())
    }

    @Test fun valeursEnClair() {
        fun s(r: String) = RadioMenu.ALL.first { it.radio == r }
        assertEquals("9 W", s("Power").label(7, RadioModel.K10PRO)); assertEquals("5 W", s("Power").label(7, RadioModel.K1))
        assertEquals("20 s", s("BLTime").label(4, null)); assertEquals("1 min", s("TxTOut").label(11, null)); assertEquals("67,0 Hz", s("RxCTCS").label(1, null))
        assertEquals("D023N", s("RxDCS").label(1, null)); assertEquals("D023I", s("RxDCS").label(105, null)); assertEquals("Fin du signal + 0,25 s", s("ScnRev").label(1, null))
        assertEquals("Canal 12", s("1 Call").label(11, null)); assertEquals("Aucun", s("PriCh1").label(0xFFFF, null)); assertEquals("Valeur 99", s("Beep").label(99, null))
        assertFalse(s("1 Call").accepts(1024, null)); assertTrue(s("PriCh1").accepts(1024, null)); assertEquals(1024, RadioMenu.plain(20, 0xFFFF)); assertEquals(0xFFFF, RadioMenu.plain(40, 0xFFFF))
    }

    @Test fun lecturesEtConfirmation() {
        val req = RadioMenu.readRequests(RadioModel.K10PRO)
        assertTrue(req.all { it.size <= 7 }); assertFalse("Reset ne se lit pas", 85 in req.flatten()); assertTrue(0x81 in req.flatten())
        // r38 : cible = ligne B, banque 2, canal 300 (299 = 0x12B)
        val t = RadioStatus.Target(1, 2, 299)
        val r = byteArrayOf(0x0D, 0, 0x50, 2, 0, 0x21, 0x2B, 1, 0x27)
        assertEquals(0x27, RadioMenu.token(r, 80, 2, t)); assertNull(RadioMenu.token(r, 80, 3, t)); assertNull(RadioMenu.token(r, 80, 2, t.copy(line = 0)))
        assertNull(RadioMenu.token(byteArrayOf(0x0D, 7), 80, 2, t)); assertNull(RadioMenu.token(null, 80, 2, t))
        assertEquals(9, RadioMenu.confirm(80, 2, t, 0x27)[3].toInt()); assertEquals(7, RadioMenu.set(2, 5, t)[3].toInt()); assertEquals(4, RadioMenu.set(2, 5)[3].toInt())
        assertEquals(listOf(1, 2, 5, 0, 0x21, 0x2B, 1), RadioMenu.set(2, 5, t).copyOfRange(4, 11).map { it.toInt() }); assertEquals(0xFF, RadioMenu.select(1)[6].toInt() and 0xFF); assertEquals(3, RadioMenu.select(1, 4)[6].toInt())
        assertNull(RadioMenu.refusal(0)); for (s in listOf(null, 1, 2, 3, 4, 5, 6, 7, 9)) assertNotNull(RadioMenu.refusal(s))
    }

    @Test fun etatFormat3() {
        val base = RadioStatus.encode(RadioStatus.Snapshot(2, 0, false, true, false, false, false, false, RadioStatus.Function.RECEIVE, null, null, RadioStatus.RxSource.NONE, false))
        val r = base.copyOf(56); r[2] = 3; r[48] = 0x3C; r[49] = 0; r[50] = 1; r[51] = 79
        val s = (RadioStatus.decode(r) as RadioStatus.Result.Ok).snapshot
        assertEquals(-130, s.signalDbm); assertEquals(1, s.signalLine); assertEquals(79, s.battery)
        r[48] = -1; r[49] = -1; r[50] = -1
        val t = (RadioStatus.decode(r) as RadioStatus.Result.Ok).snapshot; assertNull(t.signalDbm); assertNull(t.signalLine); assertEquals(79, t.battery)
        assertNull((RadioStatus.decode(base) as RadioStatus.Result.Ok).snapshot.battery)
    }
}
