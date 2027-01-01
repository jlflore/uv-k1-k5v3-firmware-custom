/* Fusion PTT : Bluetooth natif de l'UV-K10 Pro (module PHY6235), limité aux réglages simples.
 * Pilote d'après Armel F4HWN (branche uv-k10pro-bt-test) et Johan Denoyer F4WAT (apps/bt_port.h).
 * Licence Apache 2.0.
 *
 * Le module ne demande ni code ni association : n'importe qui à portée peut se connecter. Rien de ce qui
 * émet, efface ou change les protections ne passe donc ici : ni PTT, ni touches, ni 0x0D, ni écriture de canal.
 * Il se fige si la radio parle pendant qu'il traite une écriture : on ne lit la demande que 90 ms après son
 * dernier octet, et la radio n'envoie jamais que la réponse à une demande. */
#include "driver/bluetooth.h"
#include "py32f0xx.h"
#include "driver/bk4819.h"
#include "driver/keyboard.h"
#include "driver/py25q16.h"
#include "scheduler.h"
#include "settings.h"

#define QUIET_10MS 9u
bool gBtOn;
static uint8_t  ring[64];
static uint8_t  rd, seen;
static uint32_t since;

static uint8_t Head(void) { return (uint8_t)(sizeof(ring) - DMA1_Channel1->CNDTR) & (sizeof(ring) - 1u); }

/* Tout est réglé à chaque allumage, et le canal DMA rendu à l'extinction : l'appli KISS BT se sert du même
 * module, et refuse de démarrer si ce canal est pris. */
static void Power(bool on)
{
    BK4819_K10SetSupply(BK4819_K10_BT_EN, false);
    DMA1_Channel1->CCR = 0;
    GPIOB->MODER &= ~0x00F00000u;                // PB10 n'est une sortie que module alimenté
    if (!on) return;

    SYSTEM_DelayMs(300);                         // sinon un module figé le reste après un redémarrage de la radio
    BK4819_K10SetSupply(BK4819_K10_BT_EN, true);
    SYSTEM_DelayMs(200);
    RCC->APBENR2 |= RCC_APBENR2_SYSCFGEN;
    RCC->APBENR1 |= RCC_APBENR1_USART3EN;
    RCC->AHBENR  |= RCC_AHBENR_DMAEN;
    GPIOB->AFR[1] = (GPIOB->AFR[1] & ~0x0000FF00u) | 0x00004400u;
    GPIOB->PUPDR  = (GPIOB->PUPDR & ~0x00F00000u) | 0x00500000u;
    SYSCFG->CFGR3 = (SYSCFG->CFGR3 & ~0x3Fu) | 0x0Bu;          // canal 1 : réception USART3
    USART3->BRR = 417u;                                       // 48 MHz / 115200
    USART3->CR3 = USART_CR3_DMAR;
    USART3->CR1 = USART_CR1_UE | USART_CR1_TE | USART_CR1_RE;
    DMA1_Channel1->CPAR  = (uint32_t)&USART3->DR;
    DMA1_Channel1->CMAR  = (uint32_t)ring;
    DMA1_Channel1->CNDTR = sizeof(ring);
    DMA1_Channel1->CCR   = 0x20A1u;
    GPIOB->MODER |= 0x00A00000u;
    rd = seen = 0;
}

void BT_Init(void)
{
    uint8_t rec[2];
    PY25Q16_ReadBuffer(K10_BT_ADDR, rec, sizeof(rec));
    gBtOn = rec[1] == K10_BT_MAGIC && rec[0] == 1u;
    Power(gBtOn);
}

void BT_Set(bool on)
{
    const uint8_t rec[2] = { on, K10_BT_MAGIC };
    if (on == gBtOn) return;
    gBtOn = on;
    Power(on);
    PY25Q16_WriteBuffer(K10_BT_ADDR, rec, sizeof(rec), false);
}

void BT_Send(const uint8_t *buf, uint8_t len)
{
    while (len--) {
        for (uint32_t t = 20000u; t && !(USART3->SR & USART_SR_TXE); t--) {}
        USART3->DR = *buf++;
    }
}

void BT_Poll(void)
{
    if (!gBtOn) return;
    const uint8_t  h = Head();
    const uint32_t now = SCHEDULER_GetTick10ms();
    if (h != seen) { seen = h; since = now; return; }
    if (rd == h || now - since < QUIET_10MS) return;
    // Une demande entière : AA 55 08 n octets contrôle
    uint8_t f[14], n = 0;
    while (rd != h && n < sizeof(f)) { f[n++] = ring[rd]; rd = (rd + 1u) & (sizeof(ring) - 1u); }
    rd = h;
    KEYBOARD_BtCommand(f, n);
}
