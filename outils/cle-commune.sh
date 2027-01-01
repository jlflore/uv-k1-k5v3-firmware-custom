#!/bin/sh
# Clé de signature commune au téléphone (Code on the Go) et à GitHub. À lancer dans le terminal de Code on the Go.
#   sh outils/cle-commune.sh              montre l'empreinte de la clé locale (rien n'est écrit)
#   sh outils/cle-commune.sh exporter     prépare la valeur du secret CLE_APK, qui sert aussi de sauvegarde
#   sh outils/cle-commune.sh effacer      efface ce fichier une fois le secret posé et la sauvegarde rangée
#   sh outils/cle-commune.sh restaurer    remet la clé depuis ce fichier (Code on the Go réinstallé, autre machine)
# La clé elle-même n'est jamais affichée.
set -eu
DOSSIER="${ANDROID_USER_HOME:-$HOME/.android}"; CLE="$DOSSIER/debug.keystore"
SORTIE="${CLE_SORTIE:-/sdcard/Download/CLE_APK.txt}"
# Clé publique livrée dans les sources de Code on the Go : tout le monde l'a, elle ne protège rien
PUBLIQUE=C0EA08321FBA1A9D518075FF4DEE0D12249C80C42B6B625DE05E1CE8A0963D64
KT=keytool
command -v keytool >/dev/null 2>&1 || for d in "${JAVA_HOME:-/x}" "${PREFIX:-/x}"/lib/jvm/*; do [ -x "$d/bin/keytool" ] && KT="$d/bin/keytool"; done
empreinte() { LC_ALL=C "$KT" -J-Duser.language=en -list -v -keystore "$1" -storepass android 2>/dev/null | sed -n 's/.*SHA256: *//p' | head -1 | tr -d ': \r'; }
controle() {
    E=$(empreinte "$1"); [ ${#E} = 64 ] || { echo "Clé illisible : $1"; exit 1; }
    [ "$E" != "$PUBLIQUE" ] || { echo "Cette clé est publique (sources de Code on the Go) : ne pas l'utiliser."; exit 1; }
}
case "${1:-voir}" in
voir)
    [ -f "$CLE" ] || { echo "Pas de clé locale ($CLE). Compilez l'appli une première fois."; exit 1; }
    controle "$CLE"; echo "Empreinte SHA-256 (pas un secret) : $E"; echo "Début affiché dans l'appli, Préférences : $(echo "$E" | cut -c1-8)";;
exporter)
    [ -f "$CLE" ] || { echo "Pas de clé locale ($CLE)."; exit 1; }
    controle "$CLE"; umask 077
    { printf 'android:'; base64 "$CLE" | tr -d '\n\r'; } > "$SORTIE"
    echo "Écrit : $SORTIE"; echo "Empreinte : $E"
    echo "1. Copiez tout son contenu dans le secret CLE_APK du dépôt GitHub."
    echo "2. Gardez-en une copie dans votre gestionnaire de mots de passe : sans cette clé, plus de mise à jour possible."
    echo "3. Puis : sh outils/cle-commune.sh effacer";;
effacer) rm -f "$SORTIE"; echo "Effacé : $SORTIE. Videz aussi la corbeille du téléphone s'il y en a une.";;
restaurer)
    [ -f "$SORTIE" ] || { echo "Placez d'abord la sauvegarde ici : $SORTIE"; exit 1; }
    mkdir -p "$DOSSIER"; umask 077; T="$CLE.nouvelle"; trap 'rm -f "$T"' EXIT
    tr -d '\n\r ' < "$SORTIE" | sed 's/^[^:]*://' | base64 -d > "$T"; controle "$T"
    if [ -f "$CLE" ]; then
        [ "$(empreinte "$CLE")" != "$E" ] || { echo "Cette clé est déjà en place : $E"; exit 0; }
        cp "$CLE" "$CLE.avant-$(date +%Y%m%d%H%M%S)"
    fi
    mv "$T" "$CLE"; echo "Clé remise : $E";;
*) echo "voir | exporter | effacer | restaurer"; exit 1;;
esac
