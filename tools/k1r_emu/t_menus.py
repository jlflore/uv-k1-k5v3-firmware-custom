"""Chaque menu écrit avec la valeur 0 puis 1 : statut renvoyé (contrôle des refus 2 et 3), et sortie d'appli PTT tenu."""
import sys;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
e=boot(); g(e); out={}
for i in range(1,90):
    a=[cmd(e,1,i,v,0,ms=60)[1:2].hex() for v in(0,1)]
    if a==['','']: break
    out[i]=a
    if a==['02','02'] and i>80: break
print({k:v for k,v in out.items() if '03' in v}); print('refus 2 aux deux valeurs',[k for k,v in out.items() if v==['02','02']]); print('ok',[k for k,v in out.items() if '00' in v]); print('autres',{k:v for k,v in out.items() if not {'00','02','03'}&set(v)})
ok('aucune erreur processeur',not e.err and not e.reset)
if 'KEYBOARD_RemotePttContext' in e.sym:
    e=boot(); g(e); u=e.u
    def ctx(v):
        sv=[u.reg_read(x) for x in R+[UC_ARM_REG_SP]]; u.reg_write(UC_ARM_REG_R0,v); u.ctl_flush_tb(); u.mem_write(0x20002ef0,b'\xfe\xe7'); u.reg_write(UC_ARM_REG_LR,0x20002ef1); u.emu_start(e.sym['KEYBOARD_RemotePttContext']|1,0x20002ef0)
        for x,y in zip(R+[UC_ARM_REG_SP],sv): u.reg_write(x,y)
    ctx(1); e.ka=False; e.run(2000); ctx(0); e.ka=True; hold(e,3000); ok('sortie d\'appli, PTT déjà tenu : pas d\'émission',not e.pa()); e.usb(Rl); e.run(200); hold(e,600); ok('nouvel appui : émission',e.pa())
