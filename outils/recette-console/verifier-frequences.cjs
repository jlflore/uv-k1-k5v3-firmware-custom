/* node verifier-frequences.cjs chemin/vers/la/console ; aucun accès matériel. */
const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const root=process.argv[2]||'.', read=name=>fs.readFileSync(path.join(root,name+'.js'),'utf8');
const env=vm.createContext({assert,console});
const b=read('banc');
vm.runInContext(read('catalogue')+'\n'+read('polices')+'\n'+read('protocole')+'\n'+b.split('// Une sauvegarde par modèle')[0]+'\n'+
  b.slice(b.indexOf('function lcdColumns'),b.indexOf('function readLcdFields'))+
  b.slice(b.indexOf('function radioFrequencyFields'),b.indexOf('function drawLandscape')),env);
vm.runInContext(`
const pixels=new Uint8Array(128*64);
const g={fillRect(x,y,w,h){for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)pixels[j*128+i]=1;}};
const s={fn:0,sel:1,src:0,dual:true,cross:false,lines:[{kind:1,hz:145575000},{kind:0,hz:446043750}]};
const show=(font=0,mode=0)=>radioFrequencyFields(pixels,s,{74:font,34:mode});
function markers(y) {
  for(const x of [71,72,73])Lcd.col(g,x,y+8,0x60);
  g.fillRect(115,y+13,1,1); // Points arbitraires, aucun chiffre déchiffrable.
}
markers(8);markers(40);
for(let f=0;f<15;f++){
  const result=show(f);
  assert.deepEqual(result.map(r=>r.label),['145,57500','446,04375']);
  assert(result.every(r=>r.digits===Lcd.digits(f)));
}
s.lines[0].hz=92542500;assert.equal(show()[0].label,'92,54250');
s.lines[0].hz=446006250;assert.equal(show()[0].label,'446,00625');
for (const mode of [1,2]) assert.deepEqual(show(7,mode).map(r=>r.label),['446,00625']);
s.lines[0].kind=0;s.lines[1].kind=0;
pixels.fill(0);Lcd.small(g,37,16,'446.XXXXX',0);Lcd.small(g,37,48,'446.XXXXX',0);
assert.deepEqual(show(0,3).map(r=>r.label),['446,00625','446,04375']);
s.dual=false;s.sel=1;pixels.fill(0);markers(8);markers(32);
assert.deepEqual(show(4,3).map(r=>[r.y,r.label]),[[32,'446,04375']]);
s.cross=true;pixels.fill(0);markers(8);markers(40);assert.equal(show().length,2);
s.lines[0].reverse=true;s.lines[0].shift=true;assert.equal(show().length,1);s.lines[0].reverse=false;
for (const fn of [1,5,255]) {s.fn=fn;assert.equal(show().length,0);}
s.fn=2;s.src=2;assert.equal(show().length,0);s.fn=0;s.spectrum=true;assert.equal(show().length,0);s.spectrum=false;
assert.equal(radioFrequencyFields(pixels,s,{}).length,0);
pixels.fill(0);for(const x of [71,72,73])Lcd.col(g,x,16,96);assert.equal(show().length,0);
s.lines[0].hz=1200125000;Lcd.col(g,66,16,0x60);Lcd.col(g,104,16,0x6E);
assert.equal(show()[0].label,'1200,12500');
console.log('Fréquences numériques A/B, 15 SetFnt, VFO unique/croisé, mémoire nom/fréquence, GHz, saisie, émission, spectre et veille étendue vérifiés.');
`,env);
if (process.argv[3]) {
  env.fixture=Uint8Array.from(fs.readFileSync(process.argv[3]));
  vm.runInContext(`
    assert.equal(fixture.length,8192);
    const replay={fn:0,sel:1,src:0,dual:true,cross:false,lines:[{kind:1,hz:145575000},{kind:1,hz:446043750}]};
    const values=radioFrequencyFields(fixture,replay,{74:7,34:0}).map(f=>f.label);
    assert.deepEqual(values,['145,57500','446,04375']);
    console.log('Rejeu LCD archivé, deux fréquences 0x09 substituées et vérifiées, sans matériel.');
  `,env);
}
