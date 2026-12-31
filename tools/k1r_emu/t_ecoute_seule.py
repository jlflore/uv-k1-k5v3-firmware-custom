import sys;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
e=boot(); g(e); e.run(1500)
n=len(e.bklog); e.tx.clear(); e.usb(KA); e.run(150); base=len(e.bklog)-n
n=len(e.bklog); cmd(e,1,40,1,0); w=len(e.bklog)-n; n=len(e.bklog); cmd(e,1,40,0,0); w2=len(e.bklog)-n
print('écritures radio sur 150 ms : sans commande',base,'| avec bip',w,w2)
hold(e,600); assert e.pa(); e.ka=False; e.run(1500); assert not e.pa(); e.ka=True; hold(e,800); ok('« maintenu » en retard ne relance pas l\'émission',not e.pa()); e.usb(Rl); e.run(400)
e.run(3000); fl=bytearray(e.flash); k=[]; i=-1; pat=F
while (i:=fl.find(pat,i+1))>=0:
    if i%16==0:k.append(i)
print('enregistrements trouvés',[hex(x) for x in k])
for x in k: fl[x+12]=0xFF; fl[x+13]=0
e2=boot(fl=fl); r=cmd(e2,9); L=r[3]; o=6 if L==0 else 18; ok('écoute seule conservée quand l\'octet vaut 0xFF',r[o+10]&1,hex(r[o+10])+' f='+str(struct.unpack('<I',r[o+3:o+7])[0]))
hold(e2,700); ok('écoute seule : pas d\'émission alors que le PTT est bien reçu',not e2.pa() and e2.r8('gRemotePttActive')==1)
e.usb(Rl); 
e=boot(); g(e); hold(e,600); e.u.mem_write(0x20002f00,b'\xfe\xe7'); assert e.pa(); e.pc=0x20002f01; e.slice=3000; t=e.t(); e.run(40000,lambda s:not s.pa()); ok('boucle figée : porteuse coupée',not e.pa(),f'{e.t()-t:.1f} s')
