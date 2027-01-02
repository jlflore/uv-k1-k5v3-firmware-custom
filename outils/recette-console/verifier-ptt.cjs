/* Depuis le répertoire de la console, avec Node 20 ou ultérieur :
   node verifier-ptt.cjs .
   Utilise uniquement RadioSim et les gestionnaires de la console. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(process.argv[2] || '.');
const sources = [
  'catalogue', 'ajouts', 'camouflages', 'bibliotheque', 'icones', 'aidemenus',
  'protocole', 'radio', 'liaisons', 'appli', 'plus', 'carte'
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
async function checkPtt() {
  render = () => {};
  const sim = new RadioSim();
  sim.latency = 2;
  const packets = [];
  window.trace = (direction, bytes) => { if (direction === '>') packets.push([...bytes]); };
  const holdCount = () => packets.filter(frame => frame[2] === 6 && frame[3] === 1).length;
  function fire(scope, name) {
    for (const listener of handlers[scope][name] || []) {
      listener({target: {closest: () => null}, preventDefault() {}});
    }
  }
  async function until(predicate, message) {
    for (let i = 0; i < 80 && !predicate(); i++) await new Promise(done => setTimeout(done, 15));
    assert(predicate(), message);
  }
  async function press() {
    if (A.page !== 'home') go('home');
    await pttStart();
    await until(() => sim.tx, 'La radio simulée doit émettre avant la contre-épreuve');
    assert(A.ptt);
  }
  async function stopped(reason) {
    assert.equal(A.ptt, null, reason);
    await until(() => !sim.tx, reason);
  }
  for (const model of [0, 1]) {
    sim.onRadio = null;
    sim.factory(model);
    sim.plug(true);
    mem.set('ui', 0);
    void connect(sim, false);
    await until(() => A.snap && !A.waiting && A.model === model, 'Connexion au simulateur');
    for (const event of ['pointerup', 'pointercancel', 'blur', 'pagehide', 'visibilitychange']) {
      await press();
      if (event === 'visibilitychange') {
        document.hidden = true;
        fire('doc', event);
        document.hidden = false;
      } else fire('win', event);
      await stopped(event);
    }
    const before = holdCount();
    const pending = pttStart();
    fire('win', 'pointerup');
    await pending;
    await stopped('Relâchement avant la réponse du poste');
    assert.equal(holdCount(), before);
    await press();
    ACT.prefs();
    assert.equal(A.page, 'prefs');
    await stopped('Ouverture des paramètres pendant le maintien du PTT');
    await press();
    sim.plug(false);
    await until(() => !A.link, 'Déconnexion');
    await stopped('Déconnexion pendant le maintien du PTT');
    console.log(MODELS[model], '· huit scénarios PTT réussis en simulation');
  }
  clearInterval(sim.timer);
}
vm.runInContext('(' + checkPtt.toString() + ')()', context)
  .then(() => process.exit(0), error => { console.error(error); process.exit(1); });
