package fr.jlambert.k1remote

import android.app.Activity
import java.io.File

/**
 * Pont entre « Mes canaux » et l'écran principal, qui détient la liaison avec la radio.
 * L'écran principal s'y inscrit tant qu'il existe.
 */
object MemoryBridge {
    /** (écran appelant, image lue, brouillon, fin(réussi, nouvelle sauvegarde)) */
    @Volatile var writer: ((Activity, RadioMemory, RadioMemory, (Boolean, File?) -> Unit) -> Unit)? = null

    /** Réglages de menu (n° de la liste « All », valeur) envoyés à la radio ; renvoie null si envoyé, sinon la raison. */
    @Volatile var menuSender: ((List<Pair<Int, Int>>) -> String?)? = null

    /** Passe la radio sur le canal mémoire n (1..1024) ; renvoie null si envoyé, sinon la raison (0.64). */
    @Volatile var channelSelector: ((Int) -> String?)? = null

    /**
     * Commande de couleur vers l'UV-K10 Pro (0.86). Renvoie la raison si elle ne peut pas partir, sinon null ;
     * la réponse de la radio (null = aucune) arrive ensuite sur le fil principal.
     */
    @Volatile var rgbSender: ((ByteArray, (ByteArray?) -> Unit) -> String?)? = null

    /**
     * Commande directe quelconque vers la radio (0.90, firmware r37) : même règle que [rgbSender], sans condition
     * de modèle. Les commandes partent une par une, dans l'ordre où elles sont demandées.
     */
    @Volatile var ask: ((ByteArray, (ByteArray?) -> Unit) -> String?)? = null

    /** Trames du spectre (0x0B) pour l'écran qui les dessine, sur le fil principal (0.91). */
    @Volatile var spectrum: ((ByteArray) -> Unit)? = null

    /** Une touche de la radio, par son nom (« EXIT », « 4 »…), dans la même file que [ask]. */
    @Volatile var key: ((String) -> Unit)? = null

    /** Attend la fermeture du spectre, puis met une fréquence (Hz) sur la ligne 0 ou 1. */
    @Volatile var tuner: ((Int, Long) -> Unit)? = null

    /** Applique tout de suite la lumière et la veille du boîtier, sans quitter les Préférences (0.85.1). */
    @Volatile var relayApplier: (() -> Unit)? = null

    /** Prête la liaison à l'écran « page » (0.96) : un [PageLoan], ou la raison du refus. Sur le fil principal. */
    @Volatile var lend: ((PageClient) -> Any)? = null

    /** Écran principal propriétaire des fonctions ci-dessus : lui seul peut les effacer (0.68). */
    @Volatile var owner: Any? = null

    /**
     * Canal demandé depuis « Mes canaux » alors que l'écran principal avait été fermé par Android
     * (mémoire, rotation) : il l'applique à son retour, dès que la liaison avec la radio est prête.
     */
    @Volatile var pendingChannel: Int? = null

    /** Demande d'ouverture du Journal au retour sur l'écran principal (bouton des Préférences). */
    @Volatile var openJournal = false
}

/** Touches latérales de la radio : menus 23 à 27 de F4HWN et leurs fonctions (ordre ACTION_OPT du firmware). */
object SideKeys {
    /** (n° de menu, libellé, octet de la zone réglages 0xA0A8, valeur par défaut du firmware) */
    val KEYS = listOf(
        Triple(23, "F1 · appui court", 1) to 3,
        Triple(24, "F1 · appui long", 2) to 0,
        Triple(25, "F2 · appui court", 3) to 4,
        Triple(26, "F2 · appui long", 4) to 0,
        Triple(27, "MENU · appui long", 0) to 0)

    val FUNCTIONS = listOf(
        "Rien", "Lampe torche", "Puissance suivante", "Écoute forcée (monitor)", "Scan", "VOX",
        "Radio FM", "1750 Hz (ouverture de relais)", "Verrou du clavier", "Ligne A ⇄ B",
        "Fréquence ⇄ canal", "Modulation FM / AM / USB", "Mode de réception (double veille…)",
        "Ligne principale seule", "PTT (alternat)", "Bande large ⇄ étroite", "Couper le son",
        "Réception sur A (RxA)", "Journal RF", "Beam (envoi du canal)", "Puissance HIGH",
        "Ignorer le décalage", "Chasse au renard", "Balise", "Appel par tonalité")

    /**
     * Fonctions dans l'ordre du poste (0.85). L'UV-K10 Pro n'a pas « Lampe torche » : tous les numéros
     * suivants y sont décalés d'un cran, et le GPS s'ajoute à la fin.
     */
    fun functions(model: RadioModel?): List<String> =
        if (model == RadioModel.K10PRO) FUNCTIONS - "Lampe torche" + listOf("GPS marche / arrêt", "Écran GPS") else FUNCTIONS

    /** Réglage d'usine d'une touche, dans la numérotation du poste. */
    fun default(value: Int, model: RadioModel?): Int = if (model == RadioModel.K10PRO && value > 1) value - 1 else value

    /** Valeur lue dans une sauvegarde (zone 0xA0A8) : MENU long est dans les bits 1-7 de l'octet 0. */
    fun fromMemory(m: RadioMemory, byte: Int, model: RadioModel? = null): Int? {
        val v = m.image[0xA0A8 + byte].toInt() and 0xFF
        val x = if (byte == 0) v shr 1 else v
        return x.takeIf { it < functions(model).size }
    }
}
