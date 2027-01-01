"""Radio simulée : une sauvegarde par modèle."""
import asyncio
from playwright.async_api import async_playwright
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; w=pg.wait_for_timeout; await w(1200)
    nom="Rec.name(Sim.chans[4])"; await ev("{const e=Rec.edit(Sim.chans[4]);e.name='MONCANAL';Sim.chans[4]=Rec.apply(Sim.chans[4],e);Sim.settings[40]=0;Sim.onChange()}")
    await pg.click('#bench [data-b="sim:1"]'); await w(700); k1=await ev(nom); await ev("Sim.settings[40]=1;Sim.onChange()"); await pg.click('#bench [data-b="sim:0"]'); await w(700); r=[k1!='MONCANAL',await ev(nom)=='MONCANAL',await ev('Sim.settings[40]')==0]
    await pg.reload(); await w(1200); r.append(await ev(nom)=='MONCANAL'); await pg.click('#bench [data-b="reset"]'); await w(700); r.append(await ev(nom)!='MONCANAL'); await pg.click('#bench [data-b="sim:1"]'); await w(600); await pg.click('#bench [data-b="sim:0"]'); await w(600); r.append(await ev(nom)!='MONCANAL'); print('K1 à part, retour K10, réglage, rechargement, remise à neuf, remise à neuf gardée :',r,'OK' if all(r) else 'ECHEC'); await b.close()
asyncio.run(main())
