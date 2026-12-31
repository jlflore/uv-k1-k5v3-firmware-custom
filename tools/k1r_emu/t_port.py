import sys,zlib;B=sys.argv[1];sys.argv=['x',B,'Z']
exec(open('tools/k1r_emu/tests.py').read())
AP=B.replace('/build/Fusion','')+'/archive/apps/v8.0.0/'
def install(fl,app,slot,first):
    d=open(AP+app,'rb').read(); code=struct.unpack('<I',d[8:12])[0]; flags=struct.unpack('<H',d[18:20])[0]
    asz=struct.unpack('<H',d[60:62])[0]; log=0
    import re
    ncode=(code+4095)//4096; nas=max(0,(asz-0xF00+4095)//4096) if asz>0xF00 else 0
    src=open(B.replace('/build/Fusion','')+'/App/apps/app_overlay.h').read(); m=re.search(r'APP_FLAG_LOG_SHIFT\s+(\d+)',src); 
    log=(flags>>int(m[1]))&3 if m else 0
    n=ncode+nas+log; pages=list(range(first,first+n)); body=struct.pack('<BB',n,0)+b''.join(struct.pack('<H',p) for p in pages)
    b0=0x102000+slot*4096; fl[b0:b0+4096]=b'\xff'*4096; fl[b0:b0+64]=d[:64]
    mp=struct.pack('<H',zlib.crc32(body)&0xffff)+body; fl[b0+0x64:b0+0x64+len(mp)]=mp
    a=d[64+code:]; fl[b0+0x100:b0+0x100+min(len(a),0xF00)]=a[:0xF00]
    c=d[64:64+code]; p0=0x102000+first*4096; fl[p0:p0+code]=c
    if nas: q=p0+ncode*4096; fl[q:q+len(a)-0xF00]=a[0xF00:]
    return n
key=lambda k:bytes([0xAA,0x55,3,k])
def press(e,*ks):
    for k in ks: e.usb(KA+key(k)); e.run(450)
fl=bytearray(b'\xff'*0x200000); fl[0x120000-0:0x120000]=b''
ns=install(fl,'Spectrum.app',0,8); nk=install(fl,'KISSTNC.app',1,8+ns)
e=boot(fl=fl); g(e); press(e,15,5); e.run(800)
press(e,13,13,13,13);
press(e,15,7); e.run(300); press(e,12); press(e,10); e.run(800); e.w8('gK1R_Stealth',1)
if 'gK1R_LinkTick' in e.sym: e.u.mem_write(e.sym['gK1R_LinkTick'],struct.pack('<I',e.r32('gGlobalSysTickCounter')))
else: e.w8('gK1R_LinkCountdown_500ms',12)
print('KISS TNC : furtif',e.r8('gK1R_Stealth'),'port réservé (verrou)',e.r8('gUART_LockK5Viewer'))
t=e.t(); 
for _ in range(12):
    e.run(1000)
    if not e.r8('gK1R_Stealth'):break
ok('furtif rétabli pendant une appli qui réserve le port',not e.r8('gK1R_Stealth') and e.r8('gUART_LockK5Viewer')!=0,f'{e.t()-t:.0f} s')
for _ in range(3): e.usb(H); e.run(200)
ok('aucune erreur processeur',not e.err and not e.reset)
m=bytes(e.u.mem_read(0x20002a4c,0x4000-0x2a4c)); n=0
while m[n:n+4]==m[:4]: n+=4
print('pile jamais utilisée :',n,'octets'); print(sum(res),'/',len(res))
