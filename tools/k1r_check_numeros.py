#!/usr/bin/env python3
"""Aucun menu ajouté par Fusion PTT ne doit décaler les numéros du F4HWN d'origine : liste comparée à menus_f4hwn_k10.txt."""
import re, sys
from pathlib import Path
root = Path(__file__).resolve().parent.parent
ref = (root / 'tools/k1r_emu/menus_f4hwn_k10.txt').read_text().split('\n')
ref = [x for x in ref if x]
names = [n for n in re.findall(r'^\s*MENU_ITEM\("([^"]+)"', (root / 'App/ui/menu_list.def').read_text(), re.M)]
known = [n for n in names if n in ref]
first_extra = names.index('BlueTh')
ok = known == ref and first_extra == len(names) - 1
print('numéros d\'origine :', 'conformes' if ok else 'DÉCALÉS', f'({len(ref)} menus, puis BlueTh)')
sys.exit(0 if ok else 1)
