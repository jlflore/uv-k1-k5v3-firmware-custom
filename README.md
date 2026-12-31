# K1 Relais — boîtier Bluetooth ESP32-S3

Passerelle entre la radio (USB, firmware Fusion PTT) et l'appli UV-Kx OPS (Bluetooth chiffré).
Carte : ESP32-S3 DevKitC-1 N16R8, deux ports USB-C.

- `main/main.c` : version **1.5**.
- `binaires/k1-relais-v1.5.bin` : fichier installé sur le boîtier, à écrire à l'adresse `0x0`.

Le code 1.5 a été reconstitué le 31/12/2026, puis recompilé : l'image de l'application est identique
au binaire ci-dessus, sauf la date de compilation et les empreintes qui en dépendent.

## Compiler
ESP-IDF 5.3.2 (GCC 13.2.0_20240530) :

    idf.py build
    cd build && python -m esptool --chip esp32s3 merge_bin -o k1-relais.bin --flash_mode dio --flash_size 4MB --flash_freq 80m @flash_args

## À corriger en 1.6
- Envoyer « relâché » (`AA 55 06 00 A5`) à la radio dès que le téléphone se déconnecte.
- Jeter les commandes encore en file à ce moment-là (`s_ble_gen` ne vide que le sens radio -> téléphone).
En attendant, le firmware r34 coupe l'émission après 0,9 s sans nouvelles du téléphone.

## Licences
`components/led_strip` et `components/usb_host_cdc_acm` : Espressif, Apache 2.0. Police de `font6x8.c` : F4HWN, Apache 2.0.
