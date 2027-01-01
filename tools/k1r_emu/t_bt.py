"""0.95.044 : Bluetooth natif de l'UV-K10 Pro (USART3 + DMA canal 1), limité aux réglages simples."""
import sys,struct; B=sys.argv[1]; sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
DR=0x40004804; out=bytearray(); quand=[]
_wr=Emu.wr
def wr(s,u,off,sz,val,base):
    if base+off==DR: out.append(val&255); quand.append(s.cyc); return
    _wr(s,u,off,sz,val,base)
Emu.wr=wr
_rd=Emu.rd
def rd(s,u,off,sz,base):
    if (base+off)&~3==0x40004800: return 0xC0
    return _rd(s,u,off,sz,base)
Emu.rd=rd
def boote(on):
    fl=bytearray(b'\xff'*0x400000)
    if on:
        e=boot(fl=fl); e.run(800); fl=bytearray(e.flash); fl[0xA19C:0xA19E]=b'\x01\xb7'      # mémoire d'une radio déjà réglée
    return boot(fl=fl)
def air(e,data):                       # octets reçus du module : écrits par la DMA
    n=e.reg.get(0x4002000C,0)
    if not n: return
    for b in data:
        e.u.mem_write(e.reg[0x40020014]+64-n,bytes([b])); n=n-1 or 64
    e.reg[0x4002000C]=n
def alim(e): return e.bk.get(0x33,0)>>1&1
def bt(e,*d,ms=400):
    del out[:]; del quand[:]; e.tx.clear(); t=e.cyc; air(e,frame(*d)); e.run(ms)
    i=out.find(b'\xaaU\x09\0'); r=bytes(out[i+5:i+5+out[i+4]]) if i>=0 and out[i+5+out[i+4]]==0x0A else b''
    return r,(quand[0]-t)/48000 if quand else None
e=boote(False); e.run(800); ok('éteint par défaut',not e.r8('gBtOn') and not alim(e)); r,_=bt(e,9); ok('éteint : muet',not out); ok('éteint : canal DMA libre pour KISS BT',not e.reg.get(0x40020008,0)&1)
e=boote(True); e.run(800); ok('allumé : module alimenté',e.r8('gBtOn')==1 and alim(e),hex(e.bk.get(0x33,0)))
r,t=bt(e,4); ok('présence, sans câble',len(r)>7 and r[1]==0 and r[2]==75 and b'r46' in r,r); ok('réponse plus de 80 ms après la demande',t and 80<t<190,t); ok('rien sur le câble',not replies(e))
r,_=bt(e,9); ok('état : 56 octets',len(r)==56 and r[0]==9,len(r))
r,_=bt(e,0x0A,1,40); b0=r[-1] if r else None; r,_=bt(e,1,40,1-(b0 or 0),0); ok('réglage du bip',r[:2]==b'\1\0',r.hex()); r,_=bt(e,0x0A,1,40); ok('bip relu',bool(r),r.hex())
r,_=bt(e,0x10,0,0xFE,0xFF); ok('fréquence libre',r[:2]==b'\x10\0',r.hex()); f=44600625; r,_=bt(e,2,f&255,f>>8&255,f>>16&255,f>>24,0); ok('fréquence réglée',r[:2]==b'\2\0',r.hex()); r,_=bt(e,9); ok('fréquence relue',struct.unpack('<I',r[9:13])[0]==f,r[:20].hex())
for n,c in (('réglage protégé',(0x0D,1)),('dépôt de canal',(0x0F,0,1,2,3,4,5,6,7)),('écriture de canal',(0x0F,0x80,0,0,0,0,0)),('spectre',(0x0B,1))): r,_=bt(e,*c); ok('refusé : '+n,not out,out.hex())
r,_=bt(e,0x0F,0x81,0,0,0); ok('canal lu',len(r)>3 and r[0]==0x0F,r.hex())
del out[:]
for _ in range(6): air(e,bytes([0xAA,0x55,6,1,0xA4])); e.run(200)
ok('PTT par Bluetooth natif : aucune émission',not e.pa()); air(e,bytes([0xAA,0x55,3,10])); e.run(400); ok('touche ignorée',not out)
g=bytearray(frame(9)); g[-1]^=1; air(e,g); e.run(300); ok('trame abîmée ignorée',not out); air(e,frame(9)[:4]); e.run(300); r,_=bt(e,9); ok('trame coupée puis bonne',len(r)==56)
e.ka=True; e.usb(KA); e.run(300); n=0
for i in range(12):
    r,_=bt(e,9,ms=300); n+=len(r)==56
ok('12 demandes avec le câble branché',n==12,n); r=cmd(e,9); ok('le câble répond sur le câble',len(r)==56)
r=cmd(e,1,0x89,0,0,ms=900); ok('éteint depuis le téléphone, par câble',r[:2]==b'\1\0' and not e.r8('gBtOn') and not alim(e),r.hex()); r=cmd(e,1,0x89,1,0,ms=1500); ok('rallumé',e.r8('gBtOn')==1 and alim(e),r.hex()); r2,_=bt(e,9); ok('répond de nouveau par Bluetooth',len(r2)==56); ok('gardé en mémoire',bytes(e.flash[0xA19C:0xA19E])==b'\x01\xb7'); r=cmd(e,0x0A,1,0x89); ok('réglage lu',len(r)>=6 and r[1]==0,r.hex()); ok('aucune erreur processeur',not e.err and not e.reset,e.err); k=e.unused_stack(); ok('pile',k>1024,k); print(sum(res),'/',len(res))
