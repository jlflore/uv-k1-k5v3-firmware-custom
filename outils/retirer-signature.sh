#!/bin/bash
# Retire toute signature d'un APK : il ne peut plus être installé tant qu'il n'est pas signé de nouveau. $1 = APK
set -euo pipefail
T=$(mktemp -d); echo > "$T/vide.txt"
zip -q -j "$1" "$T/vide.txt"; zip -q -d "$1" vide.txt                    # réécrit l'archive : le bloc de signature v2/v3 disparaît
zip -q -d "$1" 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/MANIFEST.MF' > /dev/null 2>&1 || true
! grep -aq "APK Sig Block 42" "$1"
