/* Copyright 2023 Dual Tachyon
 * https://github.com/DualTachyon
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 *     Unless required by applicable law or agreed to in writing, software
 *     distributed under the License is distributed on an "AS IS" BASIS,
 *     WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *     See the License for the specific language governing permissions and
 *     limitations under the License.
 */

#include "scheduler.h"
#include "app/chFrScanner.h"
#ifdef ENABLE_FMRADIO_EMBEDDED
    #include "app/fm.h"
#endif
#include "app/scanner.h"
#include "audio.h"
#include "functions.h"
#include "helper/battery.h"
#include "misc.h"
#include "settings.h"

#include "driver/backlight.h"
#include "driver/gpio.h"
#ifdef ENABLE_FEAT_F4HWN_K5VIEWER
#include "driver/keyboard.h"
#include "driver/bk4819.h"
#include "driver/system.h"
#include "k5viewer.h"
#include "py32f0xx.h"
#endif

#define DECREMENT(cnt) \
    do {               \
        if (cnt > 0)   \
            cnt--;     \
    } while (0)

#define DECREMENT_AND_TRIGGER(cnt, flag) \
    do {                                 \
        if (cnt > 0)                     \
            if (--cnt == 0)              \
                flag = true;             \
    } while (0)

static volatile uint32_t gGlobalSysTickCounter;

#if defined(ENABLE_FEAT_F4HWN_OVERLAY_APPS) || defined(ENABLE_FEAT_F4HWN_K5VIEWER)
uint32_t SCHEDULER_GetTick10ms(void)
{
    return gGlobalSysTickCounter;
}
#endif

// we come here every 10ms
#ifdef ENABLE_FEAT_F4HWN_K5VIEWER
/* K1 Remote (r34) : garde d'émission. Les délais du PTT à distance (0,9 s et 30 s) et la durée
 * maximale (TOT) sont appliqués par la boucle principale. Si celle-ci se fige pendant une émission,
 * rien ne couperait la porteuse. Ici, dans l'interruption d'horloge : 4 s sans passage de la boucle
 * en émission coupent l'étage d'émission, puis redémarrent la radio. Une attente voulue (tonalités
 * DTMF) appelle K1R_TxLoopAlive(). Limite : sans effet si les interruptions sont elles-mêmes
 * bloquées ; HardFault_Handler couvre le cas d'une erreur matérielle. */
#define K1R_TX_STALL_10MS 400u
static volatile uint16_t k1rTxStall = 0;

void K1R_TxLoopAlive(void)
{
    k1rTxStall = 0;
}

// Attente pendant une émission (codes DTMF) : la garde est réarmée, et les trames du téléphone
// continuent d'être lues ; sans cela, un code de plus de 0,9 s ferait expirer le PTT à distance.
bool gK1R_TxStartCode = false;         // code de début en cours (dtmf.c) : un relâché l'interrompt

bool K1R_TxCodeStopped(void)
{
    return KEYBOARD_RemoteTxExpired() || (gK1R_TxStartCode && KEYBOARD_RemoteTxReleased());
}

void K1R_TxDelayMs(uint32_t ms)
{
    while (ms > 0u && !K1R_TxCodeStopped()) {
        const uint32_t part = ms > 20u ? 20u : ms;
        SYSTEM_DelayMs(part);
        ms -= part;
        k1rTxStall = 0;
        K5VIEWER_ParseInput();
    }
}

void K1R_TxEmergencyReset(void)
{
    __disable_irq();
    BK4819_EmergencyTxOff();
    NVIC_SystemReset();
}

extern volatile bool gK1R_PaMayBeOn;   // bk4829.c
static void K1R_TxGuardTick10ms(void)
{
    // Étage d'émission déjà coupé (durée maximale atteinte, PTT encore tenu) : rien à protéger, et
    // une longue opération en mémoire flash ne doit pas provoquer de redémarrage.
    if (gCurrentFunction != FUNCTION_TRANSMIT || !gK1R_PaMayBeOn)
        k1rTxStall = 0;
    else if (++k1rTxStall > K1R_TX_STALL_10MS)
        K1R_TxEmergencyReset();
}
#endif

void SysTick_Handler(void)
{
    gGlobalSysTickCounter++;

#ifdef ENABLE_FEAT_F4HWN_K5VIEWER
    K1R_TxGuardTick10ms();
    // K1 Remote : relâche le PTT à distance faute de nouvelles (dans l'interruption,
    // donc aussi pendant les applis et tous les écrans)
    KEYBOARD_RemotePttTick10ms();
#endif
    
    gNextTimeslice = true;

    if ((gGlobalSysTickCounter % 50) == 0) {
        gNextTimeslice_500ms = true;

#ifdef ENABLE_FEAT_F4HWN
        DECREMENT_AND_TRIGGER(gVfoSaveCountdown_10ms, gScheduleVfoSave);
        DECREMENT_AND_TRIGGER(gTxTimerCountdownAlert_500ms - ALERT_TOT * 2, gTxTimeoutReachedAlert);
        #ifdef ENABLE_FEAT_F4HWN_RX_TX_TIMER
            DECREMENT(gRxTimerCountdown_500ms);
        #endif
#endif
        
        DECREMENT_AND_TRIGGER(gTxTimerCountdown_500ms, gTxTimeoutReached);
        DECREMENT(gSerialConfigCountDown_500ms);
    }

    if ((gGlobalSysTickCounter & 3) == 0)
        gNextTimeslice40ms = true;

#ifdef ENABLE_NOAA
    DECREMENT(gNOAACountdown_10ms);
#endif

    DECREMENT(gFoundCDCSSCountdown_10ms);

    DECREMENT(gFoundCTCSSCountdown_10ms);

    if (gCurrentFunction == FUNCTION_FOREGROUND)
        DECREMENT_AND_TRIGGER(gBatterySaveCountdown_10ms, gSchedulePowerSave);

    if (gCurrentFunction == FUNCTION_POWER_SAVE)
        DECREMENT_AND_TRIGGER(gPowerSave_10ms, gPowerSaveCountdownExpired);

    if (gScanStateDir == SCAN_OFF && !gCssBackgroundScan && gEeprom.DUAL_WATCH != DUAL_WATCH_OFF)
        if (gCurrentFunction != FUNCTION_MONITOR && gCurrentFunction != FUNCTION_TRANSMIT && gCurrentFunction != FUNCTION_RECEIVE)
            DECREMENT_AND_TRIGGER(gDualWatchCountdown_10ms, gScheduleDualWatch);

#ifdef ENABLE_NOAA
    if (gScanStateDir == SCAN_OFF && !gCssBackgroundScan && gEeprom.DUAL_WATCH == DUAL_WATCH_OFF)
        if (gIsNoaaMode && gCurrentFunction != FUNCTION_MONITOR && gCurrentFunction != FUNCTION_TRANSMIT)
            if (gCurrentFunction != FUNCTION_RECEIVE)
                DECREMENT_AND_TRIGGER(gNOAA_Countdown_10ms, gScheduleNOAA);
#endif

    if (gScanStateDir != SCAN_OFF)
        if (gCurrentFunction != FUNCTION_MONITOR && gCurrentFunction != FUNCTION_TRANSMIT)
            DECREMENT_AND_TRIGGER(gScanPauseDelayIn_10ms, gScheduleScanListen);

#ifdef ENABLE_FEAT_F4HWN_SCAN_FASTER
    // Scan stall watchdog: if the scan-resume countdown has expired
    // (gScanPauseDelayIn_10ms == 0) but no resume was actually scheduled
    // (gScheduleScanListen == false) and no real reception is happening
    // (squelch closed -> green LED off, not in RX/TX/MONITOR), the scan
    // loop is stuck. Force a resume after this many 10ms ticks. The
    // gScanPauseDelayIn_10ms == 0 guard ensures we never override the
    // user-configured ScnRev (SCAN_RESUME_MODE) pause: while that pause
    // is decrementing, the watchdog stays asleep.
    #define SCAN_FAST_STALL_WATCHDOG_10ms  25   // 250 ms
    static uint16_t scanFastStallCounter;

    if (gSetting_set_scn
        && gScanStateDir != SCAN_OFF
        && gScanPauseDelayIn_10ms == 0
        && !gScheduleScanListen
        && !g_SquelchLost
        && gCurrentFunction != FUNCTION_RECEIVE
        && gCurrentFunction != FUNCTION_TRANSMIT
        && gCurrentFunction != FUNCTION_MONITOR)
    {
        if (++scanFastStallCounter >= SCAN_FAST_STALL_WATCHDOG_10ms) {
            scanFastStallCounter = 0;
            gScheduleScanListen  = true;
        }
    }
    else
    {
        scanFastStallCounter = 0;
    }
#endif

    DECREMENT_AND_TRIGGER(gTailNoteEliminationCountdown_10ms, gFlagTailNoteEliminationComplete);

#ifdef ENABLE_VOICE
    DECREMENT_AND_TRIGGER(gCountdownToPlayNextVoice_10ms, gFlagPlayQueuedVoice);
#endif

#ifdef ENABLE_FMRADIO_EMBEDDED
    if (gFM_ScanState != FM_SCAN_OFF && gCurrentFunction != FUNCTION_MONITOR)
        if (gCurrentFunction != FUNCTION_TRANSMIT && gCurrentFunction != FUNCTION_RECEIVE)
            DECREMENT_AND_TRIGGER(gFmPlayCountdown_10ms, gScheduleFM);
#endif

#ifdef ENABLE_VOX
    DECREMENT(gVoxStopCountdown_10ms);
#endif

    DECREMENT(boot_counter_10ms);
}
