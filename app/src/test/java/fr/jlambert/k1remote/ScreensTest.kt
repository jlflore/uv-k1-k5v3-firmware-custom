package fr.jlambert.k1remote

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Captures d'écran de référence (aucune radio : la liaison n'est jamais ouverte).
 * Chaque thème × interface × orientation est dessiné sur un téléphone de 360 × 780 dp
 * (xxhdpi), puis enregistré dans app/build/screenshots, avec une page index.html.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34])
class ScreensTest {

    private val out = File("build/screenshots").apply { mkdirs() }
    private val shots = mutableListOf<Pair<String, String>>()

    init { SplashOverlay.active = false }      // sinon l'écran d'ouverture recouvrirait toutes les captures

    private fun prefs(theme: ThemeId, night: Boolean, uiMode: Int) {
        val sp = RuntimeEnvironment.getApplication().getSharedPreferences("k1remote", Context.MODE_PRIVATE)
        sp.edit().clear()
            .putString("dayTheme", theme.name)
            .putBoolean("night", night)
            .putInt("uiMode", uiMode)
            .putBoolean("remotePtt", true)
            .putBoolean("autoNight", false)
            .commit()
    }

    /** [splash] : photo de l'écran d'ouverture à capturer ; null = pas d'écran d'ouverture. [spectrumKeys] : touches du spectre. */
    private fun capture(name: String, label: String, landscape: Boolean, splash: Int? = null, spectrumKeys: Boolean = false) {
        RuntimeEnvironment.setQualifiers(if (landscape) "w780dp-h360dp-land-xxhdpi" else "w360dp-h780dp-port-xxhdpi")
        SplashOverlay.active = splash != null
        SplashOverlay.forcedShot = splash
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        if (spectrumKeys) {
            MainActivity::class.java.getDeclaredField("spectrumKeys").apply { isAccessible = true }.setBoolean(controller.get(), true)
            MainActivity::class.java.getDeclaredMethod("buildUi").apply { isAccessible = true }.invoke(controller.get())
        }
        shadowOf(Looper.getMainLooper()).idle()
        val root: View = controller.get().window.decorView
        val dm = controller.get().resources.displayMetrics
        val w = dm.widthPixels; val h = dm.heightPixels
        root.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, w, h)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(bmp))
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        shots += name to label
        controller.pause().stop().destroy()
        SplashOverlay.active = false; SplashOverlay.forcedShot = null
    }

    /** Liste des canaux à partir d'une mémoire d'exemple (cas : écoute seule + listes). */
    private fun captureChannels(name: String, label: String, landscape: Boolean = false) {
        RuntimeEnvironment.setQualifiers(if (landscape) "w780dp-h360dp-land-xxhdpi" else "w360dp-h780dp-port-xxhdpi")
        val ctx = RuntimeEnvironment.getApplication()
        val mem = RadioMemory(ByteArray(RadioMemory.SIZE) { 0xFF.toByte() }, "F4HWN Fusion PTT r27", 0L, "Exemple")
        for (i in 0 until RadioMemory.CHANNELS) mem.deleteChannel(i)
        mem.setChannel(0, ChannelEdit(name = "Scorpio", rxHz = 446_006_250, scanList = 1))
        mem.setChannel(1, ChannelEdit(name = "PMR 2", rxHz = 446_018_750))
        mem.setChannel(2, ChannelEdit(name = "Écoute L3", rxHz = 446_031_250, rxOnly = true, scanList = 3))
        mem.setChannel(3, ChannelEdit(name = "VHF10", rxHz = 156_500_000, narrow = false, stepIdx = 5, rxOnly = true))
        mem.setChannel(4, ChannelEdit(name = "Tour Bron", rxHz = 118_100_000, mode = 1, narrow = false, stepIdx = 6, rxOnly = true, scanList = RadioMemory.LIST_ALL))
        "PMR".forEachIndexed { k, ch -> mem.image[0x880E + 2 * 4 + k] = ch.code.toByte() }   // liste 3 nommée « PMR »
        mem.image[0x880E + 2 * 4 + 3] = 0
        val f = File(RadioMemory.dir(ctx), "exemple.k1r").apply { outputStream().use { mem.write(it) } }
        val controller = Robolectric.buildActivity(ChannelsActivity::class.java, ChannelsActivity.intent(ctx, f)).setup()
        val act = controller.get()
        shadowOf(Looper.getMainLooper()).idle()
        val dm = act.resources.displayMetrics
        val w = dm.widthPixels; val h = dm.heightPixels
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val root = act.window.decorView
        root.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, w, h); root.draw(Canvas(bmp))
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        shots += name to label
        controller.pause().stop().destroy()
    }

    /** Journal des appels avec quelques appels d'exemple (aujourd'hui et hier). */
    private fun captureCallLog(name: String, label: String) {
        RuntimeEnvironment.setQualifiers("w360dp-h780dp-port-xxhdpi")
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        val act = controller.get()
        CallLog.resetForTest()
        val now = System.currentTimeMillis()
        val y = now - 86_400_000L
        CallLog.rxStart(y); CallLog.caller("Charlie", "A3", y + 500); CallLog.rxEnd(y + 12_000)
        CallLog.txStart(now - 600_000); CallLog.txEnd(now - 596_000)
        CallLog.rxStart(now - 400_000); CallLog.caller("Bravo", "A2", now - 399_000); CallLog.rxEnd(now - 393_000)
        CallLog.rxStart(now - 200_000); CallLog.rxEnd(now - 197_000)
        CallLog.rxStart(now - 100_000); CallLog.caller(null, "B7", now - 99_500); CallLog.rxEnd(now - 95_000)
        CallLog.txStart(now - 60_000); CallLog.txEnd(now - 52_000)
        CallLogDialog.show(act, {}, {})
        shadowOf(Looper.getMainLooper()).idle()
        val dm = act.resources.displayMetrics
        val w = dm.widthPixels; val h = dm.heightPixels
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val root = act.window.decorView
        root.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, w, h); root.draw(c)
        c.drawColor(android.graphics.Color.argb(110, 0, 0, 0))
        val dlg = org.robolectric.shadows.ShadowDialog.getLatestDialog()
        val dv = dlg.window!!.decorView
        val dw = (w * 0.92).toInt()
        dv.measure(View.MeasureSpec.makeMeasureSpec(dw, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST))
        dv.layout(0, 0, dw, dv.measuredHeight)
        c.save(); c.translate((w - dw) / 2f, (h - dv.measuredHeight) / 2f); dv.draw(c); c.restore()
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        shots += name to label
        dlg.dismiss()
        CallLog.resetForTest()
        controller.pause().stop().destroy()
    }

    /** Carte de réussite par-dessus l'écran principal (animation terminée). */
    private fun captureSuccess(name: String, label: String) = captureDialog(name, label) { act ->
        SuccessCard.show(act, "Équipe configurée", "« Équipe » est enregistrée dans le canal 1.\nVotre code d'appel A1 part au début de chaque émission.")
    }

    /** Fenêtres de choix (0.69) : canaux de la radio, bibliothèque, sauvegardes, équipe déjà réglée. */
    private fun captureSheets(tag: String, label: String) {
        captureDialog("choix_canaux_$tag", "Canaux de la radio · $label") { act ->
            ChoiceSheet.show(act, "Canaux de la radio",
                "Lecture seule : rien n'est modifié dans la radio. L'écran et le PTT de l'appli sont suspendus le temps de la lecture.",
                listOf(ChoiceSheet.Option("⇩", "Lire la radio", "Lit les 1 024 canaux et les enregistre dans une nouvelle sauvegarde. Quelques secondes par câble.", primary = true) {},
                    ChoiceSheet.Option("▤", "Dernière sauvegarde", "Airsoft · 22 nov. 2026 à 18:40 · 37 canaux\nSans relire la radio") {}), "Annuler")
        }
        captureDialog("choix_bibliotheque_$tag", "Bibliothèque · $label") { act ->
            ChoiceSheet.show(act, "Bibliothèque",
                "Listes de fréquences toutes prêtes. Touchez-en une pour voir ses canaux avant de l'ajouter au brouillon : rien n'est écrasé.",
                ChannelLibrary.PRESETS.map { pr -> ChoiceSheet.Option("+", pr.title, "${pr.channels.size} canaux" + (if (pr.channels.all { it.rxOnly }) " · écoute seule" else "") + " · voir le détail") {} })
        }
        captureDialog("choix_sauvegardes_$tag", "Sauvegardes · $label") { act ->
            ChoiceSheet.show(act, "Sauvegardes", "Touchez une sauvegarde pour l'ouvrir, la nommer ou la supprimer. La plus récente est en haut.", listOf(
                ChoiceSheet.Option("▤", "Airsoft", "Dim. 22 nov. 2026 · 18:40 · 37 canaux", badge = "OUVERTE") {},
                ChoiceSheet.Option("▤", "Sam. 21 nov. 2026 · 09:12", "35 canaux") {},
                ChoiceSheet.Option("▤", "Écoute aviation", "Mar. 10 nov. 2026 · 20:05 · 112 canaux") {},
                ChoiceSheet.Option("!", "Lun. 2 nov. 2026 · 14:30", "fichier illisible") {}))
        }
        captureDialog("choix_sauvegarde_actions_$tag", "Actions sur une sauvegarde · $label") { act ->
            ChoiceSheet.show(act, "Écoute aviation", "112 canaux · 10 nov. 2026 à 20:05", listOf(
                ChoiceSheet.Option("▶", "Ouvrir", "Afficher ses canaux", primary = true) {},
                ChoiceSheet.Option("✎", "Nommer", "Ex. Airsoft, Écoute aviation…") {},
                ChoiceSheet.Option("✕", "Supprimer", "Efface le fichier du téléphone, la radio n'est pas concernée", danger = true) {}), "Retour")
        }
        // 0.76 : plus aucune fenêtre système
        captureDialog("envoi_progression_$tag", "Envoi des canaux · $label") { act ->
            ProgressSheet(act, "Envoi à la radio",
                "Seuls les canaux modifiés sont écrits, puis relus pour vérification. Ne débranchez pas la radio.",
                cancelLabel = "Annuler") {}.show().update("Écriture du bloc 3 sur 8…", 38)
        }
        captureDialog("lecture_progression_$tag", "Lecture des canaux · $label") { act ->
            ProgressSheet(act, "Lecture des canaux", "Lecture seule : rien n'est modifié dans la radio.").show()
                .update("Lecture des canaux…", 72)
        }
        captureDialog("message_$tag", "Message · $label") { act ->
            Sheet.message(act, "Lecture interrompue",
                "Pas de réponse de la radio.\n\nRien n'a été modifié dans la radio. Rapprochez le téléphone et réessayez.",
                action = Sheet.Btn("Réessayer", Sheet.Style.PRIMARY))
        }
        captureDialog("confirmation_$tag", "Confirmation · $label") { act ->
            Sheet.confirm(act, "Supprimer le canal 12 ?", "Il sera retiré du brouillon. La radio n'est modifiée qu'à l'envoi.", "Supprimer") {}
        }
        captureDialog("heure_$tag", "Choix d'une heure · $label") { act ->
            Sheet.time(act, "Début du mode nuit", 21 * 60 + 30) {}
        }
        captureDialog("choix_liste_$tag", "Choix dans une liste · $label") { act ->
            Sheet.pick(act, "Puissance (valeurs approximatives)",
                listOf("LOW 1 · 0,1 W", "LOW 2 · 0,5 W", "LOW 3 · 1 W", "MID · 2 W", "HIGH · 5 W"), 3) {}
        }
        captureDialog("scan_listes_$tag", "Appui long sur Scan · $label", withDialog = false) { act ->
            act.captureScanPicker(listOf("ALL · toutes les listes", "L1 · EQUI", "L2 · AIR", "L5 · PMR"), 1)
        }
        captureDialog("scan_mode_frequence_$tag", "Scan depuis le mode fréquence · $label") { act -> act.showScanModeChoice() }
        captureDialog("demarrage_$tag", "Lecture de l'état à la connexion · $label", withDialog = false) { act ->
            val f = MainActivity::class.java.getDeclaredField("lcd").apply { isAccessible = true }
            (f.get(act) as LcdView).busyText = "Lecture de l'état de la radio…"
        }
        captureDialog("choix_equipe_$tag", "Équipe déjà réglée · $label") { act ->
            ChoiceSheet.show(act, "Cette radio a déjà les réglages de l'équipe",
                "« Scorpio », vérifié à l'instant dans la radio : la ligne (fréquence, sous-canaux, puissance, largeur), puis " +
                    RadioSettings.summary(TeamProfile(freq = "446.00625").expectedSettings("A1").keys) + ".",
                listOf(ChoiceSheet.Option("↻", "Renvoyer quand même", "Réécrit aussi le canal 1 en mémoire (l'appli ne le relit pas)") {}),
                "Annuler")
        }
    }

    /** [withDialog] = faux : capture de l'écran seul (voile, colonne « glisser »), sans fenêtre par-dessus. */
    private fun captureDialog(name: String, label: String, withDialog: Boolean = true, show: (MainActivity) -> Unit) {
        RuntimeEnvironment.setQualifiers("w360dp-h780dp-port-xxhdpi")
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        val act = controller.get()
        show(act)
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(1500))
        val dm = act.resources.displayMetrics
        val w = dm.widthPixels; val h = dm.heightPixels
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val root = act.window.decorView
        root.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, w, h)
        root.draw(c)
        if (!withDialog) {
            File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
            shots += name to label
            controller.pause().stop().destroy()
            return
        }
        c.drawColor(android.graphics.Color.argb(110, 0, 0, 0))
        val dlg = org.robolectric.shadows.ShadowDialog.getLatestDialog()
        val dv = dlg.window!!.decorView
        dv.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.AT_MOST))
        dv.layout(0, 0, w, dv.measuredHeight)
        c.save(); c.translate(0f, (h - dv.measuredHeight) / 2f); dv.draw(c); c.restore()
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        shots += name to label
        dlg.dismiss()
        controller.pause().stop().destroy()
    }

    /** Préférences en entier (la page défilante est dessinée sur toute sa hauteur). */
    private fun capturePrefs(name: String, label: String) {
        RuntimeEnvironment.setQualifiers("w360dp-h780dp-port-xxhdpi")
        val controller = Robolectric.buildActivity(PreferencesActivity::class.java).setup()
        shadowOf(Looper.getMainLooper()).idle()
        val content = controller.get().findViewById<android.view.ViewGroup>(android.R.id.content)
        val scroll = content.getChildAt(0) as android.view.ViewGroup
        val page = scroll.getChildAt(0)
        val w = controller.get().resources.displayMetrics.widthPixels
        page.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
        page.layout(0, 0, w, page.measuredHeight)
        val bmp = Bitmap.createBitmap(w, page.measuredHeight, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        scroll.background?.let { it.setBounds(0, 0, w, page.measuredHeight); it.draw(c) }
        page.draw(c)
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        shots += name to label
        controller.pause().stop().destroy()
    }

    /** V2 (0.90) : radio d'exemple, K10 Pro, A et B en mode canal. */
    private fun exampleRadio() {
        fun line(n: Int, hz: Long, power: Int, list: Int, tone: RadioStatus.Tone) = RadioStatus.Line(RadioStatus.LineKind.MEMORY, n, hz, power,
            RadioStatus.Modulation.FM, RadioStatus.Width.NARROW, false, false, false, false, list, tone, tone)
        Board.model = RadioModel.K10PRO; Board.revision = 37
        Board.setName(1, "Scorpio"); Board.setName(12, "PMR 4")
        Board.snapshot = RadioStatus.Snapshot(3, 0, false, true, false, false, false, false, RadioStatus.Function.RECEIVE,
            line(1, 446_006_250, 4, 1, RadioStatus.Tone(1, 1000)), line(12, 446_043_750, 6, 25, RadioStatus.Tone(0, 0)),
            RadioStatus.RxSource.A, false, -99, 0, 78)
        val values = HashMap<Int, Int>()
        for (x in RadioMenu.settings(RadioModel.K10PRO)) when (val kind = x.kind(RadioModel.K10PRO)) {
            is RadioMenu.Kind.Choice -> values[x.pos] = kind.options[kind.options.size / 3].first
            is RadioMenu.Kind.Range -> values[x.pos] = (kind.min + kind.max) / 2
            is RadioMenu.Kind.ChannelNumber -> values[x.pos] = 0
            RadioMenu.Kind.Switch -> values[x.pos] = x.pos % 2
        }
        RadioMenuActivity.demo = values
    }

    private fun <T : android.app.Activity> captureV2(name: String, label: String, size: String, cls: Class<T>, intent: android.content.Intent? = null) {
        RuntimeEnvironment.setQualifiers("$size-xhdpi")
        exampleRadio()
        val controller = Robolectric.buildActivity(cls, intent).setup()
        shadowOf(Looper.getMainLooper()).idle()
        val dm = controller.get().resources.displayMetrics; val w = dm.widthPixels; val h = dm.heightPixels
        val root = controller.get().window.decorView
        root.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, w, h)
        shadowOf(Looper.getMainLooper()).idle()
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(bmp))
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
        shots += name to label
        controller.pause().stop().destroy()
        Board.reset(); RadioMenuActivity.demo = null
    }

    private fun exampleSpectrum() = Spectrum.Frame(1, 40, false, false, 0, 1, 445_650_000L, 12_500, 64, 446_050_000L, -108, 445_650_000L,
        List(64) { i -> -124 + (i * 7919 % 5) + (if (i in 31..33) 34 - 9 * kotlin.math.abs(i - 32) else if (i in 50..51) 16 else 0) })

    /** Journal (0.92) : les deux onglets, avec une radio d'exemple qui répond à la commande 0x11. */
    private fun captureLog(name: String, radio: Boolean, theme: ThemeId, night: Boolean) {
        RuntimeEnvironment.setQualifiers("w360dp-h780dp-port-xhdpi"); prefs(theme, night, 2)
        CallLog.resetForTest(); val t = System.currentTimeMillis() - 600_000
        CallLog.rxStart(t); CallLog.caller("Bravo", "A2", t + 100); CallLog.detail(CallLog.Kind.RX, 446_006_250, 1, "Scorpio", -82); CallLog.rxEnd(t + 6_000)
        CallLog.txStart(t + 20_000); CallLog.detail(CallLog.Kind.TX, 446_006_250, 1, "Scorpio", null); CallLog.txEnd(t + 24_000)
        CallLog.rxStart(t + 60_000); CallLog.detail(CallLog.Kind.RX, 446_050_000, null, null, -97); CallLog.rxEnd(t + 72_000)
        val lines = listOf(Triple(0, 29, "Scorpio"), Triple(1, 1, "Scorpio"), Triple(8, 255, ""), Triple(0, 6, "PMR 4"), Triple(4, 3, ""))
        MemoryBridge.ask = { cmd, answer ->
            val from = (cmd[5].toInt() and 0xFF) or ((cmd[6].toInt() and 0xFF) shl 8); val n = if (from == 0xFFFF) 0 else from + 1
            if (n >= lines.size) answer(byteArrayOf(0x11, 0, 1, -1, -1)) else {
                val (flags, meter, label) = lines[n]; val b = ByteArray(33); b[0] = 0x11; b[2] = 1; b[3] = n.toByte()
                val hz = if (label == "PMR 4") 44_604_375 else 44_600_625; for (i in 0..3) b[5 + i] = (hz shr (8 * i)).toByte()
                b[9] = (4 + n * 3).toByte(); val ch = when (label) { "Scorpio" -> 0; "PMR 4" -> 11; else -> 0xFFFF }; b[11] = ch.toByte(); b[12] = (ch shr 8).toByte()
                b[13] = flags.toByte(); b[14] = meter.toByte(); b[15] = 195.toByte(); label.toByteArray().copyInto(b, 19); answer(b)
            }
            null
        }
        val c = Robolectric.buildActivity(android.app.Activity::class.java).setup()
        CallLogDialog.show(c.get(), {}, {}, radio); shadowOf(Looper.getMainLooper()).idle()
        val v = org.robolectric.shadows.ShadowDialog.getLatestDialog().window!!.decorView
        v.measure(View.MeasureSpec.makeMeasureSpec(660, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(1560, View.MeasureSpec.AT_MOST)); v.layout(0, 0, v.measuredWidth, v.measuredHeight)
        val bmp = Bitmap.createBitmap(v.measuredWidth, v.measuredHeight, Bitmap.Config.ARGB_8888); v.draw(Canvas(bmp))
        File(out, "$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }; shots += name to "V2 · journal"
        org.robolectric.shadows.ShadowDialog.getLatestDialog().dismiss(); c.pause().stop().destroy(); MemoryBridge.ask = null; CallLog.resetForTest()
    }

    private fun screensV2() {
        val ctx = RuntimeEnvironment.getApplication()
        val sizes = listOf("petit" to "w320dp-h569dp-port", "moyen" to "w360dp-h780dp-port", "grand" to "w412dp-h915dp-port", "couche_paysage" to "w800dp-h360dp-land", "tablette" to "w800dp-h1280dp-port")
        for ((n, q) in sizes) {
            prefs(ThemeId.CIEL, false, 2)
            captureV2("v2_accueil_$n", "V2 · accueil · $n", q, MainActivity::class.java)
            captureV2("v2_menu_$n", "V2 · menu · $n", q, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx))
            captureV2("v2_ligne_$n", "V2 · sous-menu ouvert · $n", q, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx, RadioMenu.sectionOf(RadioMenu.settings(null).first { it.radio == "Power" }).id, RadioMenu.settings(null).first { it.radio == "Power" }.pos))
        }
        captureLog("v2_journal_telephone", false, ThemeId.CIEL, false); captureLog("v2_journal_radio", true, ThemeId.CIEL, false)
        captureLog("v2_journal_radio_otan", true, ThemeId.OTAN, false); captureLog("v2_journal_radio_nuit", true, ThemeId.CIEL, true)
        SpectrumActivity.demo = exampleSpectrum()
        for ((n, q) in sizes) { prefs(ThemeId.CIEL, false, 2); captureV2("v2_spectre_$n", "V2 · spectre · $n", q, SpectrumActivity::class.java) }
        for (t in listOf(ThemeId.CIEL to true, ThemeId.OTAN to false)) { prefs(t.first, t.second, 2); val n = if (t.second) "nuit" else "otan"
            captureV2("v2_spectre_$n", "V2 · spectre · $n", sizes[1].second, SpectrumActivity::class.java) }
        SpectrumActivity.demo = null
        for (t in listOf(ThemeId.CIEL to true, ThemeId.OTAN to false)) {
            prefs(t.first, t.second, 2); val n = if (t.second) "nuit" else "otan"
            captureV2("v2_accueil_$n", "V2 · accueil · $n", sizes[1].second, MainActivity::class.java)
            captureV2("v2_menu_$n", "V2 · menu · $n", sizes[1].second, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx))
        }
        prefs(ThemeId.CIEL, false, 2)
        for (sec in RadioMenu.SECTIONS) captureV2("v2_section_${sec.id}", "V2 · ${sec.name}", sizes[1].second, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx, sec.id))
        Prefs(ctx).menuTiles = true
        captureV2("v2_menu_tuiles", "V2 · menu en tuiles", sizes[1].second, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx))
        Prefs(ctx).menuByNumber = true
        RadioMenu.settings(null).first { it.radio == "SetFnt" }.let { f -> captureV2("v2_polices", "V2 · polices de la radio", sizes[1].second, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx, RadioMenu.sectionOf(f).id, f.pos)) }
        captureV2("v2_menu_numeros", "V2 · par numéro", sizes[1].second, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx))
        captureV2("v2_configurations", "V2 · configurations", sizes[1].second, RadioMenuActivity::class.java, RadioMenuActivity.intent(ctx, "configs"))
    }

    @Test
    fun allScreens() {
        screensV2()
        // 0.80 : écran d'ouverture (portrait et paysage) et touches du spectre
        prefs(ThemeId.CIEL, false, 0)
        // Toutes les photos, dans les deux orientations (forêt et séracs ne sont jamais tirées en paysage)
        val photos = listOf("glacier", "montee-soleil", "montee-seracs", "ski", "foret", "tireur")
        photos.forEachIndexed { i, p ->
            capture("ouverture_${p}_portrait", "Écran d'ouverture · $p · portrait", false, splash = i)
            if (p != "foret" && p != "montee-seracs") capture("ouverture_${p}_paysage", "Écran d'ouverture · $p · paysage", true, splash = i)
        }
        capture("spectre_touches_portrait", "Touches du spectre · portrait", false, spectrumKeys = true)
        val themes = ThemeId.values().filter { it != ThemeId.NUIT }
        for (t in themes) for (ui in 0..1) for (land in listOf(false, true)) {
            prefs(t, false, ui)
            capture("${t.name.lowercase()}_${if (ui == 0) "complete" else "operation"}_${if (land) "paysage" else "portrait"}",
                "${t.label} · ${if (ui == 0) "complète" else "en opération"} · ${if (land) "paysage" else "portrait"}", land)
        }
        for (land in listOf(false, true)) {
            prefs(ThemeId.CIEL, true, 0)
            capture("nuit_complete_${if (land) "paysage" else "portrait"}", "Nuit · complète · ${if (land) "paysage" else "portrait"}", land)
        }
        // Témoins des raccourcis : les 7 fonctions qui restent actives, allumées (0.65)
        for ((t, night, ui) in listOf(Triple(ThemeId.CIEL, false, 0), Triple(ThemeId.OTAN, false, 0),
                Triple(ThemeId.CIEL, true, 0), Triple(ThemeId.CIEL, false, 1), Triple(ThemeId.CIEL, true, 1))) {
            prefs(t, night, ui)
            val pr = Prefs(RuntimeEnvironment.getApplication())
            pr.screenDarkOffered = true
            Shortcut.save(pr, listOf(
                Shortcut(1, "Écran éteint", "action", "screendark"), Shortcut(2, "Furtif", "action", "stealth"),
                Shortcut(3, "Verrou", "action", "lock"), Shortcut(4, "Scan", "action", "scan"),
                Shortcut(5, "Spectre", "action", "spectrum"), Shortcut(6, "Inv. relais", "action", "reverse"),
                Shortcut(7, "Radio FM", "action", "fm"), Shortcut(8, "A ⇄ B", "action", "ab"),
                Shortcut(9, "Scorpio", "team", team = TeamProfile())))
            MainActivity.captureActive = ShortcutStates.TOGGLES.toSet() + "team"
            val tag = (if (night) "nuit" else t.name.lowercase()) + (if (ui == 0) "_complete" else "_operation")
            capture("temoins_$tag", "Témoins allumés · ${if (night) "Nuit (furtif)" else t.label} · ${if (ui == 0) "complète" else "en opération"}", false)
            MainActivity.captureActive = null
        }
        for ((t, night) in listOf(ThemeId.CIEL to false, ThemeId.FRANCE to false, ThemeId.CIEL to true)) {
            prefs(t, night, 0)
            captureCallLog("appels_${if (night) "nuit" else t.name.lowercase()}", "Journal des appels · ${if (night) "Nuit" else t.label}")
        }
        for (t in listOf(ThemeId.CIEL, ThemeId.FRANCE)) {
            prefs(t, false, 0)
            captureChannels("canaux_${t.name.lowercase()}", "Canaux · ${t.label}")
            captureChannels("canaux_${t.name.lowercase()}_paysage", "Canaux · ${t.label} · paysage", landscape = true)
        }
        for ((t, night) in listOf(ThemeId.CIEL to false, ThemeId.FRANCE to false, ThemeId.CIEL to true)) {
            prefs(t, night, 0)
            captureSuccess("reussite_${if (night) "nuit" else t.name.lowercase()}", "Réussite · ${if (night) "Nuit" else t.label}")
        }
        for ((t, night) in listOf(ThemeId.CIEL to false, ThemeId.OTAN to false, ThemeId.CIEL to true)) {
            prefs(t, night, 0)
            captureSheets(if (night) "nuit" else t.name.lowercase(), if (night) "Nuit" else t.label)
        }
        for (t in listOf(ThemeId.CIEL, ThemeId.FRANCE)) {
            prefs(t, false, 0)
            capturePrefs("preferences_${t.name.lowercase()}", "Préférences · ${t.label}")
        }
        File(out, "index.html").writeText(buildString {
            append("<!doctype html><meta charset=utf-8><title>K1 Remote — captures</title>")
            append("<style>body{font:14px sans-serif;background:#eee}figure{display:inline-block;margin:8px;vertical-align:top}img{width:270px;border:1px solid #999}figure.l img{width:585px}</style>")
            for ((n, l) in shots) append("<figure class='${if (n.endsWith("paysage")) "l" else "p"}'><img src='$n.png'><figcaption>$l</figcaption></figure>")
        })
    }
}
