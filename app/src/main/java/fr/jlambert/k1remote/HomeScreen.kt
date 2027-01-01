package fr.jlambert.k1remote

import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Nouvel accueil (0.90) : A et B affichées de la même façon, avec tous leurs réglages, puis les actions et le menu.
 * L'écran principal fournit l'en-tête, le PTT et les actions ; ici, seulement la mise en page, qui suit la taille
 * du téléphone. [update] change les textes sans rien reconstruire : un appui en cours n'est jamais perdu.
 */
class HomeScreen(private val k: Kit, private val header: View, private val ptt: View?, private val act: Actions) {
    interface Actions {
        fun pickLine(line: Int)
        /** Ouvre un réglage de la ligne ; [radio] est son nom sur la radio. */
        fun openSetting(line: Int, radio: String)
        fun run(id: String)
    }

    private val p = k.p
    private val lines = ArrayList<LineCard>()
    private val lying = k.hDp < 500
    /** Hauteur comptée : tout doit tenir au-dessus du PTT. */
    private val tight = k.hDp in 740..869
    private val small = k.hDp in 500..739
    private val signal = if (p.night || p.camo != null) p.rxOnBg else p.rxOnBorder

    private fun cell(label: String, tap: () -> Unit): Pair<LinearLayout, TextView> {
        val name = k.one(k.text(label, 12f, p.chipText)).apply { tag = "label" }
        val v = k.one(k.text("—", if (k.wide) 17f else 15f, p.chipText, true))
        return LinearLayout(k.ctx).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL; setPadding(k.dp(8), k.dp(3), k.dp(6), k.dp(3))
            background = Ui.ripple(k.ctx, p.chipBg, 10f, p.chipBorder, night = p.night)
            addView(name); addView(v); setOnClickListener { tap() }
        } to v
    }

    private inner class LineCard(val i: Int) {
        val letter = if (i == 0) "A" else "B"
        private val tagBox = LinearLayout(k.ctx)
        private val name = k.one(k.text("", 18f, bold = true))
        private val where = k.text("", 13f, p.muted).apply { gravity = Gravity.END }
        private val freq = k.one(k.text("—", if (k.wide && k.hDp >= 600) 46f else if (k.wDp < 350 || k.hDp < 500) 32f else if (tight) 35f else 37f, bold = true))
        private val state = k.text("", 14f, bold = true).apply { gravity = Gravity.END }
        private val bars = List(9) { View(k.ctx) }
        private val barRow = LinearLayout(k.ctx)
        private var shownLevel = -2; private var shownOn: Boolean? = null
        private val cells: List<Pair<LinearLayout, TextView>> = listOf("Puissance" to "Power", "CTCSS reçu" to "RxCTCS", "CTCSS émis" to "TxCTCS",
            "Bande" to "W/N", "Modulation" to "Mode", "Balayage" to "ChList").map { (label, radio) -> cell(label) { act.openSetting(i, setting(radio)) } }
        private var rxDcs = false; private var txDcs = false
        private fun setting(radio: String) = if (radio == "RxCTCS" && rxDcs) "RxDCS" else if (radio == "TxCTCS" && txDcs) "TxDCS" else radio

        val view = LinearLayout(k.ctx).apply {
            orientation = LinearLayout.VERTICAL; setPadding(k.dp(12), k.dp(4), k.dp(12), k.dp(if (lying || tight) 9 else 12))
            addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(if (lying || tight) 38 else 44)
                addView(tagBox, LinearLayout.LayoutParams(k.dp(28), k.dp(28)))
                addView(name, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(10) })
                addView(where, LinearLayout.LayoutParams(-2, -2).apply { marginStart = k.dp(8) })
            })
            addView(LinearLayout(context).apply {
                isBaselineAligned = true
                addView(freq); addView(k.text(" MHz", 15f, p.muted)); addView(state, LinearLayout.LayoutParams(0, -2, 1f))
            })
            bars.forEachIndexed { n, b -> barRow.addView(b, LinearLayout.LayoutParams(0, k.dp(7), 1f).apply { if (n > 0) marginStart = k.dp(4) }) }
            if (k.hDp >= 740 || k.wide) addView(barRow, k.lp(top = 6))
            // Petit téléphone : une seule rangée de réglages, la suite est dans le menu
            (if (small || lying) listOf(0) else listOf(0, 3)).forEach { from ->
                addView(LinearLayout(context).apply {
                    isBaselineAligned = false
                    for (c in 0..2) addView(cells[from + c].first, LinearLayout.LayoutParams(0, k.dp(if (k.wide && !lying) 54 else if (tight) 42 else 46), 1f).apply { if (c > 0) marginStart = k.dp(6) })
                }, k.lp(top = 6))
            }
            setOnClickListener { act.pickLine(i) }
        }

        private fun set(t: TextView, s: String) { if (t.text.toString() != s) t.text = s }

        fun update(s: RadioStatus.Snapshot?, model: RadioModel?) {
            val line = if (i == 0) s?.a else s?.b
            val b = Board.line(line, model); val on = s?.selected == i; val (doing, level) = Board.activity(s, i)
            rxDcs = (line?.rxTone?.type ?: 0) >= 2; txDcs = (line?.txTone?.type ?: 0) >= 2
            set(name, b.title); set(where, b.where.takeIf { it != b.title } ?: ""); set(freq, b.freq); set(state, doing)
            listOf(b.power, b.rxTone, b.txTone, b.width, b.mode, b.list).forEachIndexed { n, v -> set(cells[n].second, v) }
            listOf(1 to rxDcs, 2 to txDcs).forEach { (n, dcs) -> set(cells[n].first.findViewWithTag("label"), (if (dcs) "DCS " else "CTCSS ") + if (n == 1) "reçu" else "émis") }
            if (shownOn != on) {
                shownOn = on; view.background = k.lineFrame(on, 20f); tagBox.removeAllViews(); tagBox.addView(k.tag(letter, on, 16f), LinearLayout.LayoutParams(-1, -1))
            }
            val lv = level ?: 0
            if (lv != shownLevel) { shownLevel = lv; bars.forEachIndexed { n, v -> v.background = Ui.shape(k.ctx, if (n < lv) signal else p.border, 4f) } }
            view.contentDescription = "Ligne $letter, ${b.title}, ${b.freq} mégahertz, $doing" + (if (on) ", ligne active" else ". Toucher pour la choisir")
        }
    }

    fun update(s: RadioStatus.Snapshot?, model: RadioModel?) = lines.forEach { it.update(s, model) }

    private fun shortcut(icon: String, label: String, id: String) = LinearLayout(k.ctx).apply {
        orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
        background = Ui.ripple(k.ctx, p.surface, 14f, p.border, night = p.night)
        addView(k.iconView(icon, p.text), LinearLayout.LayoutParams(k.dp(24), k.dp(24)))
        addView(k.one(k.text(label, 13f).apply { gravity = Gravity.CENTER }), k.lp(top = 4)); setOnClickListener { act.run(id) }
    }

    private fun row(views: List<View>, h: Int) = LinearLayout(k.ctx).apply {
        isBaselineAligned = false
        views.forEachIndexed { n, v -> addView(v, LinearLayout.LayoutParams(0, k.dp(h), 1f).apply { if (n > 0) marginStart = k.dp(10) }) }
    }

    fun build(): View {
        val big = k.wide && !lying; val gap = if (tight || small) 8 else 10
        val cards = LinearLayout(k.ctx).apply {
            isBaselineAligned = false; orientation = if (k.wide) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL
            for (i in 0..1) { val c = LineCard(i); lines += c
                addView(c.view, if (k.wide) LinearLayout.LayoutParams(0, -2, 1f).apply { if (i > 0) marginStart = k.dp(10) } else k.lp(top = if (i > 0) gap else 0)) }
        }
        val acts = row(listOf("Appel" to "call", "Scan" to "scan", "Furtif" to "stealth", "Plus…" to "page").map { (l, id) -> k.button(l) { act.run(id) } }, if (big) 60 else if (small) 44 else 48)
        val menu = LinearLayout(k.ctx).apply {
            gravity = Gravity.CENTER_VERTICAL; setPadding(k.dp(20), 0, k.dp(18), 0); background = Ui.ripple(k.ctx, p.primaryBg, 18f, p.primaryBorder, night = p.night)
            addView(k.iconView("sliders", p.primaryText), LinearLayout.LayoutParams(k.dp(28), k.dp(28)))
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL; addView(k.one(k.text("Menu de la radio", 19f, p.primaryText, true)))
                if (!small && !lying && !tight) addView(k.one(k.text("Par thème ou par numéro", 14f, p.primaryText)))
            }, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(16) })
            addView(k.iconView("next", p.primaryText), LinearLayout.LayoutParams(k.dp(20), k.dp(20)))
            contentDescription = "Menu de la radio"; setOnClickListener { act.run("menu") }
        }
        val shorts = row(listOf(shortcut("list", "Canaux", "channels"), shortcut("bars", "Spectre", "spectrum"), shortcut("team", "Équipe", "team"), shortcut("radio", "Écran radio", "screen")), if (big) 80 else if (tight) 58 else 62)
        val body = LinearLayout(k.ctx).apply { orientation = LinearLayout.VERTICAL; addView(cards) }
        val root = LinearLayout(k.ctx).apply { orientation = LinearLayout.VERTICAL }
        root.addView(header)
        if (lying) {
            fun pair(a: View, b: View) = LinearLayout(k.ctx).apply { isBaselineAligned = false
                addView(a, LinearLayout.LayoutParams(0, -2, 1f)); addView(b, LinearLayout.LayoutParams(0, k.dp(if (b === menu) 48 else 62), 1f).apply { marginStart = k.dp(10) }) }
            body.addView(pair(acts, menu), k.lp(top = 10))
            if (ptt == null) body.addView(shorts, k.lp(top = 10))
            root.addView(ScrollView(k.ctx).apply { isVerticalScrollBarEnabled = false; addView(body) }, LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = k.dp(8) })
            if (ptt != null) root.addView(pair(shorts, ptt), k.lp(top = 8))
        } else {
            body.addView(acts, k.lp(top = gap)); body.addView(menu, k.lp(h = k.dp(if (big) 78 else if (small) 46 else if (tight) 50 else 62), top = gap)); body.addView(shorts, k.lp(top = gap))
            root.addView(ScrollView(k.ctx).apply { isVerticalScrollBarEnabled = false; addView(body) }, LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = k.dp(gap) })
            if (ptt != null) root.addView(ptt, k.lp(h = k.dp(if (big) 104 else if (small) 54 else if (tight) 64 else 76), top = gap))
        }
        return root
    }
}
