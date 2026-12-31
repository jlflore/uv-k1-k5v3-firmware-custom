package fr.jlambert.k1remote

/** Pourquoi la radio a refusé une commande directe : statut de l'accusé, en clair (0.85, statuts r34). */
object RadioRefusal {
    fun text(op: Int?, status: Int?, spectrumOpen: Boolean): String = when (status) {
        null -> "pas de réponse de la radio"
        // r34 : une valeur hors limites est refusée (avant, la radio prenait la limite sans le dire)
        2 -> if (op == 0x01) "valeur ou numéro hors des limites de ce menu" else "valeur refusée (code 2)"
        3 -> if (op == 0x01) "réglage réservé au clavier de la radio (sécurité du firmware)"
             else "la ligne active n'est pas en mode fréquence"
        // 4 : « spectre en cours » pour toute commande refusée pendant le spectre ;
        // « hors des bandes » seulement pour un changement de fréquence (op 02) hors spectre
        4 -> if (op == 0x02 && !spectrumOpen) "fréquence hors des bandes de la radio"
             else "spectre ouvert sur la radio : quittez-le (EXIT), puis réessayez"
        // 5 dépend de l'op : liste de scan pendant un scan (op 01, r32) ou caractère refusé dans un code
        5 -> when (op) {
            0x01 -> "scan en cours sur la radio : arrêtez le scan avant de changer de liste"
            0x03 -> "code d'appel invalide (0-9, A-D, * et # seulement)"
            else -> "réglage refusé (code 5)"
        }
        // r34 : aucun réglage pendant une émission, il pourrait la couper
        6 -> "la radio émet : réessayez une fois l'émission terminée"
        else -> "réglage refusé (code $status)"
    }
}
