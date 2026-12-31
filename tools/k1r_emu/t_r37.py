"""r37 : canaux écrits sans redémarrer (0x0F, 0x0E, 0x051D), lecture de tous les réglages, signal, réglages protégés."""
import sys;B=sys.argv[1]
src=open('tools/k1r_emu/t_canaux.py').read(); exec(src[:src.index('NX,PV=')])
K10='gK10KeypadMap' in open('App/app/menu.c').read(); NX,PV=(12,11) if K10 else (11,12)   # sens des touches selon le poste
def st(e):
    r=cmd(e,9); L=[]
    for o in (6,18): L.append(dict(type=r[o],canal=struct.unpack('<H',r[o+1:o+3])[0],f=struct.unpack('<I',r[o+3:o+7])[0],p=r[o+7],liste=r[o+11]))
    return r,L[0],L[1]
def fiche(f,nom,l,p=1): return rec(f,p)+nom.encode().ljust(10,b'\0')+struct.pack('<H',l<<8)
def put(e,ch,d,bad=0):
    for o in range(0,28,7): r=cmd(e,0x0F,o,*d[o:o+7]); assert r==bytes([15,0,o]),r.hex()
    return cmd(e,0x0F,0x80,ch&255,ch>>8,*struct.pack('<H',crc(d)^bad),ms=400)[1]
def rd(e,*p):
    r=cmd(e,10,len(p),*p); o=4; out=[]
    for _ in p: n=r[o+2]; out.append((r[o+1],int.from_bytes(r[o+3:o+3+n],'little') if n else None)); o+=3+n
    return out
def canaux(e):
    f=e.flash
    for n,fr in enumerate((44600625,44601875,44603125)): f[n*16:n*16+16]=rec(fr); f[0x4000+n*16:0x4010+n*16]=(b'CANAL %d'%(n+1)).ljust(16,b'\0'); f[0x8000+2*n:0x8002+2*n]=att(1)
    f[0xA010:0xA01A]=struct.pack('<5H',0,0,1029,1,1); e=Emu(b,f); e.run(4000); e.ka=True; e.run(700); return e
FL,TX,DC,BC,RS=80,13,16,82,85
def ask(p,v): return cmd(e,0x0D,p,v&255,v>>8)
def go(p,v,t): return cmd(e,0x0D,p,v&255,v>>8,t,0xA5,ms=500)
e=boot(); g(e); hold(e,800); ok('refus pendant une émission (6)',e.pa() and ask(FL,1)[1]==6 and cmd(e,0x0E)[1]==6 and st(e)[0][50]==0xFF and e.pa()); e.usb(Rl); e.run(800)
e=boot(); e.run(1500); e=canaux(e); r,A,Bz=st(e); print(A,Bz)
ok('état au format 3, 56 octets',len(r)==56 and r[2]==3); ok('signal et ligne mesurée',struct.unpack('<H',r[48:50])[0]==e.rssi and r[50] in(0,1),r[48:52].hex()); ok('batterie en %',0<r[51]<=100,r[51])
ok('canal affiché récrit : pris aussitôt',put(e,0,fiche(44650000,'NEUF',2,4))==0 and (lambda x:x['f']==44650000 and x['p']==4 and x['liste']==2)(st(e)[1]))
ok('canal affiché sur B aussi',put(e,1,fiche(44651250,'DEUX',1))==0 and st(e)[2]['f']==44651250)
ok('lecture d\'un canal',cmd(e,0x0F,0x81,0,0)[:5]==bytes([15,0,0x81,0,0]) and b'NEUF' in cmd(e,0x0F,0x81,0,0))
ok('CRC faux refusé (3)',put(e,2,fiche(44660000,'X',1),1)==3); ok('fréquence hors bande refusée (2)',put(e,2,fiche(100,'X',1))==2); ok('canal 1025 refusé (2)',put(e,1024,fiche(44660000,'X',1))==2)
ok('trame trop longue refusée (1)',cmd(e,0x0F,25,1,2,3,4)[1]==1); ok('rien écrit par les refus',struct.unpack('<I',e.flash[32:36])[0]==44603125)
ok('canal 4 créé et accessible',put(e,3,fiche(44640000,'QUATRE',1))==0); key(e,PV); x=st(e)[1]; ok('  en y passant',x['canal']==4 and x['f']==44640000,x); key(e,NX)
hello(e); write(e,16,rec(44670000,2)); r0=st(e)[2]['f']; r=cmd(e,0x0E,ms=400); ok('0x0E après programmation : ligne B relue',r==b'\x0e\0' and r0==44651250 and st(e)[2]['f']==44670000)
key(e,NX); attrs(e,2,att(3)); key(e,NX); x=st(e)[1]; ok('liste changée par programmation, sans 0x0E',x['canal']==3 and x['liste']==3,x)
# constats de ChatGPT : canal 244 (ancienne adresse de la clé), enregistrement local en attente
put(e,243,fiche(44680000,'A244',1)); a=bytearray(att(1)); a[0]|=0x80; hello(e); attrs(e,1,bytes(a)); write(e,243*16,rec(44690000)); e.run(500); ok('canal 244 récrit : les exclusions de balayage restent',e.flash[0x8002]&0x80)
hello(e); attrs(e,1,att(1)); cmd(e,0x0E,ms=400)
# lecture de tous les réglages
sel=e.r32('gSubMenuSelection'); L={}
for i in range(1,86,7): L.update(zip(range(i,min(i+7,86)),rd(e,*range(i,min(i+7,86)))))
print('lisibles :',sum(s==0 for s,_ in L.values()),'| refusés :',[k for k,(s,_) in L.items() if s]); ok('menu ouvert non perturbé',sel==e.r32('gSubMenuSelection'))
bad=[]
for p,(s,v) in L.items():
    if s or v is None or p in(45,46,8): continue
    w=v+1 if cmd(e,1,p,*struct.pack('<H',(v+1)&0xffff))==b'\1\0' else v-1 if v and cmd(e,1,p,*struct.pack('<H',v-1))==b'\1\0' else None
    if w is None: continue
    g2=rd(e,p)[0][1]
    if g2!=w: bad.append((p,v,w,g2))
    cmd(e,1,p,*struct.pack('<H',v))
print('relus différents de ce qui est écrit :',bad)
if K10: print('menus du K10 :',rd(e,*range(0x81,0x88)),rd(e,0x88,0x89)); r=cmd(e,1,0x81,3,0); ok('F3Shrt réglé',r==b'\1\0' and rd(e,0x81)==[(0,3)],(r.hex(),rd(e,0x81))); ok('KeyInf et SetRGB refusés en 0x01',cmd(e,1,0x87,0,0)[1]==3 and cmd(e,1,0x88,0,0)[1]==3)
# réglages protégés (positions K1)
ok('0x01 refuse toujours F Lock',cmd(e,1,FL,1,0)[1]==3)
v0=rd(e,FL)[0][1]; r=ask(FL,2); ok('demande : jeton, rien de changé',len(r)==6 and r[1]==0 and rd(e,FL)[0][1]==v0,r.hex()); t=r[5]
ok('jeton faux refusé (7)',go(FL,2,t^2)[1]==7); ok('… et l\'ancien jeton est annulé',go(FL,2,t)[1]==7 and rd(e,FL)[0][1]==v0)
t=ask(FL,2)[5]; ok('autre valeur refusée (7)',go(FL,3,t)[1]==7); t=ask(FL,2)[5]; ok('confirmé',go(FL,2,t)==b'\x0d\0' and rd(e,FL)[0][1]==2); ok('jeton à usage unique',go(FL,2,t)[1]==7)
t=ask(TX,0)[5]; e.run(21000); ok('jeton périmé après 20 s (7)',go(TX,0,t)[1]==7); ok('réglage ordinaire refusé ici (3)',ask(40,1)[1]==3); ok('hors bornes refusé (2)',ask(FL,50)[1]==2)
t=ask(TX,0)[5]; c=st(e)[1]['canal']-1; ok('TXLock gardé dans le canal',go(TX,0,t)[1]==0 and not e.flash[c*16+12]&0x40 and bytes(e.flash[0x4000+c*16:0x4005+c*16])!=b'\0'*5,c); t=ask(TX,1)[5]; go(TX,1,t); ok('  et remis',e.flash[c*16+12]&0x40)
t=ask(BC,2050)[5]; ok('BatCal',go(BC,2050,t)[1]==0 and rd(e,BC)[0][1]==2050)
c=st(e)[1]['canal']-1; t=ask(DC,c)[5]; ok('canal affiché effacé : la radio passe au suivant',go(DC,c,t)[1]==0 and st(e)[1]['canal']-1!=c,st(e)[1]); ok('canal vide : effacement refusé (2)',ask(DC,500)[1]==2)
t=ask(RS,1)[5]; go(RS,1,t); ok('Reset : la radio redémarre',e.reset); e=Emu(b,e.flash); e.run(5000)
while e.reset: e=Emu(b,e.flash); e.run(5000)
e.ka=True; e.run(700); ok('Reset : F Lock revenu au réglage par défaut',rd(e,FL)[0][1]!=2,rd(e,FL))
ok('aucune erreur processeur',not e.err,e.err); print('pile libre',e.unused_stack()); print(sum(x for x in res if isinstance(x,(bool,int))),'/',len(res))
