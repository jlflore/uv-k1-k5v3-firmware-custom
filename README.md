# UV-Kx OPS dans le navigateur

Les écrans de l'appli Android, avec une radio simulée (UV-K10 Pro ou UV-K1) ou une vraie radio. Banc d'essai des
nouveaux écrans avant de les coder sur Android.

- `protocole.js` : trames, état, réglages, canaux, spectre. `radio.js` : radio simulée. `liaisons.js` : câble USB
  (Web Serial, WebUSB) et boîtier K1 Relais (Web Bluetooth). `appli.js` : écrans. `banc.js` : banc d'essai.
- `catalogue.js` est produit depuis `RadioMenu.kt` : mêmes réglages et libellés que l'appli.
- Vraie radio : Chrome ou Edge, firmware Fusion PTT 0.95.043 ou plus. Jamais essayé sur un vrai poste.
- Essais : `node outils/essai.js` ; `outils/ui.py` et `outils/ports.py` (Playwright, page servie sur le port 8123).

Firmware d'origine : F4HWN (Armel), Apache 2.0.
