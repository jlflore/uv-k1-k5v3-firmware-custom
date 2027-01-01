import asyncio
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for w,h in ((360,640),(390,780),(844,390)):
      pg=await b.new_page(viewport={'width':w,'height':h}); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; await pg.wait_for_timeout(1500); bad=[]
      for q in ('home','menu','sec:rx','configs','channels','chan:0','screen','team','log'):
        if q=='chan:0': await pg.wait_for_function('A.read===1024',timeout=60000)
        await ev(f"go('{q}')"); await pg.wait_for_timeout(350); t=await pg.inner_text('#mode'); cut=await ev("[...document.querySelectorAll('#mode b,#mode span')].some(e=>e.scrollWidth>e.clientWidth+1)")
        if not('Simulation' in t and 'K10 Pro' in t and 'ligne A' in t and ('CFG M' in t)==(q[:3] in('sec','con','cha','tea')) and not cut): bad.append((q,t,cut))
        if (q,w) in (('home',360),('sec:rx',360),('home',844)): await pg.screenshot(path=f'b_{q[:3]}_{w}.png')
      T(f'{w} x {h} : neuf écrans',not bad,bad); await ev("go('home')")
      T('accueil : PTT et raccourcis visibles sans défiler' if h>=640 else 'accueil couché : PTT visible',await ev("(()=>{const r=$('ptt').getBoundingClientRect(),v=$('view');return r.bottom<=innerHeight&&(innerHeight<600||v.scrollHeight<=v.clientHeight+1)})()"),await ev("[$('view').scrollHeight,$('view').clientHeight]"))
      await ev("go('home');ACT.theme('nuit');ACT.no()"); await pg.wait_for_timeout(300); 
      if w==390: await pg.screenshot(path='b_nuit.png'); await pg.click('#mode'); T('toucher : choisir la radio','Quelle radio' in await pg.inner_text('#over')); await ev("ACT.no();Sim.plug(false)"); await pg.wait_for_timeout(5000); T('liaison perdue : dit',await ev("$('mode').className==='off'") and 'débranchée' in await pg.inner_text('#mode'),await pg.inner_text('#mode')); await ev('Sim.plug(true)')
      await pg.close()
    print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
