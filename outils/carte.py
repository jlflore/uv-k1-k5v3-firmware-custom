import asyncio,subprocess,json
from playwright.async_api import async_playwright
OK=[0,0]
def T(n,c,x=''): OK[not c]+=1; print('OK   ' if c else 'ECHEC',n,'' if c else x)
FAUX="""window.__log=[];class WS{constructor(u,p){this.u=u;this.readyState=0;setTimeout(()=>{if(WS.refuse){this.readyState=3;this.onclose();return}this.readyState=1;this.onopen()},30);WS.last=this}
send(b){window.__send(Array.from(b),this.cid||(this.cid=String(Math.random())))}close(){this.readyState=3;window.__send([0xE0,0],this.cid);setTimeout(()=>this.onclose&&this.onclose(),5)}}window.WebSocket=WS;window.__recv=(c,b)=>WS.last&&WS.last.cid===c&&WS.last.readyState===1&&WS.last.onmessage({data:Uint8Array.from(b).buffer});"""
keep={};subs={};wire=[]
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); errs=[]; pages=[]
    def unpack(x):
      i=1;l=0;m=1
      while True:
        d=x[i];i+=1;l+=(d&127)*m;m*=128
        if not d&128: break
      return x[0],x[i:i+l]
    def s(d,o): n=d[o]<<8|d[o+1]; return bytes(d[o+2:o+2+n]),o+2+n
    def pk(h,bd): 
      n=[];l=len(bd)
      while True:
        d=l%128;l//=128
        n.append(d|(128 if l else 0))
        if not l: break
      return [h]+n+list(bd)
    async def relay(src,data,cid):
      h,d=unpack(data);pg=src['page'];wire.append((cid,h,bytes(d)))
      async def to(c,x):
        if c in subs: await subs[c][0].evaluate("([c,b])=>__recv(c,b)",[c,x])
      async def pub(t,v):
        if v: keep[t]=v
        else: keep.pop(t,None)
        for c in list(subs): asyncio.ensure_future(to(c,pk(0x30,len(t).to_bytes(2,'big')+t+v)))
      if h==0x10:
        _,o=s(d,0); flags=d[o+1]; cidn,o=s(d,o+4); wt,o=s(d,o); wm,o=s(d,o); subs[cid]=[pg,wt]; assert flags==0x26 and wm==b''; asyncio.ensure_future(to(cid,[0x20,2,0,0]))
      elif h==0x82:
        f,_=s(d,2); subs[cid].append(f)
        for t,v in list(keep.items()): asyncio.ensure_future(to(cid,pk(0x31,len(t).to_bytes(2,'big')+t+v)))
      elif h==0x31: t,o=s(d,0); await pub(t,bytes(d[o:]))
      elif h==0xE0: subs.pop(cid,None)
    for i,(la,lo) in enumerate(((46.1712,5.6265),(46.1740,5.6300))):
      cx=await b.new_context(viewport={'width':390,'height':844},geolocation={'latitude':la,'longitude':lo,'accuracy':12},permissions=['geolocation']); pg=await cx.new_page(); pg.set_default_timeout(8000); pg.on('pageerror',lambda e:errs.append(str(e))); await pg.expose_binding('__send',relay); await pg.add_init_script(FAUX); await pg.goto('http://localhost:8123/'); pages.append(pg)
    a,c=pages; await a.wait_for_timeout(1200); click=lambda g,x:g.click(f'#app [data-a="{x}"]')
    await a.evaluate("go('team')"); await click(a,'go:map'); await a.screenshot(path='k0.png'); await click(a,'mapdemo'); await a.wait_for_timeout(600); t=await a.inner_text('#view'); T('équipe simulée, rien n’est envoyé','3 coéquipiers' in t and 'Position ancienne' in t and not wire,t); await a.screenshot(path='k1.png'); await click(a,'mapquit')
    await click(a,'mapnew'); await a.fill('#ask','Scorpio'); await a.click('.dlg .main'); await click(a,'mapon'); await a.wait_for_timeout(200); T('pas de partage sans nom',not await a.evaluate('M.on') and not wire,await a.inner_text('#bar')); link=await a.evaluate('mapLink(mapTeam())')
    await c.evaluate("go('map')"); await click(c,'mapjoin'); await c.fill('#ask','viens '+link); await c.click('.dlg .main'); await c.wait_for_timeout(200); T('équipe rejointe sans partage',await c.evaluate('mapTeam().k')==await a.evaluate('mapTeam().k') and not wire)
    for g,n in ((a,'Alpha'),(c,'Nina')):
      await click(g,'mapname'); await g.fill('#ask',n); await g.click('.dlg .main'); await click(g,'mapon'); await g.wait_for_timeout(200); w0=len(wire) if g is a else None
      if g is a: T('rien avant l’accord',w0==0)
      await g.click('.dlg .main'); await g.wait_for_timeout(1500)
    await a.wait_for_timeout(800); T('chacun voit l’autre','Nina' in await a.inner_text('#mapls') and 'Alpha' in await c.inner_text('#mapls'),await a.inner_text('#mapst')); print(await a.inner_text('#mapst'),'|',(await a.inner_text('#mapls')).replace('\n',' ')); await a.screenshot(path='k2.png')
    T('rien de lisible chez le relais',not any(b'Alpha' in x[2] or b'46.17' in x[2] for x in wire))
    k=await a.evaluate("[...u64.from(mapTeam().k)].map(x=>x.toString(16).padStart(2,'0')).join('')"); box=await a.evaluate("seal(u64.from(mapTeam().k),utf('{\"n\":\"Zoé\"}')).then(b=>[...b].map(x=>x.toString(16).padStart(2,'0')).join(''))")
    o=subprocess.run(['java','-Dfile.encoding=UTF-8','-Dstdout.encoding=UTF-8','-cp','/tmp/kt/rt/rt2.jar:/tmp/kt/app.jar:/tmp/kt/kotlinc/lib/kotlin-stdlib.jar:/tmp/kt/ap/android-35/android.jar','fr.jlambert.k1remote.M2Kt',k,box,'bonjour'],capture_output=True,text=True); L=o.stdout.strip().split('\n'); T('même identifiant et même chiffrement que l’appli Android',len(L)==3 and await a.evaluate('mapTopic(u64.from(mapTeam().k))')=='k1remote/v1/'+L[0]+'/' and 'Zo' in L[1] and await a.evaluate("h=>unseal(u64.from(mapTeam().k),Uint8Array.from(h.match(/../g),x=>parseInt(x,16))).then(b=>new TextDecoder().decode(b))",L[2])=='bonjour',(o.stdout,o.stderr[-300:]))
    T('mauvaise clé illisible',await a.evaluate("seal(new Uint8Array(16),utf('x')).then(b=>unseal(u64.from(mapTeam().k),b))") is None)
    await click(a,'mapoff'); await c.wait_for_timeout(500); T('arrêt : effacé chez l’autre et au relais','Alpha' not in await c.inner_text('#view') and len(keep)==1,keep.keys()); await a.evaluate("WebSocket.refuse=true"); await click(a,'mapon'); await a.click('.dlg .main'); await a.wait_for_timeout(600); T('relais injoignable annoncé','injoignable' in await a.inner_text('#mapst'),await a.inner_text('#mapst')); T('position confiée au relais pour effacement si la page disparaît',all(v[1]==v0 for v,v0 in [(list(subs.values())[0],list(keep)[0])]) and len(keep)==1,subs)
    T('aucune erreur',not errs,errs); print(OK[0],'/',sum(OK)); await b.close()
asyncio.run(main())
