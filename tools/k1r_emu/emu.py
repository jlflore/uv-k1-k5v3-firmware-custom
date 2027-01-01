import sys,struct
from unicorn import *
from unicorn.arm_const import *
from elftools.elf.elffile import ELFFile
R=[UC_ARM_REG_R0,UC_ARM_REG_R1,UC_ARM_REG_R2,UC_ARM_REG_R3,UC_ARM_REG_R12,UC_ARM_REG_LR]
class Emu:
    def __init__(s,build,flash=None,trace=False):
        s.sym={}
        with open(build+'/f4hwn.fusion.elf','rb') as f:
            for y in ELFFile(f).get_section_by_name('.symtab').iter_symbols():
                n=y.name; s.sym.setdefault(n,y['st_value']); s.sym.setdefault(n.split('.')[0],y['st_value'])
        img=open(build+'/f4hwn.fusion.image.bin','rb').read()
        u=s.u=Uc(UC_ARCH_ARM,UC_MODE_THUMB|UC_MODE_MCLASS); u.ctl_set_cpu_model(UC_CPU_ARM_CORTEX_M0)
        u.mem_map(0x08000000,0x20000); u.mem_write(0x08002000,img); u.mem_map(0x20000000,0x4000)
        s.img=img; s.flash=flash or bytearray(b'\xff'*0x400000)
        s.reg={}; s.cyc=0; s.load=479999; s.tick_en=False; s.nexttick=480000
        s.bk={}; s.bklog=[]; s.tx=bytearray(); s.reset=False; s.handler=False; s.err=None
        s.cs=1;s.bits=0;s.nb=0;s.scl=1;s.sda=1
        s.fcs=1;s.fcmd=[];s.rx=0xff;s.wel=False;s.idr={0x50000000:0xffff,0x50000400:0xffff,0x50000800:0xffff,0x50001400:0xffff}
        s.odr={}; s.flashwrites=0; s.minsp=0x20004000; s.isr_block=False
        u.mmio_map(0x40000000,0x30000,s.rd,0x40000000,s.wr,0x40000000)
        u.mmio_map(0x50000000,0x2000,s.rd,0x50000000,s.wr,0x50000000)
        u.mmio_map(0xE000E000,0x1000,s.rd,0xE000E000,s.wr,0xE000E000)
        u.mmio_map(0x1fff0000,0x10000,lambda *a:0xffffffff,None,lambda *a:None,None)
        for n,fn in (('BK4819_ReadRegister',s.h_read),('cdc_acm_data_send_with_dtr',s.h_send)):
            a=s.sym[n]&~1; u.hook_add(UC_HOOK_CODE,fn,None,a,a)
        sp,pc=struct.unpack('<II',img[:8]); u.reg_write(UC_ARM_REG_SP,sp); s.pc=pc|1
        s.vec=struct.unpack('<48I',img[:192])
    # helpers
    def a(s,n): return s.sym[n]&~1
    def r8(s,n,o=0): return s.u.mem_read(s.sym[n]+o,1)[0]
    def r16(s,n,o=0): return struct.unpack('<H',s.u.mem_read(s.sym[n]+o,2))[0]
    def r32(s,n,o=0): return struct.unpack('<I',s.u.mem_read(s.sym[n]+o,4))[0]
    def w8(s,n,v,o=0): s.u.mem_write(s.sym[n]+o,bytes([v]))
    def ret(s,v=0):
        s.u.reg_write(UC_ARM_REG_R0,v); s.u.reg_write(UC_ARM_REG_PC,s.u.reg_read(UC_ARM_REG_LR))
    def h_read(s,u,ad,sz,d):
        r=u.reg_read(UC_ARM_REG_R0)&0x7f; s.ret(s.bkread(r))
    def bkread(s,r): return {0x0C:0,0x67:s.rssi}.get(r,s.bk.get(r,0))
    rssi=60
    def h_send(s,u,ad,sz,d):
        p=u.reg_read(UC_ARM_REG_R0);n=u.reg_read(UC_ARM_REG_R1)&0xffff; s.tx+=u.mem_read(p,n); s.ret()
    # mmio
    def rd(s,u,off,sz,base):
        ad=base+off
        if ad==0xE000E018:
            s.cyc+=120
            if s.tick_en and s.cyc>=s.nexttick and not s.handler and not s.isr_block: u.emu_stop()
            return s.load-(s.cyc%(s.load+1))
        w=ad&~3; v=s.reg.get(w,0)
        if base==0x50000000:
            p=ad&~0x3ff; o=ad&0x3ff
            if o&~3==0x10: v=s.idr.get(p,0xffff)
            if o&~3==0x14: v=s.odr.get(p,0)
        elif w==0x40013800: v=0xC0                     # USART SR
        elif w==0x40003808 or w==0x40013008: v=3        # SPI SR : TXE RXNE
        elif w==0x4000380C: v=s.rx
        elif w==0x40012400: v=2|0x10                     # ADC SR
        elif w==0x40012408: v&=~0xC                      # calibration finie
        elif w==0x40012450: v=s.batt
        elif 0x40021000<=w<0x40021400: v|=0x2020202 if w in(0x40021000,) else (((v&7)<<3) if w==0x40021008 else 0)
        elif 0x40022000<=w<0x40022400 and w==0x40022010: v=0
        return (v>>(8*(ad&3)))&((1<<(8*sz))-1)
    batt=2624
    def wr(s,u,off,sz,val,base):
        ad=base+off;w=ad&~3
        if base==0x50000000:
            p=ad&~0x3ff;o=ad&0x3ff;v=s.odr.get(p,0)
            if o==0x18: v=(v|(val&0xffff))&~(val>>16)
            elif o==0x28: v&=~val
            elif o==0x14: v=val
            else: s.reg[w]=val; return
            s.odr[p]=v; s.pins(p,v); return
        if ad==0xE000E010: s.tick_en=bool(val&1); return
        if ad==0xE000E014: s.reg[w]=val; s.load=val; s.nexttick=(s.cyc//(val+1)+1)*(val+1); return
        if ad==0xE000ED0C:
            if val&4: s.reset=True; u.emu_stop()
            return
        if ad==0x4000380C: s.rx=s.fbyte(val&0xff); return
        s.reg[w]=val
        if w==0x4002006C-0x14+0x0 : pass
        if w==0x40003804 and val&2: s.dma()
    def pins(s,p,v):                 # UV-K10 Pro : BK4829 sur PF9 (CS), PF5 (CLK), PF6 (SDA)
        if p==0x50001400:
            cs=v>>9&1; scl=v>>5&1
            if cs and not s.cs and s.nb>=24:
                w=s.bits&0xffffff; r=w>>16&0x7f; s.bk[r]=w&0xffff; s.bklog.append((s.cyc,r,w&0xffff))
            if cs!=s.cs: s.nb=0;s.bits=0
            s.cs=cs
            if scl and not s.scl and not s.cs: s.bits=(s.bits<<1|(v>>6&1))&0xffffffff; s.nb+=1
            s.scl=scl
        if p==s.fport:
            c=v>>s.fpin&1
            if c!=s.fcs:
                if c: s.fend()
                s.fcmd=[]
            s.fcs=c
    fport,fpin=0x50000000,3
    def fbyte(s,b):
        if s.fcs: return 0xff
        c=s.fcmd;c.append(b)
        op=c[0];n=len(c)
        if op==5: return 2 if s.wel else 0
        if op in(0x35,0x15): return 0
        if op in(3,0xB) and n>4+(op==0xB):
            ad=(c[1]<<16|c[2]<<8|c[3])+n-5-(op==0xB); return s.flash[ad%len(s.flash)]
        return 0xff
    def fend(s):
        c=s.fcmd
        if not c: return
        if c[0]==6: s.wel=True
        elif c[0]==4: s.wel=False
        elif c[0] in(0x20,0x52,0xD8,2) and len(c)>=4:
            ad=c[1]<<16|c[2]<<8|c[3]; s.flashwrites+=1; s.wel=False
            if any(lo<=ad<hi for lo,hi in getattr(s,'panne',())): return      # secteurs en panne : rien n'est écrit
            if c[0]==2:
                for i,x in enumerate(c[4:]):
                    q=(ad&~0xff)|((ad+i)&0xff); s.flash[q]&=x
            else:
                n={0x20:4096,0x52:32768,0xD8:65536}[c[0]]; ad&=~(n-1); s.flash[ad:ad+n]=b'\xff'*n
    def dma(s):
        g=lambda ch,o:s.reg.get(0x40020008+20*(ch-1)+o,0)
        rc,wc=g(4,0),g(5,0)
        if not(rc&1 and wc&1) or not s.reg.get(0x40003804,0)&1: return
        n=g(5,4);rm,wm=g(4,12),g(5,12);ri,wi=rc&0x80,wc&0x80
        src=bytes(s.u.mem_read(wm,n)) if wi else bytes(s.u.mem_read(wm,1))*n
        if s.fcs==0 and s.fcmd and s.fcmd[0] in(3,0xB) and ri:
            hdr=4+(s.fcmd[0]==0xB); ad=(s.fcmd[1]<<16|s.fcmd[2]<<8|s.fcmd[3])+len(s.fcmd)-hdr
            out=bytes(s.flash[ad:ad+n]); s.fcmd+= [0]*min(n,1)
        else: out=bytes(s.fbyte(b) for b in src)
        if ri:
            s.u.mem_write(rm,out)
            if 0x20000280<=rm<0x20001280: s.u.ctl_flush_tb()
        s.reg[0x40020008+60]=rc&~1; s.reg[0x40020008+80]=wc&~1
        s.w8('TC_Flag',1)
    # exécution
    def exc(s,h):
        u=s.u; pc=s.pc; sp=u.reg_read(UC_ARM_REG_SP); xp=u.reg_read(UC_ARM_REG_XPSR)
        al=sp&4; sp=(sp-0x20)&~7
        u.mem_write(sp,struct.pack('<8I',*[u.reg_read(r)&0xffffffff for r in R],pc&~1,xp|(0x200 if al else 0)|0x01000000))
        u.reg_write(UC_ARM_REG_SP,sp);u.reg_write(UC_ARM_REG_LR,0xFFFFFFF9);s.handler=True;s.pc=h|1
    def unexc(s):
        u=s.u;sp=u.reg_read(UC_ARM_REG_SP);f=struct.unpack('<8I',u.mem_read(sp,0x20))
        for r,v in zip(R,f): u.reg_write(r,v)
        u.reg_write(UC_ARM_REG_SP,sp+0x20+(4 if f[7]&0x200 else 0));u.reg_write(UC_ARM_REG_XPSR,f[7]&0xf0000000|0x01000000);s.handler=False;s.pc=f[6]|1
    slice=4000
    def step(s):
        u=s.u
        if s.tick_en and s.cyc>=s.nexttick and not s.handler and not u.reg_read(UC_ARM_REG_PRIMASK)&1 and not s.isr_block:
            s.nexttick+=s.load+1
            if s.nexttick<s.cyc: s.nexttick=(s.cyc//(s.load+1)+1)*(s.load+1)
            s.exc(s.vec[15])
        try: u.emu_start(s.pc,0xFFFFFFF0,count=s.slice)
        except UcError as e:
            pc=u.reg_read(UC_ARM_REG_PC)
            if pc&~1==0xFFFFFFF8 and s.handler: s.unexc(); return True
            s.err=(str(e),hex(pc),hex(u.reg_read(UC_ARM_REG_LR))); return False
        s.pc=u.reg_read(UC_ARM_REG_PC)|1; s.cyc+=int(s.slice*1.3)
        s.minsp=min(s.minsp,u.reg_read(UC_ARM_REG_SP))
        return not s.reset
    ka=False; nextka=0      # ka : l'appli est reliée et envoie son signe de vie toutes les 250 ms
    def run(s,ms,until=None):
        end=s.cyc+ms*48000
        while s.cyc<end:
            if s.ka and s.cyc>=s.nextka: s.nextka=s.cyc+250*48000; s.usb(b'\x55\xaa\0\0')
            if not s.step(): return False
            if until and until(s): return True
        return True
    def usb(s,data):
        p=s.r8('VCP_RxBufPointer')
        for b in data: s.w8('VCP_RxBuf',b,p); p=(p+1)&0xff
        s.w8('VCP_RxBufPointer',p)
    def t(s): return s.cyc/48e6
    def pa(s): return bool(s.bk.get(0x33,0)&(0x40>>1)) 

    def unused_stack(s):
        """Octets de pile jamais touchés, comptés depuis la fin réelle des variables."""
        a=s.sym['_ebss']; m=bytes(s.u.mem_read(a,0x20004000-a)); n=0
        while m[n:n+4]==m[64:68]: n+=4
        return n
