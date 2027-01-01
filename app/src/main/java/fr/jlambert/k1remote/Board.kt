package fr.jlambert.k1remote

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Ce que le nouvel accueil et le menu de la radio savent des deux lignes (0.90). Rempli par l'écran qui parle
 * à la radio ; les noms des canaux sont lus une fois (commande 0x0F) puis gardés.
 */
object Board {
    @Volatile var snapshot: RadioStatus.Snapshot? = null
    @Volatile var model: RadioModel? = null
    @Volatile var revision = 0
    private val names = java.util.concurrent.ConcurrentHashMap<Int, String>()

    fun reset() { snapshot = null; model = null; revision = 0; names.clear() }
    fun name(channel: Int): String? = names[channel]
    fun setName(channel: Int, name: String) { names[channel] = name }
    fun forgetNames() = names.clear()
    fun forget(channel: Int) { names.remove(channel) }

    /** Texte d'une ligne : tout ce que l'état 0x09 donne, « — » pour ce qui est inconnu. */
    class Line(val freq: String, val title: String, val where: String, val power: String, val rxTone: String, val txTone: String,
               val width: String, val mode: String, val list: String)

    fun line(l: RadioStatus.Line?, model: RadioModel?): Line {
        fun tone(t: RadioStatus.Tone?): String = when {
            t == null -> "—"
            t.type == 0 -> "Aucun"
            t.value == null -> "?"
            t.type == 1 -> "${t.value!! / 10},${t.value!! % 10} Hz"
            else -> "D" + Integer.toOctalString(t.value!!).padStart(3, '0') + (if (t.type == 2) "N" else "I")
        }
        if (l == null) return Line("—", "Ligne inconnue", "", "—", "—", "—", "—", "—", "—")
        val memory = l.kind == RadioStatus.LineKind.MEMORY
        return Line(
            freq = l.rxHz?.let { String.format(java.util.Locale.FRANCE, "%.5f", it / 1_000_000.0) } ?: "—",
            title = if (memory) l.number?.let { name(it) }?.ifEmpty { null } ?: "Canal ${l.number ?: "?"}" else if (l.kind == RadioStatus.LineKind.WEATHER) "Météo" else "Fréquence libre",
            where = if (memory) "Canal ${l.number ?: "?"}" else "Hors canal",
            power = if (l.rxOnly) "Écoute seule" else RadioMenu.powerLabel(l.power, model),
            rxTone = tone(l.rxTone), txTone = tone(l.txTone),
            width = when (l.width) { RadioStatus.Width.WIDE -> "Large"; RadioStatus.Width.NARROW -> "Étroite"; RadioStatus.Width.NARROWER -> "Étroite +"; else -> "—" },
            mode = when (l.modulation) { RadioStatus.Modulation.FM -> "FM"; RadioStatus.Modulation.AM -> "AM"; RadioStatus.Modulation.USB -> "USB"; else -> "—" },
            list = when (val n = l.scanList) { null -> "—"; 0 -> "Aucune"; RadioMemory.LIST_ALL -> "Toutes"; else -> "Liste $n" })
    }

    /** Points S usuels au-dessus de 30 MHz : S9 = −93 dBm, 6 dB par point. */
    fun sPoints(dbm: Int): Int = ((dbm + 93) / 6 + 9).coerceIn(0, 9)

    /** État d'une ligne (0 = A, 1 = B) et niveau de 0 à 9 ; null si la radio n'écoute pas cette ligne en ce moment. */
    fun activity(s: RadioStatus.Snapshot?, i: Int): Pair<String, Int?> {
        if (s == null) return "" to null
        val here = s.rxSource == (if (i == 0) RadioStatus.RxSource.A else RadioStatus.RxSource.B)
        val level = if (s.signalLine == i) s.signalDbm?.let { sPoints(it) } else null
        return when {
            s.function == RadioStatus.Function.TRANSMIT && s.selected == i -> "ÉMISSION" to null
            s.function == RadioStatus.Function.RECEIVE && here -> ("Reçoit" + (level?.let { " · S$it" } ?: "")) to level
            s.function == RadioStatus.Function.MONITOR && here -> "Écoute forcée" to level
            s.function == RadioStatus.Function.SCAN_OR_SPECTRUM -> (if (s.spectrumActive == true) "Spectre" else "Balayage") to null
            else -> "Silence" to 0
        }
    }

    /** Lit le nom d'un canal dans la réponse 0x0F 81 : 0F 0 81 ch16 puis 28 octets (nom en 16). */
    fun nameFrom(r: ByteArray?): Pair<Int, String>? {
        if (r == null || r.size != 33 || r[0].toInt() != 0x0F || r[1].toInt() != 0) return null
        val ch = (r[3].toInt() and 0xFF) or ((r[4].toInt() and 0xFF) shl 8)
        return ch + 1 to r.copyOfRange(21, 31).takeWhile { it in 32..126 }.map { it.toInt().toChar() }.joinToString("").trimEnd()
    }
    fun nameRequest(channel: Int) = (channel - 1).let { K5ViewerProtocol.command(0x0F, 0x81, it and 0xFF, it shr 8) }

    /** Canaux affichés dont le nom n'est pas encore connu. */
    fun missingNames(s: RadioStatus.Snapshot?): List<Int> =
        listOfNotNull(s?.a, s?.b).filter { it.kind == RadioStatus.LineKind.MEMORY }.mapNotNull { it.number }.distinct().filter { !names.containsKey(it) }
}

/** Briques d'affichage communes aux écrans de la V2, aux couleurs du thème choisi. */
class Kit(val ctx: Context, val p: Palette) {
    val medium: Typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    fun dp(v: Int) = (v * ctx.resources.displayMetrics.density).toInt()
    /** Largeur et hauteur utiles en dp : elles décident de la mise en page (petit, grand, couché, tablette). */
    val wDp get() = ctx.resources.configuration.screenWidthDp
    val hDp get() = ctx.resources.configuration.screenHeightDp
    val wide get() = wDp >= 600

    fun text(s: CharSequence, sp: Float, color: Int = p.text, bold: Boolean = false) = TextView(ctx).apply {
        text = s; textSize = sp; setTextColor(color); if (bold) typeface = Typeface.DEFAULT_BOLD
    }
    fun one(t: TextView) = t.apply { maxLines = 1; ellipsize = TextUtils.TruncateAt.END }

    fun icon(name: String): Drawable? = ctx.resources.getIdentifier("v2_$name", "drawable", ctx.packageName)
        .takeIf { it != 0 }?.let { runCatching { ctx.getDrawable(it) }.getOrNull() }
    fun iconView(name: String, color: Int) = ImageView(ctx).apply { setImageDrawable(icon(name)?.mutate()?.apply { setTint(color) }); scaleType = ImageView.ScaleType.FIT_CENTER }

    fun card(vertical: Boolean = true) = LinearLayout(ctx).apply {
        orientation = if (vertical) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
        background = Ui.shape(ctx, p.surface, 18f, p.border); clipToOutline = true
    }

    /** Bouton : principal (plein) ou ordinaire (pastille du thème). */
    fun button(label: String, primary: Boolean = false, sp: Float = 15f, onTap: () -> Unit) =
        text(label, sp, if (primary) p.primaryText else p.chipText, true).apply {
            gravity = Gravity.CENTER; setPadding(dp(6), 0, dp(6), 0); maxLines = 2
            background = if (primary) Ui.ripple(ctx, p.primaryBg, 14f, p.primaryBorder, night = p.night) else Ui.ripple(ctx, p.chipBg, 14f, p.chipBorder, night = p.night)
            isClickable = true; setOnClickListener { onTap() }
        }

    fun lp(w: Int = -1, h: Int = -2, top: Int = 0, weight: Float = 0f) = LinearLayout.LayoutParams(w, h, weight).apply { topMargin = dp(top) }
    fun divider() = View(ctx).apply { setBackgroundColor(p.border) }

    /** Pastille A ou B : pleine pour la ligne active. */
    fun tag(letter: String, on: Boolean, sp: Float = 15f) = text(letter, sp, if (on) p.primaryText else p.muted, true).apply {
        gravity = Gravity.CENTER; includeFontPadding = false
        background = if (on) Ui.shape(ctx, p.primaryBg, 7f, p.primaryBorder) else Ui.shape(ctx, p.surface, 7f, p.muted, 1.5f)
    }

    /** Cadre d'une ligne : épais et marqué pour celle qui émettra. */
    fun lineFrame(on: Boolean, radius: Float): Drawable =
        Ui.ripple2(ctx, p.surface, radius, if (on) (if (p.camo != null) p.keyBg else if (p.night) p.text else p.primaryBg) else p.border, 2f, p.night)

    /** Bandeau « A et B » présent en haut de tous les écrans. */
    fun strip(s: RadioStatus.Snapshot?, model: RadioModel?, onPick: (Int) -> Unit): LinearLayout = LinearLayout(ctx).apply {
        for (i in 0..1) {
            val b = Board.line(if (i == 0) s?.a else s?.b, model); val on = s?.selected == i
            val col = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                addView(one(text(b.freq, if (wDp < 340) 17f else 19f, bold = true)))
                addView(one(text("${b.title} · ${b.power}", 12f, p.muted)))
            }
            addView(LinearLayout(ctx).apply {
                gravity = Gravity.CENTER_VERTICAL; minimumHeight = dp(54); setPadding(dp(9), dp(4), dp(6), dp(4)); background = lineFrame(on, 14f)
                addView(tag(if (i == 0) "A" else "B", on), LinearLayout.LayoutParams(dp(25), dp(25)).apply { marginEnd = dp(8) })
                addView(col, LinearLayout.LayoutParams(0, -2, 1f))
                contentDescription = "Ligne ${if (i == 0) "A" else "B"}, ${b.title}, ${b.freq} mégahertz" + (if (on) ", ligne active" else ". Toucher pour la choisir")
                setOnClickListener { onPick(i) }
            }, LinearLayout.LayoutParams(0, -2, 1f).apply { if (i > 0) marginStart = dp(8) })
        }
    }
}
