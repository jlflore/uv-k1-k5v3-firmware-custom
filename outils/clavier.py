"""Fenêtres et clavier : rien n'est atteignable derrière, le PTT ne part pas, le relâché passe toujours."""
import asyncio
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for w,h in ((1280,900),(390,780)):
      pg=await b.new_page(viewport={'width':w,'height':h}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; await pg.wait_for_timeout(1500); k=pg.keyboard
      dans="!!document.activeElement.closest('#over')"
      await pg.focus('[data-a="prefs"]'); await k.press('Enter'); await pg.wait_for_timeout(150); T(f'{w} : curseur dans la fenêtre',await ev(dans))
      vus=[]
      for _ in range(14): await k.press('Tab'); vus.append(await ev(dans+"||document.activeElement===document.body"))
      T('Tabulation : jamais derrière',all(vus),vus); await ev("$('ptt').focus()"); T('PTT impossible à atteindre',await ev("document.activeElement.id!=='ptt'"))
      await ev("pttStart()"); await pg.wait_for_timeout(500); T('départ PTT refusé',await ev('!A.ptt&&!Sim.tx'))
      await k.press('Escape'); await pg.wait_for_timeout(150); T('fermée : retour au bouton',await ev("!A.dialog&&document.activeElement.dataset.a==='prefs'"),await ev("document.activeElement.outerHTML.slice(0,90)"))
      await pg.click('[data-a="prefs"]'); await pg.click('[data-a="theme:nuit"]'); T('fenêtre redessinée : curseur dedans',await ev(dans)); await pg.click('[data-a="theme:ciel"]'); await pg.click('#over [data-a="no"]'); await pg.wait_for_timeout(100)
      await pg.click('[data-a="freq:0"]'); T('saisie prête',await ev("document.activeElement.id==='ask'")); await k.press('Escape'); await pg.wait_for_timeout(100)
      await pg.focus('#ptt'); await k.down(' '); await pg.wait_for_timeout(700); T('espace : émet en simulation',await ev('Sim.tx')); await ev("sheet('Essai','')"); await pg.wait_for_timeout(200); T('fenêtre pendant une émission : relâchée',await ev('!A.ptt&&!Sim.tx')); await k.up(' '); await pg.click('#over [data-a="no"]')
      await pg.wait_for_timeout(300); await pg.focus('#ptt'); await k.down(' '); await pg.wait_for_timeout(600); await ev('document.activeElement.blur()'); await k.up(' '); await pg.wait_for_timeout(200); T('espace relâché hors du bouton : coupé',await ev('!A.ptt&&!Sim.tx')); T('aucune erreur',not errs,errs); await pg.close()
    print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
