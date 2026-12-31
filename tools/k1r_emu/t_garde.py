import sys;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
e=boot(); g(e)
for nm,m,v in(('PTT ID au début et à la fin',47,3),('Roger',0,0)):
    if m: print(nm,cmd(e,1,m,v,0).hex())
print('code',cmd(e,3,*b'12345678').hex())
mx=[0]
def run(ms):
    end=e.cyc+ms*48000
    while e.cyc<end:
        if e.ka and e.cyc>=e.nextka: e.nextka=e.cyc+250*48000; e.usb(KA)
        if not e.step(): return False
        mx[0]=max(mx[0],e.r16('k1rTxStall'))
    return True
# temps DTMF au maximum possible
import re
for k in range(3):
    for _ in range(12):
        e.usb(H); 
        if not run(200): break
    ok('émission lancée',e.pa()); print('émission',e.pa(),'t',round(e.t(),1),'attente maximale',mx[0]*10,'ms, reset',e.reset)
    e.usb(Rl); run(4000); print(' relâché, porteuse',e.pa(),'attente max',mx[0]*10,'ms')
ok('émissions longues avec tonalités : pas de redémarrage',not e.reset)
# PTT physique tenu 45 s
e.idr[0x50000400]&=~(1<<10); t=e.t(); run(45000); ok('PTT de la radio tenu 45 s : pas de redémarrage',not e.reset and e.pa(),f'{e.t()-t:.0f} s, attente max {mx[0]*10} ms'); e.idr[0x50000400]=0xffff; run(3000)
n=e.unused_stack(); ok('pile',n>1024,f'{n} octets jamais utilisés')
