package fr.jlambert.k1remote

/**
 * Garde native de l'écran « page » (0.97). La page demande, l'appli décide : aucune trame inconnue ne passe, et
 * l'émission reste sous le contrôle de l'appli même si la page est figée. Sans Android, contrôlé par PageGuardTest.
 */
class PageGuard(private val now: () -> Long) {
    companion object {
        const val MAX_MS = 29_500L
        /** La page répète « maintenu » toutes les 200 ms : au-delà, elle est figée. */
        const val SILENT_MS = 900L
        private val OPS = setOf(0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x0F, 0x10, 0x11)

        /** Découpe un envoi en trames connues du firmware ; null si un seul octet n'en fait pas partie. */
        fun frames(b: ByteArray): List<ByteArray>? {
            val out = ArrayList<ByteArray>(); var i = 0
            fun u(k: Int) = if (k < b.size) b[k].toInt() and 0xFF else -1
            while (i < b.size) {
                val n = when {
                    u(i) == 0x55 && u(i + 1) == 0xAA && u(i + 2) == 0 && u(i + 3) == 0 -> 4                       // présence du téléphone
                    u(i) != 0xAA || u(i + 1) != 0x55 -> return null
                    u(i + 2) == 3 || u(i + 2) == 4 -> if (u(i + 3) in 0..18 && u(i + 3) != 16) 4 else return null   // touche courte ou longue, jamais le PTT
                    u(i + 2) == 6 -> if (u(i + 3) in 0..1 && u(i + 4) == u(i + 3) xor 0xA5) 5 else return null
                    u(i + 2) == 8 -> { val len = u(i + 3); if (len !in 1..16 || i + 5 + len > b.size || u(i + 4) !in OPS) return null
                        var c = 8 xor len; for (k in 0 until len) c = c xor u(i + 4 + k); if (c != u(i + 4 + len)) return null; 5 + len }
                    else -> return null
                }
                out += b.copyOfRange(i, i + n); i += n
            }
            return out
        }
        private fun hold(f: ByteArray) = K5ViewerProtocol.isPtt(f) && f[3].toInt() == 1
    }

    /** Un « relâché » a été vu depuis le dernier blocage : l'appui suivant est un nouvel appui. */
    private var fresh = false
    private var shown = true
    private var since = 0L
    private var last = 0L
    /** La page demande l'émission en ce moment. */
    @get:Synchronized var held = false
        private set

    /** Vrai si cet envoi peut partir maintenant. À appeler juste avant l'écriture, sous le verrou de la liaison. */
    @Synchronized fun allow(b: ByteArray): Boolean {
        val list = frames(b) ?: return false
        for (f in list) if (K5ViewerProtocol.isPtt(f)) {
            if (!hold(f)) { held = false; fresh = shown; continue }
            val t = now()
            if (!shown || !held && !fresh || held && (t - since >= MAX_MS || t - last >= SILENT_MS)) { stop(); return false }
            if (!held) { held = true; since = t; fresh = false }
            last = t
        }
        return true
    }

    /** À appeler régulièrement : vrai s'il faut envoyer « relâché » tout de suite (30 s, ou page figée). */
    @Synchronized fun expired(): Boolean { val t = now(); if (!held || t - since < MAX_MS && t - last < SILENT_MS) return false; stop(); return true }

    /** Écran caché ou fenêtre par-dessus : plus d'émission avant un nouvel appui. Vrai s'il y en avait une. */
    @Synchronized fun visible(on: Boolean): Boolean { shown = on; val was = held; if (!on) stop(); return was && !on }

    private fun stop() { held = false; fresh = false }
}
