# Deux onglets et la même radio : rien n'est libéré avant le choix, rien n'est perdu en cas d'échec.
import asyncio,re
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
MOCK=re.search(r"MOCK='''(.*?)'''",open('/tmp/web/ports.py').read(),re.S)[1]
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); cx=await b.new_context(viewport={'width':1280,'height':900}); errs=[]
    async def tab():
      pg=await cx.new_page(); pg.set_default_timeout(9000); pg.on('pageerror',lambda e:errs.append(str(e))); await pg.add_init_script(MOCK); await pg.goto('http://localhost:8123/'); await pg.wait_for_timeout(1500); return pg
    a=await tab(); c=await tab(); real=lambda q:q.evaluate('A.real&&!!A.snap'); bar=lambda q:q.inner_text('#bar')
    await a.evaluate("void plug('usb')"); await a.wait_for_timeout(2500); T('onglet 1 relié',await real(a))
    await c.evaluate("K0=Cable.pick;Cable.pick=async()=>{await new Promise(r=>setTimeout(r,600));throw Object.assign(new Error('rien'),{name:'NotFoundError'})};void plug('usb')"); await c.wait_for_timeout(300); T('choix ouvert ailleurs : onglet 1 garde la radio',await real(a)); await c.wait_for_timeout(1200); T('choix annulé : onglet 1 garde la radio, sans message',await real(a) and not await a.evaluate('A.dialog')); T('onglet 2 : annulation dite','Aucun' in await c.inner_text('#over')+await bar(c)); await c.evaluate('ACT.no()')
    await c.evaluate("Cable.pick=K0;window.taken=9;void plug('usb')"); await c.wait_for_timeout(900); T('onglet 1 prête la radio',not await a.evaluate('A.real') and not await a.evaluate('A.dialog') and 'autre onglet' in await a.inner_text('#mode'),await a.inner_text('#mode')); await c.wait_for_timeout(4500); T('échec ailleurs : la radio revient à l’onglet 1',await real(a) and 'revenue' in await bar(a),await bar(a)); await c.evaluate('ACT.no();window.taken=0')
    await a.evaluate("go('home')"); await a.evaluate("window.x=op(()=>new Promise(r=>setTimeout(r,2500)));0"); await c.evaluate("void plug('usb')"); await c.wait_for_timeout(1500); T('écriture en cours dans l’onglet 1 : refus poli',await real(a) and 'autre onglet' in await bar(c),await bar(c)); await a.wait_for_timeout(1800)
    await c.evaluate("void plug('usb')"); await c.wait_for_timeout(3000); T('prise réussie',await real(c) and not await a.evaluate('A.real') and 'autre onglet' in await a.inner_text('#over')); await a.evaluate("ACT.no();void plug('bt')"); await a.wait_for_timeout(3500); T('câble dans un onglet, boîtier dans l’autre : chacun le sien',await real(a) and await real(c))
    await a.evaluate("RB=RelayBox.pick;RelayBox.pick=async()=>{throw Object.assign(new Error('rien'),{name:'NotFoundError'})};void plug('bt')"); await a.wait_for_timeout(600); T('même onglet, choix annulé : liaison gardée',await real(a)); await a.evaluate("RelayBox.pick=RB;ACT.no()")
    await c.evaluate("window.abo=99;void plug('bt')"); await c.wait_for_timeout(500); await c.wait_for_timeout(9500); T('câble vers boîtier, échec : le câble est repris',await real(c) and (await c.evaluate('A.port.label')).startswith('Câble'),[await c.evaluate('A.port.label'),await c.inner_text('#over')]); T('et l’onglet 1 retrouve son boîtier',await real(a),await bar(a)); await c.evaluate('window.abo=0;ACT.no()')
    await a.evaluate("void plug('usb')"); await a.wait_for_timeout(3500); T('boîtier vers câble, réussi',await real(a) and (await a.evaluate('A.port.label')).startswith('Câble'))
    T('aucune erreur',not errs,errs[:3]); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
