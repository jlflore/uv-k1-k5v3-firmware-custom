/*
 * K1 Relais — passerelle USB (Quansheng UV-K1 / F4HWN) <-> Bluetooth LE
 * pour l'application K1 Remote.
 *
 * Carte : ESP32-S3 DevKitC-1 N16R8 (clone YD, deux USB-C).
 *   - port « COM » (CH343) : alimentation par batterie externe + programmation
 *   - port « USB » (USB natif de l'ESP32-S3) : la radio K1
 *
 * Bluetooth : service type « Nordic UART » (NUS)
 *   6E400001-B5A3-F393-E0A9-E50E24DCCA9E  service
 *   6E400002-...  RX  (téléphone -> radio) : write / write without response
 *   6E400003-...  TX  (radio -> téléphone) : notify
 *   6E400004-...  état (read / notify) : 1 octet, bit0 = radio branchée
 *
 *   6E400005-...  commande (write, liaison chiffrée) : [0x01, n] intensité LED
 *                 0 = éteinte, 1 = faible, 2 = normale (mémorisée)
 *                 [0x02, m] veille après m minutes sans radio (0 = jamais, mémorisé)
 *
 * Veille : sans radio pendant le délai choisi (10 min par défaut), le boîtier
 * coupe le Bluetooth et s'endort profondément. Il se réveille tout seul quand on
 * allume ou branche la radio (sa ligne USB D+ remonte), ou par un appui sur BOOT.
 *
 * LED RGB (GPIO48) : éclat rouge = en attente, bleu = téléphone sans radio,
 *                    orange = radio sans téléphone, vert = tout est prêt,
 *                    violet clignotant = appairage ouvert.
 *
 * Sécurité : liaison chiffrée (LE Secure Connections) et appairée.
 * Un nouveau téléphone ne peut s'appairer que si aucun n'est encore
 * enregistré, ou pendant 2 minutes après un appui sur BOOT.
 * Aucune donnée ne circule tant que la liaison n'est pas chiffrée.
 * Écran OLED SSD1306 I2C facultatif : SDA = GPIO8, SCL = GPIO9.
 */

#include <stdio.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "freertos/stream_buffer.h"
#include "esp_log.h"
#include "nvs_flash.h"
#include "usb/usb_host.h"
#include "usb/cdc_acm_host.h"
#include "led_strip.h"
#include "driver/i2c_master.h"
#include "driver/gpio.h"
#include "nvs.h"
#include "esp_timer.h"
#include "esp_random.h"
#include "esp_sleep.h"
#include "driver/rtc_io.h"

#include "nimble/nimble_port.h"
#include "nimble/nimble_port_freertos.h"
#include "host/ble_hs.h"
#include "host/util/util.h"
#include "services/gap/ble_svc_gap.h"
#include "services/gatt/ble_svc_gatt.h"
#include "host/ble_store.h"

void ble_store_config_init(void);

#define FW_VERSION      "2.0"
#define DEVICE_NAME     "K1 Relais"
#define LED_GPIO        48
#define OLED_SDA        8
#define OLED_SCL        9
#define OLED_ADDR       0x3C
#define BOOT_GPIO       0
#define PAIR_WINDOW_US  (120LL * 1000 * 1000)

static const char *TAG = "k1relais";

/* ---------- état partagé ---------- */
static volatile bool s_radio = false;          // radio K1 ouverte en USB
static volatile bool s_phone = false;          // téléphone connecté en BLE
static volatile bool s_notify = false;         // notifications TX activées
static volatile bool s_secure = false;         // liaison chiffrée et autorisée
static volatile uint8_t s_led_level = 1;       // 0 éteinte, 1 faible, 2 normale
static volatile uint8_t s_sleep_min = 10;      // veille après N minutes sans radio (0 = jamais)
static volatile int64_t s_radio_gone_at = 0;   // depuis quand la radio est absente (µs)
static volatile int64_t s_pair_until = 0;      // fin de la fenêtre d'appairage (µs)
static int s_bonds_at_connect = 0;
static volatile int64_t s_connected_at = 0;    // début de la connexion en cours (µs)
static volatile uint32_t s_passkey = 0;        // code d'association affiché sur l'écran (0 = aucun)
static volatile uint32_t s_rx_bytes = 0;       // radio -> téléphone
static volatile uint32_t s_tx_bytes = 0;       // téléphone -> radio
static uint16_t s_conn = BLE_HS_CONN_HANDLE_NONE;
static uint16_t s_mtu = 23;
static uint16_t s_tx_handle, s_state_handle;

static cdc_acm_dev_hdl_t s_cdc = NULL;
static SemaphoreHandle_t s_cdc_gone;
static SemaphoreHandle_t s_cdc_lock;           // protège s_cdc : pas de fermeture pendant une émission USB
static volatile uint32_t s_usb_gen = 0;        // génération de session USB (change à chaque débranchement)
static volatile uint32_t s_ble_gen = 0;        // génération de connexion téléphone (change à chaque déconnexion)
/* PTT (1.6) : hors de la file des commandes. Seul le dernier ordre compte, rien ne s'accumule. */
static volatile uint32_t s_off_seq = 0;        // « relâché » reçus du téléphone
static volatile uint32_t s_on_seq = 0;         // « maintenu » reçus
static volatile uint32_t s_on_off = 0;         // s_off_seq quand le dernier « maintenu » est arrivé
static volatile uint32_t s_on_phone = 0;       // connexion d'où il vient
static volatile int64_t s_on_at = 0;           // et quand
static volatile bool s_ptt_stuck = false;      // l'USB refuse un « relâché » : « maintenu » refusés en attendant
#define GATHER_US (3LL * 1000)                 // regroupement radio -> téléphone (1.7)
#define PTT_FRESH_US (300LL * 1000)            // un « maintenu » plus vieux ne part plus (le téléphone en envoie toutes les 200 ms)
static volatile uint32_t s_drop_to_phone = 0;  // morceaux radio -> téléphone perdus (buffer plein)
static volatile uint32_t s_drop_to_radio = 0;  // écritures téléphone -> radio refusées (buffer plein)
static StreamBufferHandle_t s_to_phone;        // radio -> BLE
static StreamBufferHandle_t s_to_radio;        // BLE -> radio

/* =====================================================================
 *  USB hôte : radio K1 (CDC-ACM)
 * ===================================================================== */

static bool usb_rx_cb(const uint8_t *data, size_t len, void *arg)
{
    if (s_phone && s_notify && s_secure) {
        // Tout ou rien : jamais de morceau tronqué (le téléphone resynchronise sur les trames entières)
        if (xStreamBufferSpacesAvailable(s_to_phone) >= len) xStreamBufferSend(s_to_phone, data, len, 0);
        else s_drop_to_phone++;
    }
    s_rx_bytes += len;
    return true;
}

static void usb_event_cb(const cdc_acm_host_dev_event_data_t *ev, void *arg)
{
    switch (ev->type) {
    case CDC_ACM_HOST_DEVICE_DISCONNECTED:
        ESP_LOGI(TAG, "radio débranchée");
        s_radio = false;
        xSemaphoreGive(s_cdc_gone);
        break;
    case CDC_ACM_HOST_ERROR:
        ESP_LOGW(TAG, "erreur USB %d", ev->data.error);
        break;
    default:
        break;
    }
}

static void usb_lib_task(void *arg)
{
    while (1) {
        uint32_t flags;
        usb_host_lib_handle_events(portMAX_DELAY, &flags);
        if (flags & USB_HOST_LIB_EVENT_FLAGS_NO_CLIENTS) {
            usb_host_device_free_all();
        }
    }
}

static void notify_state(void);

static void radio_task(void *arg)
{
    const usb_host_config_t host_cfg = {
        .skip_phy_setup = false,
        .intr_flags = ESP_INTR_FLAG_LEVEL1,
    };
    ESP_ERROR_CHECK(usb_host_install(&host_cfg));
    xTaskCreate(usb_lib_task, "usb_lib", 4096, NULL, 10, NULL);
    ESP_ERROR_CHECK(cdc_acm_host_install(NULL));

    const cdc_acm_host_device_config_t dev_cfg = {
        .connection_timeout_ms = 1000,
        .out_buffer_size = 512,
        .in_buffer_size = 512,
        .event_cb = usb_event_cb,
        .data_cb = usb_rx_cb,
        .user_arg = NULL,
    };

    while (1) {
        cdc_acm_dev_hdl_t h = NULL;
        // Vidé AVANT l'ouverture : un débranchement pendant la configuration n'est plus perdu
        xSemaphoreTake(s_cdc_gone, 0);
        if (cdc_acm_host_open(CDC_HOST_ANY_VID, CDC_HOST_ANY_PID, 0, &dev_cfg, &h) != ESP_OK) {
            continue;   // pas de radio : on réessaie (le délai d'attente fait la pause)
        }
        ESP_LOGI(TAG, "radio branchée");
        cdc_acm_line_coding_t lc = {
            .dwDTERate = 38400, .bCharFormat = 0, .bParityType = 0, .bDataBits = 8,
        };
        cdc_acm_host_line_coding_set(h, &lc);           // sans effet sur un port virtuel, mais poli
        cdc_acm_host_set_control_line_state(h, true, true);
        xSemaphoreTake(s_cdc_lock, portMAX_DELAY);
        s_cdc = h;
        xSemaphoreGive(s_cdc_lock);
        s_radio = true;
        s_radio_gone_at = 0;
        notify_state();

        xSemaphoreTake(s_cdc_gone, portMAX_DELAY);      // attend le débranchement
        s_radio_gone_at = esp_timer_get_time();
        xSemaphoreTake(s_cdc_lock, portMAX_DELAY);   // attend la fin d'une émission USB en cours
        s_cdc = NULL;
        s_usb_gen++;                                  // sous le verrou : voir to_radio_task
        xSemaphoreGive(s_cdc_lock);
        cdc_acm_host_close(h);
        /* Pas de xStreamBufferReset() ici : il échoue (sans rien vider) quand to_radio_task attend
         * sur le buffer. La génération a changé : c'est to_radio_task qui vide lui-même. */
        notify_state();
    }
}

/* Envoi à la radio, sous verrou. [gen] : session USB d'où vient la commande ; une commande lue avant
 * un débranchement ne part jamais vers la radio rebranchée entre-temps. [phone] : connexion du téléphone
 * qui l'a donnée ; coupée depuis, la commande ne part pas non plus (1.6). */
static bool radio_send(const uint8_t *buf, size_t n, uint32_t gen, uint32_t phone)
{
    bool ok = false;
    xSemaphoreTake(s_cdc_lock, portMAX_DELAY);
    cdc_acm_dev_hdl_t h = s_cdc;
    if (gen == s_usb_gen && phone == s_ble_gen && h && s_radio && cdc_acm_host_data_tx_blocking(h, buf, n, 500) == ESP_OK) {
        s_tx_bytes += n;
        ok = true;
    }
    xSemaphoreGive(s_cdc_lock);
    return ok;
}

/* Téléphone -> radio.
 * 1.6 : « relâché » passe avant tout le reste et est répété jusqu'à ce que l'USB le prenne. « Maintenu »
 * ne part que s'il est récent et si aucun « relâché » n'est arrivé depuis. Quand le téléphone se déconnecte,
 * ses commandes en file sont jetées et la radio reçoit « relâché » si un « maintenu » lui a été envoyé. */
static void to_radio_task(void *arg)
{
    static const uint8_t PTT_ON[5]  = { 0xAA, 0x55, 0x06, 0x01, 0xA4 };
    static const uint8_t PTT_OFF[5] = { 0xAA, 0x55, 0x06, 0x00, 0xA5 };
    uint8_t buf[256];
    uint32_t gen = s_usb_gen, phone = s_ble_gen, off_done = s_off_seq, on_done = s_on_seq;
    bool held = false, need_off = false;
    while (1) {
        if (gen != s_usb_gen) {
            /* Radio débranchée depuis : rien de l'ancienne session ne doit partir vers la nouvelle */
            gen = s_usb_gen;
            xStreamBufferReset(s_to_radio);   // personne n'attend dessus : la remise à zéro aboutit
            off_done = s_off_seq;
            on_done = s_on_seq;
            held = need_off = s_ptt_stuck = false;
        }
        if (phone != s_ble_gen) {
            phone = s_ble_gen;
            if (held) need_off = true;
            xStreamBufferReset(s_to_radio);   // commandes de l'ancienne connexion
        }
        /* Aucune radio branchée : rien à relâcher, et la file ne doit pas se remplir pour la suivante */
        const uint32_t off = s_off_seq;
        if (need_off || off != off_done) {
            if (!radio_send(PTT_OFF, sizeof PTT_OFF, gen, s_ble_gen) && s_radio) {
                s_ptt_stuck = true;
                vTaskDelay(pdMS_TO_TICKS(20));
                continue;
            }
            off_done = off;
            held = need_off = s_ptt_stuck = false;
        }
        const uint32_t on = s_on_seq;
        if (on != on_done) {
            on_done = on;
            if (s_on_off == s_off_seq && s_on_off == off_done && s_on_phone == phone &&
                esp_timer_get_time() - s_on_at < PTT_FRESH_US) {
                held = true;                  // avant l'envoi : une écriture ratée peut être arrivée quand même
                radio_send(PTT_ON, sizeof PTT_ON, gen, phone);
            }
        }
        if (s_off_seq != off_done) continue;   // « relâché » arrivé pendant l'envoi : avant la file
        /* Attente courte : le PTT est servi en 10 ms au plus */
        size_t n = xStreamBufferReceive(s_to_radio, buf, sizeof buf, pdMS_TO_TICKS(10));
        if (n && gen == s_usb_gen) radio_send(buf, n, gen, phone);
    }
}

/* =====================================================================
 *  Bluetooth LE (NimBLE)
 * ===================================================================== */

static const ble_uuid128_t UUID_SVC = BLE_UUID128_INIT(
    0x9e, 0xca, 0xdc, 0x24, 0x0e, 0xe5, 0xa9, 0xe0, 0x93, 0xf3, 0xa3, 0xb5, 0x01, 0x00, 0x40, 0x6e);
static const ble_uuid128_t UUID_RX = BLE_UUID128_INIT(
    0x9e, 0xca, 0xdc, 0x24, 0x0e, 0xe5, 0xa9, 0xe0, 0x93, 0xf3, 0xa3, 0xb5, 0x02, 0x00, 0x40, 0x6e);
static const ble_uuid128_t UUID_TX = BLE_UUID128_INIT(
    0x9e, 0xca, 0xdc, 0x24, 0x0e, 0xe5, 0xa9, 0xe0, 0x93, 0xf3, 0xa3, 0xb5, 0x03, 0x00, 0x40, 0x6e);
static const ble_uuid128_t UUID_ST = BLE_UUID128_INIT(
    0x9e, 0xca, 0xdc, 0x24, 0x0e, 0xe5, 0xa9, 0xe0, 0x93, 0xf3, 0xa3, 0xb5, 0x04, 0x00, 0x40, 0x6e);

static const ble_uuid128_t UUID_CTL = BLE_UUID128_INIT(
    0x9e, 0xca, 0xdc, 0x24, 0x0e, 0xe5, 0xa9, 0xe0, 0x93, 0xf3, 0xa3, 0xb5, 0x05, 0x00, 0x40, 0x6e);

static void save_u8(const char *k, uint8_t v)
{
    nvs_handle_t h;
    if (nvs_open("k1relais", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_u8(h, k, v);
        nvs_commit(h);
        nvs_close(h);
    }
}

static void save_led_level(uint8_t v)
{
    nvs_handle_t h;
    if (nvs_open("k1relais", NVS_READWRITE, &h) == ESP_OK) {
        nvs_set_u8(h, "led", v);
        nvs_commit(h);
        nvs_close(h);
    }
}

static void load_led_level(void)
{
    nvs_handle_t h;
    uint8_t v = 1;
    if (nvs_open("k1relais", NVS_READONLY, &h) == ESP_OK) {
        nvs_get_u8(h, "led", &v);
        uint8_t m = 10;
        if (nvs_get_u8(h, "sleep", &m) == ESP_OK) s_sleep_min = m;
        nvs_close(h);
    }
    s_led_level = v > 2 ? 1 : v;
}

static int bond_count(void)
{
    int n = 0;
    ble_store_util_count(BLE_STORE_OBJ_TYPE_PEER_SEC, &n);
    return n;
}

static bool pairing_open(void);

/* Vrai si une clé d'appairage est réellement enregistrée pour ce pair (pas seulement négociée). */
static bool peer_stored(const ble_addr_t *addr)
{
    struct ble_store_key_sec key = {0};
    struct ble_store_value_sec val;
    key.peer_addr = *addr;
    return ble_store_read_peer_sec(&key, &val) == 0;
}

/* Mémoire d'appairage pleine : on ne libère une place (le plus ancien) que fenêtre ouverte. */
static int store_status(struct ble_store_status_event *ev, void *arg)
{
    if (!pairing_open()) return BLE_HS_ESTORE_CAP;   // refus : la clé n'est pas enregistrée
    return ble_store_util_status_rr(ev, arg);
}

static bool pairing_open(void)
{
    /* Toujours une action physique : BOOT, ou la mise sous tension d'un boîtier encore
     * jamais associé (fenêtre ouverte 2 min au démarrage, voir app_main). Un boîtier vierge
     * ne reste donc plus ouvert indéfiniment à n'importe quel téléphone à portée. */
    return esp_timer_get_time() < s_pair_until;
}

/* ---------------------------------------------------------------------
 *  Programmation des canaux depuis le téléphone (1.5)
 *  L'appli demande (CTL 03 01) ; l'écriture n'est permise qu'après un appui court sur BOOT
 *  dans les 30 s, pour 10 min au plus, sur cette connexion seulement.
 * --------------------------------------------------------------------- */
#define PROG_REQUEST_US  (30LL * 1000 * 1000)
#define PROG_WINDOW_US   (10LL * 60 * 1000 * 1000)
static volatile int64_t s_prog_request_until = 0;   // demande en attente d'un appui sur BOOT
static volatile int64_t s_prog_until = 0;           // écriture des canaux permise jusqu'à
static volatile uint32_t s_prog_gen = 0;            // connexion qui l'a obtenue
static volatile uint32_t s_prog_usb = 0;            // radio branchée à ce moment-là : une autre n'en hérite pas (1.6)
static volatile uint32_t s_denied = 0;              // trames refusées par le filtre

static bool prog_open(void)
{
    return esp_timer_get_time() < s_prog_until && s_prog_gen == s_ble_gen && s_prog_usb == s_usb_gen;
}

static volatile uint32_t s_prog_request_usb = 0;    // radio branchée au moment de la demande (1.6)
static bool prog_requested(void) { return esp_timer_get_time() < s_prog_request_until && s_prog_request_usb == s_usb_gen; }

/* STATE : bit 0 radio présente, bit 1 écriture permise, bit 2 appui sur BOOT attendu */
static uint8_t state_byte(void)
{
    return (s_radio ? 1 : 0) | (prog_open() ? 2 : 0) | (prog_requested() ? 4 : 0);
}

/* ---------------------------------------------------------------------
 *  Filtre téléphone → radio (1.5). Un seul décodeur pour les deux protocoles : chaque trame
 *  est reconnue, gardée en entier, vérifiée, puis transmise d'un bloc ou jetée. Aucun octet
 *  d'une trame de programmation n'atteint la radio avant cette vérification.
 *   - K5Viewer (55 AA 00/05 x ; AA 55 03/04 k ; AA 55 06 v c ; AA 55 07 +9 ; AA 55 08 n … c)
 *   - Programmation d'origine (AB CD | n | charge+CRC brouillés | DC BA) : 0x0514 et 0x051B
 *     (lecture) toujours ; 0x051D (écriture) seulement si autorisée par BOOT et seulement
 *     dans les canaux, leurs noms et leurs attributs ; tout le reste (redémarrage, slots,
 *     banques, calibration…) jamais par Bluetooth.
 * --------------------------------------------------------------------- */
static const uint8_t PROG_KEY[16] = { 0x16, 0x6C, 0x14, 0xE6, 0x2E, 0x91, 0x0D, 0x40,
                                      0x21, 0x35, 0xD5, 0x40, 0x13, 0x03, 0xE9, 0x80 };

static uint16_t crc16_xmodem(const uint8_t *d, uint16_t n)
{
    uint16_t crc = 0;
    for (uint16_t i = 0; i < n; i++) {
        crc ^= (uint16_t)d[i] << 8;
        for (int j = 0; j < 8; j++) crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021) : (uint16_t)(crc << 1);
    }
    return crc;
}

static struct {
    uint8_t  kind;        // 0 rien, 1 K5Viewer 55.., 2 K5Viewer AA.., 3 programmation AB CD
    uint16_t need;        // longueur totale attendue (0 = encore inconnue)
    uint16_t pos;
    uint8_t  buf[300];
    int64_t  last;
} F;

static bool write_range_ok(uint32_t off, uint32_t size)
{
    static const uint32_t zones[3][2] = { {0x0000, 0x4000}, {0x4000, 0x8000}, {0x8000, 0x8800} };
    if (size == 0 || size % 8 || off % 8) return false;
    for (int i = 0; i < 3; i++)
        if (off >= zones[i][0] && off + size <= zones[i][1]) return true;
    return false;
}

/* Vrai si la trame AB CD complète (F.buf[0..pos)) peut passer. */
static bool prog_frame_allowed(void)
{
    const uint16_t n = (uint16_t)(F.buf[2] | (F.buf[3] << 8));      // charge, sans le CRC
    if (F.pos != n + 8 || F.buf[F.pos - 2] != 0xDC || F.buf[F.pos - 1] != 0xBA || n < 4) return false;
    uint8_t p[290];
    for (uint16_t i = 0; i < n + 2; i++) p[i] = F.buf[4 + i] ^ PROG_KEY[i % 16];
    const uint16_t crc = (uint16_t)(p[n] | (p[n + 1] << 8));
    if (crc16_xmodem(p, n) != crc) return false;
    const uint16_t id = (uint16_t)(p[0] | (p[1] << 8));
    const uint16_t hs = (uint16_t)(p[2] | (p[3] << 8));
    if (hs + 4u != n) return false;
    switch (id) {
    case 0x0514: return n == 8;                                     // ouverture de session
    case 0x051B: return n == 12 && p[6] >= 1 && p[6] <= 128;        // lecture, 128 octets au plus
    case 0x051D: {
        if (!prog_open() || n < 12) return false;
        const uint32_t off = (uint32_t)(p[4] | (p[5] << 8));
        const uint32_t size = p[6];
        return n == 12 + size && write_range_ok(off, size);
    }
    default: return false;                                          // redémarrage, multiboot, etc.
    }
}

static void filter_reset(void) { F.kind = 0; F.need = 0; F.pos = 0; }

/* Ajoute un octet ; renvoie la longueur d'une trame complète prête dans F.buf, 0 sinon,
 * -1 si la trame est refusée (elle est alors jetée en entier). */
static int filter_byte(uint8_t b)
{
    const int64_t now = esp_timer_get_time();
    if (F.kind && now - F.last > 300000) { filter_reset(); s_denied++; }   // trame interrompue
    F.last = now;
    if (!F.kind) {
        if (b == 0x55) F.kind = 1;
        else if (b == 0xAA) F.kind = 2;
        else if (b == 0xAB) F.kind = 3;
        else return 0;                                              // octet isolé : ignoré
        F.pos = 0; F.need = 0;
    }
    if (F.pos >= sizeof F.buf) { filter_reset(); return -1; }
    F.buf[F.pos++] = b;
    switch (F.kind) {
    case 1:   // 55 AA 00 00 (keepalive) ou 55 AA 05 x (fonctions)
        if (F.pos == 2 && b != 0xAA) { filter_reset(); return -1; }
        if (F.pos == 4) return F.pos;
        return 0;
    case 2:   // AA 55 type …
        if (F.pos == 2 && b != 0x55) { filter_reset(); return -1; }
        if (F.pos == 3) {
            switch (b) {
            case 0x03: case 0x04: F.need = 4; break;
            case 0x06: F.need = 5; break;
            case 0x07: F.need = 12; break;
            case 0x08: F.need = 0; break;           // longueur à l'octet suivant
            default: filter_reset(); return -1;
            }
        }
        if (F.pos == 4 && F.buf[2] == 0x08) {
            if (b == 0 || b > 9) { filter_reset(); return -1; }
            F.need = (uint16_t)(5 + b);
        }
        if (F.need && F.pos == F.need) return F.pos;
        return 0;
    case 3:   // AB CD n …
        if (F.pos == 2 && b != 0xCD) { filter_reset(); return -1; }
        if (F.pos == 4) {
            const uint16_t n = (uint16_t)(F.buf[2] | (F.buf[3] << 8));
            if (n < 4 || n > 280) { filter_reset(); return -1; }
            F.need = (uint16_t)(n + 8);
        }
        if (F.need && F.pos == F.need) return prog_frame_allowed() ? F.pos : (filter_reset(), -1);
        return 0;
    }
    return 0;
}

static int gatt_access(uint16_t conn, uint16_t attr, struct ble_gatt_access_ctxt *ctxt, void *arg)
{
    const ble_uuid_t *u = ctxt->chr->uuid;
    if (ble_uuid_cmp(u, &UUID_CTL.u) == 0 && ctxt->op == BLE_GATT_ACCESS_OP_WRITE_CHR) {
        uint8_t buf[8];
        uint16_t len = 0;
        if (!s_secure) return BLE_ATT_ERR_INSUFFICIENT_AUTHEN;
        if (ble_hs_mbuf_to_flat(ctxt->om, buf, sizeof buf, &len) == 0 && len >= 2 && buf[0] == 0x01) {
            uint8_t v = buf[1] > 2 ? 2 : buf[1];
            if (v != s_led_level) { s_led_level = v; save_led_level(v); }
        }
        if (len >= 2 && buf[0] == 0x03) {
            if (buf[1]) { s_prog_request_usb = s_usb_gen; s_prog_request_until = esp_timer_get_time() + PROG_REQUEST_US; }
            else        { s_prog_request_until = 0; s_prog_until = 0; }
            notify_state();
        }
        if (len >= 2 && buf[0] == 0x02) {
            uint8_t m = buf[1] > 240 ? 240 : buf[1];
            if (m != s_sleep_min) { s_sleep_min = m; save_u8("sleep", m); }
            s_radio_gone_at = esp_timer_get_time();     // le délai repart de maintenant
        }
        return 0;
    }
    if (ble_uuid_cmp(u, &UUID_RX.u) == 0 && ctxt->op == BLE_GATT_ACCESS_OP_WRITE_CHR) {
        uint8_t buf[256];
        if (!s_secure) return 0;   // liaison pas encore chiffrée : ignoré
        uint16_t len = 0;
        if (ble_hs_mbuf_to_flat(ctxt->om, buf, sizeof buf, &len) != 0 || !len) return 0;
        int rc = 0;
        for (uint16_t i = 0; i < len; i++) {
            const int r = filter_byte(buf[i]);
            if (r < 0) { s_denied++; continue; }
            if (r == 0) continue;
            if (F.kind == 2 && F.buf[2] == 0x06) {                 // PTT : dernier ordre, hors de la file
                if (F.buf[3] != 1) s_off_seq++;
                else if (s_ptt_stuck) rc = BLE_ATT_ERR_INSUFFICIENT_RES;
                else {
                    s_on_off = s_off_seq;
                    s_on_phone = s_ble_gen;
                    s_on_at = esp_timer_get_time();
                    s_on_seq++;                                   // en dernier : l'ordre est complet
                }
                filter_reset();
                continue;
            }
            // Trame complète et autorisée : tout ou rien (50 ms au plus pour que le buffer se vide)
            for (int k = 0; k < 10 && xStreamBufferSpacesAvailable(s_to_radio) < (size_t)r; k++)
                vTaskDelay(pdMS_TO_TICKS(5));
            if (xStreamBufferSpacesAvailable(s_to_radio) < (size_t)r ||
                xStreamBufferSend(s_to_radio, F.buf, r, 0) != (size_t)r) {
                s_drop_to_radio++;
                rc = BLE_ATT_ERR_INSUFFICIENT_RES;
            }
            filter_reset();
        }
        return rc;
    }
    if (ble_uuid_cmp(u, &UUID_ST.u) == 0 && ctxt->op == BLE_GATT_ACCESS_OP_READ_CHR) {
        if (!s_secure) return BLE_ATT_ERR_INSUFFICIENT_AUTHEN;
        char info[24];
        int n = snprintf(info, sizeof info, "%c" FW_VERSION, state_byte());
        return os_mbuf_append(ctxt->om, info, n) == 0 ? 0 : BLE_ATT_ERR_INSUFFICIENT_RES;
    }
    if (ble_uuid_cmp(u, &UUID_TX.u) == 0 && ctxt->op == BLE_GATT_ACCESS_OP_READ_CHR) {
        return 0;
    }
    return BLE_ATT_ERR_UNLIKELY;
}

static const struct ble_gatt_svc_def gatt_svcs[] = {
    {
        .type = BLE_GATT_SVC_TYPE_PRIMARY,
        .uuid = &UUID_SVC.u,
        .characteristics = (struct ble_gatt_chr_def[]) {
            { .uuid = &UUID_RX.u, .access_cb = gatt_access,
              .flags = BLE_GATT_CHR_F_WRITE | BLE_GATT_CHR_F_WRITE_NO_RSP | BLE_GATT_CHR_F_WRITE_ENC },
            { .uuid = &UUID_TX.u, .access_cb = gatt_access,
              .flags = BLE_GATT_CHR_F_NOTIFY, .val_handle = &s_tx_handle },
            { .uuid = &UUID_ST.u, .access_cb = gatt_access,
              .flags = BLE_GATT_CHR_F_READ | BLE_GATT_CHR_F_READ_ENC | BLE_GATT_CHR_F_NOTIFY, .val_handle = &s_state_handle },
            { .uuid = &UUID_CTL.u, .access_cb = gatt_access, .flags = BLE_GATT_CHR_F_WRITE | BLE_GATT_CHR_F_WRITE_ENC },
            { 0 }
        },
    },
    { 0 }
};

static void notify_state(void)
{
    if (s_conn == BLE_HS_CONN_HANDLE_NONE || !s_secure) return;
    uint8_t b = state_byte();
    struct os_mbuf *om = ble_hs_mbuf_from_flat(&b, 1);
    if (om) ble_gatts_notify_custom(s_conn, s_state_handle, om);
}

static void advertise(void);

static esp_timer_handle_t s_sec_timer;
static bool s_slow_asked;
static void security_late(void *arg)
{
    if (s_conn != BLE_HS_CONN_HANDLE_NONE && !s_secure) ble_gap_security_initiate(s_conn);
}

static int gap_event(struct ble_gap_event *ev, void *arg)
{
    switch (ev->type) {
    case BLE_GAP_EVENT_CONNECT:
        if (ev->connect.status == 0) {
            s_conn = ev->connect.conn_handle;
            s_phone = true;
            s_mtu = 23;
            s_secure = false;
            s_connected_at = esp_timer_get_time();
            s_bonds_at_connect = bond_count();
            ESP_LOGI(TAG, "appareil connecté");
            /* 2.0 : un ordinateur lance lui-même le chiffrement en lisant l'état protégé, et supporte mal qu'on le lui
             * réclame pendant qu'il découvre les services. On ne le demande donc que s'il ne l'a pas fait après 1,5 s.
             * Rien ne change pour la sécurité : tant que s_secure est faux, aucune trame ne passe. */
            esp_timer_stop(s_sec_timer);
            esp_timer_start_once(s_sec_timer, 1500 * 1000);
        } else {
            advertise();
        }
        break;
    case BLE_GAP_EVENT_DISCONNECT:
        ESP_LOGI(TAG, "téléphone déconnecté");
        esp_timer_stop(s_sec_timer);
        s_conn = BLE_HS_CONN_HANDLE_NONE;
        s_phone = false;
        s_notify = false;
        s_secure = false;
        s_passkey = 0;
        s_prog_until = 0;
        s_prog_request_until = 0;
        filter_reset();
        /* Sous le verrou USB : aucune commande de ce téléphone ne part après cette ligne (1.6) */
        xSemaphoreTake(s_cdc_lock, portMAX_DELAY);
        s_ble_gen++;   // to_phone_task vide lui-même son buffer (un reset ici échouerait)
        xSemaphoreGive(s_cdc_lock);
        advertise();
        break;
    case BLE_GAP_EVENT_SUBSCRIBE:
        if (ev->subscribe.attr_handle == s_tx_handle) {
            s_notify = ev->subscribe.cur_notify;
        }
        break;
    case BLE_GAP_EVENT_ENC_CHANGE: {
        struct ble_gap_conn_desc d;
        if (ev->enc_change.status != 0 || ble_gap_conn_find(ev->enc_change.conn_handle, &d) != 0 ||
            !d.sec_state.encrypted) {
            ESP_LOGW(TAG, "chiffrement refusé (%d)", ev->enc_change.status);
            ble_gap_terminate(ev->enc_change.conn_handle, BLE_ERR_AUTH_FAIL);
            break;
        }
        /* Seul un appareil réellement associé (clé enregistrée) est accepté. Hors fenêtre
         * d'appairage, la mémoire pleine ne remplace plus le plus ancien (store_status_cb) : un
         * inconnu ne peut donc pas s'enregistrer « à la place » d'un autre sans que le compte bouge. */
        if (!peer_stored(&d.peer_id_addr) || (bond_count() > s_bonds_at_connect && !pairing_open())) {
            /* Nouvel appareil hors fenêtre d'appairage : refusé et oublié */
            ESP_LOGW(TAG, "nouvel appareil refusé (appuyez sur BOOT pour appairer)");
            ble_gap_unpair(&d.peer_id_addr);
            ble_gap_terminate(ev->enc_change.conn_handle, BLE_ERR_AUTH_FAIL);
            break;
        }
        s_secure = true;
        s_pair_until = 0;
        s_passkey = 0;
        esp_timer_stop(s_sec_timer);
        ESP_LOGI(TAG, "liaison chiffrée");
        /* Connexion rapide, demandée une fois l'association finie (2.0) : 7,5 à 15 ms. Si l'appareil la refuse
         * (ordinateurs Apple), une seconde demande suit, conforme à leurs règles : voir BLE_GAP_EVENT_CONN_UPDATE. */
        s_slow_asked = false;
        struct ble_gap_upd_params fast = { .itvl_min = 6, .itvl_max = 12, .latency = 0, .supervision_timeout = 400 };
        ble_gap_update_params(s_conn, &fast);
        /* 1.7 : débit doublé et paquets longs si le téléphone les connaît ; sinon rien ne change */
        ble_gap_set_data_len(s_conn, 251, 2120);
        ble_gap_set_prefered_le_phy(s_conn, BLE_GAP_LE_PHY_2M_MASK, BLE_GAP_LE_PHY_2M_MASK, 0);
        notify_state();
        break;
    }
    case BLE_GAP_EVENT_CONN_UPDATE:
        if (ev->conn_update.status != 0 && s_secure && !s_slow_asked) {
            s_slow_asked = true;
            struct ble_gap_upd_params p = { .itvl_min = 12, .itvl_max = 24, .latency = 0, .supervision_timeout = 400 };   // 15 à 30 ms
            ble_gap_update_params(ev->conn_update.conn_handle, &p);
        }
        break;
    case BLE_GAP_EVENT_PASSKEY_ACTION:
        /* Association avec code : le boîtier affiche 6 chiffres, à taper sur le téléphone.
         * Un téléphone qui ne voit pas l'écran du boîtier ne peut donc pas s'associer, et
         * l'échange est protégé contre l'interception (MITM). */
        if (ev->passkey.params.action == BLE_SM_IOACT_DISP) {
            if (!pairing_open()) {
                ble_gap_terminate(ev->passkey.conn_handle, BLE_ERR_AUTH_FAIL);
                break;
            }
            uint32_t pk = 100000 + esp_random() % 900000;   // toujours 6 chiffres affichés
            s_passkey = pk;
            struct ble_sm_io io = { .action = BLE_SM_IOACT_DISP, .passkey = pk };
            ble_sm_inject_io(ev->passkey.conn_handle, &io);
        }
        break;
    case BLE_GAP_EVENT_REPEAT_PAIRING: {
        /* Le téléphone a perdu l'appairage : on accepte de recommencer seulement si la fenêtre est ouverte */
        struct ble_gap_conn_desc d;
        if (ble_gap_conn_find(ev->repeat_pairing.conn_handle, &d) == 0 && pairing_open()) {
            ble_store_util_delete_peer(&d.peer_id_addr);
            return BLE_GAP_REPEAT_PAIRING_RETRY;
        }
        return BLE_GAP_REPEAT_PAIRING_IGNORE;
    }
    case BLE_GAP_EVENT_MTU:
        s_mtu = ev->mtu.value;
        ESP_LOGI(TAG, "MTU %d", s_mtu);
        break;
    case BLE_GAP_EVENT_ADV_COMPLETE:
        advertise();
        break;
    default:
        break;
    }
    return 0;
}

static void advertise(void)
{
    struct ble_hs_adv_fields f = {0};
    f.flags = BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP;
    f.name = (uint8_t *)DEVICE_NAME;
    f.name_len = strlen(DEVICE_NAME);
    f.name_is_complete = 1;
    ble_gap_adv_set_fields(&f);

    struct ble_hs_adv_fields r = {0};
    r.uuids128 = (ble_uuid128_t *)&UUID_SVC;
    r.num_uuids128 = 1;
    r.uuids128_is_complete = 1;
    ble_gap_adv_rsp_set_fields(&r);

    struct ble_gap_adv_params p = {0};
    p.conn_mode = BLE_GAP_CONN_MODE_UND;
    p.disc_mode = BLE_GAP_DISC_MODE_GEN;
    p.itvl_min = 160;   // 100 ms
    p.itvl_max = 320;   // 200 ms
    ble_gap_adv_start(BLE_OWN_ADDR_PUBLIC, NULL, BLE_HS_FOREVER, &p, gap_event, NULL);
}

static void on_sync(void)
{
    ble_hs_util_ensure_addr(0);
    advertise();
}

static void ble_host_task(void *arg)
{
    nimble_port_run();
    nimble_port_freertos_deinit();
}

/* Radio -> téléphone : découpe en notifications de (MTU - 3) octets */
static void to_phone_task(void *arg)
{
    uint8_t buf[244];
    uint32_t gen = s_ble_gen, usb = s_usb_gen;
    while (1) {
        size_t max = s_mtu > 3 ? s_mtu - 3 : 20;
        if (max > sizeof buf) max = sizeof buf;
        size_t n = xStreamBufferReceive(s_to_phone, buf, max, pdMS_TO_TICKS(100));
        if (gen != s_ble_gen || usb != s_usb_gen) {
            gen = s_ble_gen; usb = s_usb_gen;
            xStreamBufferReset(s_to_phone);   // téléphone ou radio partis : rien de l'ancienne session (radio : 1.8)
            continue;
        }
        if (!n || s_conn == BLE_HS_CONN_HANDLE_NONE || !s_notify || !s_secure) continue;
        /* 1.7 : la radio envoie son écran par petits morceaux. Un par notification, ils remplissaient la file
         * Bluetooth et l'écran prenait du retard. On attend la suite 3 ms au plus, ou un paquet plein. */
        const int64_t until = esp_timer_get_time() + GATHER_US;
        while (n < max) {
            const int64_t left = until - esp_timer_get_time();
            if (left < 1000) break;
            size_t m = xStreamBufferReceive(s_to_phone, buf + n, max - n, pdMS_TO_TICKS(left / 1000));
            if (!m) break;
            n += m;
        }
        if (gen != s_ble_gen || usb != s_usb_gen) continue;       // téléphone ou radio partis entre-temps : vidé au tour suivant
        /* File Bluetooth pleine (téléphone loin, liaison lente) : on patiente jusqu'à 2 s tant que
         * le téléphone est là, au lieu d'abandonner le morceau au bout de 250 ms. */
        bool sent = false;
        for (int tries = 0; tries < 400 && s_conn != BLE_HS_CONN_HANDLE_NONE && s_notify &&
                            gen == s_ble_gen && usb == s_usb_gen; tries++) {
            struct os_mbuf *om = ble_hs_mbuf_from_flat(buf, n);
            if (!om) { vTaskDelay(pdMS_TO_TICKS(5)); continue; }
            /* 1.9 : dernier contrôle et envoi sous le même verrou que les changements de génération */
            xSemaphoreTake(s_cdc_lock, portMAX_DELAY);
            const bool mine = gen == s_ble_gen && usb == s_usb_gen && s_conn != BLE_HS_CONN_HANDLE_NONE;
            if (mine) sent = ble_gatts_notify_custom(s_conn, s_tx_handle, om) == 0;     // consomme om dans tous les cas
            xSemaphoreGive(s_cdc_lock);
            if (!mine) os_mbuf_free_chain(om);
            if (sent || !mine) break;
            vTaskDelay(pdMS_TO_TICKS(5));
        }
        if (!sent && gen == s_ble_gen && usb == s_usb_gen && s_conn != BLE_HS_CONN_HANDLE_NONE) s_drop_to_phone++;
    }
}

/* =====================================================================
 *  LED d'état
 * ===================================================================== */

static void led_task(void *arg)
{
    led_strip_handle_t led = NULL;
    led_strip_config_t sc = { .strip_gpio_num = LED_GPIO, .max_leds = 1 };
    led_strip_rmt_config_t rc = { .resolution_hz = 10 * 1000 * 1000 };
    if (led_strip_new_rmt_device(&sc, &rc, &led) != ESP_OK) vTaskDelete(NULL);

    gpio_config_t io = { .pin_bit_mask = 1ULL << BOOT_GPIO, .mode = GPIO_MODE_INPUT,
                         .pull_up_en = GPIO_PULLUP_ENABLE };
    gpio_config(&io);

    uint32_t t = 0;
    uint16_t held = 0;            // durée d'appui sur BOOT, en dixièmes de seconde
    uint8_t lastState = 0xFF;
    while (1) {
        /* BOOT (1.5) :
         *  - appui court, l'appli ayant demandé la programmation : autorise l'écriture des canaux
         *  - appui court, écriture autorisée : la referme
         *  - appui long (3 s) : ouvre l'association d'un nouveau téléphone pendant 2 minutes */
        if (gpio_get_level(BOOT_GPIO) == 0) {
            if (held < 1000) held++;
            if (held == 30) {
                s_pair_until = esp_timer_get_time() + PAIR_WINDOW_US;
                ESP_LOGI(TAG, "appairage ouvert pendant 2 minutes");
            }
        } else {
            if (held >= 1 && held < 15) {
                if (prog_requested() && s_phone && s_secure) {
                    s_prog_gen = s_ble_gen;
                    s_prog_usb = s_prog_request_usb;   // celle de la demande, même si la radio change à l'instant
                    s_prog_until = esp_timer_get_time() + PROG_WINDOW_US;
                    s_prog_request_until = 0;
                    ESP_LOGI(TAG, "écriture des canaux autorisée 10 min");
                } else if (prog_open()) {
                    s_prog_until = 0;
                }
            }
            held = 0;
        }
        const uint8_t st = state_byte();
        if (st != lastState) { lastState = st; notify_state(); }
        bool pairing = esp_timer_get_time() < s_pair_until;
        bool phone = s_phone && s_secure;
        /* intensité : 0 éteinte, 1 faible (discrète), 2 normale */
        uint8_t k = s_led_level == 2 ? 24 : (s_led_level == 1 ? 3 : 0);
        uint8_t r = 0, g = 0, b = 0;
        if (pairing) {
            if (t % 6 < 3) { r = 20; b = 24; }                 // violet clignotant, toujours visible
        } else if (prog_requested()) {
            if (t % 4 < 2) { r = 28; g = 10; }                 // orange rapide : appuyez sur BOOT
        } else if (prog_open()) {
            if (t % 10 < 7) { r = 24; g = 8; }                 // orange : écriture autorisée
        } else if (k) {
            if (phone && s_radio)      { g = k; }               // tout est prêt
            else if (phone)            { b = k; }               // téléphone, radio absente
            else if (s_radio)          { r = k; g = k / 2 ? k / 2 : 1; }   // radio, pas de téléphone
            else if (t % 20 < 2)       { r = k; }               // éclat rouge : en attente
        }
        led_strip_set_pixel(led, 0, r, g, b);
        led_strip_refresh(led);
        t++;
        vTaskDelay(pdMS_TO_TICKS(100));
    }
}

/* =====================================================================
 *  Écran OLED SSD1306 128x64 facultatif
 * ===================================================================== */

extern const uint8_t font6x8[94][6];
static uint8_t fb[8][128];

static void fb_text(int page, int x, const char *s)
{
    for (; *s && x <= 122; s++, x += 6) {
        if (*s > ' ' && *s <= '~') memcpy(&fb[page][x], font6x8[*s - '!'], 6);
    }
}

static i2c_master_dev_handle_t oled;

static esp_err_t oled_cmds(const uint8_t *c, size_t n)
{
    uint8_t buf[32];
    buf[0] = 0x00;
    memcpy(buf + 1, c, n);
    return i2c_master_transmit(oled, buf, n + 1, 50);
}

static void oled_task(void *arg)
{
    i2c_master_bus_handle_t bus;
    i2c_master_bus_config_t bc = {
        .i2c_port = 0, .sda_io_num = OLED_SDA, .scl_io_num = OLED_SCL,
        .clk_source = I2C_CLK_SRC_DEFAULT, .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };
    if (i2c_new_master_bus(&bc, &bus) != ESP_OK || i2c_master_probe(bus, OLED_ADDR, 50) != ESP_OK) {
        ESP_LOGI(TAG, "pas d'écran OLED");
        vTaskDelete(NULL);
    }
    i2c_device_config_t dc = { .device_address = OLED_ADDR, .scl_speed_hz = 400000 };
    i2c_master_bus_add_device(bus, &dc, &oled);
    static const uint8_t init[] = {
        0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40, 0x8D, 0x14, 0x20, 0x00,
        0xA1, 0xC8, 0xDA, 0x12, 0x81, 0x8F, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0xAF,
    };
    oled_cmds(init, sizeof init);
    ESP_LOGI(TAG, "écran OLED trouvé");

    char line[24];
    while (1) {
        memset(fb, 0, sizeof fb);
        fb_text(0, 0, "K1 RELAIS v" FW_VERSION);
        for (int x = 0; x < 128; x++) fb[1][x] = 0x01;
        snprintf(line, sizeof line, "Radio : %s", s_radio ? "OK" : "--");
        fb_text(2, 0, line);
        snprintf(line, sizeof line, "Tel   : %s", s_phone ? (s_secure ? "OK" : "...") : "--");
        fb_text(3, 0, line);
        snprintf(line, sizeof line, "MTU   : %u", s_mtu);
        fb_text(4, 0, line);
        if (s_passkey) {
            snprintf(line, sizeof line, "CODE : %06lu", (unsigned long)s_passkey);
            fb_text(5, 0, line);
        }
        else if (esp_timer_get_time() < s_pair_until) fb_text(5, 0, "APPAIRAGE OUVERT");
        else if (s_drop_to_phone || s_drop_to_radio) {   // pertes par saturation : visibles
            snprintf(line, sizeof line, "Perdus %lu/%lu", (unsigned long)s_drop_to_phone, (unsigned long)s_drop_to_radio);
            fb_text(5, 0, line);
        }
        snprintf(line, sizeof line, "K1>tel %lu", (unsigned long)s_rx_bytes);
        fb_text(6, 0, line);
        snprintf(line, sizeof line, "tel>K1 %lu", (unsigned long)s_tx_bytes);
        fb_text(7, 0, line);

        static const uint8_t win[] = { 0x21, 0, 127, 0x22, 0, 7 };
        oled_cmds(win, sizeof win);
        for (int p = 0; p < 8; p++) {
            uint8_t buf[129];
            buf[0] = 0x40;
            memcpy(buf + 1, fb[p], 128);
            i2c_master_transmit(oled, buf, sizeof buf, 50);
        }
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}

/* =====================================================================
 *  Veille profonde sans radio
 * ===================================================================== */

#define USB_DP_GPIO 20      // ligne D+ du port USB natif : la radio la tire vers le haut

static void sleep_task(void *arg)
{
    while (1) {
        vTaskDelay(pdMS_TO_TICKS(5000));
        /* Un téléphone inconnu qui se connecte sans finir l'association garderait la seule
         * place de connexion : au bout de 15 s sans liaison chiffrée (45 s pendant une association), il est déconnecté. */
        if (s_conn != BLE_HS_CONN_HANDLE_NONE && !s_secure &&
            esp_timer_get_time() - s_connected_at > (s_passkey ? 90LL : pairing_open() ? 45LL : 15LL) * 1000000) {   // 90 s pour taper le code, 45 s pour accepter l'association
            ESP_LOGW(TAG, "connexion non sécurisée trop longue : coupée");
            ble_gap_terminate(s_conn, BLE_ERR_AUTH_FAIL);
        }
        if (s_radio || s_sleep_min == 0 || s_radio_gone_at == 0) continue;
        if (esp_timer_get_time() < s_pair_until) continue;           // appairage en cours
        if (esp_timer_get_time() - s_radio_gone_at < (int64_t)s_sleep_min * 60 * 1000000) continue;

        ESP_LOGW(TAG, "pas de radio depuis %u min : veille", s_sleep_min);
        if (s_conn != BLE_HS_CONN_HANDLE_NONE) {
            ble_gap_terminate(s_conn, BLE_ERR_REM_USER_CONN_TERM);
            vTaskDelay(pdMS_TO_TICKS(300));
        }
        /* Réveil : D+ à l'état haut (radio allumée/branchée) ou BOOT appuyé */
        rtc_gpio_init(USB_DP_GPIO);
        rtc_gpio_set_direction(USB_DP_GPIO, RTC_GPIO_MODE_INPUT_ONLY);
        rtc_gpio_pullup_dis(USB_DP_GPIO);
        rtc_gpio_pulldown_en(USB_DP_GPIO);
        vTaskDelay(pdMS_TO_TICKS(20));
        /* D+ déjà haut : un appareil est branché sans être reconnu. Le réveil (sur niveau) serait
         * immédiat : on ne dort pas, on repousse l'échéance d'un délai complet. */
        if (rtc_gpio_get_level(USB_DP_GPIO)) {
            ESP_LOGW(TAG, "D+ déjà haut : veille reportée");
            rtc_gpio_deinit(USB_DP_GPIO);
            s_radio_gone_at = esp_timer_get_time();
            continue;
        }
        rtc_gpio_pullup_en(BOOT_GPIO);
        rtc_gpio_pulldown_dis(BOOT_GPIO);
        if (esp_sleep_enable_ext0_wakeup(USB_DP_GPIO, 1) != ESP_OK ||
            esp_sleep_enable_ext1_wakeup(1ULL << BOOT_GPIO, ESP_EXT1_WAKEUP_ANY_LOW) != ESP_OK) {
            ESP_LOGE(TAG, "réveil non armé : veille annulée");
            rtc_gpio_deinit(USB_DP_GPIO);
            rtc_gpio_deinit(BOOT_GPIO);
            s_radio_gone_at = esp_timer_get_time();
            continue;
        }
        esp_deep_sleep_start();
    }
}

/* ===================================================================== */

void app_main(void)
{
    ESP_LOGW(TAG, "K1 Relais " FW_VERSION " (réveil : %d)", (int)esp_sleep_get_wakeup_cause());
    /* Journal discret : la LED bleue du port COM clignote à chaque message */
    esp_log_level_set("*", ESP_LOG_ERROR);
    esp_log_level_set(TAG, ESP_LOG_WARN);
    esp_log_level_set("HUB", ESP_LOG_NONE);
    /* Au réveil, D+ et BOOT redeviennent des broches normales */
    rtc_gpio_deinit(USB_DP_GPIO);
    rtc_gpio_deinit(BOOT_GPIO);
    esp_err_t e = nvs_flash_init();
    if (e == ESP_ERR_NVS_NO_FREE_PAGES || e == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        nvs_flash_erase();
        nvs_flash_init();
    }

    s_cdc_gone = xSemaphoreCreateBinary();
    s_cdc_lock = xSemaphoreCreateMutex();
    s_to_phone = xStreamBufferCreate(8192, 1);
    s_to_radio = xStreamBufferCreate(1024, 1);

    xTaskCreate(led_task, "led", 3072, NULL, 2, NULL);
    xTaskCreate(oled_task, "oled", 4096, NULL, 2, NULL);

    ESP_ERROR_CHECK(nimble_port_init());
    ble_hs_cfg.sync_cb = on_sync;
    ble_hs_cfg.store_status_cb = store_status;
    const esp_timer_create_args_t late = { .callback = security_late, .name = "chiffrement" };
    ESP_ERROR_CHECK(esp_timer_create(&late, &s_sec_timer));
    ble_hs_cfg.sm_io_cap = BLE_HS_IO_NO_INPUT_OUTPUT;   // pas d'écran sur la carte : confirmation sur le téléphone
    ble_hs_cfg.sm_bonding = 1;
    ble_hs_cfg.sm_mitm = 0;
    ble_hs_cfg.sm_sc = 1;                               // LE Secure Connections (ECDH)
    ble_hs_cfg.sm_our_key_dist = BLE_SM_PAIR_KEY_DIST_ENC | BLE_SM_PAIR_KEY_DIST_ID;
    ble_hs_cfg.sm_their_key_dist = BLE_SM_PAIR_KEY_DIST_ENC | BLE_SM_PAIR_KEY_DIST_ID;
    load_led_level();
    ble_svc_gap_init();
    ble_svc_gatt_init();
    ble_gatts_count_cfg(gatt_svcs);
    ble_gatts_add_svcs(gatt_svcs);
    ble_svc_gap_device_name_set(DEVICE_NAME);
    ble_store_config_init();
    if (bond_count() == 0)
        s_pair_until = esp_timer_get_time() + PAIR_WINDOW_US;   // premier appairage : 2 min
    nimble_port_freertos_init(ble_host_task);

    xTaskCreate(to_phone_task, "to_phone", 4096, NULL, 6, NULL);
    xTaskCreate(to_radio_task, "to_radio", 4096, NULL, 6, NULL);
    xTaskCreate(radio_task, "radio", 4096, NULL, 5, NULL);
    s_radio_gone_at = esp_timer_get_time();     // au démarrage : pas encore de radio
    xTaskCreate(sleep_task, "veille", 3072, NULL, 1, NULL);
}
