# K1 Relais — boîtier Bluetooth ESP32-S3

Passerelle entre la radio (USB, firmware Fusion PTT) et l'appli UV-Kx OPS (Bluetooth chiffré).
Carte : ESP32-S3 DevKitC-1 N16R8, deux ports USB-C.

- `main/main.c` : version **2.0**.
- `binaires/k1-relais-v2.0.bin` : à écrire à l'adresse `0x0` (ESP32-S3). Compilé, jamais encore essayé sur une carte.
- `binaires/k1-relais-v1.9.bin` : version précédente, compilée, jamais essayée.
- `binaires/k1-relais-v1.7.bin` : version précédente.
- `binaires/k1-relais-v1.6.bin` : version précédente, essayée. Son code est au commit dc4531a.
- `test/test_ptt.py` : logique du PTT compilée et essayée sur PC, sans carte.

## Nouveau en 2.0
- Ordinateurs : le boîtier ne réclame plus le chiffrement dès la connexion, il laisse l'appareil le lancer et ne le demande
  qu'après 1,5 s. La connexion rapide est demandée une fois l'association finie, avec une seconde demande plus lente si elle
  est refusée (appareils Apple). But : l'association depuis Chrome sur Mac, qui échouait. À vérifier sur une carte.
- Pendant une association (BOOT), 45 s au lieu de 15 pour accepter la demande de l'ordinateur ou du téléphone.
- Inchangé : aucune trame ne passe tant que la liaison n'est pas chiffrée, et un nouvel appareil n'est accepté qu'après BOOT.

## Nouveau en 1.9 (et 1.8, jamais livrée)
- Un morceau reçu de la radio ne part plus si le téléphone ou la radio a changé entre-temps, même en pleine attente ou à l'instant de l'envoi :
  une ancienne réponse ne peut plus être prise pour celle du nouveau poste.

## Nouveau en 1.7
- Les petits morceaux envoyés par la radio sont regroupés (3 ms au plus) avant de partir en Bluetooth : moins de
  paquets, moins de retard sur l'écran et le spectre.
- Bluetooth 2M et paquets longs, si le téléphone les connaît.

## Nouveau en 1.6
- Le PTT ne passe plus par la file des commandes : seul le dernier ordre compte.
- « Relâché » passe avant tout le reste, et est répété jusqu'à ce que l'USB l'accepte ou que la radio change.
- « Maintenu » de plus de 0,3 s, ou antérieur à un « relâché » : jeté.
- Téléphone déconnecté : ses commandes en attente sont jetées et la radio reçoit « relâché ».
- L'autorisation d'écrire les canaux (appui sur BOOT) se ferme si la radio est débranchée ou remplacée.

## Compiler
ESP-IDF 5.3.2 (GCC 13.2.0_20240530) :

    idf.py build
    cd build && python -m esptool --chip esp32s3 merge_bin -o k1-relais.bin --flash_mode dio --flash_size 4MB --flash_freq 80m @flash_args

## Licences
`components/led_strip` et `components/usb_host_cdc_acm` : Espressif, Apache 2.0. Police de `font6x8.c` : F4HWN, Apache 2.0.
