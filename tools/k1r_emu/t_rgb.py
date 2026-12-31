"""Couleur de l'écran (op 0x0C) et éclairage du clavier en furtif, UV-K10 Pro."""
import sys;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
e=boot(); g(e)
kp=lambda:bool(e.odr.get(0x50000000,0)>>13&1)                      # PA13 : clavier
pwm=lambda:(e.reg.get(0x40012C3C,0),e.reg.get(0x40000034,0),e.reg.get(0x40000438,0))
r=cmd(e,0x0C); ok('lecture : jaune d\'usine',r==bytes([12,0,255,255,0]),r.hex())
r=cmd(e,0x0C,255,0,64,0); ok('aperçu accepté',r==b'\x0c\0',r.hex()); e.run(400); p=pwm(); ok('lumière : rouge fort, vert nul, bleu faible',p[0]>p[2]>0 and p[1]==0,p)
ok('aperçu non enregistré',e.flash[0xA182:0xA186]!=bytes([255,0,64,0xA5])); ok('clavier éclairé avec l\'écran',kp())
r=cmd(e,0x0C,1); ok('couleur enregistrée lue pendant l\'aperçu (0C 01)',r==bytes([12,0,255,255,0]),r.hex()); ok('longueur 6 refusée (1)',cmd(e,0x0C,1,1,1,1,1)==b'\x0c\1')
r=cmd(e,0x0C,10,200,30,1); ok('enregistrement accepté',r==b'\x0c\0'); e.run(300); r=cmd(e,0x0C); ok('relecture',r==bytes([12,0,10,200,30]),r.hex())
ok('noir refusé (2)',cmd(e,0x0C,0,0,0,1)==b'\x0c\2'); ok('mode inconnu refusé (2)',cmd(e,0x0C,1,1,1,7)==b'\x0c\2'); ok('trame courte refusée (1)',cmd(e,0x0C,1,1)==b'\x0c\1')
r=cmd(e,7,1); e.run(500); ok('furtif : écran et clavier éteints',pwm()==(0,0,0) and not kp(),(pwm(),kp()))
r=cmd(e,0x0C,0,0,255,0); e.run(500); ok('furtif : couleur changée sans rien allumer',r==b'\x0c\0' and pwm()==(0,0,0) and not kp(),(pwm(),kp()))
r=cmd(e,1,36,61,0); e.run(500); ok('furtif : réglage d\'éclairage sans rien allumer',pwm()==(0,0,0) and not kp(),(pwm(),kp()))
r=cmd(e,7,0); e.run(500); p=pwm(); ok('sortie du furtif : bleu, clavier éclairé',p[2]>0 and p[0]==0 and kp(),(p,kp()))
hold(e,800); r=cmd(e,0x0C,9,9,9,0,ms=60); ok('refusé pendant une émission (6)',e.pa() and r==b'\x0c\6',r.hex()); e.usb(Rl); e.run(800)
f=e.flash; e=Emu(b,f); e.run(4000); e.ka=True; e.run(700); r=cmd(e,0x0C); ok('après extinction : couleur enregistrée retrouvée',r==bytes([12,0,10,200,30]),r.hex())
ok('aucune erreur processeur',not e.err and not e.reset); print(sum(x for x in res if isinstance(x,(bool,int))),'/',len(res))
