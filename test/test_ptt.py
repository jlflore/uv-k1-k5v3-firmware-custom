"""Essai sur PC de la coupure du PTT (1.6) : extrait le vrai code de main.c et le fait tourner avec un
FreeRTOS et une radio simulés. Usage : python3 test/test_ptt.py"""
import re,subprocess,pathlib,tempfile
root=pathlib.Path(__file__).resolve().parent.parent; s=(root/'main/main.c').read_text()
def cut(a,b): i=s.index(a); return s[i:s.index(b,i)]
code=cut('/* Envoi à la radio, sous verrou','/* =====')
filt=cut('static const uint8_t PROG_KEY','static int gatt_access')
rx=re.search(r'int rc = 0;\n(        for \(uint16_t i = 0; i < len.*?\n        \})\n        return rc;',s,re.S)[1]
C=r'''
#include <stdio.h>
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
#include <stdlib.h>
#include <setjmp.h>
typedef int SemaphoreHandle_t; typedef int cdc_acm_dev_hdl_t; typedef int esp_err_t;
#define ESP_OK 0
#define portMAX_DELAY 0
#define pdMS_TO_TICKS(x) (x)
#define BLE_ATT_ERR_INSUFFICIENT_RES 17
static int64_t now; static int64_t esp_timer_get_time(void){return now;}
static uint8_t q[1024]; static size_t qn; static int s_to_radio;
static size_t xStreamBufferSpacesAvailable(int b){return sizeof q-qn;}
static size_t xStreamBufferSend(int b,const void*d,size_t n,int t){if(n>sizeof q-qn)n=sizeof q-qn;memcpy(q+qn,d,n);qn+=n;return n;}
static void xStreamBufferReset(int b){qn=0;}
static jmp_buf stop; static int steps; static void (*hook)(int);
static size_t xStreamBufferReceive(int b,void*d,size_t n,int t){ if(steps--<=0)longjmp(stop,1); if(hook)hook(steps); if(n>qn)n=qn;memcpy(d,q,n);memmove(q,q+n,qn-n);qn-=n;return n;}
static void vTaskDelay(int t){now+=t*1000;}
static void xSemaphoreTake(int a,int b){} static void xSemaphoreGive(int a){}
static int s_cdc=1,s_cdc_lock; static volatile bool s_radio=true,s_ptt_held,s_ptt_release; static volatile uint32_t s_usb_gen,s_ble_gen,s_tx_bytes,s_drop_to_radio,s_denied;
static uint8_t out[8192]; static size_t on; static int fail;
static int cdc_acm_host_data_tx_blocking(int h,const uint8_t*b,size_t n,int t){if(fail){fail--;return 1;}memcpy(out+on,b,n);on+=n;return 0;}
static bool prog_open(void){return false;}
'''+filt+code+r'''
static int rx(const uint8_t*buf,uint16_t len){int rc=0;
'''+rx+r'''
return rc;}
static void run(int k){steps=k; if(!setjmp(stop))to_radio_task(0);}
static const uint8_t H[]={0xAA,0x55,6,1,0xA4},R[]={0xAA,0x55,6,0,0xA5},KA[]={0x55,0xAA,0,0};
static int bad; static void ok(const char*n,bool c){printf("%s %s\n",c?"OK   ":"ECHEC",n);bad+=!c;}
static bool last(const uint8_t*f,size_t n){return on>=n&&!memcmp(out+on-n,f,n);}
static void init(void){qn=on=0;s_ptt_held=s_ptt_release=false;s_radio=true;fail=0;hook=0;filter_reset();}
static size_t at; static void unplug(int k){ if(k==6){ s_usb_gen++; at=on; } if(k<6&&on!=at){ printf("fuite\n"); bad++; } }
static int rx(const uint8_t*,uint16_t); static void gone2(int k){ static const uint8_t r[]={0xAA,0x55,6,0,0xA5}; if(k==3){ rx(r,5); s_ble_gen++; } }
static void gone(int k){ if(k==3) s_ble_gen++; }
int main(void){
 init(); rx(H,5); run(2); ok("maintenu transmis",on==5&&last(H,5)); 
 init(); rx(H,5); hook=gone; run(6); ok("telephone perdu : relache envoye",last(R,5)&&!s_ptt_held);
 init(); hook=gone; rx(KA,4); run(6); ok("telephone perdu sans PTT : aucun relache",on==4);
 /* maintenus en file au moment de la coupure */
 init(); for(int i=0;i<60;i++) rx(H,5); s_radio=true; hook=0; {steps=1; if(!setjmp(stop)){uint32_t g=s_ble_gen;(void)g;to_radio_task(0);} } on=0; hook=gone; run(6); ok("apres la coupure, le dernier ordre est relache",last(R,5)&&qn==0);
 init(); rx(H,5); rx(R,5); run(3); ok("relache normal : une seule fois",on==10&&last(R,5)); 
 init(); rx(H,5); while(xStreamBufferSpacesAvailable(0)>=5) rx(H,5); int rc=rx(R,5); ok("file pleine : relache accepte",rc==0&&s_ptt_release); run(3); ok("file pleine : relache envoye",last(R,5)&&qn==0);
 init(); rx(H,5); fail=2; hook=gone; run(8); ok("USB occupe : relache reessaye",last(R,5));
 init(); for(int i=0;i<100;i++) rx(H,5); hook=unplug; run(8); ok("radio debranchee : la file n'est pas envoyee a la suivante",on<=256*4&&qn==0&&!s_ptt_held&&!last(R,5));
 init(); rx(H,5); run(1); hook=gone2; run(8); ok("relache en file au moment de la coupure : envoye quand meme",last(R,5)&&!s_ptt_held);
 init(); rx(H,5); rx(R,5); hook=gone; run(6); ok("telephone perdu apres un relache : la radio finit relachee",last(R,5));
 init(); rx(H,5); s_ptt_held=false; while(xStreamBufferSpacesAvailable(0)>=5) rx(KA,4),rx(KA,4); s_ptt_held=false; rx(R,5); run(4); ok("relache initial sur file pleine : envoye",last(R,5));
 init(); rx(H,5); fail=25; s_ble_gen++; { steps=40; s_ptt_release=true; if(!setjmp(stop)) to_radio_task(0); } ok("USB bloque longtemps : relache garde jusqu'au succes",last(R,5)&&!s_ptt_release);
 init(); rx(H,5); run(2); rx(R,5); fail=1; run(6); ok("relache ordinaire refuse par l'USB : renvoye",last(R,5)&&!s_ptt_release);
 init(); rx(H,5); fail=1; run(4); ok("maintenu refuse par l'USB, doigt pose : pas de relache parasite",on==0);
 init(); rx(H,5); run(2); rx(R,5); fail=1; run(1); rx(H,5); run(3); rx(H,5); run(2); ok("relache perdu puis nouvel appui : la radio voit relache avant maintenu",on>=15&&!memcmp(out,H,5)&&!memcmp(out+5,R,5)&&last(H,5));
 init(); fail=1; rx(KA,4); run(1); rx(KA,4); rx(KA,4); run(5); ok("commande sans PTT refusee par l'USB : pas de relache, suite gardee",on==8&&last(KA,4));
 init(); { uint32_t p=s_ble_gen; s_ble_gen++; ok("telephone perdu entre lecture et envoi : maintenu non transmis",!radio_send(H,5,s_usb_gen,p)&&on==0); }
 init(); s_ptt_release=true; ok("maintenu refuse tant que le relache n'est pas parti",rx(H,5)!=0&&qn==0);
 uint8_t w[]={0xAA,0x55,8,4,1,40,0,0,0}; init(); rx(w,9); run(2); ok("commande directe inchangee",on==9);
 return bad; }
'''
with tempfile.TemporaryDirectory() as d:
    f=pathlib.Path(d)/'t.c'; f.write_text(C); subprocess.run(['gcc','-Wall','-Wno-unused','-o',d+'/t',str(f)],check=True); raise SystemExit(subprocess.run([d+'/t']).returncode)
