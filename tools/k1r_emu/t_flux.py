"""r39 : spectre en données (0x0B). Une trame par 50 ms au plus, plus d'image pendant ce temps, retour seul à l'image."""
import sys
src=open('tools/k1r_emu/t_spectre.py').read(); exec(src[:src.index("r=cmd(e,9); ok('spectre ouvert")])
import random
from unicorn import UC_HOOK_CODE
SYM='K5VIEWER_Send' if 'K5VIEWER_Send' in e.sym else 'cdc_acm_data_send_with_dtr'
e.ka=True; e.run(1000); N=[0]; NV=[60,90]
e.bkread=lambda r: random.randint(*NV) if r==0x67 else 0 if r==0x0C else e.bk.get(r,0)
e.u.hook_add(UC_HOOK_CODE,lambda u,a,s,d: N.__setitem__(0,N[0]+1),None,e.sym[SYM]&~1,e.sym[SYM]&~1)
def trames(tx):
    D=[];I=0;i=0
    while True:
        i=tx.find(b'\xaaU',i)
        if i<0: return D,I
        if tx[i+2]==2: I+=1
        if tx[i+2]==9 and tx[i+5]==0x0B and tx[i+4]>2: D.append(tx[i+5:i+5+tx[i+4]]); assert tx[i+5+tx[i+4]]==0x0A
        i+=5
def mesure(s,dem):
    N[0]=0; e.tx.clear()
    for _ in range(s):
        if dem: e.usb(KA+frame(0x0B,1))
        e.run(1000)
    return (N[0],len(e.tx))+trames(bytes(e.tx))
n,o,D,I=mesure(3,False); print('image : ',n,'envois,',o,'octets,',I,'images en 3 s'); ok('sans demande : aucune trame de spectre',not D and I>0)
r=cmd(e,0x0B,1); n,o,D,I=mesure(3,True); print('données :',n,'envois,',o,'octets,',len(D),'trames en 3 s'); ok('avec demande : 15 à 20 trames par seconde, aucune image',45<=len(D)<=61 and I==0,(len(D),I))
import struct; ok('r45 : le début d\'axe ne bouge jamais pendant le balayage',len({struct.unpack('<I',d[26:30])[0] for d in D})==1,{struct.unpack('<I',d[26:30])[0] for d in D})
d=D[-1]; nb=d[31]; ok('trame : statut 0, contexte comme 0x06, 64 niveaux',d[1]==0 and nb==64 and len(d)==32+nb and (d[4:26]==cmd(e,6)[2:24][:22] or d[4:8]==cmd(e,6)[2:6]),d.hex())
ok('numéros qui se suivent',all((D[i+1][2]-D[i][2])&255==1 for i in range(len(D)-1))); NV[:]=[60,62]; mesure(2,True); n,o,D2,I=mesure(3,True); ok('bruit seul : la position avance',len({x[3] for x in D2})>5,(D2[-1][7],sorted({x[3] for x in D2})[:12]))
fq=struct.unpack('<I',d[10:14])[0]; stp=struct.unpack('<H',d[14:16])[0]; deb=struct.unpack('<I',d[26:30])[0]; ok('début de l\'axe cohérent avec la fréquence',deb in (fq,fq-nb*stp//2),(fq,stp,deb))
ok('niveaux plausibles (30 à 45)',sum(30<=x<=45 for x in d[32:])>nb//2,list(d[32:50]))
e.usb(KA+frame(0x0B,0)); e.run(300); n,o,D,I=mesure(1,False); ok('arrêt demandé : l\'image revient',not D and I>0)
cmd(e,0x0B,1); mesure(1,True); e.tx.clear(); e.run(7000); D,I=trames(bytes(e.tx)); e.tx.clear(); e.run(500); D,I=trames(bytes(e.tx)); ok('demande non renouvelée : l\'image revient seule',not D and I>0)
cmd(e,0x0B,1); mesure(1,True); hold(e,600); ok('aucune émission pendant le flux',not e.pa()); e.usb(Rl); e.run(200)
for _ in range(4):
    press(e,13)
    if cmd(e,9)[32]==0: break
e.run(600); ok('sortie du spectre pendant le flux : écran normal',trames(bytes(e.tx)) and cmd(e,9)[32]==0); hold(e,700); ok('PTT utilisable ensuite',e.pa()); e.usb(Rl); e.run(300)
ok('hors spectre : 0x0B refusé',cmd(e,0x0B,1)[1]==9); k=e.unused_stack(); ok('pile',k>1024,k); ok('aucune erreur processeur',not e.err,e.err); print(sum(res),'/',len(res))
