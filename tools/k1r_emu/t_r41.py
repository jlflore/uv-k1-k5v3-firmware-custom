"""r41 : touches réservées au spectre (0B 2), fréquence liée à la ligne (02), lecture de canal liée à la banque (0F 81), porteuse dans 0x05."""
import sys
src=open('tools/k1r_emu/t_spectre.py').read(); exec(src[:src.index("r=cmd(e,9); ok('spectre ouvert")])
K10='k10' in sys.argv[1] or 'k10' in __import__('os').getcwd()
e.ka=True; e.run(800); ok('spectre ouvert',cmd(e,9)[32]!=0)
def step(): return cmd(e,6)[12:14]
a=step(); r=cmd(e,0x0B,2,1); e.run(900); b=step(); ok('touche 1 par 0B 2 : le pas change',r[1]==0 and a!=b,(a.hex(),b.hex()))
ok('PTT et code hors table refusés',cmd(e,0x0B,2,16)[1]==2 and cmd(e,0x0B,2,200)[1]==2)
for _ in range(4):
    r=cmd(e,0x0B,2,13); e.run(900)
    if cmd(e,9)[32]==0: break
ok('EXIT par 0B 2 ferme le spectre',cmd(e,9)[32]==0); e.run(500)
s=cmd(e,1,23,6 if K10 else 7,0); ok('F1 court = 1750 Hz',s[1]==0,s.hex()); e.run(600)
r=cmd(e,0x0B,2,18); pa=False
for _ in range(15): e.run(100); pa|=bool(e.pa())
ok('spectre fermé : touche refusée, aucune émission',r[1]==9 and not pa,(r.hex(),pa))
press(e,18); pa=False
for _ in range(15): e.run(100); pa|=bool(e.pa())
ok('touche F1 du téléphone hors spectre : le 1750 Hz n\'émet pas',not pa); e.run(1500)
d=cmd(e,5); ok('0x05 : 32 octets, réception',len(d)==32 and not d[31]&2,d.hex())
hold(e,700); d=cmd(e,5); ok('0x05 en émission : bit 1, pas bit 0',e.pa() and d[8]==1 and d[31]&3==2,d.hex()); e.usb(Rl); e.run(500)
F=(44610000).to_bytes(4,'little'); l=cmd(e,9)[3]&1 if False else None
cmd(e,0x10,0,0xFE,0xFF); e.run(400); r=cmd(e,2,*F,1); ok('fréquence pour B alors que A est active : refus 8',r[1]==8,r.hex())
r=cmd(e,2,*F,0); ok('fréquence pour A : faite',r[1]==0,r.hex()); e.run(400)
bk=cmd(e,9)[52]; r=cmd(e,0x0F,0x81,0,0,bk); ok('canal lu, bonne banque',r[1]==0 and len(r)==33); r=cmd(e,0x0F,0x81,0,0,bk^1); ok('canal lu, autre banque : refus 8',r[1]==8 and len(r)<33,r.hex())
ok('aucune erreur processeur',not e.err,e.err); print(sum(res),'/',len(res)); sys.exit(0 if all(res) else 1)
