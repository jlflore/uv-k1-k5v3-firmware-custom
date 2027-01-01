#!/usr/bin/env python3
"""Contrôle CI (r34) : tout fichier .c contenant un ajout K1R doit être réellement compilé.
La coupure des voyants du furtif est restée sans effet jusqu'à la r33, écrite dans bk4819.c alors
que la radio utilise bk4829.c. Usage : k1r_check_compiled.py <compile_commands.json>"""
import json, pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent.parent
built = {e["file"].replace("\\", "/") for e in json.loads(pathlib.Path(sys.argv[1]).read_text())}
ours = [p for d in ("App", "Core") for p in (root / d).rglob("*.c")
        if "external" not in p.parts and re.search(r"K1R|K1 Remote", p.read_text(encoding="utf-8", errors="replace"))]
# Options désactivées dans Fusion : ces deux fichiers gardent nos ajouts pour les autres éditions.
OPTIONAL = {"App/app/aprs.c", "App/app/spectrum.c"}
missing = sorted(str(p.relative_to(root)) for p in ours if not any(f.endswith("/" + p.relative_to(root).as_posix()) for f in built)  # la CI compile dans Docker, à un autre chemin
                
                 and p.relative_to(root).as_posix() not in OPTIONAL)
if missing: print("Fichiers K1R non compilés :"); [print(" -", m) for m in missing]; sys.exit(1)
print(f"{len(ours)} fichiers K1R, tous compilés")
