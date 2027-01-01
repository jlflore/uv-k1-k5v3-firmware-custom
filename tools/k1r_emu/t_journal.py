"""r40 : journal de la radio lu à distance (0x11)."""
import sys
src=open('tools/k1r_emu/t_r37.py').read(); exec(src[:src.index("e=boot(); g(e); hold(e,800)")])
e=boot(); e.run(1500); e=canaux(e)
def lire():
    c=0xFFFF; L=[]
    while len(L)<50:
        r=cmd(e,0x11,c&255,c>>8); assert r[0]==0x11 and r[1]==0,r.hex()
        c=r[3]|r[4]<<8
        if len(r)==5: assert c==0xFFFF; return r[2],L
        f,du,ch,fl,me,ba,_,no=struct.unpack('<IHHBBBBH',r[5:19]); L.append((fl,f,ch,du,me,ba,no,r[19:30].split(b'\0')[0]))
    return None,L
cmd(e,1,79,0,0,ms=400); print('coupé',lire()); ok('journal coupé : état 0',lire()[0]&1==0)
cmd(e,1,79,1,0,ms=400); s0,L0=lire(); ok('journal en marche',s0&1==1,(s0,L0))
n0=sum(not x[0]&8 for x in L0)
hold(e,2500); e.usb(Rl); e.run(800); s,L=lire(); print(L[:3]); T=[x for x in L if not x[0]&8]
ok('une émission : une ligne de plus, la plus récente, numéro 0',len(T)==n0+1 and T[0][0]&1 and T[0][6]==0,T[:2])
ok('fréquence, canal, nom et durée',T[0][1]==st(e)[1]['f'] and T[0][2]==st(e)[1]['canal']-1 and T[0][7].startswith(b'CANAL') and 2<=T[0][3]<=4,T[0])
hold(e,1200); e.usb(Rl); e.run(800); s,L=lire(); T=[x for x in L if not x[0]&8]; ok('ordre : du plus récent au plus ancien',[x[6] for x in T[:2]]==[0,1] and T[0][3]<T[1][3],T[:2])
ok('demande mal formée : 1',cmd(e,0x11)[1]==1); ok('case hors du journal : fin',len(cmd(e,0x11,0,8))==5)
hold(e,600); r=cmd(e,0x11,255,255); ok('lecture pendant une émission : elle continue',r[1]==0 and e.pa()); e.usb(Rl); e.run(500)
k=e.unused_stack(); ok('pile',k>200,k); ok('aucune erreur processeur',not e.err,e.err); print(sum(res),'/',len(res))
