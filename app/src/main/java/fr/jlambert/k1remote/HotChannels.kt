package fr.jlambert.k1remote

/**
 * Écriture des canaux un par un (commande 0x0F, firmware r41) : sans bouton BOOT sur le boîtier, sans session de
 * programmation et sans redémarrer la radio. Fiche de 28 octets : enregistrement (16), nom (10), attributs (2).
 */
object HotChannels {
    const val MIN_REVISION = 41
    const val OP = 0x0F
    private const val LOCK = 0x40          // TXLock (octet 12) : la radio garde le sien sur un canal existant

    fun record(m: RadioMemory, i: Int): ByteArray =
        m.image.copyOfRange(i * 16, i * 16 + 16) + m.image.copyOfRange(0x4000 + i * 16, 0x400A + i * 16) + m.image.copyOfRange(0x8000 + i * 2, 0x8002 + i * 2)

    private fun empty(rec: ByteArray) = rec[26].toInt() and 7 == 7

    /**
     * Cases à traiter, dans un ordre où un envoi interrompu ne perd pas un canal déplacé. null = cette voie ne convient pas
     * (autre chose que des canaux a changé, ou un verrou TXLock) : il faut la session de programmation.
     */
    fun plan(base: RadioMemory, draft: RadioMemory): List<Int>? {
        val channelBytes = { a: Int -> a < 0x4000 || a in 0x4000 until 0x8000 || a in 0x8000 until 0x8000 + 2 * RadioMemory.CHANNELS }
        for (zone in RadioMemory.WRITE_ZONES) for (a in zone) if (!channelBytes(a) && base.image[a] != draft.image[a]) return null
        val changed = (0 until RadioMemory.CHANNELS).filter { !record(base, it).contentEquals(record(draft, it)) }
        for (i in changed) {
            val a = record(base, i); val b = record(draft, i)
            if (!empty(a) && !empty(b) && (a[12].toInt() xor b[12].toInt()) and LOCK != 0) return null
        }
        // Case d'origine connue, ou à défaut cases possibles de chaque canal d'arrivée : la fiche identique si elle existe ; sinon toutes celles qui lui
        // ressemblent, sauf celles déjà retrouvées à l'identique ailleurs.
        val old = changed.filter { !empty(record(base, it)) }
        val same = changed.associateWith { d -> old.filter { exact(record(draft, d), record(base, it)) } }
        val placed = same.values.flatten().toSet()
        val from = changed.associateWith { d ->
            val o = draft.origin
            if (o != null) listOf(o[d]).filter { it in old }                 // suivi depuis la lecture : certain (0.95)
            else same.getValue(d).ifEmpty { old.filter { it !in placed && follows(record(draft, d), record(base, it)) } }
        }
        // Une case n'est remplacée qu'une fois son ancien canal écrit là où il va (suite de déplacements 1 → 2 → 3)
        val left = changed.sortedBy { i -> if (empty(record(draft, i))) 2 else if (empty(record(base, i))) 0 else 1 }.toMutableList()
        val out = ArrayList<Int>()
        while (left.isNotEmpty()) {
            val next = left.firstOrNull { i ->
                empty(record(base, i)) || left.none { it != i && i in from.getValue(it) }
            } ?: if (left.any { from.getValue(it).size > 1 }) return null        // origine ambiguë : pas d'ordre sûr
            else left.first()                    // échange en boucle : pas d'ordre sûr, la sauvegarde le couvre
            out += next; left -= next
        }
        return out
    }

    /** Canaux non modifiés à comparer aussi avant d'écrire : ils trahissent une autre banque ou une autre radio. */
    fun witnesses(base: RadioMemory, todo: List<Int>): List<Int> {
        val used = (0 until RadioMemory.CHANNELS).filter { !empty(record(base, it)) && it !in todo }
        return if (used.size <= 12) used else (0 until 12).map { used[it * (used.size - 1) / 11] }
    }

    /** Le canal [new] vient-il sans doute de [old] ? Mêmes paramètres, ou même nom (déplacé puis modifié). */
    private fun follows(new: ByteArray, old: ByteArray) = !empty(new) &&
        ((0 until 16).all { new[it] == old[it] } || (name(old).isNotEmpty() && name(new) == name(old)))

    private fun exact(new: ByteArray, old: ByteArray) = !empty(new) && (0 until 16).all { new[it] == old[it] } && name(new) == name(old)

    fun deleted(draft: RadioMemory, i: Int) = empty(record(draft, i))

    fun deposits(rec: ByteArray): List<ByteArray> = (0 until rec.size step 7).map { o ->
        K5ViewerProtocol.command(OP, o, *rec.copyOfRange(o, minOf(o + 7, rec.size)).map { it.toInt() and 0xFF }.toIntArray())
    }
    /** [bank] : banque où la radio doit se trouver ; sinon elle refuse (statut 8). */
    fun commit(i: Int, rec: ByteArray, bank: Int): ByteArray = ProgProtocol.crc16(rec).let { K5ViewerProtocol.command(OP, 0x80, i and 0xFF, i shr 8, it and 0xFF, it shr 8, bank) }
    /** Refusée (8) si la radio n'est plus sur la banque [bank] : une relecture ne valide jamais l'écriture d'une autre banque. */
    fun read(i: Int, bank: Int): ByteArray = K5ViewerProtocol.command(OP, 0x81, i and 0xFF, i shr 8, bank)

    /** Fiche du canal [i] dans la réponse de la radio ; null si la réponse ne convient pas. */
    fun parse(r: ByteArray?, i: Int): ByteArray? =
        r?.takeIf { it.size == 33 && it[0].toInt() == OP && it[1].toInt() == 0 && (it[2].toInt() and 0xFF) == 0x81 &&
            ((it[3].toInt() and 0xFF) or ((it[4].toInt() and 0xFF) shl 8)) == i }?.copyOfRange(5, 33)

    private fun name(rec: ByteArray) = rec.copyOfRange(16, 26).takeWhile { it in 32..126 }

    /** La radio a-t-elle bien gardé [want] ? La bande est la sienne, le verrou aussi. Case vide : rien d'autre à comparer. */
    fun same(want: ByteArray, got: ByteArray): Boolean {
        if (empty(want) || empty(got)) return empty(want) == empty(got)
        for (k in 0 until 16) {
            val m = if (k == 12) LOCK.inv() else 0xFF
            if ((want[k].toInt() and m and 0xFF) != (got[k].toInt() and m and 0xFF)) return false
        }
        return name(want) == name(got) && (want[26].toInt() and 0xF8) == (got[26].toInt() and 0xF8) && want[27] == got[27]
    }

    /** Recopie une fiche relue dans une image de la mémoire. */
    fun store(m: RadioMemory, i: Int, rec: ByteArray) {
        rec.copyInto(m.image, i * 16, 0, 16)
        for (k in 0 until 16) m.image[0x4000 + i * 16 + k] = if (k < 10) rec[16 + k] else 0
        rec.copyInto(m.image, 0x8000 + i * 2, 26, 28)
    }
}
