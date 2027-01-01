package fr.jlambert.k1remote

/**
 * Spectre en données (commande 0x0B, firmware r39) : la radio envoie une trame par 50 ms au plus, avec les niveaux
 * mesurés, au lieu de l'image de son écran. Le téléphone dessine. Code pur, contrôlé par SpectrumTest.
 */
object Spectrum {
    const val OP = 0x0B
    const val MIN_REVISION = 39
    /** La demande expire au bout de 5 s : si le téléphone s'en va, l'écran de la radio revient. */
    const val RENEW_MS = 2000L
    val START = K5ViewerProtocol.command(OP, 1)
    val STOP = K5ViewerProtocol.command(OP, 0)
    /** Touches et fréquence vérifiées par la radio elle-même (r41). Avant, l'écran ne fait que montrer. */
    const val CONTROL_REVISION = 41
    /** Sans trame depuis ce délai, le spectre n'est plus sûrement ouvert : boutons inactifs. */
    const val FRESH_MS = 1500L
    /** Touche du spectre : la radio la refuse si son spectre est fermé. Jamais une touche ordinaire, que l'écran suivant prendrait. */
    fun key(code: Int) = K5ViewerProtocol.command(OP, 2, code)

    class Frame(val seq: Int, val position: Int, val manual: Boolean, val listening: Boolean, val modulation: Int, val filter: Int,
                val freqHz: Long, val stepHz: Int, val steps: Int, val peakHz: Long, val thresholdDbm: Int, val startHz: Long,
                /** dBm par point ; null = fréquence ignorée. */
                val levels: List<Int?>) {
        /** Écart entre deux points affichés (au-delà de 128 mesures, un point en regroupe plusieurs). */
        val pointHz: Double get() = stepHz.toDouble() * steps / levels.size
        val spanHz: Long get() = stepHz.toLong() * steps
        fun hz(i: Int): Long = startHz + Math.round(i * pointHz)
        /** Point le plus proche d'une fréquence, ou null hors de la fenêtre. */
        fun index(hz: Long): Int? = Math.round((hz - startHz) / pointHz).toInt().takeIf { it in levels.indices }
        val best: Int? get() = levels.indices.filter { levels[it] != null }.maxByOrNull { levels[it]!! }
        /** Même fenêtre : on peut empiler les balayages. */
        fun sameAxis(o: Frame?) = o != null && o.startHz == startHz && o.stepHz == stepHz && o.levels.size == levels.size
    }

    fun isFrame(r: ByteArray) = r.size > 2 && r[0].toInt() == OP

    fun decode(r: ByteArray): Frame? {
        fun u(i: Int) = r[i].toInt() and 0xFF
        fun u16(i: Int) = u(i) or (u(i + 1) shl 8)
        fun u32(i: Int) = u16(i).toLong() or (u16(i + 2).toLong() shl 16)
        if (r.size < 34 || u(0) != OP || u(1) != 0 || u(4) != 0xF0) return null
        val corr = r[30].toInt(); val n = u(31)
        if (n !in 2..128 || r.size != 32 + n) return null
        val step = u16(14) * 10; val steps = u16(16)
        if (step == 0 || steps < n) return null
        // Début de l'axe calculé depuis la fréquence réglée (0.96) : celui de la trame sautait d'un pas à chaque retour avant la r45
        val at = u32(10) * 10; val start = if (step < 2500) at - step.toLong() * steps / 2 else at
        return Frame(u(2), u(3), u(6) != 0, u(7) != 0, u(8), u(9), at, step, steps, u32(18) * 10, u16(24) / 2 - 160 + corr, start,
            List(n) { i -> u(32 + i).takeIf { it != 0xFF }?.let { it - 160 + corr } })
    }

    /** Échelle verticale : le bruit près du bas, les signaux au-dessus ; elle suit lentement pour ne pas sauter. */
    class Scale { var low = -125f; var high = -85f
        fun follow(l: List<Int?>) {
            val v = l.filterNotNull().sorted(); if (v.isEmpty()) return
            val wantLow = v[v.size / 4] - 6f; val wantHigh = maxOf(v.last() + 6f, wantLow + 30f)
            low += (wantLow - low) * 0.08f
            high += (wantHigh - high) * (if (wantHigh > high) 0.5f else 0.04f)
        }
        fun of(dbm: Int) = ((dbm - low) / (high - low)).coerceIn(0f, 1f)
    }

    /** Un balayage est terminé quand la position repart en arrière ou change de sens ; une écoute n'en termine aucun. */
    class Sweeps { private var last = -1; private var dir = 0
        fun ended(f: Frame): Boolean {
            if (f.listening) { last = -1; dir = 0; return false }
            val d = if (last < 0) 0 else Integer.signum(f.position - last); last = f.position
            if (d == 0) return false
            val end = dir != 0 && d != dir; dir = d
            return end
        }
    }

    fun mhz(hz: Long) = String.format(java.util.Locale.FRANCE, "%.5f", hz / 1e6)
    fun dbm(v: Int) = (if (v < 0) "−${-v}" else "$v") + "\u00a0dBm"
    fun khz(hz: Int) = (if (hz % 1000 == 0) "${hz / 1000}" else String.format(java.util.Locale.FRANCE, "%.2f", hz / 1000.0).trimEnd('0').trimEnd(',')) + " kHz"
}
