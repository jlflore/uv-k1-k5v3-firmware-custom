/* Recette du journal sur les deux modèles simulés. */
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
  crypto: require('node:crypto').webcrypto, setTimeout: (f,ms,...a)=>setTimeout(f, [280,900,1200].includes(ms)?3:ms,...a), clearTimeout, setInterval, clearInterval,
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
async function checkJournal() {
  render = () => {};
  const sim = new RadioSim(); sim.latency=1;
  for (const model of [0,1]) {
    sim.factory(model); sim.plug(true);
    let packets=[];
    function setup() { const link=new Link(sim,(d,b)=>{if(d==='>') {assert.notEqual(b[2],6,'aucune trame PTT');packets.push(b);}}); Object.assign(A,{model,real:false,gen:A.gen+1,port:sim,link,op:null,locked:null,waiting:'',ptt:null,snap:decodeStatus(sim.status()),values:{},page:'log',rlog:null,call:null,calls:[]});return link; }
    let link=setup();
    sim.log = []; sim.settings[79]=0; await readLog(); assert.equal(A.rlog.enabled,false); assert(PAGES.log().view.includes('Mettre le journal en marche'));
    await enableRadioLog(); assert.equal(sim.settings[79],1); assert.equal(A.rlog.enabled,true); assert.equal(A.rlog.length,0);
    sim.log = Array.from({length:34},(_,i)=>({flags:i===0?8:i===1?4:i===2?1:0,hz:446006250,ch:0,name:'Témoin',s:i,m:i===3?19:6}));
    await readLog(); assert.equal(A.rlog.length,30); assert.equal(A.rlog.end,undefined); await readLog(true); assert.equal(A.rlog.length,34); assert.equal(A.rlog.end,true); assert.equal(A.rlog.at(-1).at,0); assert(PAGES.log().view.includes('Écoute forcée')); assert(PAGES.log().view.includes('S9 + 10 dB')); assert(PAGES.log().view.includes('batterie 7,9 V'));
    // Le journal tournant peut repartir après l’index physique zéro, puis boucler.
    const mk=(slot)=>{const a=new Uint8Array(33);a.set([17,0,1,slot&255,slot>>8]);return a;};
    let seq=[mk(0),mk(1023),mk(1022),mk(0)]; link.request=(d)=>Promise.resolve(seq.shift()); await readLog(); assert.equal(A.rlog.length,3); assert.equal(A.rlog.end,true);
    link.request=()=>Promise.resolve([17,0,1,0,0]); await readLog(); assert(A.rlog.error); assert(!A.rlog.end);
    let give; link.request=()=>new Promise(r=>give=r); const pending=readLog(); ACT.logtab('0'); give(mk(3)); await pending; assert.equal(A.rlog,null); assert.equal(A.logBusy,false);
    link.request=()=>new Promise(r=>give=r); const old=readLog(); cancelLogRead(true); newGen(); link=setup(); give(mk(2)); await old; assert.equal(A.rlog,null); assert(!A.logBusy);
    // L’identité tardive écrit bien la fiche persistante. Effacer n’affecte que le journal courant.
    A.calls=[]; for(const key of Object.keys(localStorage)) localStorage.removeItem(key);
    localStorage.setItem('uvkx.call.real.temoin',JSON.stringify({at:1,end:3}));
    A.call={id:'a',at:Date.now()-4000,lastAt:Date.now()-500,tx:false,hz:446006250,where:'Canal témoin',dbm:-96}; finishCall();
    mem.set('callers','A2 = Alice'); A.heard=null; onCaller('A2'); assert.equal(recentCalls()[0].who,'Alice');
    assert(PAGES.log().view.includes('Alice')); assert(logText(true).includes('Alice')); assert(!logText(true).includes('DERNIÈRES TRAMES'));
    clearCallLog(); ACT.no(); assert.equal(recentCalls().length,1); clearCallLog(); ACT.yes(); assert.equal(recentCalls().length,0); assert(localStorage.getItem('uvkx.call.real.temoin'));
    assert.equal(sim.tx,false); assert.equal(packets.filter(x=>x[2]===6).length,0);
    console.log(MODELS[model]+' · journal vide/actif, 34 entrées paginées, boucle, réponse invalide, annulation, changement de poste, nom persistant, export, effacement isolé.');
    cancelLogRead(true); newGen();
  }
}
vm.runInContext('('+checkJournal.toString()+')()',context).then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
