package fr.jlambert.k1remote

import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** Courbe, maximum retenu et historique des balayages. Toucher le graphique choisit une fréquence. */
class SpectrumView(ctx: Context, private val p: Palette) : View(ctx) {
    private companion object { const val ROWS = 72 }
    private val d = resources.displayMetrics.density
    private val strong = if (p.night) p.rxOnBg else if (p.camo != null) 0xFF1D4E89.toInt() else 0xFF1F6FB8.toInt()
    private val noise = if (p.camo != null) p.chipMuted else p.muted
    private val limit = if (p.camo != null) 0xFF8A3B12.toInt() else p.accentBorder
    private val bar = Paint(); private val line = Paint(Paint.ANTI_ALIAS_FLAG)
    private val scale = Spectrum.Scale(); private val sweeps = Spectrum.Sweeps()
    private var hold = FloatArray(0)
    private var fall: Bitmap? = null; private var top = 0; private var filled = 0
    private val src = Rect(); private val dst = RectF()
    var frame: Spectrum.Frame? = null; private set
    /** Fréquence choisie au doigt ; null = suit le signal le plus fort. */
    var chosenHz: Long? = null
    var onChoose: (() -> Unit)? = null

    init { contentDescription = "Spectre. Toucher pour choisir une fréquence" }

    fun clear() { frame = null; hold = FloatArray(0); fall = null; filled = 0; chosenHz = null; invalidate() }

    fun show(f: Spectrum.Frame) {
        if (!f.sameAxis(frame)) {
            hold = FloatArray(f.levels.size) { -200f }; top = 0; filled = 0
            if (fall?.width != f.levels.size) fall = Bitmap.createBitmap(f.levels.size, ROWS, Bitmap.Config.ARGB_8888)
            if (chosenHz?.let { f.index(it) } == null) chosenHz = null
        }
        frame = f; scale.follow(f.levels)
        f.levels.forEachIndexed { i, v -> hold[i] = maxOf(hold[i] - 0.25f, (v ?: -200).toFloat()) }
        if (sweeps.ended(f)) addRow(f)
        invalidate()
    }

    private fun addRow(f: Spectrum.Frame) {
        val b = fall ?: return
        top = (top + ROWS - 1) % ROWS; filled = minOf(filled + 1, ROWS)
        b.setPixels(IntArray(f.levels.size) { i -> val a = f.levels[i]?.let { scale.of(it) } ?: 0f
            (strong and 0xFFFFFF) or ((if (a < 0.2f) 0 else (40 + 215 * (a - 0.2f) / 0.8f).toInt()) shl 24) }, 0, f.levels.size, 0, top, f.levels.size, 1)
    }

    val chosen: Int? get() = frame?.let { f -> chosenHz?.let { f.index(it) } ?: f.best }

    override fun onDraw(c: Canvas) {
        val f = frame ?: return
        val w = width.toFloat(); val h = height * 0.62f; val n = f.levels.size; val x = w / n
        val y = { dbm: Float -> h - ((dbm - scale.low) / (scale.high - scale.low)).coerceIn(0f, 1f) * (h - 4 * d) }
        for (i in 0 until n) {
            val v = f.levels[i] ?: continue
            bar.color = if (v >= f.thresholdDbm) strong else noise
            c.drawRect(i * x, y(v.toFloat()), (i + 1) * x - minOf(d, x * 0.2f), h, bar)
        }
        bar.color = p.chipText
        for (i in 0 until n) if (hold[i] > scale.low) y(hold[i]).let { c.drawRect(i * x, it - d, (i + 1) * x, it, bar) }
        // Seuil d'arrêt de la radio, puis position du balayage et fréquence choisie
        line.color = limit; line.strokeWidth = 1.5f * d; line.pathEffect = DashPathEffect(floatArrayOf(6 * d, 5 * d), 0f)
        y(f.thresholdDbm.toFloat()).let { c.drawLine(0f, it, w, it, line) }
        line.pathEffect = null
        if (!f.listening) { bar.color = limit; c.drawRect(f.position * x, h, (f.position + 1) * x + d, h + 3 * d, bar) }
        fall?.let { b ->
            val t = h + 6 * d; val row = (height - t) / ROWS
            val first = minOf(ROWS - top, filled)
            src.set(0, top, n, top + first); dst.set(0f, t, w, t + first * row); c.drawBitmap(b, src, dst, null)
            if (filled > first) { src.set(0, 0, n, filled - first); dst.set(0f, t + first * row, w, t + filled * row); c.drawBitmap(b, src, dst, null) }
        }
        chosen?.let { i -> line.color = p.chipText; line.strokeWidth = 2 * d; c.drawLine((i + 0.5f) * x, 0f, (i + 0.5f) * x, height.toFloat(), line) }
    }

    @android.annotation.SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(e: MotionEvent): Boolean {
        val f = frame ?: return false
        if (e.actionMasked == MotionEvent.ACTION_DOWN) parent?.requestDisallowInterceptTouchEvent(true)
        chosenHz = f.hz((e.x / width * f.levels.size).toInt().coerceIn(f.levels.indices)); onChoose?.invoke(); invalidate()
        return true
    }
}

/**
 * Spectre dessiné par le téléphone (0.91, firmware r39). C'est toujours l'appli Spectrum de la radio qui mesure : les
 * boutons envoient ses touches. En quittant l'écran, le spectre de la radio se ferme.
 */
class SpectrumActivity : Activity() {
    companion object { @Volatile var demo: Spectrum.Frame? = null }

    private lateinit var p: Palette
    private lateinit var k: Kit
    private lateinit var view: SpectrumView
    private val ui = Handler(Looper.getMainLooper())
    private var alive = false
    private var closing = false
    private var lastFrameAt = 0L
    private var openedAt = 0L
    private var message: String? = null

    private lateinit var freq: TextView; private lateinit var level: TextView; private lateinit var state: TextView
    private lateinit var fromText: TextView; private lateinit var toText: TextView; private lateinit var info: TextView
    private lateinit var resume: TextView
    private var strip: FrameLayout? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        build()
        demo?.let { f -> repeat(80) { n -> view.show(Spectrum.Frame(n, if (n % 2 == 0) 5 else 50, f.manual, f.listening, f.modulation, f.filter, f.freqHz, f.stepHz, f.steps, f.peakHz, f.thresholdDbm, f.startHz, f.levels.map { it!! + (n * 31 + it) % 4 })) }; refresh() }
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) { super.onConfigurationChanged(newConfig); build() }

    override fun onResume() {
        super.onResume(); alive = true; openedAt = System.currentTimeMillis()
        if (demo != null) return
        MemoryBridge.spectrum = { r -> Spectrum.decode(r)?.let { f -> lastFrameAt = System.currentTimeMillis(); message = null; view.show(f); noteCall(f); refresh() } }
        ui.post(renew); ui.post(watch)
    }

    override fun onPause() {
        super.onPause(); alive = false; ui.removeCallbacks(renew); ui.removeCallbacks(watch)
        if (demo != null) return
        CallLog.rxEnd()
        MemoryBridge.spectrum = null
        MemoryBridge.ask?.invoke(Spectrum.STOP) {}
        // La radio ne reste pas dans le spectre, inaccessible au fond du gilet
        if (!closing) { closing = true; MemoryBridge.key?.invoke("EXIT"); finish() }
    }

    /** Demande renouvelée toutes les 2 s. La radio met un instant à ouvrir son appli : refus attendus au début. */
    private val renew = object : Runnable {
        override fun run() {
            if (!alive) return
            val why = MemoryBridge.ask?.invoke(Spectrum.START) { r -> if (alive) {
                val waited = System.currentTimeMillis() - maxOf(openedAt, lastFrameAt)
                if (r?.getOrNull(1)?.toInt() != 0 && waited > 6000) {
                    message = if (r == null) "La radio ne répond pas." else "Le spectre est fermé sur la radio, ou son appli Spectrum n'est pas la version attendue. « Écran radio » le montre."
                    refresh()
                }
            } }
            if (why != null) { message = why.replaceFirstChar { it.uppercase() }; refresh() }
            ui.postDelayed(this, if (lastFrameAt == 0L) 600 else Spectrum.RENEW_MS)
        }
    }

    /** Pendant le spectre, l'écran de la radio n'arrive plus : ses écoutes sont notées ici (0.92). */
    private fun noteCall(f: Spectrum.Frame) {
        if (!f.listening || f.peakHz != heardHz) CallLog.rxEnd()
        heardHz = if (f.listening) f.peakHz else 0L
        if (!f.listening) return
        CallLog.rxStart()
        CallLog.detail(CallLog.Kind.RX, f.peakHz, null, null, f.index(f.peakHz)?.let { f.levels[it] })
    }
    private var heardHz = 0L

    /** Boutons actifs seulement si le spectre de la radio est sûrement ouvert (trames récentes), et la radio en r41. */
    private val canAct get() = demo != null || Board.revision >= Spectrum.CONTROL_REVISION && System.currentTimeMillis() - lastFrameAt < Spectrum.FRESH_MS
    private val controls = ArrayList<View>()
    private val watch = object : Runnable { override fun run() { if (alive) { refresh(); ui.postDelayed(this, 500) } } }

    private fun key(id: String) { if (canAct) MemoryBridge.key?.invoke(id) }

    private fun refresh() {
        val f = view.frame
        val i = view.chosen
        val act = canAct
        for (b in controls) if (b.isEnabled != act) { b.isEnabled = act; b.alpha = if (act) 1f else 0.4f }
        freq.text = if (f != null && i != null) Spectrum.mhz(f.hz(i)) else "—"
        level.text = if (f != null && i != null) f.levels[i]?.let { Spectrum.dbm(it) } ?: "Ignorée" else ""
        fromText.text = f?.let { Spectrum.mhz(it.startHz) } ?: ""; toText.text = f?.let { Spectrum.mhz(it.startHz + it.spanHz) } ?: ""
        state.text = message ?: when {
            f == null -> "Ouverture du spectre sur la radio…"
            !act && Board.revision < Spectrum.CONTROL_REVISION -> "Lecture seule : les boutons demandent ${RadioMenu.fw(Spectrum.CONTROL_REVISION)} dans la radio"
            !act -> "Plus de nouvelles du spectre : boutons inactifs"
            f.listening -> "Arrêté sur un signal, vous l'entendez : " + Spectrum.mhz(f.peakHz) + " MHz"
            else -> "Balayage en cours"
        }
        info.text = f?.let { "Pas ${Spectrum.khz(it.stepHz)} · ${it.steps} points · seuil ${Spectrum.dbm(it.thresholdDbm)}" +
            (if (it.stepHz <= 1000) "\nÀ ce pas, la fréquence peut être décalée d'une demi-fenêtre selon le sens du balayage" else "") } ?: ""
        resume.visibility = if (f?.listening == true) View.VISIBLE else View.GONE
    }

    /** Ferme le spectre, puis met la fréquence choisie sur la ligne A (0) ou B (1), en mode fréquence. */
    private fun send(line: Int) {
        if (!canAct) return
        val f = view.frame ?: return; val hz = f.hz(view.chosen ?: return)
        closing = true
        val host = MemoryBridge.tuner
        finish()
        host?.invoke(line, hz)
    }

    private fun build() {
        val old = if (::view.isInitialized) view.frame else null
        p = Prefs(this).palette(); k = Kit(this, p); val lying = k.hDp < 500
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val camo = p.camo
            if (camo != null) background = CamoDrawable(camo, resources.displayMetrics.density) else setBackgroundColor(p.bg)
            setOnApplyWindowInsetsListener { v, i -> @Suppress("DEPRECATION") v.setPadding(i.systemWindowInsetLeft, i.systemWindowInsetTop, i.systemWindowInsetRight, i.systemWindowInsetBottom); i }
        }
        val head = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        head.addView(k.iconView("back", p.text).apply {
            val m = k.dp(12); setPadding(m, m, m, m); background = Ui.ripple(this@SpectrumActivity, p.surface, 999f, p.border, night = p.night)
            contentDescription = "Fermer le spectre"; setOnClickListener { finish() }
        }, LinearLayout.LayoutParams(k.dp(48), k.dp(48)))
        head.addView(k.one(k.text("Spectre", 21f, bold = true)), LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(10) })
        strip = FrameLayout(this).apply { addView(k.strip(Board.snapshot, Board.model) {}) }
        root.addView(LinearLayout(this).apply {
            orientation = if (lying) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(k.dp(12), k.dp(8), k.dp(12), k.dp(8)); p.headerBg?.let { setBackgroundColor(it) }
            addView(head, if (lying) LinearLayout.LayoutParams(0, -2, 1f) else k.lp())
            addView(strip, if (lying) LinearLayout.LayoutParams(k.dp(380), -2).apply { marginStart = k.dp(12) } else k.lp(top = 8))
        })

        fun card() = k.card().apply { setPadding(k.dp(12), k.dp(10), k.dp(12), k.dp(12)) }
        fun row(vararg v: View) = LinearLayout(this).apply { isBaselineAligned = false
            v.forEachIndexed { i, x -> addView(x, LinearLayout.LayoutParams(0, k.dp(48), 1f).apply { if (i > 0) marginStart = k.dp(8) }) } }

        freq = k.one(k.text("—", 26f, bold = true)); level = k.text("", 15f, bold = true).apply { gravity = Gravity.END }
        fromText = k.text("", 13f, p.muted); toText = k.text("", 13f, p.muted).apply { gravity = Gravity.END }
        view = SpectrumView(this, p).apply { background = Ui.shape(context, p.chipBg, 10f); clipToOutline = true; onChoose = { refresh() } }
        val graph = card().apply {
            addView(LinearLayout(context).apply { addView(freq); addView(k.text(" MHz", 14f, p.muted)); addView(level, LinearLayout.LayoutParams(0, -2, 1f)) })
            addView(view, LinearLayout.LayoutParams(-1, if (k.wide) 0 else k.dp(if (k.hDp < 700) 170 else 250), if (k.wide) 1f else 0f).apply { topMargin = k.dp(6) })
            addView(LinearLayout(context).apply { addView(fromText, LinearLayout.LayoutParams(0, -2, 1f)); addView(toText, LinearLayout.LayoutParams(0, -2, 1f)) }, k.lp(top = 4))
        }
        state = k.text("", 15f, bold = true).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
        info = k.text("", 13f, p.muted)
        resume = k.button("Reprendre le balayage", true) { key("LEFT") }
        controls.clear()
        fun act(b: TextView) = b.also { controls += it }
        act(resume)
        val tools = card().apply {
            addView(state); addView(info, k.lp(top = 2)); addView(resume, k.lp(h = k.dp(48), top = 8))
            addView(row(act(k.button("Mettre sur A") { send(0) }), act(k.button("Mettre sur B") { send(1) })), k.lp(top = 10))
            addView(row(act(k.button("Plus bas") { move(false) }), act(k.button("Plus haut") { move(true) })), k.lp(top = 8))
            addView(row(act(k.button("Seuil −") { key("F") }), act(k.button("Seuil +") { key("*") }), act(k.button("Ignorer") { key("F1") })), k.lp(top = 8))
            addView(row(act(k.button("Pas −") { key("7") }), act(k.button("Pas +") { key("1") }), act(k.button("Largeur") { key("4") })), k.lp(top = 8))
        }
        if (k.wide) root.addView(LinearLayout(this).apply {
            isBaselineAligned = false; setPadding(k.dp(12), k.dp(2), k.dp(12), k.dp(12))
            addView(graph, LinearLayout.LayoutParams(0, -1, 1.3f))
            addView(ScrollView(context).apply { isVerticalScrollBarEnabled = false; addView(tools) }, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(10) })
        }, LinearLayout.LayoutParams(-1, 0, 1f))
        else root.addView(ScrollView(this).apply { isVerticalScrollBarEnabled = false
            addView(LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; setPadding(k.dp(12), k.dp(2), k.dp(12), k.dp(16)); addView(graph, k.lp()); addView(tools, k.lp(top = 10)) })
        }, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        runCatching { @Suppress("DEPRECATION") window.statusBarColor = p.headerBg ?: p.bg; @Suppress("DEPRECATION") window.navigationBarColor = p.bg }
        old?.let { view.show(it) }
        refresh()
    }

    /** Sens des flèches : réglage SetNav de la radio sur l'UV-K1, fixe sur le K10. */
    private fun move(up: Boolean) { view.chosenHz = null; key(if (up == (Board.model?.k1Arrows != true)) "LEFT" else "RIGHT") }
}
