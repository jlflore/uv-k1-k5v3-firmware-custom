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

    /**
     * Bornes des menus 1 à 74, relevées dans le firmware r34 lui-même (MENU_GetLimits exécuté en émulateur,
     * identiques sur UV-K1 et UV-K10 Pro, sauf les touches F1, F2 et M : une action de plus). Une valeur hors bornes est refusée avant l'envoi (0.85).
     */
    private val LIMITS: Map<Int, IntRange> = mapOf(
        1 to 0..23, 2 to 0..7, 3 to 0..208, 4 to 0..50, 5 to 0..208, 6 to 0..50, 7 to 0..2, 9 to 0..1,
        10 to 0..1, 11 to 0..3, 12 to 0..2, 13 to 0..1, 14 to 0..25, 15 to 0..1023, 16 to 0..1023, 17 to 0..1023,
        18 to 1..26, 19 to 0..1, 20 to 0..1025, 21 to 0..1025, 22 to 0..104, 23 to 0..25, 24 to 0..25, 25 to 0..25,
        26 to 0..25, 27 to 0..25, 28 to 0..40, 29 to 5..179, 30 to 0..5, 31 to 0..2, 32 to 0..8, 33 to 0..1,
        34 to 0..3, 35 to 0..5, 36 to 0..61, 37 to 0..9, 38 to 1..10, 39 to 0..3, 40 to 0..1, 41 to 0..2,
        42 to 0..1, 43 to 0..10, 44 to 0..1023, 47 to 0..4, 48 to 0..1, 49 to 3..99, 50 to 0..1, 51 to 0..10,
        52 to 0..5, 53 to 0..5, 54 to 0..9, 55 to 0..6, 56 to 0..1, 57 to 0..3, 58 to 0..3, 59 to 1..15,
        60 to 0..1, 61 to 0..3, 62 to 0..1, 63 to 0..1, 64 to 0..4, 65 to 0..1, 66 to 0..1, 67 to 0..120,
        68 to 0..1, 69 to 0..63, 70 to 0..4, 71 to 0..1, 72 to 0..3, 73 to 0..4, 74 to 0..14)

    fun limits(menu: Int, model: RadioModel? = null): IntRange? =
        if (model == RadioModel.K10PRO && menu in 23..27) 0..26 else LIMITS[menu]

    /** Message si un raccourci de réglage ne doit pas être envoyé à cette radio ; null = envoi permis. */
    fun refusal(menu: Int, revision: Int, value: Int? = null, model: RadioModel? = null): String? = when {
        // ChSave, ChDele, ChName : écriture des canaux, interdite sur un modèle que l'appli ne connaît pas
        model == RadioModel.UNKNOWN && menu in 15..17 -> "Menu $menu : écriture des canaux désactivée sur ce modèle de radio, inconnu de l'appli."
        !isV8(revision) -> null
        menu in 75..78 -> "Menu $menu : ce numéro a changé avec le firmware v8 (MyCall et APRS). Modifiez ce raccourci."
        menu >= 80 -> "Menu $menu : réglage caché, déplacé par le firmware v8. Faites-le au clavier de la radio."
        // Ces réglages passent par les touches : sur l'UV-K10 Pro, les menus à partir du 28 y sont décalés
        model == RadioModel.K10PRO && menu >= 28 && menu in keypadOnly(revision) ->
            "Menu $menu : numéro différent sur l'UV-K10 Pro. Faites ce réglage au clavier de la radio."
        value != null && menu !in keypadOnly(revision) && limits(menu, model)?.contains(value) == false ->
            "Menu $menu : la valeur $value n'existe pas (${limits(menu, model)!!.first} à ${limits(menu, model)!!.last}). Modifiez ce raccourci."
        else -> null
    }
}
