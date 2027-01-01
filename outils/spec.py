import asyncio
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':1280,'height':900}); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.goto('http://localhost:8123/'); ev=pg.evaluate; c=lambda a:pg.click(f'#app [data-a="{a}"]'); w=pg.wait_for_timeout; tx=lambda i:pg.inner_text('#'+i); await w(1500)
    async def calm(t=12000): await pg.wait_for_function('A.page==="spectrum"&&specLive()&&!A.turning&&!A.want',timeout=t)
    for m in (0,1):
      await pg.click(f'#bench [data-b="sim:{m}"]'); await w(1300); await c('spectrum'); await calm(); await w(500)
      T('ouvert',await ev('Sim.app')=='spectre'); await ev('Sim.jump=true'); await pg.screenshot(path=f'sp{m}.png')
      a=await ev('A.frame.start'); await w(1500); T("axe stable malgré le saut du firmware",await ev('A.frame.start')==a)
      await c('spclear') if await pg.locator('#sp-x:visible').count() else None
      bx=await pg.locator('#spec').bounding_box(); await pg.mouse.click(bx['x']+bx['width']*.3,bx['y']+60); hz=await ev('A.chosen'); await w(2500); T('le repère reste',hz is not None and await ev('A.chosen')==hz,hz)
      await c('spset:points:1'); await calm(); T('largeur +',await ev('A.frame.steps')==128 and await pg.is_disabled('#sp-w2'),await ev('A.frame.steps')); T('repère encore visible',await ev('A.frame.index(A.chosen)') is not None and await ev('A.chosen')==hz)
      for _ in range(3): await c('spset:points:-1')
      await calm(20000); T('largeur − trois fois de suite',await ev('A.frame.steps')==16 and await pg.is_disabled('#sp-w1'),await ev('A.frame.steps')); T('repère au milieu',await ev('A.chosen')==hz and abs(await ev('A.frame.start+A.frame.span/2')-hz)<=await ev('A.frame.span/8'),[hz,await ev('A.frame.start+A.frame.span/2')])
      await c('spset:step:1'); await c('spset:step:1'); await calm(20000); T('pas + deux fois',await ev('A.frame.step')==20000,await ev('A.frame.step'))
      for _ in range(7): await c('spset:step:-1')
      await calm(25000); T('pas fin : 1 à 2,5 kHz',await ev('A.frame.step')==2500,await ev('A.frame.step'))
      await c('spset:step:-1'); await calm(20000); T('pas 1 kHz, repère au milieu',await ev('A.frame.step')==1000 and abs(await ev('A.frame.start+A.frame.span/2')-hz)<=3000,[await ev('A.frame.start+A.frame.span/2'),hz])
      for _ in range(5): await c('spset:step:1')
      for _ in range(3): await c('spset:points:1')
      await calm(25000); T('retour 10 kHz, 128 points',await ev('A.frame.step')==10000 and await ev('A.frame.steps')==128)
      a=await ev('A.frame.start'); await c('spmove:1'); await calm(15000); T('plage plus haute',await ev('A.frame.start')>a); await c('spmove:-1'); await calm(15000); T('plage plus basse',abs(await ev('A.frame.start')-a)<1000,[a,await ev('A.frame.start')])
      t=await ev('A.frame.threshold'); await c('spthr:1'); await c('spthr:1'); await calm(15000); T('seuil + tenu',await ev('A.frame.threshold')==t+2 and await ev('A.frame.manual'),[t,await ev('A.frame.threshold')]); await c('spauto'); await calm(); T('seuil auto',not await ev('A.frame.manual'))
      await c('spask'); await pg.fill('#ask','145,5'); await c('yes'); await calm(20000); T('centré sur 145,5',await ev('A.chosen')==145500000 and abs(await ev('A.frame.start+A.frame.span/2')-145.5e6)<=110000,await ev('A.frame.start'))
      await c('spnudge:1'); T('point suivant',await ev('A.chosen')==145510000,await ev('A.chosen')); await c('tune:0'); await pg.wait_for_function("A.page==='home'&&A.pickLine===null",timeout=9000); await w(300); T('mis sur A',await ev('A.snap.lines[0].hz')==145510000 and await ev('Sim.app') is None,await pg.inner_text('#bar'))
      await c('spectrum'); await calm(); await c('back'); await w(1500); T('quitter ferme le spectre de la radio',await ev('Sim.app') is None)
      await ev('Sim.openSpectrum()'); await w(300); await c('spectrum'); await calm(); T('déjà ouvert : pas de saisie ouverte par erreur',await ev('Sim.sp.view')==0)
      await ev('Sim.spectrumKey(5)'); await w(1500); await calm(8000); T('saisie ouverte sur le poste : la courbe revient',await ev('Sim.sp.view')==0)
      await c('back'); await w(1200); await ev('Sim.openSpectrum()'); await ev('Sim.spectrumKey(5)'); await ev('void connect(Sim,false)'); await w(3500); T('radio restée dans le spectre : reprise toute seule',await ev('!!A.snap&&!A.waiting&&Sim.app===null'),await ev('A.waiting'))
    T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
