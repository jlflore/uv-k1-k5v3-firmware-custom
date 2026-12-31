"""Essai sur PC de la coupure du PTT (1.6) : extrait le vrai code de main.c et le fait tourner avec un
FreeRTOS et une radio simulés. Usage : python3 test/test_ptt.py"""
import re,subprocess,pathlib,tempfile
root=pathlib.Path(__file__).resolve().parent.parent; s=(root/'main/main.c').read_text()
def cut(a,b): i=s.index(a); return s[i:s.index(b,i)]
glob=cut('static volatile uint32_t s_off_seq','static volatile uint32_t s_drop_to_phone')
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
static size_t xStreamBufferReceive(int b,void*d,size_t n,int t){ now+=t*1000; if(steps--<=0)longjmp(stop,1); if(hook)hook(steps); if(n>qn)n=qn;memcpy(d,q,n);memmove(q,q+n,qn-n);qn-=n;return n;}
static void vTaskDelay(int t){now+=t*1000; if(steps--<=0)longjmp(stop,1); if(hook)hook(steps);}
static void xSemaphoreTake(int a,int b){} static void xSemaphoreGive(int a){}
static int s_cdc=1,s_cdc_lock; static volatile bool s_radio=true; static volatile uint32_t s_usb_gen,s_ble_gen,s_tx_bytes,s_drop_to_radio,s_denied;
static uint8_t out[8192]; static size_t on; static int fail;
static void (*during)(void);
static int cdc_acm_host_data_tx_blocking(int h,const uint8_t*b,size_t n,int t){if(during){void(*d)(void)=during;during=0;d();}if(fail){fail--;return 1;}memcpy(out+on,b,n);on+=n;return 0;}
static bool prog_open(void){return false;}
'''+glob+filt+code+r'''
static int rx(const uint8_t*buf,uint16_t len){int rc=0;
'''+rx+r'''
return rc;}
static void run(int k){steps=k; if(!setjmp(stop))to_radio_task(0);}
static const uint8_t H[]={0xAA,0x55,6,1,0xA4},R[]={0xAA,0x55,6,0,0xA5},KA[]={0x55,0xAA,0,0};
static int bad; static void ok(const char*n,bool c){printf("%s %s\n",c?"OK   ":"ECHEC",n);bad+=!c;}
static bool is(const char*w){ /* suite transmise : H, R, k (presence) */ size_t p=0; for(;*w;w++){const uint8_t*f=*w=='H'?H:*w=='R'?R:KA; size_t n=*w=='k'?4:5; if(p+n>on||memcmp(out+p,f,n))return false; p+=n;} return p==on;}
static int hs(void){int c=0;for(size_t i=0;i+5<=on;i++)c+=!memcmp(out+i,H,5);return c;}
static bool lastR(void){return on>=5&&!memcmp(out+on-5,R,5);}
static void init(void){qn=on=0;s_radio=true;fail=0;hook=0;s_ptt_stuck=false;filter_reset();}
/* Scenario : la tache tourne une seule fois ; T(pas, action) decrit ce qui arrive pendant ce temps */
static const char*sc; static int tot;
static int refused;
static void play(int k){ int t=tot-1-k; if(t<0||t>=(int)strlen(sc))return; char c=sc[t];
 if(c=='H')refused+=rx(H,5)!=0; if(c=='R')rx(R,5); if(c=='P'){rx(R,5);rx(R,5);rx(H,5);} if(c=='k')rx(KA,4); if(c=='B')s_ble_gen++; if(c=='U')s_usb_gen++; if(c=='x')fail=100000; if(c=='o')fail=0; if(c=='1')fail=1; if(c=='n')s_radio=false; if(c=='b')s_radio=true; }
static void go(const char*x){init(); refused=0; sc=x; tot=strlen(x)+30; hook=play; run(tot);}
static void rel(void){rx(R,5);rx(KA,4);}
int main(void){
 during=rel; go("H"); ok("relache pendant l'envoi d'un maintenu : passe avant la file",is("HRk"));
 go("H");            ok("maintenu transmis",is("H"));
 go("RH");           ok("nouvel appui : relache puis maintenu",is("RH"));
 go("P");            ok("relache et maintenu dans le meme instant : ordre garde",is("RH"));
 go("H....R");       ok("relache normal : une seule fois",is("HR"));
 go("H....B");       ok("telephone perdu : relache envoye",is("HR"));
 go("k...B");        ok("telephone perdu sans PTT : aucun relache",is("k"));
 go("H..RB");        ok("telephone perdu juste apres un relache",on>=10&&hs()==1&&lastR());
 go("H....xR......o");  ok("relache refuse par l'USB : renvoye",is("HR"));
 go("H....xR....HHHHo"); ok("maintenus refuses tant que le relache n'est pas parti",refused>0&&is("HR"));
 go("H....xR...H..Ro..H"); ok("relache perdu, nouvel appui : relache avant maintenu",on>=15&&!memcmp(out+5,R,5)&&!memcmp(out+on-5,H,5)&&hs()==2);
 { static char l[1000]; strcpy(l,"xR"); for(int i=0;i<20;i++) strcat(l,"H..................."); strcat(l,"RRo"); go(l); ok("USB bloque 7 s, doigt releve : aucun maintenu ensuite",hs()==0&&lastR()); }
 { static char l[1000]; strcpy(l,"H..x"); for(int i=0;i<10;i++) strcat(l,"H..................."); strcat(l,"Ro"); go(l); ok("USB bloque pendant l'appui, doigt releve : aucun maintenu ensuite",hs()==1&&lastR()); }
 go("H....1H....");  ok("maintenu refuse par l'USB, doigt pose : pas de relache parasite",is("H"));
 go("H...HU...");    ok("radio changee : rien pour la suivante",!lastR()&&hs()<=2);
 go("H..xRUo..");    ok("radio changee pendant un relache bloque : rien pour la suivante",is("H"));
 go("H..x..BU.o");   ok("telephone puis radio perdus : rien pour la suivante",is("H"));
 go("H..x..B.o");    ok("telephone perdu, USB bloque : relache au retour",is("HR"));
 go("1k.k.k");       ok("commande sans PTT refusee par l'USB : pas de relache, suite gardee",is("kk"));
 go("nU..R.k.k..b...k"); ok("aucune radio branchee : la suivante ne recoit rien d'ancien",is("k"));
 go("BH");           ok("nouveau telephone : son PTT passe",is("H"));
 init(); { rx(H,5); uint32_t p=s_ble_gen; s_ble_gen++; ok("telephone perdu entre lecture et envoi : maintenu non transmis",!radio_send(H,5,s_usb_gen,p)&&on==0); }
 init(); while(xStreamBufferSpacesAvailable(0)>=4) rx(KA,4); ok("file pleine : relache accepte quand meme",rx(R,5)==0); 
 uint8_t w[]={0xAA,0x55,8,4,1,40,0,0,0}; init(); rx(w,9); run(4); ok("commande directe inchangee",on==9&&!memcmp(out,w,9));
 return bad; }
'''
with tempfile.TemporaryDirectory() as d:
    f=pathlib.Path(d)/'t.c'; f.write_text(C); subprocess.run(['gcc','-Wall','-Wno-unused','-o',d+'/t',str(f)],check=True); raise SystemExit(subprocess.run([d+'/t']).returncode)
