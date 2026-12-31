"""Cas signalés à la relecture de la r34 : DTMF et PTT à distance, sortie d'appli, redémarrage à tort."""
import sys;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
def setw(e,name,off,v): e.u.mem_write(e.sym['gEeprom']+off,struct.pack('<H',v))
# réglages DTMF en flash : durées au maximum (100 x 10 ms)
def slow():
    fl=bytearray(b'\xff'*0x400000); b=boot(fl=fl); return fl
def find(e,preload,first,hash_,per,inter):
    """Retrouve les cinq durées (valeurs par défaut 300,100,100,100,100) et les remplace."""
    a=e.sym['gEeprom']&~0; m=bytes(e.u.mem_read(a,0x400)); pat=struct.pack('<5H',300,100,100,100,100); i=m.find(pat); assert i>=0 and m.find(pat,i+1)<0
    e.u.mem_write(a+i,struct.pack('<5H',preload,first,hash_,per,inter))
def tx(e,ms):
    """Téléphone qui tient le PTT ; renvoie la durée réelle de porteuse."""
    on=0; last=e.t(); end=e.t()+ms/1000; nh=0
    while e.t()<end:
        if e.t()>=nh: nh=e.t()+.2; e.usb(H)
        e.run(20); n=e.t(); on+=(n-last) if e.pa() else 0; last=n
    return on
e=boot(); g(e); ok('PTT ID réglé (début et fin)',cmd(e,1,47,3,0)==b'\1\0')
find(e,1000,1000,1000,1000,1000)
on=tx(e,14000); ok('code de début de 11 s : la liaison saine n\'expire pas',on>13 and e.pa(),f'porteuse {on:.1f} s sur 14')
# téléphone perdu pendant la suite : coupure rapide, sans code de fin de 10 s
e.ka=False; t=e.t(); e.run(15000,lambda s:not s.pa()); ok('liaison perdue : coupure sans code de fin',e.t()-t<1.5,f'{e.t()-t:.2f} s')
e.ka=True; e.usb(Rl); e.run(1000)
# liaison perdue PENDANT le code de début
hold(e,1600); assert e.pa(); e.ka=False; t=e.t(); e.run(20000,lambda s:not s.pa()); ok('liaison perdue pendant le code de début',e.t()-t<1.5,f'{e.t()-t:.2f} s')
e.ka=True; e.usb(Rl); e.run(1000)
t=e.t(); nh=0; started=None
while e.t()-t<50:
    if e.t()>=nh: nh=e.t()+.2; e.usb(H)
    e.run(20)
    if e.pa() and started is None: started=e.t()
    if started and not e.pa(): break
ok('plafond 30 s avec codes au maximum',started and e.t()-started<31.5,f'{e.t()-started:.1f} s'); e.usb(Rl); e.run(1000)
# relâchement normal : le code de fin est bien envoyé
find(e,300,100,100,100,100) if 0 else None
hold(e,12000); e.usb(Rl); t=e.t(); e.run(20000,lambda s:not s.pa()); ok('relâchement normal : code de fin conservé',5<e.t()-t<12,f'{e.t()-t:.1f} s'); ok('aucun redémarrage',not e.reset and not e.err)
# relâché pendant le code de début, puis relâché juste après l'expiration
e.run(1500); hold(e,1600); assert e.pa(); e.usb(Rl); t=e.t(); e.run(20000,lambda s:s.r8('gK1R_TxStartCode')==0 if 'gK1R_TxStartCode' in s.sym else not s.pa()); ok('relâché : code de début interrompu',e.t()-t<.5,f'{e.t()-t:.2f} s'); e.run(15000,lambda s:not s.pa()); e.run(500)
hold(e,1600); assert e.pa(); e.ka=False; e.run(4000,lambda s:s.r8('gRemotePttExpired')==1); e.usb(Rl); t=e.t(); e.run(20000,lambda s:not s.pa()); ok('relâché juste après l\'expiration : pas de code de fin',e.t()-t<.6,f'{e.t()-t:.2f} s'); e.ka=True; e.run(800)
# téléphone qui insiste pendant un redémarrage de la radio
e=Emu(b,bytearray(e.flash)); e.ka=True; on=tx(e,6000); ok('redémarrage de la radio, PTT tenu : pas d\'émission',on==0,f'{on:.1f} s'); e.usb(Rl); e.run(300); hold(e,800); ok('nouvel appui : émission',e.pa()); e.usb(Rl); e.run(800)
# durée maximale atteinte au PTT de la radio, encore tenu, puis boucle occupée 8 s
e=boot(); g(e); 
e.idr[0x50000800]&=~(1<<13); e.run(1000); assert e.pa(); e.w8('gTxTimeoutReached',1) ; e.run(1500); print('après durée maximale : porteuse',e.pa(),'fonction',e.r8('gCurrentFunction'))
e.u.mem_write(0x20002f00,b'\xfe\xe7'); pc=e.pc; e.pc=0x20002f01; e.slice=3000; e.run(8000); ok('durée maximale atteinte, longue opération : pas de redémarrage',not e.pa() and not e.reset)
print(sum(res),'/',len(res))
