import asyncio,re,zipfile,json
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':390,'height':780}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; w=pg.wait_for_timeout; pg.set_default_timeout(8000)
    c=lambda a:pg.click(f'#app [data-a="{a}"]'); bar=lambda:pg.inner_text('#bar'); idle=lambda t=60000:pg.wait_for_function('!A.pending',timeout=t)
    async def ok(): await pg.click('#app .dlg button.main, #app .dlg button.bad')
    async def fill(t): await pg.fill('#ask',t); await ok()
    await w(1500); m=await ev('A.model'); print('modèle',m)
    if m!=0:
      await ev("useSim(0)"); await w(1500); print('modèle',await ev('A.model'))
    # sauvegardes
    await ev("go('channels')"); await pg.wait_for_function('A.read===1024',timeout=60000); av=await ev('JSON.stringify(Sim.chans)'); n=await ev('Object.keys(Sim.chans).length')
    await c('go:backups'); await c('bksave'); await fill('Samedi été'); await w(200); T('sauvegarde',await ev('backups()[0].ch.length')==n,await bar()); await pg.screenshot(path='p1.png')
    async with pg.expect_download() as d: await ev('exportBackup(backupId(backups()[0]))')
    d=await d.value; await d.save_as('/tmp/web/t.k1r'); z=zipfile.ZipFile('/tmp/web/t.k1r'); T('k1r : zip valable, taille exacte',z.testzip() is None and len(z.read('memoire.bin'))==0xA178 and json.loads(z.read('manifest.json'))['nom']=='Samedi été' and d.suggested_filename=='Samedi ete.k1r',d.suggested_filename)
    # recompressé comme le fait Android
    with zipfile.ZipFile('/tmp/web/t2.k1r','w',zipfile.ZIP_DEFLATED) as o: [o.writestr(x,z.read(x)) for x in z.namelist()]
    async with pg.expect_file_chooser() as fc: await c('bkimp')
    await (await fc.value).set_files('/tmp/web/t2.k1r'); await w(600); T('import compressé identique',await ev('backups().length===2&&JSON.stringify(backups()[0].ch)===JSON.stringify(backups()[1].ch)'),await bar())
    bad=bytearray(open('/tmp/web/t.k1r','rb').read()); bad[5000]^=1; open('/tmp/web/t3.k1r','wb').write(bad)
    async with pg.expect_file_chooser() as fc: await c('bkimp')
    await (await fc.value).set_files('/tmp/web/t3.k1r'); await w(500); T('fichier abîmé refusé','CRC' in await bar() and await ev('backups().length')==2,await bar())
    ks=await ev("Object.keys(A.chans).map(Number).filter(i=>!A.snap.lines.some(l=>l&&l.kind===0&&l.number===i+1))")
    await ev(f"op(async()=>{{await protectedWrite(16,{ks[0]},targetOf(A.snap));delete A.chans[{ks[0]}];const r=A.chans[{ks[1]}].slice();r[16]=90;await putChannel({ks[1]},r);await putChannel(700,r)}})"); await w(300)
    ID=await ev('backupId(backups()[1])'); await c('bkopen:'+ID); t=await pg.inner_text('.dlg'); T('comparaison 1/1/1','À ajouter : 1' in t and 'À remplacer : 1' in t and 'Seulement dans la radio : 1' in t,t); await pg.screenshot(path='p2.png'); await c('bkput:'+ID+':0'); await w(100); await idle(); T('ajouter, garder le 701',await ev(f"!!Sim.chans[700]&&!!Sim.chans[{ks[0]}]&&Sim.chans[{ks[1]}][16]!==90"),await bar())
    i=await ev("backupId(backups().find(b=>b.name==='Samedi été'))"); await c(f'bkopen:{i}'); await c(f'bkput:{i}:1'); await w(100); await idle(); a=await ev('JSON.stringify(Sim.chans)'); T('à l’identique',json.loads(a)==json.loads(av),await bar())
    # fuseau, bluetooth, code d'appel
    await ev("go('sec:sys')"); await w(1500); t=await pg.inner_text('#view'); T('GpsTZ et BlueTh affichés','UTC+1 h' in t and 'BlueTh' in t and '78' in t,t[-500:]); await pg.screenshot(path='p3.png')
    await ev("go('sec:calls')"); await w(1500); T('code lu','12345' in await pg.inner_text('#view')); await c('upcode'); await fill('7a*'); await w(900); T('code écrit',await ev('Sim.up')=='7A*',await bar()); await pg.click('#bar button'); await w(900); T('code annulé',await ev('Sim.up')=='12345',await bar())
    # couleur
    await ev("go('sec:screen')"); await w(600); await c('go:rgb'); await w(500); await c('rgbset:255:0:0'); await w(500); T('aperçu rouge',await ev('String(Sim.rgbNow)')=='255,0,0' and await ev('String(Sim.rgb)')=='255,255,0'); await pg.screenshot(path='p4.png'); await c('rgbno'); await w(500); T('annuler remet',await ev('String(Sim.rgbNow)')=='255,255,0' and await ev('A.page')=='sec:screen'); await c('go:rgb'); await w(500); await c('rgbset:0:255:0'); await c('rgbok'); await w(700); T('vert enregistré',await ev('String(Sim.rgb)')=='0,255,0',await bar())
    # équipe
    await ev("go('team')"); await c('crewnew'); await pg.fill('[data-crew=name]','Alpha été'); await pg.keyboard.press('Tab'); await pg.fill('[data-crew=f]','446,03125'); await pg.keyboard.press('Tab'); await pg.select_option('[data-crew=rx]','12'); await pg.select_option('[data-crew=tx]','60'); await pg.fill('[data-crew=c]','601'); await pg.keyboard.press('Tab'); await w(200); cw=await ev('crews()[0]'); T('profil saisi',cw['name']=='Alpha été' and cw['rx']==12 and cw['tx']==60 and cw['c']==601,cw); await pg.screenshot(path='p5.png',full_page=True)
    await c('crewgo:0'); await w(200); await idle(); await w(200); T('appliqué, canal 601',await ev("(()=>{const e=Rec.edit(Sim.chans[600]);return e.hz===446031250&&e.rx===12&&e.tx===60&&e.name==='Alpha ete'})()") and await ev('crewOn(crews()[0])'),await bar()); print(await bar()); await pg.click('#bar button'); await w(2500); T('annulé',await ev('!Sim.chans[600]'),await bar())
    L=await ev('crewLink(crews()[0])'); print(L); T('lien relu',await ev('JSON.stringify(crewFrom(crewLink(crews()[0])))===JSON.stringify({...crews()[0],f:"446.03125",id:undefined})'),await ev('crewFrom(crewLink(crews()[0]))')); await ev("go('team')"); await c('crewqr:0'); await w(200); await pg.locator('.dlg svg').screenshot(path='qr.png'); await pg.screenshot(path='p6.png')
    await c('no'); await c('crewpaste'); await fill('tiens : '+L); await w(200); T('collé',await ev('crews().length')==2); await c('crewpaste'); await fill('bonjour'); T('refusé',await ev('crews().length')==2)
    await ev("(()=>{const l=crews();l[1].c=1;l[1].m='c';keepCrews(l);render()})()"); await c('crewgo:1'); await w(800); await idle(); o=await ev("!!A.dialog"); T('demande avant de remplacer un canal',o,await bar()); 
    if o: await ok(); await w(300); await idle(); await w(300); T('sur le canal 1',await ev("A.snap.lines[A.snap.sel].number===1&&A.snap.lines[A.snap.sel].kind===0&&Rec.name(Sim.chans[0])==='Alpha ete'"),await bar())
    await pg.screenshot(path='p7.png')
    # thèmes
    await ev("go('home')")
    for k in ['italie','usa','france','desert','digital','otan']:
      await ev(f"A.theme='{k}';render()"); await w(250); await pg.screenshot(path=f'c_{k}.png')
    await ev("go('menu')"); await w(300); await pg.screenshot(path='c_menu.png'); await ev("A.theme='ciel';render()"); T('thème clair retrouvé',await ev("$('app').style.backgroundImage")=='' and await ev("$('app').style.getPropertyValue('--bg')")=='')
    # K1 : rien de propre au K10
    await ev("useSim(1)"); await w(2500); print('modèle',await ev('A.model')); await ev("go('sec:screen')"); await w(800); T('K1 sans couleur','SetRGB' not in await pg.inner_text('#view')); await ev("go('sec:sys')"); await w(1200); t=await pg.inner_text('#view'); T('K1 sans GpsTZ ni BlueTh','GpsTZ' not in t and 'BlueTh' not in t)
    T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
