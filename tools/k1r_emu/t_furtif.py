"""r35 : en furtif, le téléphone reçoit toujours les témoins d'émission et de réception, voyants éteints."""
import sys;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
def flags(e,ms=700):
    """Dernier octet de témoins envoyé avec une image (F0 | témoins, puis AA 55 02)."""
    e.tx.clear(); e.run(ms); t=bytes(e.tx); i=t.rfind(b'\xaa\x55\x02'); return t[i-1]&15 if i>0 else None
def tx(e,ms):
    f=[]
    for _ in range(ms//200): e.usb(H); f.append(flags(e,200))
    return [x for x in f if x is not None]
for stealth in(0,1):
    n='furtif' if stealth else 'normal'
    e=boot(); g(e); 
    if stealth: assert cmd(e,7,1)==b'\7\0'; e.run(300)
    ok(n+' : au repos, ni émission ni réception',(flags(e) or 0)&6==0)
    f=tx(e,1600); ok(n+" : témoin d'émission",f and f[-1]&2 and e.pa(),str(f)); e.usb(Rl); e.run(900); ok(n+' : témoin éteint après le relâchement',(flags(e) or 0)&2==0)
    if stealth:
        e.w8('g_SquelchLost',1); r=flags(e,900); ok('furtif : témoin de réception',r is not None and r&4,str(r))
ok('aucune erreur',not e.err and not e.reset); print(sum(res),'/',len(res))
