import asyncio
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':390,'height':780}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; w=pg.wait_for_timeout; c=lambda a:pg.click(f'#app [data-a="{a}"]'); await w(1500)
    print(await ev("BIB.length+' listes, '+BIB.reduce((a,p)=>a+p.ch.length,0)+' canaux. Émission permise : '+BIB.flatMap(p=>p.ch).filter(c=>!c.rxOnly&&!c.mode).map(c=>c.name).join(', ')"))
    T('noms de 10 caractères au plus, tonalités connues',await ev("BIB.flatMap(p=>p.ch).every(c=>c.name.length<=10&&[c.rx,c.tx].every(t=>!t||TONE_CTCSS.some(x=>x[1]===t)))"))
    await c('go:channels'); await pg.wait_for_function('A.read===1024',timeout=60000); av=await ev('JSON.stringify(Object.keys(Sim.chans))'); await c('go:lib'); await w(200); await pg.screenshot(path='l1.png')
    mer=await ev("BIB.findIndex(p=>p.title.startsWith('Mer'))"); await c(f'go:lib:{mer}'); await w(200); await pg.screenshot(path='l2.png'); await c('libpick:1'); await c(f'libadd:{mer}'); await pg.wait_for_function('!A.pending',timeout=30000); await w(200)
    T('mer : 12 canaux sur 13',await ev('Object.keys(Sim.chans).length')==len(__import__('json').loads(av))+12,await pg.inner_text('#bar')); e=await ev("[100,101,102].map(i=>{const e=Rec.edit(Sim.chans[i]);return [e.name,e.hz,e.rxOnly,e.mode,e.power]})"); T('canal 16 : émission permise, les autres en écoute seule',e[0][:3]==['C16 Detres',156800000,False] and e[1][0]=='C06 Nav' and e[1][2] and e[2][2],e)
    await pg.click('#bar button'); await w(3500); T('annuler les retire tous',await ev('JSON.stringify(Object.keys(Sim.chans))')==av,await pg.inner_text('#bar'))
    i=await ev("BIB.findIndex(p=>p.title.startsWith('Secours'))"); await c('back'); await c(f'go:lib:{i}'); await pg.fill('#libfrom','1'); await c(f'libadd:{i}'); await pg.wait_for_function('!A.pending',timeout=9000); k=await ev("Object.keys(Sim.chans).find(k=>Rec.name(Sim.chans[k])==='Canal E')"); T('secours montagne : Canal E, 123 Hz émis, rien écrasé',await ev(f"(()=>{{const e=Rec.edit(Sim.chans[{k}]);return e.hz===161300000&&toneLabel(e.tx)==='123,0 Hz'&&!e.rxOnly&&e.power===7}})()") and str(k) not in __import__('json').loads(av),k)
    a=await ev("BIB.findIndex(p=>p.title.startsWith('Aviation'))"); await c('back'); await c(f'go:lib:{a}'); await c(f'libadd:{a}'); await pg.wait_for_function('!A.pending',timeout=20000); T('aviation : AM, écoute seule',await ev("Object.values(Sim.chans).map(r=>Rec.edit(r)).filter(e=>e.name==='Tour StEx').every(e=>e.mode===1&&e.rxOnly&&e.hz===120450000)"))
    T('bip simulé : non par défaut',await ev("DEFAULTS[40]")==0); T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
