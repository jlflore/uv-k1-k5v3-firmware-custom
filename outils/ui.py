import asyncio
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':1280,'height':900}); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:m.type=='error' and 'ERR_' not in m.text and errs.append(m.text))
    await pg.goto('http://localhost:8123/'); ev=pg.evaluate; c=lambda a:pg.click(f'#app [data-a="{a}"]'); bar=lambda:pg.inner_text('#bar')
    await pg.wait_for_timeout(1500); await pg.screenshot(path='s1.png')
    T('accueil',"446,00625" in await pg.inner_text('#view') and 'SCORPIO' in await pg.inner_text('#view'),await pg.inner_text('#view'))
    for m,name in ((0,'UV-K10 Pro'),(1,'UV-K1')):
      await pg.click(f'#bench [data-b="sim:{m}"]'); await pg.wait_for_timeout(1200); T(name,name.replace('UV-','') in await pg.inner_text('#head'),await pg.inner_text('#head'))
      await c('go:menu'); await pg.wait_for_timeout(600); await c('go:sec:rx'); await pg.wait_for_timeout(1500)
      v=await pg.get_attribute('#app [data-pos="40"]','data-a'); await c(v); await pg.wait_for_timeout(700); T('bip écrit','enregistré' in await bar(),await bar()); T('bip dans la radio',await ev('Sim.settings[40]')==int(v[-1]))
      await pg.click('#bar button'); await pg.wait_for_timeout(700); T('annulé','remis' in await bar() and await ev('Sim.settings[40]')!=int(v[-1]),await bar())
      await c('go:home'); await c('cell:1:Power'); await pg.wait_for_timeout(1500); T('ligne B choisie, puissance ouverte',await ev('Sim.sel')==1 and await pg.locator('.opts').count()==1)
      if m==0: await pg.screenshot(path='s2.png')
      await c('set:2:2'); await pg.wait_for_timeout(700); T('puissance du canal 4',await ev('Rec.edit(Sim.chans[3]).power')==2,await bar())
      await c('go:home'); await c('go:menu'); await pg.fill('#q','f lock'); await pg.wait_for_timeout(200); await pg.click('.list.two .it'); await pg.wait_for_timeout(900); await c('set:80:7'); await pg.wait_for_timeout(100); T('confirmation','Confirmer' in await pg.inner_text('#over'))
      await c('yes'); await pg.wait_for_timeout(900); T('protégé écrit',await ev('Sim.settings[80]')==7,await bar())
      await c('go:home'); await c('spectrum'); await pg.wait_for_timeout(3000); T('spectre',await ev('specLive()') is True,await pg.inner_text('#view'))
      if m==0: await pg.screenshot(path='s3.png')
      await c('tune:0'); await pg.wait_for_timeout(1800); T('mis sur A',await ev('Sim.sel===0&&Sim.at[0]===null&&Sim.app===null') and 'Ligne A' in await bar(),await bar())
    await pg.click('#bench [data-b="sim:0"]'); await pg.wait_for_timeout(1500)
    await c('freq:1'); await pg.screenshot(path='f1.png'); T('canal annoncé','Le canal enregistré' in await pg.inner_text('#over'),await pg.inner_text('#over')); await pg.fill('#ask','145,5'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1200)
    T('fréquence tapée',await ev('Sim.sel===1&&Sim.at[1]===null&&A.snap.lines[1].hz===145500000') and '145,50000' in await bar(),await bar()); T('canal intact',await ev('Rec.edit(Sim.chans[3]).hz')==446043750)
    await c('freq:0'); await pg.fill('#ask','5'); await c('yes'); await pg.wait_for_timeout(200); T('refusée, redemandée','hors limites' in await pg.inner_text('#over') and await pg.input_value('#ask')=='5'); await pg.fill('#ask','44600625'); await c('yes'); await pg.wait_for_timeout(1200); T('sans virgule',await ev('Sim.sel===0&&A.snap.lines[0].hz===446006250'),await bar()); await pg.screenshot(path='f2.png')
    await c('freq:0'); await c('go:channels') if False else await pg.click('#over [data-a="go:channels"]'); await pg.wait_for_timeout(200); T('vers les canaux',await ev("A.page==='channels'&&!A.dialog")); await c('back'); await c('place:0:0') if False else None
    await c('go:channels'); await pg.wait_for_timeout(1000); T('lecture en cours','Lecture' in await pg.inner_text('#head')); 
    await pg.wait_for_function('A.read===1024',timeout=60000); await pg.wait_for_timeout(300); T('canaux','sur 1 024' in await pg.inner_text('#head') and await ev('Object.keys(A.chans).length')==14); await pg.screenshot(path='s4.png')
    await c('go:chan:4'); await pg.fill('#f-name','Forêt'); await pg.keyboard.press('Tab'); await pg.wait_for_timeout(900); T('nom',await ev('Rec.name(Sim.chans[4])')=='Foret',await bar())
    await pg.select_option('#f-rx','13'); await pg.wait_for_timeout(900); T('sous-canal',await ev('Rec.edit(Sim.chans[4]).rx')==13,await bar()); await pg.fill('#f-hz','5'); await pg.keyboard.press('Tab'); await pg.wait_for_timeout(300); T('fréquence refusée','18 à' in await bar())
    await pg.screenshot(path='s5.png'); await c('erase:4'); await c('yes'); await pg.wait_for_timeout(900); T('effacé',await ev('Sim.chans[4]===undefined'),await bar()); await pg.click('#bar button'); await pg.wait_for_timeout(900); T('remis',await ev('!!Sim.chans[4]'),await bar())
    await c('newchan'); await pg.wait_for_timeout(1000); T('nouveau',await ev('A.page')=='chan:8',await ev('A.page'))
    await c('back'); await c('place:0:0'); await pg.wait_for_timeout(600); await c('back'); await pg.wait_for_timeout(500)
    bx=await pg.locator('#ptt').bounding_box(); await pg.mouse.move(bx['x']+50,bx['y']+20); await pg.mouse.down(); await pg.wait_for_timeout(1300); T('émission',await ev('Sim.tx') and 'ÉMISSION' in await pg.inner_text('#foot'),await pg.inner_text('#foot')); await pg.screenshot(path='s6.png'); await pg.mouse.up(); await pg.wait_for_timeout(300); T('relâché',not await ev('Sim.tx'))
    await pg.click('#bench [data-b="side"]'); await pg.click('#bench [data-b="app"]'); await pg.wait_for_timeout(600); await c('stealth'); await pg.wait_for_timeout(300); await pg.click('#bench [data-b="app"]')
    await pg.click('#bench [data-b="loss"]'); await c('go:menu'); await c('go:sec:screen'); await pg.wait_for_timeout(6000); await pg.click('#bench [data-b="loss"]'); await c('reload') if await pg.locator('[data-a=reload]').count() else None; await pg.wait_for_timeout(1500); await c('open:74'); await pg.wait_for_timeout(300); await pg.screenshot(path='s7.png')
    await pg.click('#bench [data-b="cut"]'); await pg.wait_for_timeout(3800); T('débranchée','débranchée' in await ev('A.waiting'),await ev('A.waiting')); await pg.click('#bench [data-b="cut"]'); await pg.wait_for_timeout(2500); T('revenue',await ev('!!A.snap'))
    await pg.click('#bench [data-b="plug:bt"]'); await pg.wait_for_timeout(500); print('BT :',await bar())
    await ev("go('home')"); await c('go:log'); await pg.wait_for_timeout(300); await c('logtab:1'); await pg.wait_for_timeout(1500); T('journal radio','Émission' in await pg.inner_text('#view'),await pg.inner_text('#view')); await c('back')
    for s in ('360x640','768x1024','844x390'):
      await pg.click(f'#bench [data-b="size:{s}"]'); await pg.wait_for_timeout(500); await pg.locator('#phone').screenshot(path=f's_{s}.png')
      T('rien ne dépasse '+s,await ev("[...document.querySelectorAll('#app *')].every(e=>e.getBoundingClientRect().right<=document.querySelector('#app').getBoundingClientRect().right+1||e.closest('.chips'))"))
    T('aucune erreur',not errs,errs)
    ph=await b.new_page(viewport={'width':390,'height':780},is_mobile=True,has_touch=True,device_scale_factor=2); await ph.goto('http://localhost:8123/'); await ph.wait_for_timeout(1500); await ph.screenshot(path='m1.png'); await ph.click('[data-a=prefs]'); await ph.select_option('[data-pref=theme]','nuit'); await ph.click('[data-a=bench]'); await ph.wait_for_timeout(300); await ph.screenshot(path='m2.png'); T('pas de défilement de côté',await ph.evaluate('document.documentElement.scrollWidth<=390')); await ph.click('.close'); await ph.screenshot(path='m3.png')
    print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
