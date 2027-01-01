import asyncio
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':360,'height':640}); errs=[]; pg.set_default_timeout(8000); pg.on('pageerror',lambda e:errs.append(str(e))); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; w=pg.wait_for_timeout; bar=lambda:pg.inner_text('#bar'); c=lambda a:pg.click(f'#app [data-a="{a}"]'); await w(1200)
    await ev("go('channels')"); await pg.wait_for_function('A.read===1024',timeout=60000); await w(200); await c('draft'); b0=await ev('JSON.stringify(Object.values(Sim.chans).map(r=>[...r]))')
    await ev("go('chan:1')"); await pg.fill('#f-name','TEST'); await pg.keyboard.press('Tab'); await w(200); await pg.fill('#f-move','300'); await pg.keyboard.press('Tab'); await w(300); await ev("eraseChannel(5)"); await w(300); T('préparé : radio intacte',await ev('JSON.stringify(Object.values(Sim.chans).map(r=>[...r]))')==b0 and await ev('Object.keys(A.draft).length')==3,await ev('Object.keys(A.draft)')); t=await pg.inner_text('#view'); T('affiché tel que prévu','TEST · préparé' in t and '3 changements' in t,t[:400]); await pg.screenshot(path='d1.png')
    await c('draftsend'); await w(600); await pg.wait_for_function('!A.op',timeout=60000); T('envoyé',await ev("Rec.name(Sim.chans[299])==='TEST'&&!Sim.chans[1]&&!Sim.chans[5]&&!A.draft"),await bar()); T('sauvegarde avant',await ev("backups()[0].name")=='Avant envoi groupé')
    await c('draft'); await ev("go('chan:2')"); await pg.fill('#f-name','ZZZ'); await pg.keyboard.press('Tab'); await w(200); await c('back'); await c('draftoff'); await c('yes'); await w(200); T('abandon',await ev("Rec.name(Sim.chans[2])==='PMR 3'&&!A.draft&&Rec.name(seen()[2])==='PMR 3'"))
    await ev("go('home')"); await c('prefs'); await c('go:help'); await c('go:help:radio'); await w(500); fr=pg.frames[-1]; T('aide affichée',len(await fr.evaluate('document.body.textContent'))>3000 and 'F4HWN' in await fr.inner_text('body')); await pg.screenshot(path='d2.png'); await c('back'); T('retour',await ev('A.page')=='help')
    await ev("void ACT.spectrum()"); await w(3500); T('petit écran : rien ne se chevauche',await ev("(()=>{const r=[...document.querySelectorAll('.thr .btn,.thr .sv b')].map(e=>e.getBoundingClientRect());return r.every((a,i)=>r.every((b,j)=>i===j||a.right<=b.left+1||b.right<=a.left+1))})()")); await pg.screenshot(path='d3.png')
    T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
