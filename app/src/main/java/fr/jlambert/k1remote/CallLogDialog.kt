package fr.jlambert.k1remote

import android.app.Activity
import android.app.Dialog
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.view.Gravity
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Journal des appels (0.60) : par jour, une ligne par appel (heure, appelant, durée).
 * Le journal technique complet reste accessible par un bouton, et reste partageable.
 * 0.92 : où chaque appel a eu lieu, et le journal tenu par la radio elle-même ([RadioLog]).
 */
object CallLogDialog {

    fun show(act: Activity, onTechnical: () -> Unit, onShare: (calls: Boolean) -> Unit, radioTab: Boolean = false) {
        if (act.isFinishing) return
        val p = Prefs(act).palette()
        val d = act.resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        fun tv(s: CharSequence, sp: Float, color: Int, bold: Boolean = false) = TextView(act).apply {
            text = s; textSize = sp; setTextColor(color); if (bold) typeface = Typeface.DEFAULT_BOLD
        }
        fun button(label: String, primary: Boolean, onClick: () -> Unit) = tv(label, 15f, if (primary) p.primaryText else p.text, true).apply {
            gravity = Gravity.CENTER
            maxLines = 1
            setPadding(dp(4), 0, dp(4), 0)
            background = Ui.ripple(act, if (primary) p.primaryBg else p.surface, 999f, if (primary) p.primaryBorder else p.border, night = p.night)
            setOnClickListener { onClick() }
        }

        val dialog = Dialog(act)
        val card = LinearLayout(act).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(18), dp(18), dp(14))
            background = Ui.shape(act, p.sheet, 22f, p.border)
        }
        card.addView(tv("Journal des appels", 20f, p.text, true))
        var inRadio = false
        val tabs = LinearLayout(act).apply {
            setPadding(dp(4), dp(4), dp(4), dp(4)); background = Ui.shape(act, p.chipBg, 14f, p.chipBorder)
        }
        card.addView(tabs, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10) })
        val sub = tv("", 13f, p.muted)
        card.addView(sub, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })

        val list = LinearLayout(act).apply { orientation = LinearLayout.VERTICAL }
        // Hauteur ajustée au contenu, plafonnée à 55 % de l'écran (plus de grand vide sous la liste)
        val maxH = (act.resources.displayMetrics.heightPixels * 0.55).toInt()
        val scroll = object : ScrollView(act) {
            override fun onMeasure(w: Int, h: Int) = super.onMeasure(w, android.view.View.MeasureSpec.makeMeasureSpec(maxH, android.view.View.MeasureSpec.AT_MOST))
        }.apply { addView(list) }
        card.addView(scroll, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(10) })

        fun fill() {
            list.removeAllViews()
            val all = CallLog.all().reversed()
            val calls = all.count { it.kind == CallLog.Kind.RX }
            val tx = all.size - calls
            sub.text = if (all.isEmpty()) "Les appels reçus et vos émissions s'afficheront ici."
                else "$calls réception${if (calls > 1) "s" else ""} · $tx émission${if (tx > 1) "s" else ""} · le plus récent en haut"
            if (all.isEmpty()) {
                list.addView(tv("Aucun appel pour l'instant.", 15f, p.muted).apply { setPadding(0, dp(20), 0, dp(20)); gravity = Gravity.CENTER },
                    LinearLayout.LayoutParams(-1, -2))
                return
            }
            var day = ""
            for (e in all) {
                val title = CallLog.dayTitle(e.start)
                if (title != day) {
                    day = title
                    list.addView(tv(title.uppercase(), 12f, p.muted, true).apply { letterSpacing = 0.06f },
                        LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(if (list.childCount == 0) 2 else 14); bottomMargin = dp(4) })
                }
                val rx = e.kind == CallLog.Kind.RX
                val row = LinearLayout(act).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dp(12), dp(9), dp(12), dp(9))
                    // De nuit, pas d'aplat rouge vif : un liseré suffit à distinguer les réceptions
                    background = if (rx && !p.night) Ui.shape(act, p.rxOnBg, 12f, p.rxOnBorder)
                        else Ui.shape(act, p.surface, 12f, if (rx) p.dot else p.border, if (rx) 1.5f else 1f)
                }
                val fg = if (rx && !p.night) p.rxOnText else p.text
                val fgMuted = if (rx && !p.night) p.rxOnText else p.muted
                row.addView(tv(CallLog.time(e.start).substring(0, 5), 15f, fgMuted, true).apply {
                    fontFeatureSettings = "tnum"
                }, LinearLayout.LayoutParams(dp(54), -2))
                row.addView(LinearLayout(act).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(tv(CallLog.label(e), 15f, fg, rx && e.name != null))
                    CallLog.place(e).takeIf { it.isNotEmpty() }?.let { addView(tv(it, 13f, fgMuted)) }
                }, LinearLayout.LayoutParams(0, -2, 1f))
                val dur = CallLog.duration(e.durMs)
                if (dur.isNotEmpty()) row.addView(tv(dur, 13f, fgMuted).apply { setPadding(dp(8), 0, 0, 0) })
                list.addView(row, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(5) })
            }
        }

        // ---- journal de la radio : lu à la demande, une ligne par commande
        val rows = ArrayList<RadioLog.Row>()
        var radioOn: Boolean? = null; var finished = false; var reading = false; var problem: String? = null; var reads = 0
        lateinit var fillRadio: () -> Unit
        fun ask(cmd: ByteArray, answer: (ByteArray?) -> Unit): String? {
            val f = MemoryBridge.ask ?: return "ouvrez d'abord l'écran principal, radio connectée"
            return f(cmd) { r -> if (dialog.isShowing && !act.isFinishing) answer(r) }
        }
        fun read(left: Int, n: Int) {
            if (n != reads) return
            val why = ask(RadioLog.request(rows.lastOrNull()?.slot ?: RadioLog.HEAD)) { r ->
                if (n != reads) return@ask
                val d = RadioLog.decode(r)
                if (d == null) {
                    reading = false
                    problem = when (r?.getOrNull(1)?.toInt()) {
                        null -> "La radio ne répond pas."
                        9 -> "Il faut le firmware ${RadioMenu.fw(RadioLog.MIN_REVISION)} ou plus dans la radio."
                        4 -> "Une appli est ouverte sur la radio : fermez-la d'abord."
                        else -> "Lecture refusée par la radio."
                    }
                } else {
                    radioOn = d.on
                    if (d.row == null || rows.any { it.slot == d.row.slot }) { finished = true; reading = false } else rows += d.row
                    if (left <= 1) reading = false
                }
                // L'affichage suit toutes les 5 lignes : la lecture reste fluide
                if (!reading || rows.size % 5 == 0) fillRadio()
                if (reading) read(left - 1, n)
            }
            if (why != null) { problem = why.replaceFirstChar { it.uppercase() }; reading = false; fillRadio() }
        }
        fun start(again: Boolean) {
            if (again) { rows.clear(); finished = false; radioOn = null }
            problem = null; reading = true; reads++; fillRadio(); read(RadioLog.PAGE, reads)
        }
        fillRadio = fillRadio@{
            if (!inRadio) return@fillRadio
            list.removeAllViews()
            sub.text = problem ?: when {
                reading && rows.isEmpty() -> "Lecture dans la radio…"
                radioOn == false -> "Le journal est arrêté sur la radio : rien de nouveau n'est noté."
                rows.isEmpty() -> "Rien dans le journal de la radio."
                else -> "Le plus récent en haut. Avec ou sans téléphone ; la radio ne connaît pas l'heure."
            }
            for (r in rows) {
                if (r.powerOn) {
                    list.addView(tv(RadioLog.title(r), 12f, p.muted, true), LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(12); bottomMargin = dp(4) })
                    continue
                }
                val strong = !r.tx && !p.night
                list.addView(LinearLayout(act).apply {
                    gravity = Gravity.CENTER_VERTICAL; setPadding(dp(12), dp(9), dp(12), dp(9))
                    background = if (strong) Ui.shape(act, p.rxOnBg, 12f, p.rxOnBorder) else Ui.shape(act, p.surface, 12f, if (r.tx) p.border else p.dot, if (r.tx) 1f else 1.5f)
                    addView(LinearLayout(act).apply {
                        orientation = LinearLayout.VERTICAL
                        addView(tv(RadioLog.title(r), 15f, if (strong) p.rxOnText else p.text))
                        addView(tv(RadioLog.detail(r), 13f, if (strong) p.rxOnText else p.muted))
                    }, LinearLayout.LayoutParams(0, -2, 1f))
                    addView(tv(CallLog.duration(r.seconds * 1000L), 13f, if (strong) p.rxOnText else p.muted).apply { setPadding(dp(8), 0, 0, 0) })
                }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(5) })
            }
            if (reading) return@fillRadio
            if (radioOn == false && problem == null) list.addView(button("Mettre le journal en marche", true) {
                val why = ask(K5ViewerProtocol.setMenu(RadioLog.MENU, 1)) { r ->
                    val no = RadioMenu.refusal(r?.getOrNull(1)?.toInt()?.and(0xFF))
                    if (no == null) start(true) else { problem = "Journal non mis en marche : $no"; fillRadio() }
                }
                if (why != null) { problem = why.replaceFirstChar { it.uppercase() }; fillRadio() }
            }, LinearLayout.LayoutParams(-1, dp(46)).apply { topMargin = dp(12) })
            if (problem != null || finished || rows.isEmpty()) list.addView(button("Relire", false) { start(true) }, LinearLayout.LayoutParams(-1, dp(46)).apply { topMargin = dp(12) })
            else list.addView(button("Lire la suite", false) { start(false) }, LinearLayout.LayoutParams(-1, dp(46)).apply { topMargin = dp(12) })
        }

        lateinit var bottom: LinearLayout
        fun pick(radio: Boolean) {
            inRadio = radio
            tabs.removeAllViews()
            listOf("Sur le téléphone" to false, "Dans la radio" to true).forEach { (label, r) ->
                val on = r == inRadio
                tabs.addView(tv(label, 15f, if (on) p.primaryText else p.chipText, true).apply {
                    gravity = Gravity.CENTER; isSelected = on; if (on) background = Ui.shape(act, p.primaryBg, 10f, p.primaryBorder)
                    setOnClickListener { if (inRadio != r) pick(r) }
                }, LinearLayout.LayoutParams(0, dp(44), 1f))
            }
            bottom.visibility = if (radio) android.view.View.GONE else android.view.View.VISIBLE     // partager, effacer : journal du téléphone
            scroll.scrollTo(0, 0)
            if (!radio) fill() else if (rows.isEmpty() && !reading) start(true) else fillRadio()
        }
        CallLog.listener = { act.runOnUiThread { if (dialog.isShowing && !inRadio) fill() } }

        val row1 = LinearLayout(act).apply { orientation = LinearLayout.HORIZONTAL }
        row1.addView(button("Partager", false) {
            ChoiceSheet.show(act, "Partager", null, listOf(
                ChoiceSheet.Option("☰", "Le journal des appels", "Qui a parlé, quand, sur quel canal", primary = true) { onShare(true) },
                ChoiceSheet.Option("⚙", "Le rapport complet", "Diagnostic technique, pour une analyse") { onShare(false) }), "Annuler")
        }, LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginEnd = dp(6) })
        row1.addView(button("Effacer", false) {
            val n = CallLog.size()
            if (n == 0) return@button
            Sheet.confirm(act, "Effacer le journal des appels ?",
                "$n élément${if (n > 1) "s" else ""} ser${if (n > 1) "ont" else "a"} supprimé${if (n > 1) "s" else ""}. Le journal technique n'est pas touché.",
                "Effacer") { CallLog.clear(); fill() }
        }, LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginEnd = dp(6) })
        row1.addView(button("Technique", false) { dialog.dismiss(); onTechnical() }, LinearLayout.LayoutParams(0, dp(44), 1f))
        card.addView(row1, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(12) })
        bottom = row1
        pick(false)
        card.addView(button("Fermer", true) { dialog.dismiss() }, LinearLayout.LayoutParams(-1, dp(46)).apply { topMargin = dp(8) })

        dialog.setContentView(card)
        dialog.window?.apply {
            setBackgroundDrawable(ColorDrawable(android.graphics.Color.TRANSPARENT))
            setLayout((act.resources.displayMetrics.widthPixels * 0.92).toInt(), ViewGroup.LayoutParams.WRAP_CONTENT)
        }
        dialog.setOnDismissListener { CallLog.listener = null; reads++ }
        dialog.show()
        if (radioTab) pick(true)          // la lecture ne répond qu'à une fenêtre affichée
    }
}
