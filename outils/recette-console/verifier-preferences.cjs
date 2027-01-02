/* Recette des préférences sur les deux modèles simulés. */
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
  assert, handlers, APK: false, console, Blob, TextDecoder, TextEncoder, Response, DecompressionStream,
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
function checkPreferences() {
  render = () => {};
  const sim = new RadioSim();
  for (const model of [0, 1]) {
    sim.factory(model);
    Object.assign(A, {model, real:false, snap:decodeStatus(sim.status()), page:'prefs'});
    mem.set('map',null);
    const page = () => PAGES.prefs().view;
    for (const position of [39, 36, 38, 40, 60]) {
      const field = byPos(position);
      assert(page().includes('data-a="go:sec:'+field.sec+':'+position+'"'));
      assert(page().includes(field.radio+' · Menu '+numOf(field)));
    }
    assert.equal(page().includes('data-a="go:rgb"'), model === 0);
    const previousTheme='otan';
    ACT.theme(previousTheme);
    mem.set('night',{on:false,from:'20:00',to:'07:00',day:'clair',night:'nuit',last:null});
    ACT.nightnow(); assert.equal(A.theme,'nuit'); assert(nightActive(night0()));
    ACT.nightnow(); assert.equal(A.theme,previousTheme); assert(!nightActive(night0()));
    const changeNight=(key,value)=>{
      const event={target:{dataset:{night:key},value,blur(){}}};
      for(const listener of handlers.doc.change) listener(event);
    };
    const hourly={...night0(),from:'00:00',to:'23:59'};
    if(!isNight(hourly)){hourly.from='23:59';hourly.to='00:00';}
    mem.set('night',hourly);
    changeNight('on','true'); assert.equal(A.theme,'nuit');
    changeNight('on','false'); assert.equal(A.theme,'clair');
    changeNight('on','true'); ACT.nightnow(); autoNight();
    assert.equal(A.theme,'clair'); changeNight('on','false'); assert.equal(A.theme,'clair');
    const before=night0();
    assert(isNight({...before,from:'20:00',to:'07:00'},new Date(2026,1,1,20,0)));
    assert(!isNight({...before,from:'20:00',to:'07:00'},new Date(2026,1,2,7,0)));
    assert(page().includes('CRÉDITS'));
    for (const [action, initial] of [['mapname','Équipe & Cie'],['mycode','B4']]) {
      mem.set(action,initial); ACT[action]();
      assert.equal(A.input, initial);
      assert(A.dialog.includes('value="'+esc(initial)+'"'));
      ACT.yes(); assert.equal(mem.get(action),initial);
      ACT[action](); A.input=''; ACT.no(); assert.equal(mem.get(action),initial);
      ACT[action](); A.input=''; ACT.yes(); assert.equal(mem.get(action),'');
    }
    assert(page().includes('data-a="mapjoin"'));
    ACT.mapjoin(); A.input='invalide'; ACT.yes(); assert.equal(mapTeam(),null);
    ACT.mapnew(); A.input='Essai'; ACT.no(); assert.equal(mapTeam(),null);
    ACT.mapnew(); A.input='Essai'; ACT.yes();
    const team=mapTeam(); assert.equal(team.n,'Essai'); assert.equal(M.on,false);
    assert(page().includes('data-a="mapshare"')); assert(!page().includes('data-a="mapnew"'));
    mem.set('map',null); ACT.mapjoin(); A.input=mapLink(team); ACT.yes();
    assert.deepEqual(mapTeam(),team);
    for(const action of ['mapnew','mapjoin']) {
      mem.set('map',null); ACT[action](); A.input=action==='mapjoin'?mapLink(team):'Brouillon';
      mem.set('map',{...team,n:'Équipe déjà enregistrée'}); ACT.yes();
      assert.equal(mapTeam().n,'Équipe déjà enregistrée'); assert.equal(M.on,false);
    }
    console.log(MODELS[model]+' · accès directs, identités, annulation et concurrence équipe vérifiés.');
  }
  clearInterval(sim.timer);
}
vm.runInContext('('+checkPreferences.toString()+')()',context);
process.exit(0);
