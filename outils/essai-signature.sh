#!/bin/bash
# Essai GitHub : un APK « du téléphone » et un APK « de GitHub » s'installent l'un sur l'autre sans perdre les données.
set -euo pipefail
P=fr.jlambert.k1remote.essai; D="${RUNNER_TEMP:-/tmp}/signature"; mkdir -p "$D"
case "$1" in
preparer)
    rm -f signature-commune.txt                                  # clé d'essai : l'empreinte réelle ne s'applique pas ici
    export ANDROID_USER_HOME="$D/telephone"
    ./gradlew --no-daemon -q assembleDebug                       # Gradle crée la clé locale, comme Code on the Go
    cp app/build/outputs/apk/debug/*.apk "$D/telephone.apk"
    # Garde-fou de Gradle : bonne empreinte acceptée, autre empreinte arrêtée
    sh outils/cle-commune.sh | sed -n 's/.*: //p' | head -1 > signature-commune.txt
    env -u CI ./gradlew --no-daemon -q packageDebug --rerun-tasks
    printf '%064d' 0 > signature-commune.txt
    if env -u CI ./gradlew --no-daemon -q packageDebug --rerun-tasks > "$D/garde" 2>&1; then echo "ÉCHEC : autre clé acceptée par Gradle"; exit 1; fi
    grep -q "Clé de signature différente" "$D/garde"; rm signature-commune.txt
    export CLE_SORTIE="$D/CLE_APK.txt"; sh outils/cle-commune.sh; sh outils/cle-commune.sh exporter > /dev/null
    cp "$D/telephone.apk" "$D/github.apk"; bash outils/retirer-signature.sh "$D/github.apk"
    CLE=$(cat "$CLE_SORTIE") bash outils/signer.sh "$D/github.apk"
    # Sauvegarde puis remise de la clé
    A=$(sh outils/cle-commune.sh | sed -n 1p); rm "$ANDROID_USER_HOME/debug.keystore"; sh outils/cle-commune.sh restaurer > /dev/null
    [ "$A" = "$(sh outils/cle-commune.sh | sed -n 1p)" ]; sh outils/cle-commune.sh effacer > /dev/null; [ ! -f "$CLE_SORTIE" ]
    # Témoin : autre clé
    keytool -genkeypair -keystore "$D/autre.jks" -storepass android -keypass android -alias autre -dname CN=autre -keyalg RSA -keysize 2048 -validity 100 2>/dev/null
    cp "$D/github.apk" "$D/autre.apk"; CLE="android:$(base64 -w0 "$D/autre.jks")" bash outils/signer.sh "$D/autre.apk";;
installer)
    lire() { adb shell run-as $P cat files/sauvegardes/essai.k1r shared_prefs/essai.xml | tr -d '\r'; }
    lance() { adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; sleep 6; adb shell pidof $P > /dev/null || { echo "ÉCHEC : l'appli ne démarre pas ($1)"; exit 1; }; }
    adb install "$D/telephone.apk"; lance "téléphone"
    adb shell "run-as $P sh -c 'mkdir -p files/sauvegardes shared_prefs; echo canaux-123 > files/sauvegardes/essai.k1r; echo \"<map><int name=\\\"essai\\\" value=\\\"42\\\" /></map>\" > shared_prefs/essai.xml'"
    V=$(lire); [[ "$V" == *canaux-123*42* ]]
    for a in github telephone github telephone; do
        adb install -r "$D/$a.apk"; [ "$(lire)" = "$V" ] || { echo "ÉCHEC : données perdues ($a)"; exit 1; }; lance "$a"; [ "$(lire)" = "$V" ]
        echo "OK : $a installé par-dessus, réglages et sauvegarde gardés"
    done
    if adb install -r "$D/autre.apk" > "$D/refus" 2>&1; then echo "ÉCHEC : autre clé acceptée"; exit 1; fi
    grep -q UPDATE_INCOMPATIBLE "$D/refus" && echo "OK : une autre clé est bien refusée";;
esac
