# Numéros des menus : la page et ses aides doivent porter exactement ceux du firmware F4HWN d'origine (numeros.json), plus BlueTh en 93 sur l'UV-K10 Pro.
import asyncio,json,re,os
from playwright.async_api import async_playwright
OK=[0,0]; REF=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'numeros.json')))
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); pg=await b.new_page(viewport={'width':390,'height':844}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); await pg.goto('http://localhost:8123/'); ev=pg.evaluate; w=pg.wait_for_timeout; await w(1500)
    for m,k in ((0,'K10'),(1,'K1')):
      await ev(f'useSim({m})'); await w(1500); await ev("go('menu');ACT.bynum('1')"); await w(1500)
      rows=await ev("[...document.querySelectorAll('#view .ih')].map(r=>[r.querySelector('b,.num').innerText,r.querySelector('.ii').dataset.a.slice(5)])"); T(k+' : tous les menus, à leur numéro',rows==[[str(i+1),n] for i,n in enumerate(REF[k])],[x for x in zip(rows,enumerate(REF[k])) if x[0]!=[str(x[1][0]+1),x[1][1]]][:4]+[len(rows),len(REF[k])])
      got={}
      for s in await ev('CAT.sections.map(s=>s.id)'):
        await ev(f"go('sec:{s}')"); await w(250)
        for n,r in await ev("[...document.querySelectorAll('#view .ih')].map(r=>[r.querySelector('.num').innerText,r.querySelector('.ii').dataset.a.slice(5)])"): got[r]=n
      T(k+' : mêmes numéros dans les thèmes',all(got[r]==str(REF[k].index(r)+1) for r in got) and len(got)>=len(REF[k])-4,[len(got),[r for r in REF[k] if r not in got]])
      await ev("go('menu')"); bad=[]
      for i,n in enumerate(REF[k]):
        await ev(f"ACT.aide({json.dumps(n)})"); t=await pg.inner_text('.dlg h2'); 
        if not t.startswith(f'{i+1} · '): bad.append([n,t])
        x=await pg.inner_text('.dlg .am'); 
        if 'À quoi ça sert' not in x or 'Quand l’utiliser' not in x or 'undefined' in x: bad.append([n,x[:60]])
        await ev('ACT.no()')
      T(k+f' : {len(REF[k])} aides, chacune avec son numéro',not bad,bad[:4])
      await ev("A.query='';go('menu');A.query='" + ('82' if m==0 else '77') + "';render()"); T(k+' : recherche du menu APRS','AprsAk' in await pg.inner_text('#view') and 'N/A' in await pg.inner_text('#view'))
    await ev("useSim(0)"); await w(1400); await ev("go('sec:rx')"); await w(500); await pg.evaluate("$('view').scrollTop=120"); y=await ev("$('view').scrollTop"); v=await ev('Sim.settings[54]'); await ev("ACT.aide('Sql')"); await w(200); await pg.screenshot(path='aide.png'); await pg.click('.dlg [data-a="no"]'); await w(200); T('aide fermée : même place, même valeur',await ev("$('view').scrollTop")==y and await ev('Sim.settings[54]')==v and await ev("A.page==='sec:rx'"),[y,v,await ev("[$('view').scrollTop,Sim.settings[54],A.page]")]); await pg.screenshot(path='aide-liste.png')
    T('petit écran : rien ne dépasse',await ev("[...document.querySelectorAll('#view .ih')].every(e=>e.getBoundingClientRect().right<=innerWidth+1&&e.firstElementChild.getBoundingClientRect().width>200)"))
    h=await ev("AIDES.radio"); L=re.findall(r'<td class="num">([^<]*)</td><td class="num">([^<]*)</td><td>(.*?)</td>',h); num=lambda l,c: str(l.index(c)+1) if c in l else '–'; bad=[(a,d,c) for a,d,t in L for c in re.findall(r'<code>([^<]+)</code>',t)[:1] if '-' not in a and (a!=num(REF['K1'],c) or d!=num(REF['K10'],c))]; T('aide « Fonctions de la radio » : mêmes numéros',not bad and len(L)>80,[bad,len(L)])
    T('aucune erreur',not errs,errs[:3]); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
