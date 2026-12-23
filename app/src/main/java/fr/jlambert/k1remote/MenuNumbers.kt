package fr.jlambert.k1remote

/**
 * Numéros de menus selon la version du firmware (0.84). F4HWN v8 (Fusion PTT r33) garde les menus
 * 1 à 74, insère 75 MyCall, 76 AprsRx, 77 AprsAk, 78 AprsBn et 79 RfLog, et repousse les menus
 * cachés de 75-80 à 80-85. Un raccourci enregistré sous la v7 ne doit donc jamais viser à l'aveugle
 * un numéro de 75 ou plus.
 */
object MenuNumbers {
    /** Première révision Fusion PTT fondée sur F4HWN v8. */
    const val V8_REVISION = 33

    fun isV8(revision: Int) = revision >= V8_REVISION

    /**
     * Réglages faits au clavier même avec Fusion PTT : ceux qui attendent un n° de canal (15, 20, 21,
     * 44) et ceux que le firmware réserve au clavier par sécurité (13 TXLock, 16 ChDele, 17 ChName,
     * 73 SetCfg ; v7 : 75 F Lock, 76 350 En, 77 BatCal, 80 Reset).
     */
    fun keypadOnly(revision: Int): Set<Int> =
        setOf(13, 15, 16, 17, 20, 21, 44, 73) + (if (isV8(revision)) emptySet() else setOf(75, 76, 77, 80))

    /** Message si un raccourci de réglage ne doit pas être envoyé à cette radio ; null = envoi permis. */
    fun refusal(menu: Int, revision: Int): String? = when {
        !isV8(revision) -> null
        menu in 75..78 -> "Menu $menu : ce numéro a changé avec le firmware v8 (MyCall et APRS). Modifiez ce raccourci."
        menu >= 80 -> "Menu $menu : réglage caché, déplacé par le firmware v8. Faites-le au clavier de la radio."
        else -> null
    }
}
