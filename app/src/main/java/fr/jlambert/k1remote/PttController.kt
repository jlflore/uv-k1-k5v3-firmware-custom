package fr.jlambert.k1remote

import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

/**
 * PTT à distance (0.85). Classe sans Android, testée sur PC (PttControllerTest). Approche relue par ChatGPT.
 *
 * Règles :
 *  - un appui = un geste numéroté, attaché à la liaison du moment. Un envoi en attente d'un ancien geste
 *    ou d'une ancienne liaison est jeté ;
 *  - chaque appui commence par un « relâché » réussi, puis « maintenu » : la radio a toujours vu un
 *    relâchement avant une nouvelle émission (firmware r34 et plus) ;
 *  - l'émission n'est annoncée que lorsque la radio la confirme ;
 *  - une émission arrêtée par la radio ou par une sécurité ne reprend jamais sans un nouvel appui.
 *
 * Toutes les méthodes sont appelées sur le fil principal ; seules les écritures passent par [exec].
 */
class PttController(
    private val exec: Executor,
    /** Exécute plus tard sur le fil principal. */
    private val later: (Long, () -> Unit) -> Unit,
    private val now: () -> Long,
    /** Demande à la radio si elle émet vraiment ; réponse sur le fil principal, null = pas de réponse. */
    private val askRadio: (Session, (Boolean?) -> Unit) -> Unit,
    private val pause: (Long) -> Unit = { Thread.sleep(it) },
    private val onChange: (State, Stop?) -> Unit
) {
    enum class State {
        /** Bouton relevé. */
        IDLE,
        /** Bouton tenu, la radio n'a pas encore confirmé l'émission. */
        ASKED,
        /** La radio émet. */
        ON_AIR,
        /** Bouton tenu, mais la radio dit qu'elle n'émet pas. */
        NO_TX,
        /** Émission arrêtée alors que le bouton est encore tenu : relever le doigt, puis rappuyer. */
        CUT
    }

    /** Raison d'un arrêt qui ne vient pas du doigt. */
    enum class Stop { TIME_LIMIT, LINK_LOST, WRITE_FAILED, RADIO_STOPPED, NOT_CONFIRMED, SCREEN }

    /**
     * Liaison d'un geste. [alive] devient faux dès que la liaison n'est plus celle de l'appui.
     * [answers] : elle répond à la question « émets-tu ? » (r41) ; son silence prolongé coupe alors l'émission.
     * [confirms] : la radio sait dire si elle émet (faux : r34 du K1 en furtif, dont le témoin reste éteint).
     */
    class Session(val link: RadioLink, val confirms: Boolean = true, val answers: Boolean = false, val alive: () -> Boolean)

    @Volatile var state = State.IDLE
        private set
    /** Bouton tenu, même si l'émission est coupée. */
    val held get() = state != State.IDLE
    /** L'appli demande l'émission en ce moment. */
    val asking get() = state == State.ASKED || state == State.ON_AIR || state == State.NO_TX
    var since = 0L
        private set

    @Volatile private var gesture = 0L
    private var session: Session? = null
    /** Depuis quand la radio signale qu'elle n'émet pas (0 = elle émet, ou n'a rien dit). */
    private var noTxSince = 0L
    private var checking = false
    /** Dernière preuve que la radio émet (image ou réponse). */
    private var lastOn = 0L
    private var nextCheck = 0L
    private val holdQueued = AtomicBoolean(false)
    /** Geste dont le « relâché » initial est passé ; lu et écrit seulement dans [exec]. */
    private var openedGesture = 0L
    @Volatile private var failures = 0

    fun press(s: Session) {
        if (held) return
        val g = ++gesture
        session = s
        since = now(); noTxSince = 0L; checking = false; nextCheck = 0L; failures = 0
        set(State.ASKED, null)
        hold(g, s)
        later(HOLD_MS) { tick(g) }
    }

    /** Doigt levé ou geste annulé. */
    fun release() {
        if (!held) return
        val s = if (asking) session else null
        gesture++
        session = null
        set(State.IDLE, null)
        if (s != null) sendRelease(s)
    }

    /** Arrêt de sécurité : le bouton reste « tenu » jusqu'à ce que le doigt se relève. */
    fun cut(why: Stop) {
        if (!asking) return
        val s = session
        gesture++
        session = null
        set(State.CUT, why)
        if (s != null) sendRelease(s)
    }

    /** Le bouton n'est plus à l'écran (arrière-plan, rotation, fenêtre par-dessus) : plus de doigt à attendre. */
    fun abandon() {
        cut(Stop.SCREEN)
        if (held) { gesture++; session = null; set(State.IDLE, null) }
    }

    /** Témoin d'émission lu dans une image de la radio. */
    fun onRadio(transmitting: Boolean) {
        val s = session ?: return
        if (!asking || !s.confirms) return
        if (transmitting) {
            noTxSince = 0L; lastOn = now()
            if (state != State.ON_AIR) set(State.ON_AIR, null)
        } else {
            if (noTxSince == 0L) noTxSince = now()
            if (state == State.ASKED && now() - since >= NO_TX_MS) set(State.NO_TX, null)
        }
    }

    private fun tick(g: Long) {
        if (g != gesture || !asking) return
        val s = session ?: return
        val t = now()
        when {
            t - since >= MAX_MS -> { cut(Stop.TIME_LIMIT); return }
            !s.alive() -> { cut(Stop.LINK_LOST); return }
            failures >= MAX_FAILURES -> { cut(Stop.WRITE_FAILED); return }
            // Pendant un long code DTMF de début, la radio n'envoie aucune image : on attend 12 s
            s.confirms && state == State.ASKED && t - since >= ASK_MS -> { cut(Stop.NOT_CONFIRMED); return }
            // « N'émet pas » depuis 4 s : une image en retard peut tromper, on demande à la radio avant de couper
            state == State.NO_TX && t - since >= ASK_MS -> { cut(Stop.NOT_CONFIRMED); return }
            state == State.NO_TX && t - since >= REFUSED_MS && !checking && t >= nextCheck -> check(g, s, Stop.NOT_CONFIRMED)
            // Plus aucune nouvelle de la radio : on lui demande, et on coupe si elle ne répond pas
            state == State.ON_AIR && s.answers && t - lastOn >= BLIND_MS -> { cut(Stop.NOT_CONFIRMED); return }
            state == State.ON_AIR && s.answers && noTxSince == 0L && t - lastOn >= QUIET_MS && !checking && t >= nextCheck -> check(g, s, Stop.RADIO_STOPPED, true)
            // Témoin éteint pendant l'émission : une image peut être en retard, on demande à la radio
            state == State.ON_AIR && noTxSince != 0L && t - noTxSince >= CUT_MS && !checking && t >= nextCheck -> check(g, s, Stop.RADIO_STOPPED)
        }
        // Témoin éteint et aucune confirmation possible : on ne tient pas une émission à l'aveugle
        if (g == gesture && state == State.ON_AIR && noTxSince != 0L && t - noTxSince >= BLIND_MS) { cut(Stop.RADIO_STOPPED); return }
        if (g != gesture || !asking) return             // coupé par une réponse immédiate
        hold(g, s)
        later(HOLD_MS) { tick(g) }
    }

    /** Demande à la radio si elle émet ; coupe seulement si elle répond non. */
    private fun check(g: Long, s: Session, why: Stop, quiet: Boolean = false) {
        checking = true
        askRadio(s) { tx ->
            if (g == gesture && asking) {
                checking = false
                nextCheck = now() + CUT_MS
                when (tx) {
                    true -> { noTxSince = 0L; lastOn = now(); if (state != State.ON_AIR) set(State.ON_AIR, null) }
                    false -> if (noTxSince != 0L || quiet) cut(why)
                    null -> {}                            // inconnu : on garde l'état et on redemandera
                }
            }
        }
    }

    /**
     * « Maintenu », un seul en attente ; la place n'est rendue qu'après l'écriture. Au premier envoi du
     * geste, « relâché » d'abord : s'il échoue, aucun « maintenu » ne part.
     */
    private fun hold(g: Long, s: Session) {
        if (!holdQueued.compareAndSet(false, true)) return
        exec.execute {
            try {
                if (current(g, s)) {
                    if (openedGesture != g && write(s, false)) openedGesture = g
                    val ok = openedGesture == g && current(g, s) && write(s, true)
                    if (current(g, s)) failures = if (ok) 0 else failures + 1
                }
            } finally { holdQueued.set(false) }
        }
    }

    /** « Relâché » deux fois, avec de nouveaux essais si l'écriture échoue. */
    private fun sendRelease(s: Session) = exec.execute {
        var sent = 0
        for (attempt in 0 until RELEASE_TRIES) {
            if (write(s, false)) { if (++sent == 2) break } else pause(RELEASE_RETRY_MS)
        }
    }

    private fun current(g: Long, s: Session) = g == gesture && s.alive()
    private fun write(s: Session, on: Boolean) = runCatching { s.link.write(K5ViewerProtocol.ptt(on)) }.getOrDefault(false)
    private fun set(st: State, why: Stop?) { state = st; onChange(st, why) }

    companion object {
        const val HOLD_MS = 200L
        /** Un peu moins que les 30 s de la radio : c'est l'appli qui annonce la coupure. */
        const val MAX_MS = 29_500L
        const val NO_TX_MS = 800L
        const val REFUSED_MS = 4_000L
        const val ASK_MS = 12_000L
        const val CUT_MS = 600L
        const val QUIET_MS = 2_000L
        const val BLIND_MS = 5_000L
        const val MAX_FAILURES = 3
        const val RELEASE_TRIES = 6
        const val RELEASE_RETRY_MS = 60L

        /** Fréquence d'émission de la ligne active, décalage compris (réponse 0x05) ; null = pas de réponse utilisable. */
        fun txHz(r: ByteArray?): Long? = r?.takeIf { it.size >= 14 && it[0].toInt() == 5 }?.let { d ->
            (0..3).fold(0L) { a, i -> a or ((d[10 + i].toLong() and 0xFF) shl (8 * i)) } * 10 }?.takeIf { it > 0 }

        /**
         * La radio émet-elle vraiment ? Lu dans la réponse 0x05 : registre 0x30 de la puce radio (octet 31
         * depuis la r41, octet 37 dans les versions de diagnostic). La fonction (octet 8) ne suffit pas : elle reste « émission » après la durée maximale,
         * porteuse coupée. null = réponse trop courte (firmware ancien).
         */
        fun transmitting(r: ByteArray?): Boolean? {
            if (r == null || r[0].toInt() != 5) return null
            val low = (if (r.size == 32) r[31] else if (r.size >= 43) r[37] else return null).toInt() and 0xFF
            return r[8].toInt() == 1 && low and 0x02 != 0 && low and 0x01 == 0
        }
    }
}
