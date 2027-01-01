package fr.jlambert.k1remote

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * Menu complet de la radio (0.90, firmware Fusion PTT r38). Un choix est enregistré aussitôt, comme sur le poste,
 * puis relu : ce que l'écran montre est ce que la radio a gardé. « Annuler » remet la valeur d'avant. Les réglages
 * protégés demandent une confirmation. La liaison reste celle de l'écran principal ([MemoryBridge.ask]).
 */
class RadioMenuActivity : Activity() {

    companion object {
        const val SECTION = "section"; const val POS = "pos"
        fun intent(ctx: Context, section: String? = null, pos: Int = 0) =
            Intent(ctx, RadioMenuActivity::class.java).putExtra(SECTION, section).putExtra(POS, pos)
        /** Captures d'écran : réglages d'exemple, aucune radio. */
        @Volatile var demo: Map<Int, Int>? = null
        private const val CONFIGS = "configs"
        private const val ROOT = "root"
    }

    private lateinit var prefs: Prefs
    private lateinit var p: Palette
    private lateinit var k: Kit
    private val ui = Handler(Looper.getMainLooper())

    private var page = ROOT
    private var query = ""
    private var openPos = 0
    private var focusPos = 0
    private val values = HashMap<Int, Int>()
    private val unread = HashSet<Int>()
    private var loading = false
    private var problem: String? = null
    private var notice: String? = null
    private var undo: (() -> Unit)? = null
    private var alive = false
    private var lineStale = false         // ligne ou canal changé pendant une lecture : réglages de ligne à relire
    private var generation = 0            // une lecture dépassée (ligne changée) ne remplit plus les valeurs

    private val model get() = Board.model
    private val snap get() = Board.snapshot

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        page = savedInstanceState?.getString("page") ?: intent.getStringExtra(SECTION) ?: ROOT
        openPos = intent.getIntExtra(POS, 0); focusPos = openPos
        demo?.let { values.putAll(it) }
        build()
        if (demo == null) load()
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); outState.putString("page", page) }
    override fun onResume() { super.onResume(); alive = true; if (demo == null) ui.post(poll) }
    override fun onPause() { super.onPause(); alive = false; ui.removeCallbacks(poll) }
    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) { super.onConfigurationChanged(newConfig); build() }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = back()

    private fun back() {
        when {
            page == ROOT && query.isNotEmpty() -> { query = ""; build() }
            page == ROOT -> finish()
            else -> { page = ROOT; openPos = 0; notice = null; undo = null; build() }
        }
    }

    private fun go(to: String, pos: Int = 0) { page = to; openPos = pos; focusPos = pos; query = ""; notice = null; undo = null; build() }

    // ------------------------------------------------------------ radio

    @Suppress("SameParameterValue")
    private fun ask(cmd: ByteArray, answer: (ByteArray?) -> Unit): Boolean {
        val f = MemoryBridge.ask
        val why = if (f == null) "Ouvrez d'abord l'écran principal, radio connectée" else f(cmd) { r -> if (!isFinishing && !isDestroyed) answer(r) }
        if (why != null) problem = why
        return why == null
    }

    private fun status(r: ByteArray?) = r?.getOrNull(1)?.toInt()?.and(0xFF)

    /** Lit [groups] l'un après l'autre, puis [then]. */
    private fun read(groups: List<List<Int>>, gen: Int, then: (Boolean) -> Unit) {
        val g = groups.firstOrNull() ?: return then(true)
        val sent = ask(RadioSettings.request(g)) { r ->
            if (gen != generation) return@ask
            when (val d = r?.let { RadioSettings.decode(it, g) }) {
                is RadioSettings.Result.Ok -> {
                    // Réponse lue sur l'autre ligne que celle affichée : ses réglages de ligne ne valent rien ici
                    val other = d.vfo != snap?.selected && snap != null
                    for (e in d.entries) {
                        if (other && RadioMenu.settings(model).any { it.pos == e.position && it.line }) { values -= e.position; lineStale = true; continue }
                        val v = (e.value as? RadioSettings.Value.Num)?.v
                        if (e.status == 0 && v != null) { values[e.position] = RadioMenu.plain(e.position, v); unread -= e.position } else { values -= e.position; unread += e.position }
                    }
                    read(groups.drop(1), gen, then)
                }
                is RadioSettings.Result.Refused -> { problem = "Lecture impossible : " + RadioMenu.refusal(d.status); then(false) }
                else -> { problem = "La radio ne répond pas. Vérifiez la liaison, puis touchez « Relire »."; then(false) }
            }
        }
        if (!sent) then(false)
    }

    private fun load(groups: List<List<Int>> = RadioMenu.readRequests(model)) {
        generation++; loading = true; problem = null; build()
        read(groups, generation) { ok -> loading = false; if (ok && lineStale) { lineStale = false; reloadLine() } else build() }
    }

    private val poll = object : Runnable {
        override fun run() {
            if (!alive) return
            ask(RadioStatus.REQUEST) { r ->
                val s = (r?.let { RadioStatus.decode(it) } as? RadioStatus.Result.Ok)?.snapshot
                if (s != null) onState(s)
            }
            ui.postDelayed(this, 1500)
        }
    }

    private fun onState(s: RadioStatus.Snapshot) {
        val old = snap
        Board.snapshot = s
        Board.missingNames(s).firstOrNull()?.let { ch ->
            ask(Board.nameRequest(ch)) { r -> Board.nameFrom(r)?.let { Board.setName(it.first, it.second); refreshStrip() } }
        }
        // Les réglages de ligne suivent la ligne active : à relire si elle ou son canal a changé
        if (old != null && old.target != s.target) { if (loading) lineStale = true else if (old.bank != s.bank) { Board.forgetNames(); load() } else reloadLine() }
        if (old != s) refreshStrip()
    }

    private fun reloadLine() = load(RadioMenu.settings(model).filter { it.line }.map { it.pos }.chunked(RadioSettings.MAX_PER_REQUEST))

    private fun pickLine(i: Int) {
        if (demo != null || snap?.selected == i) return
        ask(RadioMenu.select(i)) { r ->
            RadioMenu.refusal(status(r))?.let { say("Ligne non changée : $it") }
            ui.removeCallbacks(poll); ui.post(poll)
        }.also { if (!it) say(problem) }
    }

    /**
     * Envoie un réglage, le relit, puis [done] (null = fait, sinon la raison). Un réglage de ligne part avec sa cible
     * [t] : la radio le refuse si elle n'est plus sur cette ligne et ce canal, et le garde dans le canal d'un seul coup.
     */
    private fun write(s: RadioMenu.Setting, v: Int, t: RadioStatus.Target?, done: (String?) -> Unit) {
        if (s.line && t == null) { done("ligne active inconnue, réessayez"); return }
        val sent = ask(RadioMenu.set(s.pos, v, if (s.line) t else null)) { r ->
            val why = RadioMenu.refusal(status(r))
            if (why != null) { if (status(r) == 8) { ui.removeCallbacks(poll); ui.post(poll) }; done(why) } else reread(s, v, done)
        }
        if (!sent) done(problem)
    }

    private fun reread(s: RadioMenu.Setting, want: Int, done: (String?) -> Unit) = read(listOf(listOf(s.pos)), generation) { ok ->
        done(if (!ok) problem else if (values[s.pos] != want) "la radio a gardé « ${values[s.pos]?.let { s.label(it, model) } ?: "?"} »" else null)
    }

    private fun title(s: RadioMenu.Setting) = "${RadioMenu.number(s.pos, model)} · ${s.name}"

    private fun choose(s: RadioMenu.Setting, v: Int) {
        val old = values[s.pos]
        openPos = 0
        if (v == old && !RadioMenu.isAction(s)) { build(); return }
        if (!s.accepts(v, model)) { say("Valeur hors limites"); return }
        if (s.warning != null) { protect(s, v); return }
        val t = snap?.target                 // « Annuler » visera la même ligne et le même canal
        write(s, v, t) { why ->
            if (why != null) { say("${title(s)} : non enregistré, $why"); return@write }
            say("${title(s)} : ${s.label(v, model)}, enregistré", old?.let { o -> {
                write(s, o, t) { w -> say(if (w == null) "${title(s)} : ${s.label(o, model)}, remis" else "Non annulé : $w") } } })
        }
    }

    private fun protect(s: RadioMenu.Setting, v: Int) {
        val t = snap?.target ?: run { say("Ligne active inconnue, réessayez"); return }
        val where = if (s.line) "\n\nLigne ${if (t.line == 0) "A" else "B"}" + (if (t.channel < 1024) ", canal ${t.channel + 1}." else ".") else ""
        Sheet.confirm(this, title(s) + " : " + s.label(v, model), s.warning!! + where, if (s.pos == 85) "Effacer" else "Confirmer", danger = s.pos == 85) {
            val sent = ask(RadioMenu.ask(s.pos, v, t)) { r ->
                val token = RadioMenu.token(r, s.pos, v, t)
                if (token == null) { say("${title(s)} : ${RadioMenu.refusal(status(r)) ?: "réponse inattendue"}"); return@ask }
                ask(RadioMenu.confirm(s.pos, v, t, token)) { r2 ->
                    val why = RadioMenu.refusal(status(r2))
                    if (why != null) say("${title(s)} : $why")
                    else if (RadioMenu.isAction(s)) { Board.reset(); say("Remise à zéro faite, la radio redémarre") }
                    else reread(s, v) { w -> say("${title(s)} : " + (w ?: "${s.label(v, model)}, enregistré")) }
                }
            }
            if (!sent) say(problem)
        }
        build()
    }

    private fun say(s: String?, undoing: (() -> Unit)? = null) { notice = s; undo = undoing; build() }

    // ------------------------------------------------------------ configurations

    private class Config(val name: String, val date: Long, val model: String, val values: Map<Int, Int>)

    private fun configs(): List<Config> = runCatching {
        val a = JSONArray(prefs.radioConfigs)
        (0 until a.length()).map { a.getJSONObject(it) }.map { o ->
            val v = o.getJSONObject("values")
            Config(o.getString("name"), o.getLong("date"), o.optString("model"), v.keys().asSequence().associate { it.toInt() to v.getInt(it) })
        }
    }.getOrDefault(emptyList())

    private fun store(l: List<Config>) {
        prefs.radioConfigs = JSONArray(l.map { c -> JSONObject().put("name", c.name).put("date", c.date).put("model", c.model)
            .put("values", JSONObject(c.values.mapKeys { it.key.toString() })) }).toString()
    }

    /** Réglages gardés dans une configuration : ni ceux d'une ligne, ni les protégés. */
    private fun storable() = RadioMenu.settings(model).filter { !it.line && it.warning == null && values.containsKey(it.pos) }

    private fun saveConfig() {
        val list = storable()
        if (loading || list.isEmpty() || model?.known != true) { say("Réglages pas encore lus dans la radio"); return }
        val field = field("", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES).apply { hint = "Montagne, Partie de nuit…" }
        Sheet.show(this, "Enregistrer les réglages", "Sous quel nom ?", field, listOf(Sheet.Btn("Annuler"), Sheet.Btn("Enregistrer", Sheet.Style.PRIMARY) {
            val name = field.text.toString().trim().ifEmpty { "Configuration ${configs().size + 1}" }
            store(configs().filter { it.name != name } + Config(name, System.currentTimeMillis(), model?.name ?: "", list.associate { it.pos to values.getValue(it.pos) }))
            say("« $name » enregistrée dans le téléphone")
        }))
    }

    private fun recall(c: Config) {
        // Les mêmes numéros n'ont pas le même sens d'un modèle à l'autre (touches latérales, puissances)
        if (c.model != model?.name) { say("« ${c.name} » vient d'un autre modèle de radio : non appliquée"); return }
        val todo = storable().mapNotNull { s -> c.values[s.pos]?.takeIf { it != values[s.pos] && s.accepts(it, model) }?.let { s to it } }
        if (todo.isEmpty()) { say("La radio a déjà ces réglages"); return }
        apply(todo, emptyList()) { back, why ->
            say(if (why == null) "« ${c.name} » : ${back.size} réglage${if (back.size > 1) "s" else ""} enregistré${if (back.size > 1) "s" else ""} dans la radio"
                else "« ${c.name} » interrompue après ${back.size} réglage${if (back.size > 1) "s" else ""} : $why",
                if (back.isEmpty()) null else ({ apply(back, emptyList()) { _, w -> say(if (w == null) "Réglages d'avant remis" else "Retour interrompu : $w") } }))
        }
    }

    private fun apply(todo: List<Pair<RadioMenu.Setting, Int>>, back: List<Pair<RadioMenu.Setting, Int>>, end: (List<Pair<RadioMenu.Setting, Int>>, String?) -> Unit) {
        val (s, v) = todo.firstOrNull() ?: return end(back, null)
        val old = values[s.pos]
        notice = "Envoi à la radio, encore ${todo.size}…"; undo = null; refreshNotice()
        write(s, v, null) { why -> if (why != null) end(back, title(s) + ", " + why) else apply(todo.drop(1), if (old == null) back else back + (s to old), end) }
    }

    // ------------------------------------------------------------ affichage

    private var stripHost: FrameLayout? = null
    private var noticeHost: FrameLayout? = null
    private var scroll: ScrollView? = null
    private var shownPage = ""

    private fun build() {
        val keep = if (shownPage == page) scroll?.scrollY ?: 0 else 0
        p = prefs.palette(); k = Kit(this, p)
        val short = k.hDp < 500
        val root = FrameLayout(this).apply {
            val camo = p.camo
            if (camo != null) background = CamoDrawable(camo, resources.displayMetrics.density) else setBackgroundColor(p.bg)
            setOnApplyWindowInsetsListener { v, i -> @Suppress("DEPRECATION") v.setPadding(i.systemWindowInsetLeft, i.systemWindowInsetTop, i.systemWindowInsetRight, i.systemWindowInsetBottom); i }
        }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val section = RadioMenu.SECTIONS.firstOrNull { it.id == page }

        // En-tête : retour, titre, quitter ; A et B dessous (à côté quand le téléphone est couché)
        val head = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        head.addView(k.iconView("back", p.text).apply {
            val m = k.dp(12); setPadding(m, m, m, m); background = Ui.ripple(this@RadioMenuActivity, p.surface, 999f, p.border, night = p.night)
            contentDescription = "Revenir au menu précédent"; setOnClickListener { back() }
        }, LinearLayout.LayoutParams(k.dp(48), k.dp(48)))
        head.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(k.one(k.text(if (page == ROOT) model?.label ?: "Radio" else "Menu de la radio", 13f, p.muted)))
            addView(k.one(k.text(section?.name ?: if (page == CONFIGS) "Mes configurations" else "Menu de la radio", 21f, bold = true)))
        }, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(10) })
        if (page != ROOT) head.addView(k.button("Quitter") { finish() }.apply { setPadding(k.dp(16), 0, k.dp(16), 0) }, LinearLayout.LayoutParams(-2, k.dp(48)))
        stripHost = FrameLayout(this)
        val top = LinearLayout(this).apply {
            orientation = if (short) LinearLayout.HORIZONTAL else LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(k.dp(12), k.dp(8), k.dp(12), k.dp(8)); p.headerBg?.let { setBackgroundColor(it) }
            addView(head, if (short) LinearLayout.LayoutParams(0, -2, 1f) else k.lp())
            addView(stripHost, if (short) LinearLayout.LayoutParams(k.dp(380), -2).apply { marginStart = k.dp(12) } else k.lp(top = 8))
        }
        col.addView(top)

        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(k.dp(12), k.dp(6), k.dp(12), k.dp(20)); isFocusableInTouchMode = true }
        problem?.let { body.addView(info(it, "Relire") { load() }, k.lp(top = 4)) }
        if (loading) body.addView(info("Lecture des réglages dans la radio…", null) {}, k.lp(top = 4))
        when {
            section != null -> section(body, section)
            page == CONFIGS -> configurations(body)
            else -> root(body)
        }
        val sc = ScrollView(this).apply { isVerticalScrollBarEnabled = false; isFillViewport = true; addView(body) }
        scroll = sc; shownPage = page
        col.addView(sc, LinearLayout.LayoutParams(-1, 0, 1f))
        noticeHost = FrameLayout(this); col.addView(noticeHost, k.lp())
        root.addView(col, FrameLayout.LayoutParams(-1, -1))
        setContentView(root)
        runCatching { @Suppress("DEPRECATION") window.statusBarColor = p.headerBg ?: p.bg; @Suppress("DEPRECATION") window.navigationBarColor = p.bg }
        refreshStrip(); refreshNotice()
        val focus = focusPos; focusPos = 0
        sc.post { val v = if (focus != 0) sc.findViewWithTag<View>(focus) else null
            if (v != null) { val r = android.graphics.Rect(); v.getDrawingRect(r); sc.offsetDescendantRectToMyCoords(v, r); sc.scrollTo(0, (r.top - k.dp(12)).coerceAtLeast(0)) } else sc.scrollTo(0, keep) }
    }

    private var stripShown = ""
    /** Refait seulement si un texte change : le signal varie sans cesse, et un appui en cours serait perdu. */
    private fun refreshStrip() {
        val host = stripHost ?: return
        val key = listOf(snap?.a, snap?.b).joinToString("|") { l -> Board.line(l, model).let { "${it.freq}/${it.title}/${it.power}" } } + snap?.selected
        if (key == stripShown && host.childCount > 0) return
        stripShown = key; host.removeAllViews(); host.addView(k.strip(snap, model) { pickLine(it) })
    }

    private fun refreshNotice() {
        val host = noticeHost ?: return
        host.removeAllViews()
        val s = notice ?: return
        host.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(56); setPadding(k.dp(16), k.dp(6), k.dp(10), k.dp(8)); setBackgroundColor(p.primaryBg)
            addView(k.text(s, 15f, p.primaryText).apply { accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }, LinearLayout.LayoutParams(0, -2, 1f))
            undo?.let { u -> addView(k.text("Annuler", 15f, p.primaryText, true).apply {
                gravity = Gravity.CENTER; setPadding(k.dp(16), 0, k.dp(16), 0); background = Ui.ripple(this@RadioMenuActivity, p.primaryBg, 12f, p.primaryText, night = p.night)
                setOnClickListener { undo = null; notice = "Retour au réglage d'avant…"; refreshNotice(); u() }
            }, LinearLayout.LayoutParams(-2, k.dp(48)).apply { marginStart = k.dp(10) }) }
        })
    }

    private fun info(s: String, action: String?, tap: () -> Unit) = k.card(false).apply {
        gravity = Gravity.CENTER_VERTICAL; setPadding(k.dp(14), k.dp(10), k.dp(10), k.dp(10))
        addView(k.text(s, 14f), LinearLayout.LayoutParams(0, -2, 1f))
        if (action != null) addView(k.button(action) { tap() }.apply { setPadding(k.dp(14), 0, k.dp(14), 0) }, LinearLayout.LayoutParams(-2, k.dp(48)).apply { marginStart = k.dp(10) })
    }

    /** Lignes dans une carte : une colonne, deux sur un écran large. */
    private fun grid(items: List<View>): View {
        val card = k.card()
        if (!k.wide) items.forEachIndexed { i, v -> if (i > 0) card.addView(k.divider(), LinearLayout.LayoutParams(-1, k.dp(1))); card.addView(v) }
        else items.chunked(2).forEachIndexed { i, pair ->
            if (i > 0) card.addView(k.divider(), LinearLayout.LayoutParams(-1, k.dp(1)))
            card.addView(LinearLayout(this).apply { isBaselineAligned = false
                pair.forEach { addView(it, LinearLayout.LayoutParams(0, -2, 1f)) }; if (pair.size == 1) addView(View(this@RadioMenuActivity), LinearLayout.LayoutParams(0, 1, 1f)) })
        }
        return card
    }

    private fun field(value: String, type: Int) = EditText(this).apply {
        setText(value); inputType = type; textSize = 16f; setTextColor(p.text); setHintTextColor(p.muted); setSingleLine()
        setPadding(k.dp(14), 0, k.dp(14), 0); minHeight = k.dp(50); background = Ui.shape(this@RadioMenuActivity, p.surface, 14f, p.border)
    }

    // ---- menu principal

    private var resultsHost: LinearLayout? = null

    private fun root(body: LinearLayout) {
        val search = field(query, InputType.TYPE_CLASS_TEXT).apply {
            hint = "Un nom ou un numéro : bip, 38…"; contentDescription = "Chercher un réglage"
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(e: Editable) { if (e.toString() != query) { query = e.toString(); fillRoot() } }
            })
        }
        body.addView(LinearLayout(this).apply {
            addView(search, LinearLayout.LayoutParams(0, k.dp(50), 1f))
            addView(k.iconView(if (prefs.menuTiles) "list" else "tiles", p.chipText).apply {
                val m = k.dp(13); setPadding(m, m, m, m); background = Ui.ripple(this@RadioMenuActivity, p.chipBg, 14f, p.chipBorder, night = p.night)
                contentDescription = if (prefs.menuTiles) "Afficher en liste" else "Afficher en tuiles"
                setOnClickListener { prefs.menuTiles = !prefs.menuTiles; prefs.menuByNumber = false; build() }
            }, LinearLayout.LayoutParams(k.dp(52), k.dp(50)).apply { marginStart = k.dp(8) })
        }, k.lp(top = 4))
        resultsHost = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(resultsHost)
        fillRoot()
    }

    private fun fillRoot() {
        val host = resultsHost ?: return
        host.removeAllViews()
        if (query.isNotBlank()) {
            val hits = RadioMenu.search(query, model)
            val more = RadioMenu.searchFixed(query, model)
            host.addView(if (hits.isEmpty() && more.isEmpty()) info("Aucun réglage trouvé. Essayez le nom affiché par la radio, par exemple « Sql ».", null) {}
                else grid((hits.map { RadioMenu.number(it.pos, model) to numbered(it, RadioMenu.sectionOf(it).name) } + more.map { it.number(model)!! to fixedRow(it) }).sortedBy { it.first }.map { it.second }), k.lp(top = 12))
            return
        }
        host.addView(LinearLayout(this).apply {
            setPadding(k.dp(4), k.dp(4), k.dp(4), k.dp(4)); background = Ui.shape(this@RadioMenuActivity, p.chipBg, 14f, p.chipBorder)
            listOf("Par thème" to false, "Par numéro" to true).forEach { (label, num) ->
                val on = prefs.menuByNumber == num
                addView(k.text(label, 15f, if (on) p.primaryText else p.chipText, true).apply {
                    gravity = Gravity.CENTER; if (on) background = Ui.shape(this@RadioMenuActivity, p.primaryBg, 10f, p.primaryBorder)
                    isSelected = on; setOnClickListener { prefs.menuByNumber = num; fillRoot() }
                }, LinearLayout.LayoutParams(0, k.dp(44), 1f))
            }
        }, k.lp(top = 12))
        if (prefs.menuByNumber) host.addView(grid((RadioMenu.settings(model).map { RadioMenu.number(it.pos, model) to numbered(it, it.radio) } + RadioMenu.fixed(model).map { it.number(model)!! to fixedRow(it) }).sortedBy { it.first }.map { it.second }), k.lp(top = 12))
        else if (prefs.menuTiles) RadioMenu.SECTIONS.chunked(if (k.wide) 4 else 2).forEach { line ->
            host.addView(LinearLayout(this).apply {
                line.forEachIndexed { i, s -> addView(tile(s), LinearLayout.LayoutParams(0, k.dp(118), 1f).apply { if (i > 0) marginStart = k.dp(10) }) }
                repeat((if (k.wide) 4 else 2) - line.size) { addView(View(this@RadioMenuActivity), LinearLayout.LayoutParams(0, 1, 1f).apply { marginStart = k.dp(10) }) }
            }, k.lp(top = 10))
        } else host.addView(grid(RadioMenu.SECTIONS.map { row(it) }), k.lp(top = 12))
        host.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(64); setPadding(k.dp(16), k.dp(8), k.dp(16), k.dp(8)); background = Ui.ripple(this@RadioMenuActivity, p.chipBg, 18f, p.chipBorder, night = p.night)
            addView(k.iconView("save", p.chipText), LinearLayout.LayoutParams(k.dp(24), k.dp(24)))
            addView(two("Mes configurations", "Enregistrer ou rappeler vos réglages", p.chipText, p.chipMuted), LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(14) })
            setOnClickListener { go(CONFIGS) }
        }, k.lp(top = 12))
    }

    private fun two(a: String, b: String, ca: Int = p.text, cb: Int = p.muted) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(k.text(a, 16f, ca, true)); if (b.isNotEmpty()) addView(k.text(b, 13f, cb))
    }

    private fun touchable(v: LinearLayout, tap: () -> Unit) = v.apply { background = Ui.ripple(this@RadioMenuActivity, android.graphics.Color.TRANSPARENT, 0f, night = p.night); setOnClickListener { tap() } }

    private fun row(s: RadioMenu.Section) = touchable(LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(66); setPadding(k.dp(14), k.dp(6), k.dp(14), k.dp(6))
        addView(k.iconView(s.icon, p.chipText).apply { val m = k.dp(9); setPadding(m, m, m, m); background = Ui.shape(this@RadioMenuActivity, p.chipBg, 12f) }, LinearLayout.LayoutParams(k.dp(40), k.dp(40)))
        addView(two(s.name, s.summary), LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(14) })
        addView(k.iconView("next", p.muted), LinearLayout.LayoutParams(k.dp(18), k.dp(18)))
    }) { go(s.id) }

    private fun tile(s: RadioMenu.Section) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; setPadding(k.dp(14), k.dp(14), k.dp(14), k.dp(12)); background = Ui.ripple(this@RadioMenuActivity, p.surface, 18f, p.border, night = p.night)
        addView(k.iconView(s.icon, p.text).apply { scaleType = android.widget.ImageView.ScaleType.FIT_START }, LinearLayout.LayoutParams(k.dp(28), k.dp(28)))
        addView(View(this@RadioMenuActivity), LinearLayout.LayoutParams(1, 0, 1f))
        val n = s.settings.count { it.on(model) }
        addView(two(s.name, "$n réglages")); setOnClickListener { go(s.id) }
    }

    private fun value(s: RadioMenu.Setting) = values[s.pos]?.let { s.label(it, model) } ?: if (RadioMenu.isAction(s)) "Choisir" else "—"

    private fun numbered(s: RadioMenu.Setting, second: String) = withHelp(s.radio, title(s), touchable(LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(56); setPadding(k.dp(14), k.dp(6), k.dp(14), k.dp(6))
        addView(k.text(RadioMenu.number(s.pos, model).toString(), 20f, bold = true), LinearLayout.LayoutParams(k.dp(44), -2))
        addView(two(s.name, second), LinearLayout.LayoutParams(0, -2, 1f))
        addView(k.text(value(s), 15f, bold = true).apply { gravity = Gravity.END; maxLines = 2; maxWidth = k.dp(130) }, LinearLayout.LayoutParams(-2, -2).apply { marginStart = k.dp(8) })
    }) { go(RadioMenu.sectionOf(s).id, s.pos) })

    // ---- sous-menu

    private fun section(body: LinearLayout, sec: RadioMenu.Section) {
        val line = snap?.selected?.let { if (it == 0) "A" else "B" }
        when {
            sec.id == "safe" -> body.addView(info("Mêmes réglages que sur la radio, avec une confirmation avant de les appliquer.", null) {}, k.lp(top = 4))
            sec.settings.any { it.line } && line != null -> body.addView(info(
                (if (sec.id == "freq") "Vous réglez la ligne $line." else "La puissance est celle de la ligne $line.".takeIf { sec.id == "tx" } ?: "« PTT ID » est celui de la ligne $line.") +
                    " Touchez l'autre fréquence, en haut, pour changer de ligne." +
                    (if (snap?.selectedLine?.kind == RadioStatus.LineKind.MEMORY) " Le canal ${snap?.selectedLine?.number} est enregistré à chaque choix." else ""), null) {}, k.lp(top = 4))
        }
        body.addView(grid(sec.settings.filter { it.on(model) && it.pos !in unread }.map { setting(it) } + RadioMenu.fixed(model).filter { it.section == sec.id }.map { fixedRow(it) }), k.lp(top = 12))
    }

    /** Menu montré à son numéro d'origine, mais qui ne se règle pas ici. */
    private fun fixedRow(f: RadioMenu.Fixed): View = withHelp(f.radio, "${f.number(model)} · ${f.name}", LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(56); setPadding(k.dp(14), k.dp(6), k.dp(14), k.dp(6)); if (f.off) alpha = 0.55f
        addView(k.text(f.number(model).toString(), 20f, bold = true), LinearLayout.LayoutParams(k.dp(44), -2))
        addView(two(f.name, "${f.radio} · ${f.where}"), LinearLayout.LayoutParams(0, -2, 1f))
    })

    // ---- aide de chaque menu, la même que dans la page (assets/page/aidemenus.js)

    private val aide: org.json.JSONObject by lazy {
        runCatching { assets.open("page/aidemenus.js").use { it.reader().readText() }.let { t -> org.json.JSONObject(t.substring(t.indexOf("= {") + 2, t.lastIndexOf('}') + 1)) } }.getOrDefault(org.json.JSONObject())
    }

    /** La ligne, et à sa droite un « i » : l'ouvrir ne change ni le réglage ni la place dans la liste. */
    private fun withHelp(radio: String, title: String, v: View): View = if (!aide.has(radio)) v else LinearLayout(this).apply {
        gravity = Gravity.CENTER_VERTICAL
        addView(v, LinearLayout.LayoutParams(0, -2, 1f))
        addView(FrameLayout(context).apply {
            contentDescription = "Aide : $radio"; background = Ui.ripple(context, android.graphics.Color.TRANSPARENT, 0f, night = p.night); setOnClickListener { help(radio, title) }
            addView(k.text("i", 14f, p.muted, true).apply { gravity = Gravity.CENTER; includeFontPadding = false; background = Ui.shape(context, android.graphics.Color.TRANSPARENT, 999f, p.muted, 1.5f) }, FrameLayout.LayoutParams(k.dp(24), k.dp(24), Gravity.CENTER))
        }, LinearLayout.LayoutParams(k.dp(46), k.dp(56)))
    }

    private fun help(radio: String, title: String) {
        val h = aide.getJSONObject(radio)
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        fun part(t: String, x: String) { if (x.isEmpty()) return; col.addView(k.text(t, 15f, bold = true), k.lp(top = 12)); col.addView(k.text(x, 15f).apply { setLineSpacing(0f, 1.15f) }, k.lp(top = 2)) }
        part("À quoi ça sert", h.optString("w")); part("Quand l'utiliser", h.optString("q"))
        h.optJSONArray("v")?.let { v -> part("Ce que changent les valeurs", (0 until v.length()).joinToString("\n") { i -> v.getJSONArray(i).let { "${it.getString(0)} : ${it.getString(1)}" } }) }
        part("Pour débuter", h.optString("c")); part("Attention", h.optString("a"))
        val most = (resources.displayMetrics.heightPixels * 0.6).toInt()
        val scroll = object : ScrollView(this) { override fun onMeasure(w: Int, x: Int) = super.onMeasure(w, MeasureSpec.makeMeasureSpec(most, MeasureSpec.AT_MOST)) }.apply { addView(col) }
        Sheet.show(this, title, "Affiché « $radio » sur la radio", scroll, listOf(Sheet.Btn("Fermer")))
    }

    private fun setting(s: RadioMenu.Setting): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; tag = s.pos
        val v = values[s.pos]; val kind = s.kind(model); val num = RadioMenu.number(s.pos, model); val ready = v != null || RadioMenu.isAction(s)
        val open = openPos == s.pos && kind is RadioMenu.Kind.Choice && ready
        val head = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(68); setPadding(k.dp(12), k.dp(8), k.dp(12), k.dp(8)) }
        head.addView(k.text(num.toString(), 18f, bold = true).apply { gravity = Gravity.CENTER; includeFontPadding = false; background = Ui.shape(context, p.surface, 10f, p.chipBorder, 1.5f); contentDescription = "Menu $num" },
            LinearLayout.LayoutParams(k.dp(38), k.dp(38)))
        head.addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            addView(k.text(s.name, 16f).apply { typeface = k.medium }); addView(k.text(s.radio, 13f, p.muted))
            if (kind !is RadioMenu.Kind.Choice && s.help.isNotEmpty()) addView(k.text(s.help, 13f, p.muted), k.lp(top = 2))
        }, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = k.dp(12) })
        val label = value(s)
        when (kind) {
            RadioMenu.Kind.Switch -> {
                head.addView(k.text(label, 15f, bold = true)); head.addView(toggle(v == 1), LinearLayout.LayoutParams(k.dp(52), k.dp(30)).apply { marginStart = k.dp(10) })
                if (ready) { head.setOnClickListener { choose(s, if (v == 1) 0 else 1) }; head.contentDescription = "$num, ${s.name}, $label. Toucher pour changer" }
            }
            is RadioMenu.Kind.Range -> head.addView(k.text(label, 18f, bold = true).apply { tag = "v" })
            else -> head.addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL; minimumHeight = k.dp(48); setPadding(k.dp(12), k.dp(4), k.dp(10), k.dp(4)); background = Ui.ripple(context, p.chipBg, 12f, p.chipBorder, night = p.night)
                addView(k.text(label, 15f, p.chipText, true).apply { maxWidth = k.dp(118); gravity = Gravity.CENTER; maxLines = 3 })
                addView(k.iconView(if (open) "up" else "down", p.chipText), LinearLayout.LayoutParams(k.dp(16), k.dp(16)).apply { marginStart = k.dp(8) })
                contentDescription = "$num, ${s.name}, $label. Toucher pour choisir"
                if (ready) setOnClickListener { if (kind is RadioMenu.Kind.ChannelNumber) channelNumber(s, kind) else { openPos = if (open) 0 else s.pos; build() } }
            }, LinearLayout.LayoutParams(-2, -2).apply { marginStart = k.dp(8) })
        }
        if (!ready) head.alpha = 0.55f
        addView(withHelp(s.radio, title(s), head), k.lp())
        if (kind is RadioMenu.Kind.Range && v != null) addView(slider(s, kind, v, head.findViewWithTag("v")), k.lp())
        if (open) addView(options(s, kind as RadioMenu.Kind.Choice, v), k.lp())
    }

    private fun toggle(on: Boolean) = FrameLayout(this).apply {
        background = Ui.shape(context, if (on) p.primaryBg else p.chipBg, 999f, if (on) p.primaryBorder else p.chipBorder, 1.5f)
        addView(View(context).apply { background = Ui.oval(if (on) p.primaryText else p.chipText) }, FrameLayout.LayoutParams(k.dp(20), k.dp(20), Gravity.CENTER_VERTICAL or (if (on) Gravity.END else Gravity.START)).apply { marginStart = k.dp(5); marginEnd = k.dp(5) })
    }

    /** Un curseur ne s'enregistre qu'au lâcher : la mémoire de la radio n'est écrite qu'une fois. */
    private fun slider(s: RadioMenu.Setting, r: RadioMenu.Kind.Range, v: Int, shown: TextView?) = SeekBar(this).apply {
        max = r.max - r.min; progress = v - r.min; contentDescription = "${s.name}, de ${r.min} à ${r.max}"
        val tint = android.content.res.ColorStateList.valueOf(if (p.night || p.camo != null) p.text else p.primaryBg)
        progressTintList = tint; thumbTintList = tint; progressBackgroundTintList = android.content.res.ColorStateList.valueOf(p.muted); minimumHeight = k.dp(46)
        setPadding(k.dp(24), 0, k.dp(24), k.dp(10))
        var dragging = false
        setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(b: SeekBar, x: Int, user: Boolean) { shown?.text = (x + r.min).toString(); if (user && !dragging) choose(s, x + r.min) }   // clavier, lecteur d'écran
            override fun onStartTrackingTouch(b: SeekBar) { dragging = true; b.parent?.requestDisallowInterceptTouchEvent(true) }
            override fun onStopTrackingTouch(b: SeekBar) { dragging = false; choose(s, b.progress + r.min) }
        })
    }

    private fun options(s: RadioMenu.Setting, c: RadioMenu.Kind.Choice, v: Int?): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL; setBackgroundColor(p.chipBg); setPadding(k.dp(8), k.dp(8), k.dp(8), k.dp(10))
        if (s.help.isNotEmpty()) addView(k.text(s.help, 14f, p.chipText).apply { setPadding(k.dp(8), k.dp(2), k.dp(8), k.dp(8)); setLineSpacing(0f, 1.15f) })
        val list = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        var at = 0; val fonts = s.radio == "SetFnt"; val rowH = k.dp(if (fonts) 96 else 48)
        c.options.forEachIndexed { i, (x, name) ->
            val on = x == v; if (on) at = i
            list.addView(LinearLayout(context).apply {
                gravity = Gravity.CENTER_VERTICAL; setPadding(k.dp(14), 0, k.dp(12), 0); background = Ui.ripple(context, if (on) p.primaryBg else p.chipBg, 10f, night = p.night)
                val label = k.text(if (fonts) "${x + 1} · $name" else name, if (fonts) 14f else 16f, if (on) p.primaryText else p.chipText, on)
                if (fonts) addView(LinearLayout(context).apply {
                    orientation = LinearLayout.VERTICAL; addView(label)
                    addView(FontSample(context, x, if (on) p.primaryText else p.chipText), LinearLayout.LayoutParams(-1, k.dp(52)).apply { topMargin = k.dp(6) })
                }, LinearLayout.LayoutParams(0, -2, 1f))
                else addView(label, LinearLayout.LayoutParams(0, -2, 1f))
                if (on) addView(k.iconView("check", p.primaryText), LinearLayout.LayoutParams(k.dp(20), k.dp(20)))
                isSelected = on; setOnClickListener { choose(s, x) }
            }, LinearLayout.LayoutParams(-1, rowH))
        }
        val tall = c.options.size > 6
        addView(object : ScrollView(context) {
            override fun onInterceptTouchEvent(e: MotionEvent): Boolean { if (tall) parent?.requestDisallowInterceptTouchEvent(true); return super.onInterceptTouchEvent(e) }
        }.apply { addView(list); isVerticalScrollBarEnabled = tall; isScrollbarFadingEnabled = false; post { scrollTo(0, (at - 2).coerceAtLeast(0) * rowH) } },
            LinearLayout.LayoutParams(-1, if (fonts) k.dp(340) else if (tall) k.dp(264) else -2))
    }

    private fun channelNumber(s: RadioMenu.Setting, kind: RadioMenu.Kind.ChannelNumber) {
        val now = values[s.pos]?.takeIf { it in 0 until RadioMemory.CHANNELS }
        val f = field(now?.let { (it + 1).toString() } ?: "", InputType.TYPE_CLASS_NUMBER).apply { hint = "1 à 1024"; selectAll() }
        Sheet.show(this, title(s), "Numéro du canal, de 1 à 1 024.", f, listOfNotNull(Sheet.Btn("Annuler"),
            kind.none?.let { n -> Sheet.Btn("Aucun") { choose(s, n) } },
            Sheet.Btn("Enregistrer", Sheet.Style.PRIMARY) { f.text.toString().toIntOrNull()?.takeIf { it in 1..RadioMemory.CHANNELS }?.let { choose(s, it - 1) } ?: say("Numéro de canal illisible") }))
    }

    // ---- configurations

    private fun configurations(body: LinearLayout) {
        body.addView(k.button("Enregistrer les réglages actuels", true, 16f) { saveConfig() }, k.lp(h = k.dp(56), top = 4))
        val fmt = java.text.SimpleDateFormat("d MMMM yyyy", java.util.Locale.FRANCE)
        for (c in configs().sortedByDescending { it.date }) body.addView(k.card().apply {
            setPadding(k.dp(16), k.dp(14), k.dp(16), k.dp(14))
            addView(k.text(c.name, 18f, bold = true))
            val diff = storable().count { s -> c.values[s.pos]?.let { it != values[s.pos] } == true }
            addView(k.text("Enregistrée le ${fmt.format(java.util.Date(c.date))} · " + (if (values.isEmpty()) "${c.values.size} réglages" else if (diff == 0) "la radio a ces réglages" else "$diff réglage${if (diff > 1) "s" else ""} à changer"), 14f, p.muted), k.lp(top = 4))
            addView(LinearLayout(context).apply {
                addView(k.button("Rappeler") { recall(c) }, LinearLayout.LayoutParams(0, k.dp(48), 1f))
                addView(k.button("Effacer") { Sheet.confirm(this@RadioMenuActivity, "Effacer « ${c.name} » ?", "Elle disparaît du téléphone. La radio ne change pas.", "Effacer") { store(configs().filter { it.name != c.name }); say("« ${c.name} » effacée") } }.apply { setPadding(k.dp(16), 0, k.dp(16), 0) },
                    LinearLayout.LayoutParams(-2, k.dp(48)).apply { marginStart = k.dp(8) })
            }, k.lp(top = 12))
        }, k.lp(top = 12))
        body.addView(info("« Rappeler » applique aussitôt la configuration à la radio. Vous pouvez annuler juste après. Les réglages de ligne et les réglages protégés n'en font pas partie.", null) {}, k.lp(top = 12))
    }
}

/** Exemple d'une police de la radio, point par point (0.95). */
private class FontSample(ctx: android.content.Context, v: Int, color: Int) : View(ctx) {
    private val px = RadioFonts.sample(v)
    private val ink = android.graphics.Paint().apply { this.color = color }
    override fun onDraw(c: android.graphics.Canvas) {
        val d = minOf(width / RadioFonts.WIDTH.toFloat(), height / RadioFonts.HEIGHT.toFloat()).toInt().coerceAtLeast(1).toFloat()
        for (y in px.indices) for (x in px[y].indices) if (px[y][x]) c.drawRect(x * d, y * d, (x + 1) * d, (y + 1) * d, ink)
    }
}
