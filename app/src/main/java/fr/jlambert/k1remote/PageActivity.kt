package fr.jlambert.k1remote

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

/** Liaison de l'écran principal, prêtée à l'écran « page » : lui seul parle alors à la radio (0.96). */
interface PageLoan {
    val label: String
    /** Vrai : l'envoi est passé. Bloquant, hors du fil principal. */
    fun write(bytes: ByteArray): Boolean
    /** Commande du boîtier ; [done] reçoit sa vraie réponse, hors du fil principal. */
    fun relay(op: Int, value: Int, done: (Boolean) -> Unit)
    /** Écran visible et au premier plan ; sinon aucune émission, et « relâché » part tout de suite. */
    fun visible(on: Boolean)
    /** Rend la liaison : « relâché », puis l'écran principal reprend. Sans effet la seconde fois. */
    fun end()
}

interface PageClient {
    /** Octets reçus de la radio, hors du fil principal. */
    fun onBytes(b: ByteArray)
    /** Radio branchée ou débranchée derrière le boîtier. */
    fun onRadio(on: Boolean)
    /** La liaison n'existe plus ; le prêt est déjà terminé. */
    fun onLost(why: String)
}

/** Règles de l'écran « page » qui ne dépendent pas d'Android. */
object PageRules {
    const val HOST = "page.uvkx.invalid"
    const val BUSY = "La radio n'est pas encore rendue par l'écran précédent"
    const val START = "https://$HOST/index.html"
    private val FILES = Regex("^[a-z]+\\.(html|js|css)$")

    /** Fichier embarqué à servir pour cette adresse, ou null. */
    fun asset(host: String?, path: String?): String? = path?.removePrefix("/")?.takeIf { host == HOST && FILES.matches(it) }?.let { "page/$it" }

    fun mime(file: String) = when (file.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "application/javascript"; else -> "text/css" }

    /** Seuls serveurs joignables depuis la page : le fond de carte IGN, rien d'autre (les relais de la carte sont en wss). */
    fun allowed(host: String?) = host == "data.geopf.fr"

    /** Nom de fichier sans chemin ni caractère gênant. */
    fun fileName(s: String) = s.replace(Regex("[^\\p{L}\\p{N} ._-]"), "_").trim('.', ' ').take(80).ifEmpty { "fichier" }
}

/**
 * Les mêmes écrans que la page internet, embarqués dans l'appli et reliés à la radio déjà connectée.
 * La page ne reçoit que des trames : elle n'a accès ni aux fichiers, ni aux réglages de l'appli, ni à d'autres sites.
 */
@SuppressLint("SetJavaScriptEnabled")
class PageActivity : Activity() {
    private companion object { const val PICK = 1; const val SAVE = 2; const val WHERE = 3 }

    private lateinit var web: WebView
    private lateinit var prefs: Prefs
    private val io = Executors.newSingleThreadExecutor()
    @Volatile private var loan: PageLoan? = null
    @Volatile private var loanId = 0
    /** Octets reçus pour un prêt : chaque prêt a son tampon, rien ne passe de l'un à l'autre. */
    private class Inbox(val id: Int) { val b = java.io.ByteArrayOutputStream(); var posted = false }
    @Volatile private var inbox = Inbox(0)
    /** Mot de passe du pont, donné au seul document principal : les cadres de la page (aide) ne peuvent rien demander. */
    private val key = java.math.BigInteger(130, java.security.SecureRandom()).toString(32)
    private var chooser: ValueCallback<Array<Uri>>? = null
    private var toSave: ByteArray? = null
    private var geo: Pair<String, GeolocationPermissions.Callback>? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        prefs = Prefs(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor("#DCE9F4"); window.navigationBarColor = window.statusBarColor
        val root = FrameLayout(this).apply {
            setBackgroundColor(window.statusBarColor)
            setOnApplyWindowInsetsListener { v, i ->
                @Suppress("DEPRECATION") v.setPadding(i.systemWindowInsetLeft, i.systemWindowInsetTop, i.systemWindowInsetRight, i.systemWindowInsetBottom); i
            }
        }
        if (android.os.Build.VERSION.SDK_INT >= 23) @Suppress("DEPRECATION") run { window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR }
        web = WebView(this).apply {
            setBackgroundColor(window.statusBarColor)
            settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.setGeolocationEnabled(true)
            settings.allowFileAccess = false; settings.allowContentAccess = false
            addJavascriptInterface(Bridge(), "AndroidRadio")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                    if (r.url.scheme == "blob" || r.url.scheme == "data" || r.url.scheme == "about") return null
                    PageRules.asset(r.url.host, r.url.path)?.let { f -> runCatching { return WebResourceResponse(PageRules.mime(f), "utf-8", assets.open(f)) } }
                    return if (r.url.scheme == "https" && PageRules.allowed(r.url.host)) null else WebResourceResponse("text/plain", "utf-8", 403, "Refuse", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                }
                // evaluateJavascript ne parle qu'au document principal : lui seul reçoit la clé
                override fun onPageFinished(v: WebView, url: String) { if (url == PageRules.START) js("start", key) }
                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                    if (!r.isForMainFrame) return true
                    if (r.url.scheme == "https" && r.url.host != PageRules.HOST) runCatching { startActivity(Intent(Intent.ACTION_VIEW, r.url)) }
                    return r.url.toString() != PageRules.START
                }
                override fun onRenderProcessGone(v: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean { giveBack(); finish(); return true }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                    chooser?.onReceiveValue(null); chooser = cb
                    // .k1r n'a pas de type connu d'Android : tous les fichiers sont proposés, la page vérifie le contenu
                    return runCatching { @Suppress("DEPRECATION") startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK); true }
                        .getOrElse { chooser = null; false }
                }
                override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) {
                    if (Uri.parse(origin).host != PageRules.HOST) { cb.invoke(origin, false, false); return }
                    if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) cb.invoke(origin, true, false)
                    else { geo = origin to cb; requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), WHERE) }
                }
            }
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        root.addView(web, FrameLayout.LayoutParams(-1, -1)); setContentView(root)
        web.loadUrl(PageRules.START)
    }

    /** Appelle une fonction de la page (objet UVKX) ; les textes passent par JSON, jamais collés tels quels. */
    private fun js(name: String, vararg args: Any?) {
        val a = JSONArray(); args.forEach { a.put(it) }
        runOnUiThread { if (!isDestroyed) web.evaluateJavascript("window.UVKX&&UVKX.$name(...$a)", null) }
    }

    /** Octets reçus : regroupés, pour n'appeler la page qu'une fois par passage du fil principal. */
    private fun deliver(box: Inbox, b: ByteArray) {
        synchronized(box) { if (box !== inbox) return; if (box.b.size() > 65536) box.b.reset(); box.b.write(b); if (box.posted) return; box.posted = true }
        runOnUiThread {
            val all = synchronized(box) { box.posted = false; box.b.toByteArray().also { box.b.reset() } }
            if (!isDestroyed && box === inbox && all.isNotEmpty()) web.evaluateJavascript("window.UVKX&&UVKX.data(${box.id},'" + Base64.encodeToString(all, Base64.NO_WRAP) + "')", null)
        }
    }

    private fun giveBack() { val l = loan; loan = null; loanId++; inbox = Inbox(loanId); l?.end() }

    private val none = JSONObject().put("why", "Demande refusée").toString()

    /** Seul point de contact de la page avec l'appli. Appelé hors du fil principal ; sans la clé, rien ne se passe. */
    private inner class Bridge {
        /** Emprunte la liaison ; renvoie {id, label} ou {why}. */
        @JavascriptInterface fun open(k: String): String {
            if (k != key) return none
            val done = java.util.concurrent.ArrayBlockingQueue<Any>(1)
            runOnUiThread {
                if (!resumed) { done.offer("écran caché"); return@runOnUiThread }
                giveBack(); val id = loanId; val box = inbox
                val client = object : PageClient {
                    override fun onBytes(b: ByteArray) = deliver(box, b)
                    override fun onRadio(on: Boolean) { if (id == loanId) js("radio", id, on) }
                    override fun onLost(why: String) { if (id == loanId) { loan = null; js("lost", id, why) } }
                }
                // Le prêt précédent finit d'envoyer « relâché » : on attend qu'il soit rendu, 4 s au plus
                fun ask(left: Int) {
                    if (id != loanId || !resumed) { done.offer("écran caché"); return }
                    val r = MemoryBridge.lend?.invoke(client) ?: "L'écran principal est fermé : revenez-y, puis recommencez"
                    if (r == PageRules.BUSY && left > 0) { web.postDelayed({ ask(left - 1) }, 100); return }
                    if (r is PageLoan) { loan = r; r.visible(focused) }; done.offer(r)
                }
                ask(40)
            }
            val r = done.poll(8, java.util.concurrent.TimeUnit.SECONDS) ?: "L'appli ne répond pas"
            return if (r is PageLoan) JSONObject().put("id", loanId).put("label", r.label).toString() else JSONObject().put("why", r.toString()).toString()
        }

        /** Envoie une trame ; la page attend UVKX.sent(n, réussi) avant la suivante. */
        @JavascriptInterface fun write(k: String, id: Int, n: Int, b64: String) {
            if (k != key) return
            val l = loan; val b = if (b64.length > 88) null else runCatching { Base64.decode(b64, Base64.NO_WRAP) }.getOrNull()
            if (l == null || id != loanId || b == null || b.size > 64) { js("sent", id, n, false); return }
            runCatching { io.execute { js("sent", id, n, id == loanId && runCatching { l.write(b) }.getOrDefault(false)) } }
        }

        @JavascriptInterface fun close(k: String, id: Int) { runOnUiThread { if (k == key && id == loanId) giveBack() } }
        /** Lumière ou veille du boîtier ; la page attend UVKX.sent(n, accepté), comme pour une trame. */
        @JavascriptInterface fun box(k: String, id: Int, n: Int, op: Int, value: Int) {
            val l = loan; if (k != key) return
            if (l == null || id != loanId || op !in 1..2 || value !in 0..240) { js("sent", id, n, false); return }
            l.relay(op, value) { ok -> js("sent", id, n, ok) }
        }
        @JavascriptInterface fun exit(k: String) { if (k == key) runOnUiThread { finish() } }

        /** Enregistre un fichier à l'endroit choisi par l'utilisateur. */
        @JavascriptInterface fun save(k: String, name: String, b64: String) {
            if (k != key || b64.length > 4_000_000) return
            val b = runCatching { Base64.decode(b64, Base64.NO_WRAP) }.getOrNull() ?: return
            runOnUiThread {
                toSave = b
                runCatching { @Suppress("DEPRECATION") startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE, PageRules.fileName(name)), SAVE) }
                    .onFailure { toSave = null; toast("Aucune appli pour enregistrer un fichier") }
            }
        }

        /** Équipes, appelants et carte déjà réglés dans l'appli : la page les reprend une fois, sans rien écraser. */
        @JavascriptInterface fun seed(k: String): String = if (k != key) "{}" else JSONObject().apply {
            put("crews", JSONArray(Shortcut.load(prefs).mapNotNull { s -> s.team?.toLink(s.name) }))
            put("callers", prefs.dtmfNames); put("mapName", prefs.playerName)
            TeamMap.keyFromText(prefs.mapKey)?.let { put("map", TeamMap.link(it, prefs.mapTeam)) }
        }.toString()
    }

    private fun toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_LONG).show()
    private var resumed = false
    private var focused = false

    override fun onResume() { super.onResume(); resumed = true; web.onResume(); js("shown") }

    /** Écran caché : « relâché » part tout de suite par l'appli, puis la liaison est rendue. */
    override fun onPause() { resumed = false; web.evaluateJavascript("window.UVKX&&UVKX.hidden()", null); giveBack(); super.onPause() }
    override fun onWindowFocusChanged(has: Boolean) {
        super.onWindowFocusChanged(has)
        focused = has; if (!has) js("stop")
        // Sans attendre la page : l'appli relâche elle-même, et refuse tout « maintenu » jusqu'à un nouvel appui
        loan?.visible(has)
    }
    override fun onDestroy() { giveBack(); io.shutdown(); web.removeJavascriptInterface("AndroidRadio"); (web.parent as? FrameLayout)?.removeView(web); web.destroy(); super.onDestroy() }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { web.evaluateJavascript("window.UVKX?UVKX.back():false") { if (it != "true") finish() } }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(code, result, data)
        val uri = data?.data?.takeIf { result == RESULT_OK }
        if (code == PICK) { chooser?.onReceiveValue(uri?.let { arrayOf(it) }); chooser = null }
        if (code == SAVE) { val b = toSave; toSave = null; if (uri != null && b != null) toast(if (runCatching { contentResolver.openOutputStream(uri)!!.use { it.write(b) } }.isSuccess) "Fichier enregistré" else "Fichier non enregistré") }
    }

    @Deprecated("Deprecated in Java")
    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, grants: IntArray) {
        @Suppress("DEPRECATION") super.onRequestPermissionsResult(code, perms, grants)
        if (code == WHERE) { geo?.let { (o, cb) -> cb.invoke(o, grants.any { it == PackageManager.PERMISSION_GRANTED }, false) }; geo = null }
    }
}
