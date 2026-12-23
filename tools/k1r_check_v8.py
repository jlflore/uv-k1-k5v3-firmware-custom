#!/usr/bin/env python3
"""Contrôle CI de la migration F4HWN v8 (r33). Échoue si :
 - un contrôle d'émission (TX_freq_check + TX_LOCK) oublie les canaux en écoute seule (RX_ONLY) ;
 - l'édition Fusion perd le spectre intégré ou réactive l'APRS de fond ;
 - l'op 0x01 accepte MyCall, AprsAk, AprsBn ou un menu « N/A »."""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent
errors = []
gates = 0
for p in sorted((root / "App").rglob("*.c")):
    rel = p.relative_to(root).as_posix()
    if re.match(r"App/apps/[^/]+/", rel):      # applis externes : elles passent par app_tx_state()
        continue
    text = p.read_text(encoding="utf-8", errors="replace")
    for m in re.finditer(r"TX_freq_check\([^;{]*?TX_LOCK", text, re.S):
        gates += 1
        start = max(text.rfind("\n", 0, m.start()), 0)
        if "RX_ONLY" not in text[start:m.end()]:
            errors.append(f"{rel}:{text.count(chr(10), 0, m.start()) + 1} : contrôle d'émission sans RX_ONLY")
if gates < 5:
    errors.append(f"{gates} contrôles d'émission trouvés, au moins 5 attendus : revoir ce script")
fusion = next(p for p in json.loads((root / "CMakePresets.json").read_text())["configurePresets"] if p["name"] == "Fusion")
v = fusion["cacheVariables"]
if v.get("ENABLE_SPECTRUM") is not True: errors.append("Fusion : spectre intégré désactivé")
if v.get("ENABLE_FEAT_F4HWN_APRS") is not False: errors.append("Fusion : APRS de fond activé")
app = (root / "App/app/app.c").read_text(encoding="utf-8")
op01 = app[app.index("case 0x01: {"):app.index("case 0x02")]
refused = op01.split("status = 3")[0]
for menu in ("MENU_MY_CALL", "MENU_APRS_ACK", "MENU_APRS_BCN", "MENU_TX_LOCK", "MENU_F_LOCK", "MENU_RESET"):
    if f"case {menu}:" not in refused: errors.append(f"op 0x01 : {menu} n'est pas refusé")
if "MENU_IsUnavailable(id)" not in op01: errors.append("op 0x01 : menus « N/A » non refusés")
if errors:
    print("Migration v8 : ÉCHEC"); [print(" -", e) for e in errors]; sys.exit(1)
print(f"Migration v8 : {gates} contrôles d'émission conformes, options et refus en place")
