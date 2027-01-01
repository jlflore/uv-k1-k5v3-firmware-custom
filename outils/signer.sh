#!/bin/bash
# GitHub : signe un APK avec le secret CLE_APK (« motdepasse:base64 »), puis contrôle l'empreinte commune. $1 = APK
set -euo pipefail
[ -n "${CLE:-}" ] || { echo "CLE absente"; exit 2; }
export MDP="${CLE%%:*}"; umask 077; K=$(mktemp); trap 'rm -f "$K" "$1.aligne" "$1.idsig"' EXIT
printf '%s' "${CLE#*:}" | tr -d '\n\r ' | base64 -d > "$K"
ALIAS=$(LC_ALL=C keytool -J-Duser.language=en -list -v -keystore "$K" -storepass:env MDP 2>/dev/null | sed -n 's/^Alias name: *//p' | head -1)
[ -n "$ALIAS" ] || { echo "::error::Secret CLE_APK illisible"; exit 1; }
BT=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
"$BT/zipalign" -f -p 4 "$1" "$1.aligne"; mv "$1.aligne" "$1"
"$BT/apksigner" sign --ks "$K" --ks-key-alias "$ALIAS" --ks-pass env:MDP --key-pass env:MDP --min-sdk-version 24 "$1"
E=$("$BT/apksigner" verify --print-certs --min-sdk-version 24 "$1" | sed -n 's/.*certificate SHA-256 digest: *//p' | head -1 | tr a-f A-F)
echo "Empreinte : $E"
# Clé livrée dans les sources de Code on the Go : tout le monde l'a
[ "$E" != C0EA08321FBA1A9D518075FF4DEE0D12249C80C42B6B625DE05E1CE8A0963D64 ] || { echo "::error::Cette clé est publique : rien n'est publié"; exit 1; }
if [ -s signature-commune.txt ]; then
    V=$(tr a-f A-F < signature-commune.txt | tr -cd '0-9A-F')
    [ "$E" = "$V" ] || { echo "::error::L'APK n'a pas la signature commune : rien n'est publié"; exit 1; }
fi
