/* Fusion PTT : Bluetooth natif de l'UV-K10 Pro (module PHY6235), limité aux réglages simples.
 * D'après le pilote d'essai d'Armel F4HWN (branche uv-k10pro-bt-test) et bt_port.h de F4WAT. Apache 2.0. */
#ifndef DRIVER_BLUETOOTH_H
#define DRIVER_BLUETOOTH_H
#include <stdbool.h>
#include <stdint.h>
extern bool gBtOn;
void BT_Init(void);
void BT_Set(bool on);                 // et l'enregistre
void BT_Poll(void);
void BT_Send(const uint8_t *buf, uint8_t len);
#endif
