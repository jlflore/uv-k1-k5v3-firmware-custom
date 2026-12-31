"""Un canal écrit par l'appli (0x051D) est-il pris en compte sans redémarrer ? Vrai binaire, puce radio simulée."""
import sys;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
KEY=bytes([0x16,0x6C,0x14,0xE6,0x2E,0x91,0x0D,0x40,0x21,0x35,0xD5,0x40,0x13,0x03,0xE9,0x80]); TS=0x12345678
def crc(b):
    c=0
    for x in b:
        c^=x<<8
        for _ in range(8): c=((c<<1)^0x1021 if c&0x8000 else c<<1)&0xffff
    return c
def prog(p):
    q=p+struct.pack('<H',crc(p)); return b'\xab\xcd'+struct.pack('<H',len(p))+bytes(x^KEY[i%16] for i,x in enumerate(q))+b'\xdc\xba'
def hello(e): e.usb(prog(struct.pack('<HHI',0x514,4,TS))); e.run(200)
def write(e,off,d): e.usb(prog(struct.pack('<HHHBBI',0x51D,8+len(d),off,len(d),1,TS)+d)); e.run(200); assert bytes(e.flash[off:off+len(d)])==d,('écriture',hex(off))
def rec(f,p=1): return struct.pack('<II',f,0)+bytes([0,0,0,0,(p<<2)|2,0,3,0])
att=lambda l:struct.pack('<H',5|l<<8)
def st(e):
    r=cmd(e,9); o=6; return dict(canal=struct.unpack('<H',r[o+1:o+3])[0],f=struct.unpack('<I',r[o+3:o+7])[0],p=r[o+7],liste=r[o+11],type=r[o])
def key(e,k):
    for x in (k,19): e.usb(bytes([0xAA,0x55,3,x])); e.run(120)
    e.run(500)
def attrs(e,n,l):          # l'écriture se fait par 8 octets : on repart de la mémoire
    a=0x8000+2*n; b8=a&~7; d=bytearray(e.flash[b8:b8+8]); d[a-b8:a-b8+2]=l; write(e,b8,bytes(d))
NX,PV=12,11      # avec le réglage par défaut, KEY_DOWN monte dans les canaux
e=boot(); e.run(1500); f=e.flash
for n,fr in enumerate((44600625,44601875,44603125)): f[n*16:n*16+16]=rec(fr); f[0x4000+n*16:0x4010+n*16]=(b'CANAL %d'%(n+1)).ljust(16,b'\0'); f[0x8000+2*n:0x8002+2*n]=att(1)
f[0xA010:0xA016]=struct.pack('<3H',0,0,struct.unpack('<H',f[0xA014:0xA016])[0])
e=Emu(b,f); e.run(4000); e.ka=True; e.run(700); print('départ',st(e))
for k in(NX,PV): key(e,k); print('touche',k,st(e))
if st(e)['canal']!=1: print('position inattendue')
hello(e)
write(e,16,rec(44610000,3)); key(e,NX); s=st(e); print(s); ok('autre canal modifié : bon dès qu\'on y passe',s['canal']==2 and s['f']==44610000 and s['p']==3)
write(e,16,rec(44620000,5)); s=st(e); print(s); ok('canal affiché modifié : pris aussitôt',s['f']==44620000); e.run(8000); s=st(e); print(s); ok('canal affiché modifié : pris après 8 s',s['f']==44620000)
key(e,NX); print(st(e)); key(e,PV); s=st(e); print(s); ok('canal affiché modifié : pris en changeant puis revenant',s['canal']==2 and s['f']==44620000)
key(e,PV); hello(e); attrs(e,1,att(3)); key(e,NX); s=st(e); print(s); ok('liste de balayage modifiée : prise en y passant',s['canal']==2 and s['liste']==3)
key(e,NX); print(st(e)); hello(e); write(e,48,rec(44640000)); attrs(e,3,att(1)); key(e,NX); s=st(e); print(s); ok('nouveau canal 4 : accessible',s['canal']==4 and s['f']==44640000)
hello(e); attrs(e,1,b'\xff\xff'); 
key(e,PV); print(st(e)); key(e,PV); s=st(e); print(s); ok('canal 2 effacé : sauté',s['canal']!=2)
f=e.flash; e=Emu(b,f); e.run(4000); e.ka=True; e.run(700); print('après redémarrage',st(e)); key(e,NX); print(st(e)); key(e,NX); print(st(e)); print('erreurs',e.err,e.reset)
