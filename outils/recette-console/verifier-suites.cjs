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
async function checkSequences() {
  render = () => {};
  const sim = new RadioSim();
  sim.latency = 1;
  for (const model of [0,1]) {
    const run = async ({size=13, initial=1, quiet=true, stealth=false, scenario=''}) => {
      sim.factory(model); sim.settings[40]=initial; sim.stealth=stealth;
      const writes=[], keys=[], replacement=[];
      const link=new Link(sim,(dir, bytes)=>{
        if(dir!=='>') return;
        assert.notEqual(bytes[2],6,'aucune trame PTT');
        if(bytes[2]===8 && bytes[4]===1) writes.push(bytes[6]);
        if(bytes[2]===3) {
          keys.push(sim.settings[40]);
          if (keys.length===1 && scenario==='disconnect') setTimeout(()=>{
            newGen(); A.link={send:b=>replacement.push(b),request:b=>replacement.push(b)};
          },0);
        }
      });
      const request=link.request.bind(link);
      let reads=0;
      link.request=(packet,timeout)=>{
        if(packet[0]===10 && ++reads===1 && scenario==='no-read') return Promise.resolve(null);
        if(packet[0]===1 && packet[1]===40 && scenario==='refused' && packet[2]===0) {
          writes.push(0); return Promise.resolve([1,4,0]);
        }
        if(packet[0]===1 && packet[1]===40 && scenario==='restore-refused' && packet[2]===1) {
          writes.push(1); return Promise.resolve([1,4,0]);
        }
        return request(packet,timeout);
      };
      Object.assign(A,{model,real:false,gen:A.gen+1,port:sim,link,op:null,locked:null,waiting:'',ptt:null,snap:decodeStatus(sim.status()),values:{},page:'prefs'});
      mem.set('silentSequences',quiet); mem.set(lightStoreKey('bipSuite'),false);
      const seq=Array.from({length:size},()=>({k:'EXIT',l:false}));
      if(scenario==='badstep') seq[1].k='inconnue';
      await runKeys({name:'Recette',seq});
      await new Promise(resolve=>setTimeout(resolve,12));
      const muted=quiet && !stealth && size>12 && initial===1;
      const interrupted=scenario==='disconnect' || scenario==='restore-refused';
      const noKeys=scenario==='no-read' || scenario==='refused';
      assert.deepEqual(writes,!muted || scenario==='no-read'?[]:
        ['disconnect','refused'].includes(scenario)?[0]:[0,1]);
      assert.equal(keys.length,noKeys?0:['disconnect','badstep'].includes(scenario)?1:size);
      assert(keys.every(v=>v===(muted?0:initial)));
      assert.equal(sim.settings[40],interrupted?0:initial);
      assert.equal(mem.get(lightStoreKey('bipSuite'),false),interrupted);
      assert.equal(replacement.length,0);
      if(scenario==='disconnect') {
        assert(PAGES.prefs().view.includes('Vérifier le bip sur le poste concerné'));
        ACT.beepchecked();assert(!mem.get(lightStoreKey('bipSuite'),false));
      }
      link.cancel();
    };
    for(const args of [{size:12},{},{initial:0},{quiet:false},{stealth:true},{scenario:'badstep'},{scenario:'disconnect'},{scenario:'no-read'},{scenario:'refused'},{scenario:'restore-refused'}]) await run(args);
    console.log(MODELS[model]+' · dix scénarios de suites et de restitution du bip.');
  }
  clearInterval(sim.timer);
}
vm.runInContext('('+checkSequences.toString()+')()',context)
  .then(()=>process.exit(0),error=>{console.error(error);process.exit(1)});
