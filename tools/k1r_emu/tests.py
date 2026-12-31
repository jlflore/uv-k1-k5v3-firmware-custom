"""Essais de la r34 (et comparaison avec la r33) sur le vrai binaire, puce radio simulée."""
import sys;sys.path.insert(0,'tools/k1r_emu')
from emu import *
b=sys.argv[1]; res=[]
def frame(*d):
    c=8^len(d)
    for x in d:c^=x
    return bytes([0xAA,0x55,8,len(d),*d,c])
KA=bytes([0x55,0xAA,0,0]);H=bytes([0xAA,0x55,6,1,1^0xA5]);Rl=bytes([0xAA,0x55,6,0,0xA5])
def prep(f):
    """Étalonnage de batterie et textes du firmware, comme après une installation par UV Studio."""
    a=open(b+'/f4hwn.fusion.assets.bin','rb').read(); f[0x003EC000:0x003EC000+len(a)]=a
    f[0x20140:0x2014c]=struct.pack('<6H',1750,1900,2100,2476,2500,2300); return f
def boot(ms=4000,fl=None):
    f=prep(fl or bytearray(b'\xff'*0x400000)); e=Emu(b,f); e.run(ms)
    while e.reset: e=Emu(b,e.flash); e.run(ms)      # premier démarrage : réglages par défaut puis redémarrage
    assert not e.err,e.err; e.ka=True; e.run(700); return e
def replies(e):
    t=bytes(e.tx);out=[];i=0
    while i<len(t)-5:
        if t[i]==0xAA and t[i+1]==0x55 and t[i+2]==9:
            n=t[i+3]<<8|t[i+4]; out.append(t[i+5:i+5+n]); i+=6+n
        else:i+=1
    return out
def cmd(e,*d,ms=150):
    e.tx.clear(); e.usb(KA+frame(*d)); e.run(ms); r=[x for x in replies(e) if x[0]==d[0]]; return bytes(r[-1]) if r else b''
def hold(e,ms):
    n=0
    for _ in range(ms//200):
        e.usb(H)
        if not e.run(200): return False
    return True
def ok(n,c,x=''): res.append(bool(c)); print(('OK   ' if c else 'ECHEC'),n,x,flush=True)
F=(14550000).to_bytes(4,'little')
def g(e): 
    r=cmd(e,2,*F); return r
which=sys.argv[2]
if which=='A':
    e=boot(); r=g(e); ok('fréquence réglée',r[1:2]==b'\0')
    ok('version',True,cmd(e,4)[7:])
    hold(e,600); ok('PTT à distance : émission',e.pa() and e.r8('gCurrentFunction')==1)
    r=cmd(e,1,40,0,0); ok('réglage refusé pendant l\'émission (6)',r==bytes([1,6]),r.hex()); hold(e,200); ok('émission non coupée par le réglage',e.pa())
    e.ka=False; t=e.t(); e.run(3000,lambda s:not s.pa()); ok('perte de liaison : porteuse coupée',not e.pa(),f'{e.t()-t+0:.2f} s après la perte')
    e.ka=True; e.run(500); hold(e,1000); ok('« maintenu » en retard : pas de réémission',not e.pa())
    e.usb(Rl); e.run(100); hold(e,600); ok('relâchement puis appui : émission',e.pa())
    e.usb(Rl); e.run(300); ok('relâchement : porteuse coupée',not e.pa()); 
    e.run(800); t=e.t()
    while e.t()-t<33:
        e.usb(H); e.run(200)
        if e.t()-t>1 and not e.pa(): break
    ok('plafond 30 s',not e.pa() and 29<e.t()-t<31.5,f'{e.t()-t:.1f} s'); hold(e,1500); ok('toujours coupé si le téléphone insiste',not e.pa())
if which=='B':
    e=boot(); g(e); hold(e,600); ok('émission',e.pa())
    # boucle principale figée : saut à soi-même
    e.u.mem_write(0x20003000-0x100,b'\xfe\xe7'); e.pc=(0x20003000-0x100)|1; e.slice=3000
    t=e.t(); n=len(e.bklog); e.run(9000); 
    ok('boucle figée en émission : porteuse coupée',not e.pa(),f'{e.t()-t:.1f} s, redémarrage={e.reset}')
    print('     dernières écritures radio :',[(hex(r),hex(v)) for _,r,v in e.bklog[n:]][:8])
    e=boot(); g(e); hold(e,600); e.pc=e.vec[3]; e.handler=True
    e.run(300); ok('erreur matérielle en émission : porteuse coupée',not e.pa(),f'redémarrage={e.reset}')
    # figé au milieu d'un échange avec la puce radio
    e=boot(); g(e); hold(e,600); e.u.hook_add(UC_HOOK_CODE,lambda u,a,s,d:None,None,1,0) if 0 else None
    e.pins(0x50001400,e.odr.get(0x50001400,0)&~(1<<9)); e.odr[0x50001400]&=~(1<<9); e.bits=0x5a5;e.nb=11
    e.u.mem_write(0x20003000-0x100,b'\xfe\xe7'); e.pc=(0x20003000-0x100)|1; e.slice=3000; e.run(9000)
    ok('figée au milieu d\'un échange radio : porteuse coupée',not e.pa(),f'redémarrage={e.reset}')
    e=boot(); e.u.mem_write(0x20003000-0x100,b'\xfe\xe7'); e.pc=(0x20003000-0x100)|1; e.slice=3000; e.run(8000); ok('boucle figée en veille : aucun redémarrage',not e.reset)
if which=='C':
    e=boot(); g(e); n=len(e.bklog); r=cmd(e,1,68,1,0); ok('SetNFM accepté sans activer le PA',r==b'\1\0' and not any(a==0x33 and v&0x20 for _,a,v in e.bklog[n:]),r.hex())
    r=cmd(e,1,54,99,0); ok('SQL=99 refusé (2)',r==b'\1\2',r.hex()); r=cmd(e,1,54,3,0); ok('SQL=3 accepté',r==b'\1\0',r.hex())
    n=len(e.bklog); cmd(e,1,40,0,0); m=[a for _,a,v in e.bklog[n:]]; ok('bip : radio non reconfigurée',0x30 not in m and 0x38 not in m,f'{len(m)} écritures')
    for fn,w in((3,2),(4,2),(2,3),(0,0)):
        e.w8('gCurrentFunction',fn); a=e.sym['K1R_BuildStatus']&~1
        u=e.u; sp=u.reg_read(UC_ARM_REG_SP); save=[u.reg_read(x) for x in R+[UC_ARM_REG_R4,UC_ARM_REG_R5,UC_ARM_REG_R6,UC_ARM_REG_R7]]
        u.reg_write(UC_ARM_REG_R0,0x20002f00);u.reg_write(UC_ARM_REG_R1,0);u.reg_write(UC_ARM_REG_LR,0x20002ef1);u.mem_write(0x20002ef0,b'\xfe\xe7');u.ctl_flush_tb(); u.emu_start(a|1,0x20002ef0)
        v=u.mem_read(0x20002f00,48); u.reg_write(UC_ARM_REG_SP,sp); [u.reg_write(x,y) for x,y in zip(R+[UC_ARM_REG_R4,UC_ARM_REG_R5,UC_ARM_REG_R6,UC_ARM_REG_R7],save)]
        ok(f'0x09, fonction interne {fn} -> {w}',v[5]==w,f'lue {v[5]}, ligne {v[30]:#x}')
if which=='D':
    e=boot(); g(e); r=cmd(e,7,1); ok('furtif activé',r==b'\7\0' and e.r8('gK1R_Stealth')==1)
    # voyant vert demandé pendant le furtif
    u=e.u
    def call(name,*args):
        rs=R+[UC_ARM_REG_R4,UC_ARM_REG_R5,UC_ARM_REG_R6,UC_ARM_REG_R7,UC_ARM_REG_SP]; sv=[u.reg_read(x) for x in rs]
        for x,y in zip(R,args): u.reg_write(x,y)
        u.mem_write(0x20002ef0,b'\xfe\xe7'); u.reg_write(UC_ARM_REG_LR,0x20002ef1); u.ctl_flush_tb(); u.emu_start((e.sym[name]&~1)|1,0x20002ef0)
        for x,y in zip(rs,sv): u.reg_write(x,y)
    call('BK4819_ToggleGpioOut',5,1); ok('furtif : voyant vert reste éteint',not e.bk[0x33]&0x10,hex(e.bk[0x33]))
    e.w8('gK1R_Stealth',0); call('BK4819_ToggleGpioOut',5,1); ok('hors furtif : voyant vert allumé (témoin)',e.bk[0x33]&0x10,hex(e.bk[0x33])); call('BK4819_ToggleGpioOut',5,0); e.w8('gK1R_Stealth',1)
    e.ka=False; t=e.t(); e.run(9000,lambda s:s.r8('gK1R_Stealth')==0); ok('furtif : afficheur rétabli sans téléphone',e.r8('gK1R_Stealth')==0,f'{e.t()-t:.1f} s')
    e.usb(H); e.run(1); e.usb(Rl); e.run(50)
    print('pile minimale vue : ',e.minsp-0x20002a4c,'octets libres')
print(f'{sum(res)}/{len(res)}')
