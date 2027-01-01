import asyncio
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':390,'height':844}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.set_default_timeout(8000); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; w=pg.wait_for_timeout; await w(1500)
    for m,n,miss in ((0,94,{81,82,83,92,94}),(1,86,{76,77,78,86})):
      await ev(f'useSim({m})'); await w(1800); await ev("A.byNum=true;go('menu')"); await w(2500); nums=await ev("[...document.querySelectorAll('#view .list.two .it')].map(e=>+e.querySelector('b,.num').textContent)"); T(f'modèle {m} : chaque menu une fois, dans l’ordre',nums==sorted(set(nums)) and set(range(1,n))-set(nums)<=miss-{92},(sorted(set(range(1,n))-set(nums)),nums)); print(sorted(set(range(1,n+1))-set(nums)))
    await ev("A.query='indic';render()"); T('recherche','MyCall' in await pg.inner_text('#view')); await ev("A.query='';go('sec:sys')"); await w(800); await pg.click('[data-a="self:SetCfg"]'); await w(200); T('simulation : expliqué','simulée' in await pg.inner_text('#bar'))
    await ev("window.L=[];A.real=true;Sim.label='essai';A.port.close=()=>{};const o=A.link.send.bind(A.link);A.link.send=b=>{if(b[2]===3)L.push(b[3]);else if(b[2]===8)o(b)};void openSelf('SetCfg')"); await w(2200); T('touches envoyées, sans valider',await ev('L')==[13,13,10,7,3] and await ev('A.page')=='screen',await ev('L')); await ev("A.real=false")
    await ev("useSim(0)"); await w(1500); await ev("go('sec:sys')"); await w(1200); await pg.screenshot(path='z.png',full_page=True); T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
