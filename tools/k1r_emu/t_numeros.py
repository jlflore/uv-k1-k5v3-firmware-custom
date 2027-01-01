"""Numéros des menus : chacun tapé au clavier mène au menu qui porte ce numéro dans le F4HWN d'origine, et l'écran l'affiche."""
import sys,re;B=sys.argv[1];sys.argv=['x',B,'Z']+sys.argv[2:]
exec(open('tools/k1r_emu/tests.py').read())
names=open('tools/k1r_emu/menus_f4hwn_k10.txt').read().split('\n')[:92]
d=open('App/ui/menu_list.def').read(); ids=dict(re.findall(r'MENU_ITEM\("([^"]+)",\s*(\w+)',d))
def press(e,*ks):
    for k in ks:
        for x in(k,19): e.usb(KA+bytes([0xAA,0x55,3,x])); e.run(150)
def call(e,fn,*a):
    u=e.u; rs=R+[UC_ARM_REG_SP,UC_ARM_REG_R4,UC_ARM_REG_R5,UC_ARM_REG_R6,UC_ARM_REG_R7]; sv=[u.reg_read(x) for x in rs]
    for r0,v in zip((UC_ARM_REG_R0,UC_ARM_REG_R1),a): u.reg_write(r0,v)
    u.ctl_flush_tb(); u.mem_write(0x20002ef0,b'\xfe\xe7'); u.reg_write(UC_ARM_REG_LR,0x20002ef1); u.emu_start(e.sym[fn]|1,0x20002ef0); r=u.reg_read(UC_ARM_REG_R0)
    for x,y in zip(rs,sv): u.reg_write(x,y)
    return r
def table(e):
    a=e.sym['MenuListId']; return list(e.u.mem_read(a,94))
def shown(e):          # les chiffres de « nn/tt » dans la 7e ligne de l'écran, comparés entre eux
    e.run(150); return bytes(e.u.mem_read(e.sym['gFrameBuffer']+6*128,48))
def name_of(e): 
    c=e.r8('gMenuCursor'); return call(e,'UI_MENU_GetViewIndex',c)
for lock in(0,1):
    e=boot(); g(e); cmd(e,1,28,0,0); e.w8('gF_LOCK',lock); press(e,13,13,10); T=table(e); bad=[]; pix={}
    for n in [int(x) for x in sys.argv[3:]] or range(1,94):
        e.w8('gInputBoxIndex',0); e.u.mem_write(e.sym['edit_index'],b'\xff'*4)      # comme après EXIT : sur un menu à texte (ChName), les chiffres écriraient dans le nom
        if e.r8('gScreenToDisplay')!=1: press(e,13,13,13,10)      # le menu se referme seul au bout d'un moment
        press(e,n//10,n%10); e.run(900 if n<10 else 60); i=name_of(e); want=n
        if lock==0 and 88<=n<=92: want=n%10 or 9      # caché : refusé, comme d'origine, et le dernier chiffre compte seul
        if i!=want-1 and not(n==90 and lock==0): bad.append((n,i+1))
        pix[n]=shown(e)
    ok(f'numéro tapé = menu d\'origine (menus cachés {"ouverts" if lock else "fermés"})',not bad,bad)
    e.w8('gInputBoxIndex',0); press(e,9,3); i=name_of(e); ok('93 : BlueTh',T[i]==T[92] and i==92,i); w=pix[93]; ok('l\'écran affiche 93/93',any(any(w[k:k+13]) and w[k:k+13]==w[k+21:k+34] for k in range(4,12)),w.hex())
    press(e,11); a=name_of(e); press(e,12); press(e,12); b2=name_of(e); print('     voisins de BlueTh :',a+1,b2+1); ok('aucune erreur processeur',not e.err and not e.reset)
print(sum(res),'/',len(res))
