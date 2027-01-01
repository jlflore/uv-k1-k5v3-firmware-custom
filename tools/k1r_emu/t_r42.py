"""r42 : aucune émission ouverte par une touche du téléphone : 1750 Hz avec clavier lu en retard, et appli externe (ToneCall)."""
import sys,os
from unicorn import UC_HOOK_CODE
src=open('tools/k1r_emu/t_spectre.py').read(); exec(src[:src.index("ns=install(fl")])
K10=b'K10' in open(B+'/f4hwn.fusion.bin','rb').read()[:0] or os.path.exists(B.replace('/build/Fusion','')+'/App/app/gps.c')
if not os.path.exists(AP+'ToneCall.app'): AP=AP.replace('v8.0.1','v8.0.0')
if not os.path.exists(AP+'ToneCall.app'): AP='/tmp/k1r/r34/archive/apps/v8.0.0/'
install(fl,'ToneCall.app',0,8)
e=boot(fl=fl); g(e)
def tx(clear,key_,quoi='gLastKeySerial'):
    """appui court ; clear = fait oublier l'origine de la touche (contre-épreuve)"""
    a=e.sym['gLastKeySerial']
    h=[e.u.hook_add(UC_HOOK_CODE,lambda u,ad,n,d: u.mem_write(a,b'\0'),None,e.sym[f]&~1,e.sym[f]&~1) for f in ('app_tx_state','app_tx_set_params')] if clear else []
    e.usb(KA+key(key_)); pa=False
    for _ in range(70):
        e.w8('gSerialQuiet10ms',0)                 # la temporisation de 1,2 s est passée
        if clear: e.w8(quoi,0)
        e.run(10); pa|=bool(e.pa())
    for x in h: e.u.hook_del(x)
    return pa
cmd(e,1,23,6 if K10 else 7,0); e.run(600)
ok('F1 = 1750 Hz, lue en retard : pas d\'émission',not tx(False,18))
ok('F1 du téléphone, puis une touche du poste avant son relâchement : pas d\'émission (r43)',not tx(True,18)); ok('contre-épreuve : sans l\'origine, elle émettrait',tx(True,18,'gKeyReading1Phone')); press(e,13); e.run(500)
press(e,15,7); e.run(500); press(e,10); e.run(900)
ok('appli externe ouverte',cmd(e,1,19,0,0)[1] in (4,0) and cmd(e,0x10,0,0xFF,0xFF)[1]==4)
press(e,15,1,2,3,4,5,10); e.run(500)
ok('ToneCall, MENU du téléphone : pas d\'émission',not tx(False,10))
ok('contre-épreuve : sans l\'origine, ToneCall émettrait',tx(True,10))
ok('aucune erreur processeur',not e.err,e.err); print(sum(res),'/',len(res)); sys.exit(0 if all(res) else 1)
