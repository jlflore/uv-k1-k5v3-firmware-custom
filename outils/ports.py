import asyncio
from playwright.async_api import async_playwright
MOCK='''
window.far=null; // poste au bout du fil : une radio simulée à part, en octets seulement
function farRadio(m){const R=new RadioSim();R.factory(m);R.latency=4;let buf=[];R.feed=b=>{buf.push(...b);for(;;){if(buf.length<4)return;let n;if(buf[0]===0x55&&buf[1]===0xAA)n=4;else if(buf[0]===0xAA&&buf[1]===0x55)n=buf[2]===8?5+buf[3]:buf[2]===6?5:4;else{buf.shift();continue}if(buf.length<n)return;const f=buf.splice(0,n);if(f[0]===0xAA)R.send(f);else R.alive=(R.alive||0)+1}};window.far=R;return R}
const T=()=>{const t=new EventTarget();return t};
Object.defineProperty(navigator,'serial',{configurable:true,value:{getPorts:async()=>[],requestPort:async()=>{const R=farRadio(0),p=new EventTarget();p.open=async o=>{if(window.taken){window.taken--;throw new DOMException('Failed to open serial port.','NetworkError')}p.baud=o.baudRate;p.readable=new ReadableStream({start(c){R.onData=b=>{for(let i=0;i<b.length;i+=7)c.enqueue(b.slice(i,i+7))}}});p.writable=new WritableStream({write(b){R.feed(b)}})};p.getInfo=()=>({usbVendorId:0x36b7,usbProductId:0xffff});p.setSignals=async s=>{R.dtr=s.dataTerminalReady};p.close=async()=>{if(p.readable.locked)throw new Error('verrou');window.nclosed=(window.nclosed||0)+1};window.sp=p;return p}}});
Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{requestDevice:async()=>{const R=farRadio(1),dev=new EventTarget(),ch={};const mk=n=>ch[n]=Object.assign(new EventTarget(),{startNotifications:async()=>{}});[2,3,4].forEach(mk);
 ch[2].writeValueWithResponse=async b=>{if(ch.busy)throw new Error('GATT operation already in progress');ch.busy=1;await new Promise(r=>setTimeout(r,8));ch.busy=0;R.feed(b)};ch[4].readValue=async()=>new DataView(Uint8Array.from([1,49,46,57]).buffer);R.onData=b=>{ch[3].value=new DataView(b.buffer,b.byteOffset,b.byteLength);ch[3].dispatchEvent(new Event('characteristicvaluechanged'))};
 dev.gatt={connected:true,connect:async()=>({getPrimaryService:async()=>({getCharacteristic:async u=>ch[+u[7]]})}),disconnect(){this.connected=false;dev.dispatchEvent(new Event('gattserverdisconnected'))}};window.bt=dev;return dev}}});
'''
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':1280,'height':900}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); await pg.add_init_script(MOCK); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; await pg.wait_for_timeout(1200); bar=lambda:pg.inner_text('#bar'); c=lambda a:pg.click(f'#app [data-a="{a}"]')
    for kind,label,model in (('usb','Câble USB','K10 Pro'),('bt','Boîtier 1.9','K1')):
      await pg.click(f'#bench [data-b="plug:{kind}"]'); await pg.wait_for_timeout(1500); h=await pg.inner_text('#head'); T(label+' reconnu',label in h and model in h and await ev('A.real'),h)
      T('simulation masquée au banc',await pg.locator('#led').count()==0)
      if kind=='usb': T('DTR et vitesse',await ev('far.dtr&&sp.baud===38400'))
      await c('go:menu'); await pg.wait_for_timeout(1500); await c('go:sec:rx'); await pg.wait_for_timeout(1200); v=await pg.get_attribute('#app [data-pos="40"]','data-a'); await c(v); await pg.wait_for_timeout(700); T('réglage écrit dans ce poste seulement',await ev('far.settings[40]')==int(v[-1]) and await ev('Sim.settings[40]')!=int(v[-1]),await bar())
      await c('go:home'); await pg.wait_for_timeout(600); bx=await pg.locator('#ptt').bounding_box(); x,y=bx['x']+50,bx['y']+20
      await pg.mouse.move(x,y); await pg.mouse.down(); await pg.wait_for_timeout(300); T('PTT : accord demandé, rien émis','Émettre avec la vraie radio' in await pg.inner_text('#over') and not await ev('far.tx')); await pg.mouse.up(); await pg.wait_for_timeout(100); await c('yes'); await pg.wait_for_timeout(300)
      await pg.mouse.move(x,y); await pg.mouse.down(); await pg.wait_for_timeout(1500); T('émission tenue',await ev('far.tx')); await pg.mouse.up(); await pg.wait_for_timeout(150); T('relâchée',not await ev('far.tx'))
      await pg.mouse.down(); await pg.wait_for_timeout(700); await ev("dispatchEvent(new Event('blur'))"); await pg.wait_for_timeout(150); T('fenêtre quittée : relâchée',not await ev('far.tx')); await pg.mouse.up()
      await c('spectrum'); await pg.wait_for_timeout(3000); T('spectre',await ev('specLive()') is True); await c('back'); await pg.wait_for_timeout(1000); T('spectre refermé',await ev('far.app')is None)
      await ev('far.talk[0]=-80'); await pg.wait_for_timeout(700); T('réception',"Reçoit" in await pg.inner_text('#view')); T('présence entretenue',await ev('far.alive')>3)
      await ev("sp.dispatchEvent(new Event('disconnect'))" if kind=='usb' else 'bt.gatt.disconnect()'); await pg.wait_for_timeout(400); T('coupure annoncée',await ev('A.link===null') and ('débranché' in await bar() or 'perdu' in await bar()),await bar())
    await ev('window.taken=2'); await pg.click('#bench [data-b="plug:usb"]'); await pg.wait_for_timeout(3000); T('port occupé un instant : nouvel essai',await ev('A.real&&!!A.snap'))
    n=await ev('window.nclosed||0'); await pg.click('#bench [data-b="plug:usb"]'); await pg.wait_for_timeout(2500); T('port bien refermé puis rouvert',await ev('window.nclosed||0')>n and await ev('A.real&&!!A.snap'))
    await ev('window.taken=9'); await pg.click('#bench [data-b="plug:usb"]'); await pg.wait_for_timeout(3500); t=await pg.inner_text('#over'); T('port pris : explication','UV Studio' in t and '36B7' in t and await ev('!A.real&&!!A.link'),t); await pg.screenshot(path='p1.png'); await ev('window.taken=0'); await c('plug:usb'); await pg.wait_for_timeout(1500); T('réessayer',await ev('A.real&&!!A.snap'))
    await pg.click('#bench [data-b="plug:usb"]'); await pg.wait_for_timeout(1500); T('onglet 1 tient la radio',await ev('A.real')); await ev("new Promise(r=>{const f=document.createElement('iframe');f.style.display='none';f.src='/';f.onload=()=>{f.contentWindow.eval('TABS').postMessage('prend');r()};document.body.append(f)})"); await pg.wait_for_timeout(800); T('onglet 1 la rend',await ev('!A.real&&!!A.link') and 'autre onglet' in await pg.inner_text('#over')); await pg.click('#over [data-a="plug:usb"]'); await pg.wait_for_timeout(1500); T('reprise',await ev('A.real&&!!A.snap'))
    await pg.click('#bench [data-b="sim:0"]'); await pg.wait_for_timeout(1000); T('retour à la simulation',await ev('!A.real&&!!A.snap')); T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
