/* Depuis le répertoire de la console, avec Node 20 ou ultérieur :
   node verifier-canaux-equipe.cjs .
   Utilise uniquement RadioSim et les gestionnaires de la console. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(process.argv[2] || '.');
const sources = [
  'catalogue', 'ajouts', 'camouflages', 'bibliotheque', 'icones', 'aidemenus',
  'protocole', 'radio', 'liaisons', 'appli', 'plus', 'puissance', 'carte'
];
const handlers = {win: {}, doc: {}};
function register(scope) {
  return (name, listener) => (handlers[scope][name] ??= []).push(listener);
}
const noop = () => {};
const element = {
  addEventListener: noop, querySelector: () => null, querySelectorAll: () => [],
  focus: noop, scrollTop: 0
};
function storage() {
  return Object.create({
    getItem(k) { return this[k] ?? null; },
    setItem(k, v) { this[k] = String(v); },
    removeItem(k) { delete this[k]; }
  });
}
const context = {
  assert, handlers, console, Blob, TextDecoder, TextEncoder, Response, DecompressionStream,
  Uint8Array, DataView, ArrayBuffer, performance, URL, URLSearchParams, btoa, atob,
  crypto: require('node:crypto').webcrypto, setTimeout, clearTimeout, setInterval, clearInterval,
  localStorage: storage(), sessionStorage: storage(), navigator: {userAgent: 'Recette'},
  CSS: {escape: String}, addEventListener: register('win'),
  document: {
    body: element, hidden: false, addEventListener: register('doc'),
    getElementById: () => element, querySelector: () => null, querySelectorAll: () => []
  }
};
context.window = context;
vm.createContext(context);
for (const name of sources) {
  const file = path.join(root, name + '.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, {filename: file});
}
async function checkChannelsAndTeams() {
  render = () => {};
  const sim = new RadioSim();
  sim.latency = 1;
  const sent = [];
  const snapshot = records => JSON.stringify(encodeRecords(records));
  const clone = records => Object.fromEntries(Object.entries(records).map(([k, r]) => [k, Uint8Array.from(r)]));
  const rename = (record, name) => Rec.apply(record, {...Rec.edit(record), name});
  const writeCount = () => sent.filter(b => b[2] === 8 && isWrite(b.slice(4, -1))).length;
  function cancelSheet() { ACT.no(); }
  for (const model of [0, 1]) {
    sim.factory(model);
    sim.talk=[null,null];
    A.gen++;
    Object.assign(A, {model, modelName: MODELS[model], real:false, link:new Link(sim, (dir,bytes) => {
      if (dir==='>') sent.push([...bytes]);
    }),port:sim, snap:decodeStatus(sim.status()), locked:null, waiting:'', fw:'test',rev:46,
    read:1024, chBank:0, chans:clone(sim.chans), page:'channels', names:{}, values:{}, stale:false,
    draft:null,lot:null,op:null,ptt:null,dialog:null});
    mem.set('backups',[]);keepCrews([]);keepCuts([]);
    const base=clone(A.chans), original=snapshot(base);
    // Fichier Android du modèle. Inclure un nom de liste et des octets hors des canaux.
    const image=new Uint8Array(0xA178);
    image.fill(255,0,0x4000);
    for(let i=0;i<1024;i++) image[0x8000+i*2]=7;
    image.set([65,76,80],0x880e); image[0x9000]=37; image[0xA177]=19;
    assert(storeBackup('Témoin',base,{image:b64.to(image)}));
    const exported=await k1rWrite(backups()[0]).arrayBuffer();
    const imported=await k1rRead(exported);
    assert.equal(imported.model,model); assert.equal(snapshot(imported.ch),original);
    assert(storeBackup('Import',imported.ch,{image:imported.image,sourceMeta:imported.sourceMeta}));
    const second=await k1rRead(await k1rWrite(backups()[0]).arrayBuffer());
    assert.equal(second.image,imported.image);assert.equal(b64.from(second.image)[0xA177],19);
    const id=backupId(backups()[0]);
    const specimen=Uint8Array.from(base[1]);
    specimen[11]=0;specimen[12]|=0x60;specimen[10]=0;specimen[8]=42;specimen[9]=51;
    put32(specimen,4,60000);specimen[16]=65;specimen[17]=0;specimen[18]=91;
    specimen[27]=1;
    const named=clone(base);named[1]=specimen;
    assert(storeBackup('Détails',named,{image:imported.image}));
    A.copyId=backupId(backups()[0]);const sourceId=A.copyId;
    A.page='bkchan:1';
    const html=PAGES.bkchan(1).view;
    for(const word of ['Liste 1 · ALP','Verrou canal occupé (BCL) · Oui','TX Lock (plan de bandes) · Oui',hex(specimen.slice(0,16))]) assert(html.includes(word),word);
    const beforeEdit=writeCount();editField(1,'list','24');
    const expected=Uint8Array.from(specimen);expected[27]=24;
    assert.deepEqual([...copyOf().chans[1]],[...expected]);
    assert.deepEqual([...b64.from(backupOf(sourceId).ch.find(([i])=>i===1)[1])],[...specimen]);
    const round=await k1rRead(await k1rWrite(copyOf().b).arrayBuffer());
    assert.deepEqual([...round.ch[1]],[...expected]);
    assert.equal(scanListNames(round.image)[1],'ALP');
    A.copyId='absente';editField(1,'name','ERREUR');assert.equal(writeCount(),beforeEdit);assert(!A.op);
    assert.equal(snapshot(sim.chans),original);A.page='channels';
    sim.chans[1]=rename(base[1],'AUTRE NOM');delete sim.chans[2];sim.chans[740]=rename(base[2],'EN PLUS');
    A.chans=clone(sim.chans);const changed=snapshot(A.chans);
    openBackup(id);assert(A.dialog.includes('À ajouter · 1') && A.dialog.includes('À modifier · 1'), A.dialog.slice(0,1600));
    assert(A.dialog.includes('Seulement dans la radio · 1'));const beforePreview=writeCount();
    cancelSheet();assert.equal(writeCount(),beforePreview);assert.equal(snapshot(sim.chans),changed);
    openBackup(id);await restoreBackup(id,false);
    assert.equal(snapshot(sim.chans),snapshot({...base,740:rename(base[2],'EN PLUS')}));
    assert.equal(snapshot(Object.fromEntries(backups()[0].ch.map(([i,s])=>[i,b64.from(s)]))),changed);
    openBackup(id);await restoreBackup(id,true);assert.equal(snapshot(sim.chans),original);

    sim.chans[740]=rename(base[2],'AJOUT');A.chans=clone(sim.chans);openBackup(id);
    const targetCount=writeCount();sim.bank=1;A.snap=decodeStatus(sim.status());A.chBank=1;
    await restoreBackup(id,true);assert.equal(writeCount(),targetCount);assert(sim.chans[740]);
    sim.bank=0;A.snap=decodeStatus(sim.status());A.chBank=0;
    openBackup(id);sim.chans[740]=rename(base[2],'CHANGEMENT');await restoreBackup(id,true);
    assert.equal(Rec.name(sim.chans[740]),'CHANGEMENT');
    A.chans=clone(sim.chans);openBackup(id);await restoreBackup(id,true);assert.equal(snapshot(sim.chans),original);

    newDraft();prepare(1,rename(base[1],'LOT NUIT'),'');prepare(740,rename(base[2],'CANAL 741'),'');prepare(2,null,'');
    const beforeLot=writeCount();reviewDraft();assert(A.dialog.includes('À supprimer · 1'));assert(A.dialog.includes('LOT NUIT'));
    cancelSheet();assert.equal(snapshot(sim.chans),original);assert.equal(writeCount(),beforeLot);
    reviewDraft();const staleConfirmation=A.then;prepare(740,rename(base[2],'AUTRE LOT'),'');await staleConfirmation();
    assert.equal(writeCount(),beforeLot);reviewDraft();const confirm=A.then;cancelSheet();await confirm();
    assert.equal(Rec.name(sim.chans[1]),'LOT NUIT');assert.equal(Rec.name(sim.chans[740]),'AUTRE LOT');
    assert.equal(sim.chans[2],undefined);openBackup(id);await restoreBackup(id,true);assert.equal(snapshot(sim.chans),original);

    go('home'); A.input='145,5';
    openChannelPicker(0);assert(channelPickerPage().head.includes('ligne A'));
    for(const word of ['Sauvegardes','Préparer un lot','Enregistrer la ligne','Modifier le canal'])
      assert(!channelPickerPage().view.includes(word),word);
    const startWrites=writeCount();ACT.back();
    assert.equal(A.page,'home');assert.equal(A.input,'145,5');assert.equal(writeCount(),startWrites);cancelSheet();
    const otherBefore=sim.at[0];openChannelPicker(1);A.pickQuery='446.01875';
    assert(channelPickerPage().view.includes('PMR 2'));assert(!channelPickerPage().view.includes('PMR 3'));
    await chooseStoredChannel(1,b64.to(base[1]));assert.equal(A.page,'home');assert.equal(sim.sel,1);
    assert.equal(sim.at[1],1);assert.equal(sim.at[0],otherBefore);assert.equal(snapshot(sim.chans),original);
    openChannelPicker(0);let n=writeCount();sim.bank=1;
    await chooseStoredChannel(1,b64.to(base[1]));assert.equal(n,writeCount());assert.equal(A.page,'channelpick');
    ACT.back();cancelSheet();sim.bank=0;A.snap=decodeStatus(sim.status());openChannelPicker(0);sim.chans[1]=rename(base[1],'ACTUALISE');
    await chooseStoredChannel(1,b64.to(base[1]));assert.equal(n,writeCount());assert.equal(Rec.name(A.chans[1]),'ACTUALISE');
    assert.equal(sim.sel,1);go('home');sim.chans[1]=base[1];A.chans=clone(base);
    assert.equal(snapshot(sim.chans),original);
    A.page='team';const beforeTeams=writeCount();
    ACT.crewnew();assert.equal(crews().length,0);ACT.back();assert.equal(crews().length,0);
    const link='k1remote://equipe?n=TEMOIN&f=446.05625&t=c7&x=d10&p=2&w=n&s=4&c=12&b=0&m=c&st=9';
    receivedCrew(link);assert.equal(crews().length,0);assert.equal(crewEditor.value.tx,60);
    crewEditor.pin=true;saveCrewForm();let profile=crews()[0];
    assert.equal(crews().length,1);assert.equal(cutCrews(cuts()[0])[0].id,profile.id);
    assert.equal(crewLink(profile),link);receivedCrew(link);assert.equal(crews().length,1);assert(A.notice.includes('déjà'));
    openPageFromLink('crew:'+profile.id);crewForm(profile.id).value.name='ABANDON';ACT.back();
    assert.equal(crews()[0].name,'TEMOIN');
    openPageFromLink('crew:'+profile.id);crewForm(profile.id).value.name='VÉRIFIÉ';saveCrewForm();
    assert.equal(crews()[0].name,'VÉRIFIÉ');assert.equal(cutCrews(cuts()[0])[0].name,'VÉRIFIÉ');
    openPageFromLink('crew:'+profile.id);crewForm(profile.id).value.c=1.5;saveCrewForm();
    assert.equal(crews()[0].c,12);ACT.back();
    keepCrews([...crews(),{id:'essai-recuperation',name:'PROFIL PERDU',recovering:true}]);
    receivedCrew(link,'essai-recuperation');assert(crews().find(c=>c.id==='essai-recuperation').recovering);
    const recovered=link.replace('TEMOIN','PROFIL%20PERDU');
    receivedCrew(recovered,'essai-recuperation');assert(crews()[1].recovering);saveCrewForm();
    assert.equal(crews()[1].recovering,false);assert.equal(crews()[1].id,'essai-recuperation');
    go('home');mem.set('ui',1);
    const seven=Array.from({length:7},(_,i)=>({name:'R'+(i+1),t:'act',v:'ab',p:2}));
    keepCuts(seven);A.opKeys=false;assert(PAGES.home().view.includes('data-a="cutnew"'));
    ACT.cutnew();assert.equal(cuts().length,8);ACT.back();
    for(const keyboard of [true,false]){
      A.opKeys=keyboard;
      const home=PAGES.home();
      assert(!home.view.includes('data-a="cutnew"') && !home.view.includes('data-a="ui:0"'));
      assert.equal((home.view.match(/data-a="cutgo:/g)||[]).length,8);
      assert(home.view.includes('data-a="go:cuts"'));assert.equal(home.view.includes('class="pad"'),keyboard);
    }
    ACT.cutnew();assert.equal(cuts().length,8);
    assert.equal(writeCount(),beforeTeams);assert(!sent.some(p=>p[2]===6));
    A.link.cancel();console.log(MODELS[model]+' · 1 024 cases, import/export, fusion, restauration exacte, banque changée, fiche changée, lot et profils vérifiés.');
  }
  clearInterval(sim.timer);
}
vm.runInContext('('+checkChannelsAndTeams.toString()+')()',context)
  .then(()=>process.exit(0),error=>{console.error(error);process.exit(1);});
