import asyncio,zipfile,json
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); errs=[]
    for W,H in ((390,844),(412,915),(360,640),(844,390),(1280,800)):
      pg=await b.new_page(viewport={'width':W,'height':H}); pg.on('pageerror',lambda e:errs.append(str(e)));pg.set_default_timeout(8000); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; w=pg.wait_for_timeout; await w(1500)
      await ev("void ACT.spectrum()"); await pg.wait_for_function("A.frame&&A.frame.listening&&!$('sp-go').hidden",timeout=15000); await w(400)
      m=await ev("(()=>{const v=$('view');return [v.scrollHeight,v.clientHeight,[...document.querySelectorAll('#view .btn')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent)]})()"); print(W,H,m); await pg.screenshot(path=f's_{W}.png')
      if W in(390,412): T(f'{W} : tout visible sans défiler, arrêté sur un signal',m[0]<=m[1]+1,m)
      T(f'{W} : aucun texte coupé',not m[2],m[2])
      if W!=390: await pg.close(); continue
      c=lambda a:pg.click(f'#app [data-a="{a}"]'); bar=lambda:pg.inner_text('#bar')
      h0=await ev("$('spec').clientHeight"); await c('spfall'); await w(200); h1=await ev("$('spec').clientHeight"); T('cascade fermée par défaut, hauteur rendue',h0==176 and h1==290,(h0,h1)); await c('spgo'); await ev("Sim.talk=[null,null]"); await w(4000); await pg.screenshot(path='s_fall.png'); T('cascade remplie',await ev('A.fall.length')>1); await pg.reload(); await w(1500); await ev("void ACT.spectrum()"); await w(3000); T('choix de la cascade gardé',await ev("$('spec').clientHeight")==290); await c('spfall'); await w(200); T('refermée',await ev("$('spec').clientHeight")==176)
      # appelants
      await ev("go('team')"); await c('go:callers'); await pg.fill('[data-names]','A1 = Paul\nA2 = Nina'); await ev("Sim.talk[0]=-85;go('home')"); await w(900); await ev("Sim.out([8,0,3,65,65,50])"); await w(500); T('appelant reconnu malgré le doublon','Nina' in await bar() and 'Nina · S' in await pg.inner_text('#view'),await bar()); await pg.screenshot(path='s_home.png'); await ev("Sim.talk[0]=null"); await w(900); await c('go:log'); T('nom au journal','Nina' in await pg.inner_text('#view')); T('code inconnu',await ev("callerOf('b7').name")is None)
      # raccourcis
      await ev("keepCuts([]);go('home')"); await c('go:cuts'); await c('cutnew'); await pg.select_option('[data-cut=t]','set'); await pg.select_option('[data-cut=p]','54'); await pg.select_option('[data-cut=v]','7'); await pg.fill('[data-cut=name]','Ville'); await pg.keyboard.press('Tab'); await pg.screenshot(path='s_cut.png'); await c('cutgo:0'); await w(900); T('raccourci réglage',await ev('Sim.settings[54]')==7,await bar()); await pg.click('#bar button'); await w(900); T('annulé',await ev('Sim.settings[54]')!=7)
      await ev("go('cuts')"); await c('cutnew'); await pg.select_option('[data-cut=t]','ch'); await pg.fill('[data-cut=v]','3'); await pg.keyboard.press('Tab'); await c('back'); await c('cutgo:1'); await w(1500); T('raccourci canal',await ev("A.snap.lines[A.snap.sel].number")==3,await bar()); await ev("keepCuts([...cuts(),{name:'',t:'act',v:'ab'}]);go('cuts')"); s=await ev('A.snap.sel'); await c('cutgo:2'); await w(1200); T('raccourci A/B',await ev('A.snap.sel')!=s)
      await pg.screenshot(path='s_cuts.png')
      # jour et nuit
      T('heures',await ev("[isNight({from:'20:00',to:'07:00'},new Date(2027,0,1,23)),isNight({from:'20:00',to:'07:00'},new Date(2027,0,1,12)),isNight({from:'01:00',to:'05:00'},new Date(2027,0,1,3))].join()")=='true,false,true'); await ev("go('night')"); await pg.fill('[data-night=from]','00:00'); await pg.keyboard.press('Tab'); await pg.fill('[data-night=to]','23:59'); await pg.keyboard.press('Tab'); await pg.select_option('[data-night=on]','true'); await w(300); T('passe de nuit',await ev('A.theme')=='nuit'); await ev("ACT.theme('usa');ACT.no();autoNight()"); T('choix à la main respecté',await ev('A.theme')=='usa'); await pg.screenshot(path='s_night.png'); await ev("ACT.theme('ciel');ACT.no()")
      # fichier pour l'appli Android, renommage
      await ev("go('channels')"); await pg.wait_for_function('A.read===1024',timeout=60000); await ev("op(async()=>{const r=Rec.apply(null,{name:'RELAIS',hz:145700000,dir:2,shift:600000,mode:0,power:7,narrow:false,rxOnly:false,rx:12,tx:60,list:25});await putChannel(800,r);go('backups');storeBackup('Essai é',A.chans);render()})"); await w(900); ID=await ev('backupId(backups()[0])'); await c('bkopen:'+ID); await c('bkname:'+ID); await pg.fill('#ask','Relais été'); await pg.click('.dlg .main'); await w(200); T('renommée',await ev('backups()[0].name')=='Relais été')
      async with pg.expect_download() as d: await ev('exportBackup(backupId(backups()[0]))')
      await (await d.value).save_as('/tmp/web/t.k1r'); print(zipfile.ZipFile('/tmp/web/t.k1r').read('canaux.csv').decode().split('\n')[-2]); open('links.txt','w').write(await ev("crewLink({...CREW0,name:'Alpha é',rx:12,tx:60,p:3,n:0,s:5,c:42,b:1,m:'c'})")+'\n'); await pg.close()
    T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
