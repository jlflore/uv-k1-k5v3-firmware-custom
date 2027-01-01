package fr.jlambert.k1remote

/**
 * Menu complet de la radio, pour l'écran « Menu de la radio » (0.90). Code pur, contrôlé par RadioMenuTest.
 *
 * Chaque réglage est désigné par [Setting.pos], la position reçue par le firmware : celle de l'UV-K1 (1 à 85),
 * ou 0x81 et plus pour les menus propres à l'UV-K10 Pro (Fusion PTT r37). [number] donne le numéro que la
 * radio branchée affiche, celui que l'utilisateur apprend.
 */
object RadioMenu {

    /** Première révision du firmware qui lit et écrit tous les réglages, les canaux et les réglages protégés. */
    const val MIN_REVISION = 39

    sealed class Kind {
        /** Menu déroulant : (valeur envoyée à la radio, libellé). */
        data class Choice(val options: List<Pair<Int, String>>) : Kind()
        object Switch : Kind()
        data class Range(val min: Int, val max: Int) : Kind()
        /** Numéro de canal, 1 à 1 024 (la radio compte à partir de 0) ; [none] = valeur « aucun ». */
        data class ChannelNumber(val none: Int?) : Kind()
    }

    class Setting(val pos: Int, val name: String, val radio: String, val help: String,
                  /** Réglage de la ligne active (A ou B), pas de toute la radio. */
                  val line: Boolean = false,
                  /** Réglage protégé : ce que la confirmation doit annoncer (commande 0x0D). */
                  val warning: String? = null,
                  val only: Set<RadioModel>? = null,
                  private val kindOf: (RadioModel?) -> Kind) {
        fun kind(model: RadioModel?) = kindOf(model)
        fun on(model: RadioModel?) = only == null || model in only

        /** Valeur en clair ; « Valeur n » si la radio en renvoie une que l'appli ne connaît pas. */
        fun label(v: Int, model: RadioModel?): String = when (val k = kind(model)) {
            is Kind.Choice -> k.options.firstOrNull { it.first == v }?.second ?: "Valeur $v"
            Kind.Switch -> if (v == 0) "Non" else if (v == 1) "Oui" else "Valeur $v"
            is Kind.Range -> v.toString()
            is Kind.ChannelNumber -> if (v in 0 until RadioMemory.CHANNELS) "Canal ${v + 1}" else "Aucun"
        }

        fun accepts(v: Int, model: RadioModel?): Boolean = when (val k = kind(model)) {
            is Kind.Choice -> k.options.any { it.first == v }
            Kind.Switch -> v in 0..1
            is Kind.Range -> v in k.min..k.max
            is Kind.ChannelNumber -> v in 0 until RadioMemory.CHANNELS || v == k.none
        }
    }

    class Section(val id: String, val name: String, val summary: String, val icon: String, val settings: List<Setting>)

    // ---------------------------------------------------------------- numéros

    /** Menus propres à l'UV-K10 Pro : position envoyée → numéro affiché par la radio. */
    private val K10_ONLY = mapOf(0x81 to 27, 0x82 to 28, 0x83 to 77, 0x84 to 78, 0x85 to 79, 0x86 to 85, 0x87 to 86, 0x88 to 87)

    fun number(pos: Int, model: RadioModel?): Int = when {
        model != RadioModel.K10PRO -> pos
        pos > 0x80 -> K10_ONLY.getValue(pos)
        pos <= 26 -> pos
        pos <= 74 -> pos + 2                 // F3Shrt et F3Long s'intercalent
        pos <= 79 -> pos + 5                 // les trois menus GPS aussi
        pos <= 83 -> pos + 8                 // KeyMap, KeyInf et SetRGB aussi
        else -> pos + 7                      // SetNav n'existe pas sur l'UV-K10 Pro
    }

    // ---------------------------------------------------------------- choix

    private fun list(vararg s: String) = Kind.Choice(s.mapIndexed { i, x -> i to x })
    private fun of(k: Kind): (RadioModel?) -> Kind = { k }

    /** Durée lisible : « 45 s », « 1 min », « 2 min 30 ». */
    fun duration(s: Int): String = when {
        s < 60 -> "$s s"
        s % 60 == 0 -> "${s / 60} min"
        else -> "${s / 60} min ${(s % 60).toString().padStart(2, '0')}"
    }

    private fun hours(m: Int) = if (m < 60) "$m min" else "${m / 60} h" + (if (m % 60 == 0) "" else " " + (m % 60).toString().padStart(2, '0'))

    fun powers(model: RadioModel?): List<String> =
        listOf("< 20 mW", "125 mW", "250 mW", "500 mW", "1 W") + if (model == RadioModel.K10PRO) listOf("5 W", "9 W") else listOf("2 W", "5 W")

    /** Puissance d'une ligne telle que la radio la nomme : 0 = USER (selon SetPwr), 1 à 7. */
    fun powerLabel(v: Int?, model: RadioModel?): String = when (v) { null -> "—"; 0 -> "SetPwr"; in 1..7 -> powers(model)[v - 1]; else -> "?" }

    private val tones = RadioMemory.toneChoices()
    private val ctcss = Kind.Choice(listOf(0 to "Aucun") + tones.take(50).mapIndexed { i, t -> i + 1 to t })
    private val dcs = Kind.Choice(listOf(0 to "Aucun") + tones.drop(50).mapIndexed { i, t -> i + 1 to t })
    private val lists = listOf(25 to "Toutes") + (1..RadioMemory.LISTS).map { it to "Liste $it" }

    private val signalModes = list("Aucun", "Son", "Lumière", "Son et lumière")
    private val txRx = list("Jamais", "En émission", "En réception", "Les deux")
    private fun keys(m: RadioModel?): Kind = Kind.Choice(SideKeys.functions(m).let { f ->
        (if (m == RadioModel.K10PRO) f + "APRS" else f + "APRS").mapIndexed { i, x -> i to x } })

    private val K10 = setOf(RadioModel.K10PRO)
    private val K1 = setOf(RadioModel.K1, RadioModel.K5V3)

    // ---------------------------------------------------------------- réglages

    private const val PROTECT_TX = "Vous restez tenu de n'émettre que là où vous y êtes autorisé."

    val SECTIONS: List<Section> = listOf(
        Section("freq", "Fréquence et canal", "Pas, modulation, sous-canaux, relais", "wave", listOf(
            Setting(1, "Pas de fréquence", "Step", "Écart entre deux fréquences avec les flèches. PMR446 : 6,25 kHz.", line = true, kindOf = of(Kind.Choice(TeamProfile.STEP_LABELS.mapIndexed { i, s -> i to s }))),
            Setting(9, "Largeur de bande", "W/N", "PMR446 : étroite.", line = true, kindOf = of(list("Large", "Étroite"))),
            Setting(12, "Modulation", "Mode", "AM pour l'aviation, USB pour la bande latérale.", line = true, kindOf = of(list("FM", "AM", "USB"))),
            Setting(4, "Sous-canal reçu, CTCSS", "RxCTCS", "Le haut-parleur ne s'ouvre que si cette tonalité est reçue. Ce n'est pas un chiffrement.", line = true, kindOf = of(ctcss)),
            Setting(6, "Sous-canal émis, CTCSS", "TxCTCS", "Doit être celui que vos coéquipiers ont en réception.", line = true, kindOf = of(ctcss)),
            Setting(3, "Sous-canal reçu, DCS", "RxDCS", "Remplace le CTCSS. Les codes en I sont inversés.", line = true, kindOf = of(dcs)),
            Setting(5, "Sous-canal émis, DCS", "TxDCS", "Remplace le CTCSS. Les codes en I sont inversés.", line = true, kindOf = of(dcs)),
            Setting(7, "Décalage relais", "TxODir", "Sens du décalage pour émettre par un relais. Sa valeur se règle dans le canal.", line = true, kindOf = of(list("Aucun", "+", "−"))),
            Setting(14, "Liste de balayage du canal", "ChList", "Le canal est parcouru quand vous balayez cette liste.", line = true, kindOf = of(Kind.Choice(listOf(0 to "Aucune") + lists))),
            Setting(10, "Interdire d'émettre si occupé", "BusyCL", "Pas d'émission si quelqu'un parle déjà.", line = true, kindOf = of(Kind.Switch)),
            Setting(11, "Compresseur de voix", "Compnd", "Réduit le bruit si vos coéquipiers l'activent aussi.", line = true, kindOf = of(txRx)))),
        Section("tx", "Émission", "Puissance, micro, PTT, VOX", "antenna", listOf(
            Setting(2, "Puissance", "Power", "La plus faible qui passe : la batterie dure plus longtemps et vous êtes moins repérable.", line = true) { m ->
                Kind.Choice(listOf(0 to "Selon SetPwr") + powers(m).mapIndexed { i, w -> i + 1 to w }) },
            Setting(55, "Puissance « SetPwr »", "SetPwr", "Utilisée par les lignes réglées sur « Selon SetPwr ».") { m -> Kind.Choice(powers(m).mapIndexed { i, w -> i to w }) },
            Setting(29, "Durée maximale d'émission", "TxTOut", "Coupe l'émission si le PTT reste coincé.", kindOf = of(Kind.Choice((5..179).map { it to duration(it * 5 + 5) }))),
            Setting(57, "Alerte avant la coupure", "SetTOT", "Prévient quand la durée maximale approche.", kindOf = of(signalModes)),
            Setting(58, "Alerte de fin d'émission", "SetEOT", "Prévient quand votre émission s'arrête.", kindOf = of(signalModes)),
            Setting(32, "Sensibilité du micro", "Mic", "Plus haut : votre voix porte mieux, les bruits autour aussi.", kindOf = of(Kind.Range(0, 8))),
            Setting(33, "Niveau du micro à l'écran", "MicBar", "Barre affichée pendant que vous parlez.", kindOf = of(Kind.Switch)),
            Setting(51, "Émission à la voix", "VOX", "La radio émet dès que vous parlez. 1 est le moins sensible.", kindOf = of(Kind.Choice(listOf(0 to "Non") + (1..10).map { it to it.toString() }))),
            Setting(56, "Mode du PTT", "SetPTT", "Une pression : on appuie pour émettre, on rappuie pour arrêter.", kindOf = of(list("Maintenir", "Une pression"))),
            Setting(41, "Bip de fin d'émission", "Roger", "Signale la fin de votre message. À éviter si vous voulez rester discret.", kindOf = of(list("Aucun", "Roger", "MDC"))),
            Setting(42, "Couper le bruit de fin", "STE", "Supprime le « pschitt » à la fin des émissions.", kindOf = of(Kind.Switch)),
            Setting(43, "Bruit de fin par un relais", "RP STE", "Même chose à travers un relais, avec un délai.", kindOf = of(Kind.Choice(listOf(0 to "Non") + (1..10).map { it to "${it * 100} ms" }))))),
        Section("rx", "Réception et son", "Squelch, double veille, volume, bips", "speaker", listOf(
            Setting(54, "Squelch", "Sql", "0 laisse tout passer. Plus haut, il faut un signal plus fort.", kindOf = of(Kind.Range(0, 9))),
            Setting(53, "Mode de réception", "RxMode", "Double veille : la radio écoute A et B tour à tour.", kindOf = of(list("Une seule ligne", "Double veille, réponse où ça parle", "Croisé : émet sur une ligne, reçoit sur l'autre", "Double veille, émission sur la ligne choisie", "Veille étendue, réponse où ça parle", "Veille étendue, émission sur la ligne choisie"))),
            Setting(64, "Profil audio", "SetRxA", "Timbre du son en réception FM. En AM, la radio a ses propres profils.", kindOf = of(list("Neutre", "Clair", "Médium", "Renforcé", "Maximum"))),
            Setting(65, "Réduction du souffle", "SetRxG", "Atténue le souffle quand votre correspondant ne parle pas.", kindOf = of(Kind.Switch)),
            Setting(69, "Volume logiciel", "SetVol", "S'ajoute au bouton de volume. 0 coupe le son.", kindOf = of(Kind.Range(0, 63))),
            Setting(68, "Bande étroite renforcée", "SetNFM", "Filtre encore plus serré quand la bande est étroite.", kindOf = of(list("Étroite", "Plus étroite"))),
            Setting(40, "Bip des touches", "Beep", "Son des touches de la radio.", kindOf = of(Kind.Switch)))),
        Section("screen", "Écran", "Éclairage, police, affichage", "screen", listOf(
            Setting(36, "Durée de l'éclairage", "BLTime", "Temps avant que l'écran de la radio s'éteigne. Plus court, la batterie dure plus longtemps.", kindOf = of(Kind.Choice(listOf(0 to "Éteint") + (1..60).map { it to duration(it * 5) } + (61 to "Toujours")))),
            Setting(38, "Luminosité", "BLMax", "Écran allumé.", kindOf = of(Kind.Range(1, 10))),
            Setting(37, "Luminosité au repos", "BLMin", "Écran « éteint ». 0 le rend noir.", kindOf = of(Kind.Range(0, 9))),
            Setting(39, "Éclairage aux appels", "BLTxRx", "L'écran s'allume quand la radio émet ou reçoit.", kindOf = of(txRx)),
            Setting(59, "Contraste", "SetCtr", "", kindOf = of(Kind.Range(1, 15))),
            Setting(60, "Écran inversé", "SetInv", "", kindOf = of(Kind.Switch)),
            Setting(74, "Polices de l'écran", "SetFnt", "Chiffres de la fréquence et petits textes de la radio. Exemples dessinés comme sur son écran.", kindOf = of(Kind.Choice((0..14).map { it to RadioFonts.name(it) }))),
            Setting(34, "Affichage des canaux", "ChDisp", "Ce que la radio montre en mode canal.", kindOf = of(list("Fréquence", "Numéro", "Nom", "Nom et fréquence"))),
            Setting(63, "Grandes lettres", "SetGUI", "Taille des textes de l'écran principal.", kindOf = of(list("Petites", "Classiques"))),
            Setting(62, "Indicateur de signal", "SetMet", "Dessin de la barre de réception.", kindOf = of(list("Petit", "Classique"))),
            Setting(31, "Batterie", "BatTxt", "Indication à côté du symbole de batterie.", kindOf = of(list("Rien", "Tension", "Pourcentage"))),
            Setting(35, "Écran de démarrage", "POnMsg", "Ce que la radio montre en s'allumant.", kindOf = of(list("Tout", "Son", "Message", "Tension", "Logo", "Rien"))),
            Setting(72, "Économiseur d'écran", "SetSav", "", kindOf = of(list("Non", "Logo", "Logo animé", "Matrix"))))),
        Section("scan", "Balayage", "Listes, priorités, reprise, vitesse", "scan", listOf(
            Setting(18, "Liste active", "ScList", "Canaux parcourus pendant le balayage.", kindOf = of(Kind.Choice(lists + (26 to "Mélange choisi sur la radio")))),
            Setting(22, "Reprise", "ScnRev", "Ce que fait la radio quand elle trouve un signal.", kindOf = of(Kind.Choice(listOf(0 to "S'arrêter") +
                (1..80).map { it to "Fin du signal + " + (it * 250).let { ms -> if (ms % 1000 == 0) "${ms / 1000} s" else "${ms / 1000},${(ms % 1000).toString().padStart(3, '0').trimEnd('0')} s" } } +
                (81..104).map { it to "Repart après " + duration((it - 80) * 5) }))),
            Setting(71, "Vitesse", "SetScn", "Rapide peut manquer un signal faible.", kindOf = of(list("Normale", "Rapide"))),
            Setting(19, "Canaux prioritaires", "ScPri", "Le balayage repasse souvent par ces canaux.", kindOf = of(Kind.Switch)),
            Setting(20, "Premier canal prioritaire", "PriCh1", "", kindOf = of(Kind.ChannelNumber(1024))),
            Setting(21, "Second canal prioritaire", "PriCh2", "", kindOf = of(Kind.ChannelNumber(1024))))),
        Section("calls", "Appels et codes", "Canal d'appel, DTMF", "phone", listOf(
            Setting(44, "Canal d'appel", "1 Call", "Canal rejoint par la touche Appel.", kindOf = of(Kind.ChannelNumber(null))),
            Setting(47, "Envoi du code d'appel", "PTT ID", "Vos coéquipiers voient votre nom à la place du code.", line = true, kindOf = of(list("Non", "Au début", "À la fin", "Début et fin", "Bip Quindar"))),
            Setting(50, "Afficher les codes reçus", "D Live", "Codes DTMF, dont ceux de vos coéquipiers.", kindOf = of(Kind.Switch)),
            Setting(48, "Entendre ses propres codes", "D ST", "Le haut-parleur joue les tonalités que vous envoyez.", kindOf = of(Kind.Switch)),
            Setting(49, "Attente avant le code", "D Prel", "Laisse le temps à l'autre radio de s'ouvrir.", kindOf = of(Kind.Choice((3..99).map { it to "${it * 10} ms" }))))),
        Section("keys", "Touches et verrou", "Touches latérales, verrouillage du clavier", "lock", listOf(
            Setting(23, "F1, appui court", "F1Shrt", "", kindOf = ::keys), Setting(24, "F1, appui long", "F1Long", "", kindOf = ::keys),
            Setting(25, "F2, appui court", "F2Shrt", "", kindOf = ::keys), Setting(26, "F2, appui long", "F2Long", "", kindOf = ::keys),
            Setting(0x81, "F3, appui court", "F3Shrt", "", only = K10, kindOf = ::keys), Setting(0x82, "F3, appui long", "F3Long", "", only = K10, kindOf = ::keys),
            Setting(27, "MENU, appui long", "M Long", "", kindOf = ::keys),
            Setting(28, "Verrouillage automatique", "KeyLck", "", kindOf = of(Kind.Choice(listOf(0 to "Non") + (1..40).map { it to duration(it * 15) }))),
            Setting(61, "Le verrou bloque", "SetLck", "Ce qui ne répond plus quand la radio est verrouillée.", kindOf = of(list("Le clavier", "Clavier et touches latérales", "Clavier et PTT", "Tout"))),
            Setting(0x86, "Disposition du clavier", "KeyMap", "Fonctions des touches comme sur l'UV-K1 ou comme d'origine.", only = K10, kindOf = of(list("UV-K1", "UV-K10"))),
            Setting(84, "Flèches du clavier", "SetNav", "", only = K1, kindOf = of(list("◀ ▶ (UV-K1)", "▲ ▼ (UV-K5 V3)"))))),
        Section("sys", "Énergie et système", "Veille, économie, GPS, journal radio", "battery", listOf(
            Setting(30, "Économie de batterie", "BatSav", "Plus le chiffre est grand, plus la radio économise, mais elle peut manquer le début d'un message.", kindOf = of(list("Non", "1:1", "1:2", "1:3", "1:4", "1:5"))),
            Setting(67, "Mise en veille", "SetOff", "La radio s'endort si personne ne l'utilise.", kindOf = of(Kind.Choice(listOf(0 to "Jamais") + (1..120).map { it to hours(it) }))),
            Setting(66, "Chronomètre", "SetTmr", "Durée affichée pendant une émission ou une réception.", kindOf = of(Kind.Switch)),
            Setting(79, "Journal radio", "RfLog", "Garde une trace des émissions et réceptions.", kindOf = of(Kind.Switch)),
            Setting(0x83, "GPS", "GPS", "", only = K10, kindOf = of(Kind.Switch)),
            Setting(0x85, "Heure d'été du GPS", "GpsDST", "Ajoute une heure.", only = K10, kindOf = of(Kind.Switch)),
            Setting(83, "Type de batterie", "BatTyp", "Sert à calculer le pourcentage affiché.", only = K1, kindOf = of(list("1600 mAh K5", "2200 mAh K5", "3500 mAh K5", "1400 mAh K1", "2500 mAh K1"))))),
        Section("safe", "Réglages protégés", "Bandes d'émission, étalonnage, remise à zéro", "shield", listOf(
            Setting(13, "Respecter le plan de bandes", "TXLock", "Pour le canal ou la ligne active.", line = true, warning = "Sur « Non », ce canal peut émettre en dehors des bandes choisies par F Lock. $PROTECT_TX", kindOf = of(Kind.Switch)),
            Setting(80, "Bandes d'émission", "F Lock", "Fréquences sur lesquelles la radio accepte d'émettre.", warning = "Change les fréquences où la radio peut émettre. $PROTECT_TX", kindOf = of(list(
                "Par défaut (137-174, 400-470)", "FCC amateur (144-148, 420-450)", "CA amateur (144-148, 430-450)", "CE amateur (144-146, 430-440)", "GB amateur (144-148, 430-440)",
                "137-174 et 400-430", "137-174 et 400-438", "PMR 446", "GMRS, FRS, MURS", "Tout bloquer", "Tout débloquer"))),
            Setting(81, "Réception 350-400 MHz", "350 En", "", warning = "Ouvre ou ferme cette bande.", kindOf = of(Kind.Switch)),
            Setting(82, "Étalonnage de la batterie", "BatCal", "Se règle avec un voltmètre.", warning = "Une mauvaise valeur fausse le niveau de batterie affiché.", kindOf = of(Kind.Range(1500, 3500))),
            Setting(85, "Remise à zéro", "Reset", "", warning = "Efface tous vos canaux. « Tout » efface aussi vos réglages. L'étalonnage radio d'usine n'est pas touché. La radio redémarre.",
                kindOf = of(list("Les canaux", "Tout"))))))

    /**
     * Menus de la radio qui ne se règlent pas dans cette liste : montrés à leur numéro d'origine, avec la raison (0.97).
     * Ainsi la liste est complète, dans le même ordre que sur le poste. [off] : absent de ce firmware.
     */
    class Fixed(val radio: String, val name: String, val section: String, val k1: Int?, val k10: Int?, val where: String, val off: Boolean = false) {
        fun number(model: RadioModel?) = if (model == RadioModel.K10PRO) k10 else k1
    }
    private const val IN_CHANNELS = "Se règle dans Canaux"
    private const val ON_RADIO = "Se règle sur l'écran de la radio"
    private const val IN_MORE = "Se règle dans « Plus… », Menu de la radio"
    private const val ABSENT = "Non disponible dans ce firmware"
    val FIXED = listOf(
        Fixed("TxOffs", "Décalage d'émission", "freq", 8, 8, IN_CHANNELS), Fixed("ChSave", "Enregistrer un canal", "freq", 15, 15, IN_CHANNELS),
        Fixed("ChDele", "Effacer un canal", "freq", 16, 16, IN_CHANNELS), Fixed("ChName", "Nom du canal", "freq", 17, 17, IN_CHANNELS),
        Fixed("UPCode", "Code envoyé au début", "calls", 45, 47, IN_MORE), Fixed("DWCode", "Code envoyé à la fin", "calls", 46, 48, ON_RADIO),
        Fixed("SysInf", "Informations système", "sys", 52, 54, ON_RADIO), Fixed("SetKey", "Touche RescueOps", "keys", 70, 72, ABSENT, true),
        Fixed("SetCfg", "Banque de réglages", "sys", 73, 75, ON_RADIO), Fixed("GpsTZ", "Fuseau horaire du GPS", "sys", null, 78, IN_MORE),
        Fixed("MyCall", "Indicatif de la station", "sys", 75, 80, ON_RADIO),
        Fixed("AprsRx", "Messages APRS en arrière-plan", "sys", 76, 81, ABSENT, true), Fixed("AprsAk", "Accusé de réception APRS", "sys", 77, 82, ABSENT, true), Fixed("AprsBn", "Balise de position APRS", "sys", 78, 83, ABSENT, true),
        Fixed("KeyInf", "Aide des touches", "keys", null, 86, ON_RADIO), Fixed("SetRGB", "Couleur de l'écran", "screen", null, 87, "Se règle dans Préférences, ou dans « Plus… »"),
        Fixed("BatTyp", "Type de batterie", "sys", null, 91, "2600 mAh K10, seul type admis sur ce poste"), Fixed("BlueTh", "Bluetooth de la radio", "sys", null, 93, IN_MORE))
    fun fixed(model: RadioModel?) = FIXED.filter { it.number(model) != null }.sortedBy { it.number(model) }
    fun searchFixed(q: String, model: RadioModel?): List<Fixed> {
        val t = q.trim(); if (t.isEmpty()) return emptyList()
        return if (t.all { it.isDigit() }) fixed(model).filter { it.number(model).toString().startsWith(t) } else plain(t).let { x -> fixed(model).filter { x in plain(it.name) || x in plain(it.radio) } }
    }

    val ALL: List<Setting> = SECTIONS.flatMap { it.settings }
    fun byPos(pos: Int) = ALL.firstOrNull { it.pos == pos }
    fun sectionOf(s: Setting) = SECTIONS.first { s in it.settings }
    /** Action sans valeur à garder : rien à lire, rien à mettre dans une configuration. */
    fun isAction(s: Setting) = s.pos == 85

    fun settings(model: RadioModel?) = ALL.filter { it.on(model) }.sortedBy { number(it.pos, model) }

    /** Valeur lue, ramenée à celles que la radio accepte : « aucun canal » se lit 65535 sur un poste neuf, et s'écrit 1024. */
    fun plain(pos: Int, v: Int): Int = (ALL.firstOrNull { it.pos == pos }?.kind(null) as? Kind.ChannelNumber)?.none?.takeIf { v >= RadioMemory.CHANNELS } ?: v

    private fun plain(s: String) = java.text.Normalizer.normalize(s.lowercase(), java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")

    /** Recherche par numéro affiché (« 38 ») ou par nom, français ou radio (« bip », « sql »). */
    fun search(q: String, model: RadioModel?): List<Setting> {
        val t = q.trim()
        if (t.isEmpty()) return emptyList()
        val list = settings(model)
        return if (t.all { it.isDigit() }) list.filter { number(it.pos, model).toString().startsWith(t) }
        else plain(t).let { x -> list.filter { x in plain(it.name) || x in plain(it.radio) } }
    }

    // ---------------------------------------------------------------- échanges avec la radio

    /** Demandes de lecture (0x0A) de tous les réglages du poste, sept par sept. */
    fun readRequests(model: RadioModel?): List<List<Int>> =
        settings(model).filter { !isAction(it) }.map { it.pos }.chunked(RadioSettings.MAX_PER_REQUEST)

    const val OP_PROTECTED = 0x0D
    /** Réglage ordinaire ; avec [t], la radio vérifie la cible et garde le réglage dans le canal (r38). */
    fun set(pos: Int, v: Int, t: RadioStatus.Target? = null): ByteArray =
        if (t == null) K5ViewerProtocol.setMenu(pos, v) else K5ViewerProtocol.command(0x01, pos, v and 0xFF, v shr 8, *t.bytes)
    fun ask(pos: Int, v: Int, t: RadioStatus.Target) = K5ViewerProtocol.command(OP_PROTECTED, pos, v and 0xFF, v shr 8, *t.bytes)
    fun confirm(pos: Int, v: Int, t: RadioStatus.Target, token: Int) =
        K5ViewerProtocol.command(OP_PROTECTED, pos, v and 0xFF, v shr 8, *t.bytes, token, 0xA5)
    /** Jeton d'une demande acceptée pour ce réglage, cette valeur et cette cible ; null sinon. */
    fun token(r: ByteArray?, pos: Int, v: Int, t: RadioStatus.Target): Int? {
        if (r == null || r.size != 9) return null
        val b = r.map { it.toInt() and 0xFF }
        return b[8].takeIf { b.subList(0, 8) == listOf(OP_PROTECTED, 0, pos, v and 0xFF, v shr 8) + t.bytes.toList() }
    }

    const val OP_SELECT = 0x10
    /** Ligne active, 0 = A, 1 = B ; [channel] (1 à 1 024) ou null pour garder ce qu'elle affiche. */
    fun select(line: Int, channel: Int? = null): ByteArray =
        (channel?.minus(1) ?: 0xFFFF).let { K5ViewerProtocol.command(OP_SELECT, line, it and 0xFF, it shr 8) }
    fun selectFrequency(line: Int) = K5ViewerProtocol.command(OP_SELECT, line, 0xFE, 0xFF)

    /** Refus des commandes de la r37 et de la r38, en clair ; null = accepté. */
    /** Version du firmware (1er janvier 2027) : <version de l'appli>.<numéro du firmware>, par exemple 0.95.043. Seule la fin compte ici. */
    fun fw(n: Int) = "Fusion PTT ….%03d".format(n)

    fun refusal(status: Int?): String? = when (status) {
        0 -> null
        null -> "pas de réponse de la radio"
        2 -> "la radio refuse cette valeur"
        3 -> "réglage que la radio garde pour son clavier"
        4 -> "spectre ou appli ouverte sur la radio : fermez-la, puis réessayez"
        5 -> "la radio balaie ou une touche est appuyée : réessayez"
        6 -> "la radio émet : réessayez une fois l'émission terminée"
        7 -> "confirmation expirée : recommencez"
        8 -> "la ligne ou le canal a changé sur la radio : rien n'a été modifié"
        9 -> "il faut le firmware ${fw(MIN_REVISION)} ou plus"
        10 -> "la radio n'a pas pu remettre l'ancien canal : son contenu est incertain. Relisez la radio"
        else -> "refus de la radio (code $status)"
    }
}
