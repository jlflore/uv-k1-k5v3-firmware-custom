// L'appli : mêmes écrans que sur Android. Elle ne parle qu'à la liaison (protocole.js) et ne sait pas si la radio est simulée.
const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = (n, c = '') => `<svg class="i ${n === 'gear' ? 'gear' : ''} ${c}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
const wait = ms => new Promise(ok => setTimeout(ok, ms)), LAB = ['A', 'B'];
const mem = { get(k, d) { try { const v = localStorage.getItem('uvkx.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('uvkx.' + k, JSON.stringify(v)); } catch (e) {} } };
const A = { link: null, port: null, real: false, gen: 0, model: 0, modelName: MODELS[0], rev: 0, fw: '', snap: null, seen: 0, names: {}, values: {}, loading: false, problem: null, page: 'home', open: 0, query: '',
  notice: null, undo: null, chans: null, read: 0, filter: 'all', cq: '', pending: false, pickLine: null, ptt: null, frame: null, frameAt: 0, chosen: null, calls: [], rlog: null, txOk: false, dialog: null, waiting: '', theme: mem.get('theme', 'ciel'), tiles: mem.get('tiles', false), byNum: mem.get('byNum', false) };
const painted = {}; let held = false;
function paint(id, html) { if (painted[id] === html || (held && id !== 'foot')) return; painted[id] = html; $(id).innerHTML = html; }
const numOf = s => s.num[A.model], title = s => numOf(s) + ' · ' + s.name;
const ask = (d, t) => A.link ? A.link.request(d, t) : Promise.resolve(null);
const bank = () => A.snap ? A.snap.bank : 0;

// ------------------------------------------------------------------ liaison
async function connect(port, real) {
  const gen = ++A.gen; if (A.port && A.port !== port) { if (A.real) A.port.close(); else A.port.onData = null; }
  Object.assign(A, { port, real, link: new Link(port, (d, b) => window.trace && trace(d, b)), snap: null, seen: 0, names: {}, values: {}, chans: null, read: 0, frame: null, problem: null, rev: 0, txOk: !real, rlog: null, waiting: 'Recherche de la radio…' });
  if (!['home', 'menu'].includes(A.page)) go('home');
  port.onLost = why => { if (gen === A.gen) { A.link = null; A.snap = null; A.waiting = why; say(why); render(); } };
  A.link.onPush = onSpectrum; render(); if (window.bench) bench();
  while (gen === A.gen && A.link) {
    const r = await ask([4], 800);
    if (gen !== A.gen) return;
    if (r && r[1] === 0 && r[2] === 75) {
      const id = r[6]; A.model = id === 2 ? 0 : 1; A.modelName = ['UV-K1', 'UV-K5 V3', 'UV-K10 Pro'][id] || 'Modèle inconnu'; A.fw = String.fromCharCode(...r.slice(7)); A.rev = +(A.fw.match(/r(\d+)/) || [0, 0])[1]; A.waiting = '';
      if (id > 2) A.problem = 'Cette page ne connaît pas ce modèle : rien ne sera écrit.'; else if (A.rev < 41) A.problem = 'Il faut le firmware 0.95.043 ou plus dans la radio (trouvé : ' + (A.fw || 'ancien') + ').';
      break;
    }
    A.waiting = r && r[1] === 4 ? 'Une appli est ouverte sur la radio' : real && port.radio === false ? 'Boîtier connecté, pas de radio branchée' : 'La radio ne répond pas'; render(); await wait(700);
  }
  if (window.bench) bench();
  let misses = 0;
  while (gen === A.gen && A.link) {
    if (!(A.page === 'spectrum' && A.frame && performance.now() - A.frameAt < 1500)) {
      const s = decodeStatus(await ask(Proto.STATUS, 900)); if (gen !== A.gen) return;
      if (s) { misses = 0; onStatus(s); } else if (++misses === 3) { A.snap = null; A.waiting = 'La radio ne répond plus'; render(); }
    }
    await wait(A.ptt ? 300 : 350);
  }
}
function onStatus(s) {
  const old = A.snap; A.snap = s; A.seen = performance.now(); A.waiting = ''; noteCall(s);
  const key = x => x && JSON.stringify(targetOf(x));
  if (key(s) !== key(old)) { A.values = Object.fromEntries(Object.entries(A.values).filter(([p]) => !byPos(+p).line)); if (A.page.startsWith('sec:') || A.page === 'menu') load(); }
  if (A.ptt && s.fn === 1 && !A.ptt.air) { A.ptt.air = true; }
  if (A.ptt && A.ptt.air && s.fn !== 1) { pttCut('La radio a arrêté l’émission'); }
  s.lines.forEach(l => { if (l && l.kind === 0 && A.names[l.number] === undefined) { A.names[l.number] = ''; ask(Proto.readChannel(l.number - 1, s.bank)).then(r => { const f = Rec.parse(r, l.number - 1); if (f) { A.names[l.number] = Rec.name(f); render(); } else delete A.names[l.number]; }); } });
  render();
}
function noteCall(s) {
  const now = s.fn === 1 ? 'tx' + s.sel : s.fn === 2 && s.src < 2 ? 'rx' + s.src : null, c = A.call;
  if (c && c.id !== now) { c.end = Date.now(); A.calls.unshift(c); A.calls.length = Math.min(A.calls.length, 100); A.call = null; }
  if (now && !A.call) { const i = +now[2], l = s.lines[i]; if (l) A.call = { id: now, at: Date.now(), tx: now[0] === 't', hz: l.hz, where: lineText(i).title, dbm: null }; }
  if (A.call && s.dbm !== null && !A.call.tx) A.call.dbm = Math.max(A.call.dbm ?? -999, s.dbm);
}
function say(text, undo) { A.notice = text; A.undo = undo || null; clearTimeout(A.nt); if (text) A.nt = setTimeout(() => say(null), undo ? 12000 : 6000); render(); }
function go(p, open = 0) { if (A.page === 'spectrum' && p !== 'spectrum') leaveSpectrum(); A.page = p; A.open = open; A.query = ''; held = false; for (const k in painted) delete painted[k]; render(); $('view').scrollTop = 0;
  if (p.startsWith('sec:') || p === 'menu' || p === 'configs') load(); if (p === 'channels') readChannels(); if (open) { const e = document.querySelector(`[data-pos="${open}"]`); if (e) e.scrollIntoView({ block: 'start' }); } }

// ------------------------------------------------------------------ réglages
let loadGen = 0;
async function load() {
  const g = ++loadGen, gen = A.gen; if (!A.link || !A.rev) return;
  const all = settingsOf(A.model).filter(s => !isAction(s) && A.values[s.p] === undefined).map(s => s.p); if (!all.length) return;
  A.loading = true; render();
  for (let i = 0; i < all.length; i += 7) { const part = all.slice(i, i + 7), v = decodeSettings(await ask([0x0A, part.length, ...part]), part); if (g !== loadGen || gen !== A.gen) return; if (v) Object.assign(A.values, v); else { A.problem = 'Lecture des réglages incomplète.'; break; } }
  A.loading = false; render();
}
/** Écrit un réglage, puis le relit : il n'est annoncé enregistré que si la radio l'a vraiment. */
async function write(s, v, t) {
  const why = refusal(await ask(Proto.set(s.p, v, s.line ? t : null))); if (why) return why;
  const r = decodeSettings(await ask([0x0A, 1, s.p]), [s.p]); if (!r) return 'pas relu dans la radio';
  A.values[s.p] = r[s.p]; return r[s.p] === v ? null : 'la radio a gardé ' + labelOf(s, r[s.p], A.model);
}
async function choose(s, v) {
  const old = A.values[s.p], t = targetOf(A.snap); A.open = 0;
  if (v === old && !isAction(s)) return render();
  if (A.pending) return say('Un envoi est déjà en cours'); if (!t) return say('Ligne active inconnue, réessayez');
  if (s.warn) return guard(s, v, t);
  A.pending = true; render(); const why = await write(s, v, t); A.pending = false;
  say(why ? `${title(s)} : non enregistré, ${why}` : `${title(s)} : ${labelOf(s, v, A.model)}, enregistré`, why || old == null ? null : async () => { const w = await write(s, old, t); say(w ? 'Non annulé : ' + w : `${title(s)} : ${labelOf(s, old, A.model)}, remis`); });
}
function guard(s, v, t, after) {
  const where = s.line ? `\n\nLigne ${LAB[t.line]}${t.channel < 1024 ? ', canal ' + (t.channel + 1) : ''}.` : '';
  dialog(title(s) + ' : ' + labelOf(s, v, A.model), s.warn + where, s.p === 85 ? 'Effacer' : 'Confirmer', async () => {
    const why = await protectedWrite(s.p, v, t);
    if (why) return say(`${title(s)} : ${why}`);
    if (isAction(s)) { A.names = {}; A.values = {}; A.chans = null; return say('Remise à zéro faite, la radio redémarre'); }
    delete A.values[s.p]; await load(); say(`${title(s)} : ${labelOf(s, v, A.model)}, enregistré`);
  }, s.p === 85);
}
async function protectedWrite(p, v, t) {
  const r = await ask(Proto.askProtected(p, v, t)); const no = refusal(r); if (no) return no;
  if (r.length !== 9 || [...r.slice(2, 8)].join() !== Proto.askProtected(p, v, t).slice(1).join()) return 'réponse inattendue';
  return refusal(await ask(Proto.confirm(p, v, t, r[8])));
}
async function pick(i) {
  if (A.ptt || !A.snap || A.snap.sel === i || A.pickLine !== null) return; A.pickLine = i; render();
  const why = refusal(await ask(Proto.select(i))); const s = decodeStatus(await ask(Proto.STATUS)); A.pickLine = null; if (s) onStatus(s);
  if (why || !s || s.sel !== i) say('Ligne non changée : ' + (why || 'la radio ne l’a pas confirmée'));
}

// ------------------------------------------------------------------ configurations
const configs = () => mem.get('configs', []), storable = () => settingsOf(A.model).filter(s => !s.line && !s.warn && A.values[s.p] !== undefined);
function saveConfig() {
  if (A.loading || !storable().length) return say('Réglages pas encore lus dans la radio');
  dialog('Enregistrer les réglages', 'Sous quel nom ?', 'Enregistrer', () => { const name = (A.input || '').trim() || 'Configuration ' + (configs().length + 1);
    mem.set('configs', [...configs().filter(c => c.name !== name), { name, model: A.model, date: Date.now(), values: Object.fromEntries(storable().map(s => [s.p, A.values[s.p]])) }]); say(`« ${name} » enregistrée dans ce navigateur`); }, false, 'Montagne, Partie de nuit…');
}
async function recall(c) {
  if (c.model !== A.model) return say(`« ${c.name} » vient d’un autre modèle de radio : non appliquée`);
  const todo = storable().filter(s => c.values[s.p] !== undefined && c.values[s.p] !== A.values[s.p] && accepts(s, c.values[s.p], A.model)).map(s => [s, c.values[s.p]]);
  if (!todo.length) return say('La radio a déjà ces réglages');
  const run = async list => { const back = []; for (const [s, v] of list) { A.notice = `Envoi à la radio, encore ${list.length - back.length}…`; render(); const old = A.values[s.p], why = await write(s, v, null); if (why) return [back, title(s) + ', ' + why]; back.push([s, old]); } return [back, null]; };
  A.pending = true; const [back, why] = await run(todo); A.pending = false;
  say(why ? `Interrompue après ${back.length} réglage(s) : ${why}` : `« ${c.name} » : ${back.length} réglage(s) enregistré(s) dans la radio`, back.length ? async () => { const [, w] = await run(back); say(w ? 'Retour interrompu : ' + w : 'Réglages d’avant remis'); } : null);
}

// ------------------------------------------------------------------ canaux
async function readChannels(again) {
  if (!A.link || !A.snap) return setTimeout(() => A.page === 'channels' && readChannels(again), 400);
  if (A.chans && !again) return; const gen = A.gen, b = bank(); A.chans = {}; A.read = 0; A.chBank = b; const job = A.job = {};
  for (let i = 0; i < 1024; i++) {
    let f = null; for (let k = 0; k < 4 && !f; k++) { f = Rec.parse(await ask(Proto.readChannel(i, b), 1200), i); if (gen !== A.gen || job !== A.job) return; if (!f) await wait(300); }
    if (!f) { A.problem = null; say(`Lecture arrêtée au canal ${i + 1}`); A.chans = A.chans || {}; A.read = -1; return render(); }
    if (!Rec.empty(f)) { A.chans[i] = f; A.names[i + 1] = Rec.name(f); } A.read = i + 1; if (i % 32 === 31) render();
  }
  render();
}
/** Écrit une fiche, la relit et la compare ; rend la raison d'un échec. */
async function putChannel(i, rec) {
  const b = A.chBank; if (b !== bank()) return 'la radio a changé de banque CFG : relisez les canaux';
  const now = Rec.parse(await ask(Proto.readChannel(i, b)), i), had = A.chans[i] || Rec.blank(); if (!now) return 'canal non relu';
  if (!Rec.same(had, now)) { if (Rec.empty(now)) delete A.chans[i]; else A.chans[i] = now; return 'il a changé dans la radio depuis la lecture ; le voici à jour'; }
  for (const d of Rec.deposits(rec)) { const why = refusal(await ask(d)); if (why) return why; }
  const why = refusal(await ask(Rec.commit(i, rec, b))); if (why) return why;
  const got = Rec.parse(await ask(Proto.readChannel(i, b)), i); if (!got || !Rec.same(rec, got)) return 'contenu relu différent';
  A.chans[i] = got; A.names[i + 1] = Rec.name(got); return null;
}
async function saveChannel(i, rec, text) {
  if (A.pending) return say('Un envoi est déjà en cours'); const old = A.chans[i]; A.pending = true; render(); const why = await putChannel(i, rec); A.pending = false;
  say(why ? `Canal ${i + 1} non enregistré : ${why}` : text || `Canal ${i + 1} enregistré`, why || !old ? null : async () => { const w = await putChannel(i, old); say(w ? 'Non annulé : ' + w : `Canal ${i + 1} remis`); });
}
function eraseChannel(i) {
  const name = Rec.name(A.chans[i]) || 'sans nom';
  if (A.snap && A.snap.lines.some(l => l && l.kind === 0 && l.number === i + 1)) return say('Ce canal est affiché sur une ligne : mettez-y d’abord un autre canal');
  dialog(`Effacer le canal ${i + 1} ?`, `« ${name} » sera effacé de la radio.`, 'Effacer', async () => { const old = A.chans[i], why = await protectedWrite(16, i, targetOf(A.snap)); if (!why) { delete A.chans[i]; delete A.names[i + 1]; go('channels'); } say(why ? 'Non effacé : ' + why : `Canal ${i + 1} effacé`, why ? null : async () => { const w = await putChannel(i, old); say(w ? 'Non remis : ' + w : `Canal ${i + 1} remis`); }); }, true);
}
async function place(i, line) { const why = refusal(await ask(Proto.select(line, i))), s = decodeStatus(await ask(Proto.STATUS)); if (s) onStatus(s); say(why ? 'Non changé : ' + why : `Ligne ${LAB[line]} : canal ${i + 1}${A.names[i + 1] ? ', ' + A.names[i + 1] : ''}`); }
/** « 446.00625 », « 446,00625 » ou « 446 006 25 » -> Hz, ou null hors de 18 à 1 300 MHz. Sans virgule, les trois premiers chiffres sont les MHz, comme au clavier du poste. */
function parseMhz(t) { let s = String(t).replace(/[\s\u202f]|mhz/gi, '').replace(',', '.'); if (!/^\d+(\.\d+)?$/.test(s)) return null; if (!s.includes('.') && s.length > 4) s = s.slice(0, 3) + '.' + s.slice(3); const x = Math.round(parseFloat(s) * 1e5) * 10; return x >= 18e6 && x <= 1.3e9 ? x : null; }
function askFreq(line, err) {
  const l = A.snap && A.snap.lines[line]; if (!l) return say('Radio non connectée'); const cur = mhz(l.hz), typed = err ? A.input : '';
  dialog(`Fréquence de la ligne ${LAB[line]}`, err || (l.kind === 0 ? `La ligne quitte le ${lineText(line).where.toLowerCase()} et passe en fréquence libre. Le canal enregistré n’est pas modifié.` : 'En MHz, de 18 à 1 300.'), 'Régler', () => { const hz = parseMhz(A.input); hz ? setFreq(line, hz) : askFreq(line, 'Fréquence illisible ou hors limites. Exemple : 446,00625'); }, false, cur, `<button class="btn" data-a="go:channels">Choisir un canal enregistré</button>`);
  const e = $('ask'); if (e) { e.inputMode = 'decimal'; e.value = typed; A.input = typed; }
}
function editField(i, f, v) {
  const e = Rec.edit(A.chans[i]);
  if (f === 'name') e.name = v; else if (f === 'hz' || f === 'shift') { const x = Math.round(parseFloat(String(v).replace(/\s/g, '').replace(',', '.')) * 1e5) * 10; if (f === 'hz' ? !(x >= 18e6 && x <= 1.3e9) : !(x > 0 && x < 1e9)) { painted.view = null; return say(f === 'hz' ? 'Fréquence de 18 à 1 300 MHz, pas enregistrée' : 'Décalage illisible, pas enregistré'); } e[f] = x; }
  else if (f === 'rxOnly') e.rxOnly = !e.rxOnly; else if (f === 'narrow') e.narrow = v === '1'; else { e[f] = +v; if (f === 'dir' && e.dir && !e.shift) e.shift = e.hz < 3e8 ? 600000 : 7600000; }
  saveChannel(i, Rec.apply(A.chans[i], e));
}
function newChannel() { let i = 0; while (A.chans[i]) i++; if (i > 1023) return say('Mémoire pleine'); saveChannel(i, Rec.apply(null, { name: 'CANAL ' + (i + 1), hz: 446006250, power: 1, narrow: true, mode: 0, rx: 0, tx: 0, list: 0, rxOnly: false, dir: 0, shift: 0 }), `Canal ${i + 1} créé, à compléter`).then(() => A.chans[i] && go('chan:' + i)); }

// ------------------------------------------------------------------ PTT
function pttStart() {
  if (A.ptt || !A.link) return; if (!A.snap || A.pickLine !== null || performance.now() - A.seen > 2500) return say('État de la radio en cours de vérification, réessayez');
  if (A.real && !A.txOk) return dialog('Émettre avec la vraie radio ?', `La radio émettra sur ${mhz(A.snap.lines[A.snap.sel].hz)} MHz tant que vous tenez le bouton. Antenne ou charge fictive branchée, sur une fréquence où vous y êtes autorisé.\n\nValable jusqu’à la fin de cette connexion.`, 'Autoriser', () => { A.txOk = true; say('Émission permise : tenez le bouton PTT'); });
  const s = A.ptt = { since: performance.now(), air: false }; A.link.send(Proto.ptt(false)); A.link.send(Proto.ptt(true));
  s.timer = setInterval(() => { const t = performance.now() - s.since; if (!A.link) return pttStop(); if (t > 29500) return pttCut('Émission coupée après 30 s'); if (!s.air && t > 2500) return pttCut('La radio n’émet pas : ' + whyNoTx()); if (s.air && performance.now() - A.seen > 4000) return pttCut('Plus de nouvelles de la radio'); A.link.send(Proto.ptt(true)); }, 200); render();
}
const whyNoTx = () => { const l = A.snap && A.snap.lines[A.snap.sel]; return l && l.rxOnly ? 'ce canal est en écoute seule' : l && l.mode ? 'pas d’émission en ' + ['FM', 'AM', 'USB'][l.mode] : 'émission refusée sur cette fréquence'; };
function pttStop() { const s = A.ptt; if (!s) return; clearInterval(s.timer); A.ptt = null; if (A.link) { A.link.send(Proto.ptt(false)); A.link.send(Proto.ptt(false)); } render(); }
function pttCut(why) { pttStop(); say(why); }

// ------------------------------------------------------------------ spectre
async function openSpectrum() {
  go('spectrum'); A.frame = null; A.chosen = null; A.fall = []; const gen = A.gen, me = A.spec = {};
  A.link.send(Proto.key(Proto.KEYS.F)); await wait(350); A.link.send(Proto.key(5)); const from = performance.now();
  while (me === A.spec && gen === A.gen && A.link) { const r = await ask([0x0B, 1], 800); if (me !== A.spec) return; A.specWhy = A.frame || performance.now() - from < 4000 ? '' : r ? 'Le spectre ne s’est pas ouvert : l’appli Spectrum est-elle installée dans la radio ?' : 'La radio ne répond pas.'; render(); await wait(A.frame ? 2000 : 500); }
}
async function leaveSpectrum() { A.spec = null; A.frame = null; await ask([0x0B, 0]); await ask([0x0B, 2, Proto.KEYS.EXIT]); }
const specLive = () => A.frame && performance.now() - A.frameAt < 1500;
function specKey(k) { if (specLive()) ask([0x0B, 2, k]); }
function onSpectrum(r) { const f = decodeSpectrum(r); if (!f || A.page !== 'spectrum') return; const p = A.frame; if (!p || p.start !== f.start || p.step !== f.step) { A.fall = []; A.hold = []; A.chosen = null; }
  A.frame = f; A.frameAt = performance.now(); A.hold = f.levels.map((d, i) => Math.max((A.hold[i] ?? -200) - .25, d ?? -200)); if (p && !f.listening && Math.sign(f.pos - p.pos) !== A.dir) { A.dir = Math.sign(f.pos - p.pos); A.fall.unshift(f.levels); A.fall.length = Math.min(A.fall.length, 60); } render(); drawSpectrum(); }
const specIndex = f => { const i = A.chosen !== null ? f.index(A.chosen) : null; return i !== null ? i : f.levels.reduce((b, d, i) => d !== null && (f.levels[b] === null || d > f.levels[b]) ? i : b, 0); };
function drawSpectrum() {
  const c = $('spec'), f = A.frame; if (!c || !f) return; const d = devicePixelRatio || 1, W = c.width = c.clientWidth * d, H = c.height = c.clientHeight * d, g = c.getContext('2d'), st = getComputedStyle($('app')), col = v => st.getPropertyValue(v).trim(), h = H * .62, x = W / f.n;
  const sorted = f.levels.filter(v => v !== null).sort((a, b) => a - b), lo = sorted[sorted.length >> 2] - 6, hi = Math.max(sorted.at(-1) + 6, lo + 30), y = v => h - Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * (h - 6 * d), wave = col('--wave');
  f.levels.forEach((v, i) => { if (v === null) return; g.fillStyle = v >= f.threshold ? `rgb(${wave})` : col('--mu'); g.fillRect(i * x, y(v), x - Math.min(d, x * .2), h - y(v)); g.fillStyle = col('--tx'); g.fillRect(i * x, y(A.hold[i]) - d, x, d); });
  g.strokeStyle = '#C47A12'; g.lineWidth = 1.5 * d; g.setLineDash([6 * d, 5 * d]); g.beginPath(); g.moveTo(0, y(f.threshold)); g.lineTo(W, y(f.threshold)); g.stroke(); g.setLineDash([]);
  if (!f.listening) { g.fillStyle = '#C47A12'; g.fillRect(f.pos * x, h, x + d, 3 * d); }
  const t = h + 6 * d, row = (H - t) / 60; A.fall.forEach((l, r) => l.forEach((v, i) => { const a = v === null ? 0 : Math.max(0, Math.min(1, (v - lo) / (hi - lo))); if (a > .25) { g.fillStyle = `rgba(${wave},${a})`; g.fillRect(i * x, t + r * row, x + .5, row + .5); } }));
  const i = specIndex(f); g.strokeStyle = col('--tx'); g.lineWidth = 2 * d; g.beginPath(); g.moveTo((i + .5) * x, 0); g.lineTo((i + .5) * x, H); g.stroke();
}
async function tune(line) {
  const f = A.frame; if (!specLive()) return; return setFreq(line, Math.round(f.hz(specIndex(f)) / 10) * 10);
}
/** Met une fréquence libre sur une ligne : ferme l'appli de la radio au besoin, choisit la ligne, écrit, relit. */
async function setFreq(line, hz) {
  if (A.ptt || !A.link || A.pickLine !== null) return say('Impossible pendant une émission ou un changement de ligne'); A.pickLine = line; go('home'); let why = 'le spectre ne se ferme pas sur la radio', s;
  for (let i = 0; i < 8; i++) { s = decodeStatus(await ask(Proto.STATUS)); if (s && !s.spectrum) { why = null; break; } await ask([0x0B, 2, Proto.KEYS.EXIT]); await wait(400); }
  if (!why) why = refusal(await ask(Proto.select(line, 0xFFFE))); if (!why) why = refusal(await ask(Proto.freq(hz, line)));
  let tx = hz; if (!why) { s = decodeStatus(await ask(Proto.STATUS)); const l = s && s.lines[line], d = await ask([5]); tx = d ? u32(d, 10) * 10 : 0; if (!l || s.sel !== line || l.kind !== 1 || l.hz !== hz || !tx) why = 'la radio n’affiche pas la fréquence demandée'; }
  A.pickLine = null; if (s) onStatus(s); say(why ? 'Fréquence non réglée : ' + why : `Ligne ${LAB[line]} : ${mhz(hz)} MHz${tx !== hz ? '. Attention, émission sur ' + mhz(tx) + ' MHz' : ''}`);
}

// ------------------------------------------------------------------ journal
async function readLog() { A.rlog = []; render(); let from = 0xFFFF; for (let i = 0; i < 30; i++) { const r = await ask([0x11, from & 255, from >> 8]); if (!r || r[1]) { say('Journal non lu : ' + refusal(r)); break; } if (r.length < 33) break; from = u16(r, 3); const ch = u16(r, 11), tx = r[13] & 1; A.rlog.push({ on: !!(r[13] & 8), tx, hz: u32(r, 5) * 10, s: u16(r, 9), where: String.fromCharCode(...r.slice(19, 29)).replace(/\0.*$/s, '') || (ch < 1024 ? 'Canal ' + (ch + 1) : 'Fréquence libre'), m: r[14] }); } if (!A.rlog.length) A.rlog = null; render(); }

// ------------------------------------------------------------------ écrans
function lineText(i) {
  const l = A.snap && A.snap.lines[i]; if (!l) return { freq: '—', title: A.waiting || 'Ligne inconnue', where: '', power: '—', cells: ['—', '—', '—', '—', '—', '—'] };
  const m = l.kind === 0, pw = l.rxOnly ? 'Écoute seule' : powerLabel(l.power, A.model);
  return { freq: mhz(l.hz), title: m ? A.names[l.number] || 'Canal ' + l.number : l.kind === 2 ? 'Météo' : 'Fréquence libre', where: m ? 'Canal ' + l.number : 'Hors canal', power: pw, rx: l.rx.type, tx: l.tx.type,
    cells: [pw, toneText(l.rx), toneText(l.tx), ['Large', 'Étroite', 'Étroite +'][l.width] || '—', ['FM', 'AM', 'USB'][l.mode] || '—', l.list === 0 ? 'Aucune' : l.list === 25 ? 'Toutes' : 'Liste ' + l.list] };
}
function activity(i) { const s = A.snap; if (!s) return ['', 0]; const lv = s.sigLine === i && s.dbm !== null ? Math.max(0, Math.min(9, Math.trunc((s.dbm + 93) / 6) + 9)) : 0;
  return s.fn === 1 && s.sel === i ? ['ÉMISSION', 0] : s.fn === 2 && s.src === i ? ['Reçoit · S' + lv, lv] : s.fn === 5 ? [s.spectrum ? 'Spectre' : s.sel === i ? 'Balayage' : 'Silence', 0] : ['Silence', 0]; }
const sel = i => (A.pickLine !== null ? A.pickLine : A.snap && A.snap.sel) === i;
const strip = () => `<div class="strip">${[0, 1].map(i => { const t = lineText(i); return `<button data-a="pick:${i}" class="${sel(i) ? 'on' : ''}" aria-pressed="${sel(i)}"><span class="tag">${LAB[i]}</span><span><b>${t.freq}</b><small>${esc(t.title)} · ${esc(t.power)}</small></span></button>`; }).join('')}</div>`;
const headOf = (small, big, right = '') => `<div><div class="row"><button class="rnd" data-a="back" aria-label="Revenir">${icon('back')}</button><div class="grow"><div class="s mu">${esc(small)}</div><h1 class="title">${esc(big)}</h1></div>${right}</div>${strip()}</div>`;
const info = (t, a, label) => `<div class="info"><span class="grow">${esc(t)}</span>${a ? `<button class="btn" data-a="${a}">${label}</button>` : ''}</div>`;
const item = (a, left, b, small, right) => `<button class="it" data-a="${a}">${left}<span class="grow"><strong>${esc(b)}</strong><small>${esc(small)}</small></span>${right}</button>`;
const PAGES = {
  home() {
    const on = A.snap && !A.waiting, card = i => { const t = lineText(i), [doing, lv] = activity(i), R = ['Power', t.rx >= 2 ? 'RxDCS' : 'RxCTCS', t.tx >= 2 ? 'TxDCS' : 'TxCTCS', 'W/N', 'Mode', 'ChList'], N = ['Puissance', (t.rx >= 2 ? 'DCS' : 'CTCSS') + ' reçu', (t.tx >= 2 ? 'DCS' : 'CTCSS') + ' émis', 'Bande', 'Modulation', 'Balayage'];
      return `<div class="card ${sel(i) ? 'on' : ''}"><button class="top" data-a="pick:${i}" aria-pressed="${sel(i)}"><span class="tag">${LAB[i]}</span><span>${esc(t.title)}</span><span class="s mu">${t.title === t.where ? '' : t.where}</span></button><button class="f" data-a="freq:${i}" aria-label="Changer la fréquence de la ligne ${LAB[i]}"><b>${t.freq}</b><span class="mu">MHz</span>${icon('edit')}<i>${doing}</i></button><div class="lv">${[...Array(9)].map((_, n) => `<u class="${n < lv ? 'on' : ''}"></u>`).join('')}</div><div class="cells">${R.map((r, n) => `<button data-a="cell:${i}:${r}"><small>${N[n]}</small><b>${esc(t.cells[n])}</b></button>`).join('')}</div></div>`; };
    return { head: `<div class="row"><span class="logo">UV-Kx OPS</span><button class="pill" data-a="link"><i class="dot ${on ? '' : 'off'}"></i><span>${esc(on ? A.modelName.replace('UV-', '') + (A.real ? ' · ' + A.port.label : ' simulée') : A.waiting || 'Pas de radio')}</span></button><button class="rnd" data-a="prefs" aria-label="Réglages de la page">${icon('gear')}</button></div>`,
      view: (A.problem ? info(A.problem) : '') + `<div class="cards">${card(0)}${card(1)}</div><div class="g3"><button class="btn" data-a="call">Appel</button><button class="btn ${A.snap && A.snap.fn === 5 && !A.snap.spectrum ? 'main' : ''}" data-a="scan">Scan</button><button class="btn ${A.snap && A.snap.stealth ? 'main' : ''}" data-a="stealth">Furtif</button></div>
<button class="menu" data-a="go:menu">${icon('sliders')}<span class="grow">Menu de la radio</span>${icon('next')}</button><div class="g4">${[['list', 'Canaux', 'go:channels'], ['bars', 'Spectre', 'spectrum'], ['team', 'Équipe', 'go:team'], ['radio', 'Écran radio', 'go:screen']].map(([i, n, a]) => `<button class="short" data-a="${a}">${icon(i)}${n}</button>`).join('')}</div>`,
      foot: `<div class="row"><button class="short" style="width:64px;min-height:64px" data-a="go:log">${icon('list')}Journal</button><button id="ptt" class="ptt grow ${A.ptt ? A.ptt.air ? 'air' : 'ask' : ''}">${A.ptt ? A.ptt.air ? 'ÉMISSION' : 'Demande d’émission…' : 'Maintenir pour émettre (PTT)'}</button></div>` };
  },
  menu() {
    const q = A.query.trim(), plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, ''), list = settingsOf(A.model);
    const row = (s, two) => item(`go:sec:${s.sec}:${s.p}`, `<b style="width:44px;font-size:20px">${numOf(s)}</b>`, s.name, two, `<b style="max-width:130px;text-align:right;font-size:15px">${esc(A.values[s.p] == null ? isAction(s) ? 'Choisir' : '…' : labelOf(s, A.values[s.p], A.model))}</b>`);
    const hits = q ? list.filter(s => /^\d+$/.test(q) ? String(numOf(s)).startsWith(q) : plain(s.name).includes(plain(q)) || plain(s.radio).includes(plain(q))) : null;
    const body = hits ? hits.length ? `<div class="list two">${hits.map(s => row(s, CAT.sections.find(x => x.id === s.sec).name)).join('')}</div>` : info('Aucun réglage trouvé. Essayez le nom affiché par la radio, par exemple « Sql ».')
      : `<div class="seg"><button data-a="bynum:0" class="${A.byNum ? '' : 'on'}">Par thème</button><button data-a="bynum:1" class="${A.byNum ? 'on' : ''}">Par numéro</button></div>` + (A.byNum ? `<div class="list two">${list.map(s => row(s, s.radio)).join('')}</div>`
        : A.tiles ? `<div class="tiles">${CAT.sections.map(s => `<button data-a="go:sec:${s.id}">${icon(s.icon)}<span><strong>${s.name}</strong><br><small class="mu">${s.set.filter(x => x.num[A.model] != null).length} réglages</small></span></button>`).join('')}</div>`
        : `<div class="list two">${CAT.sections.map(s => item('go:sec:' + s.id, `<span class="ic">${icon(s.icon)}</span>`, s.name, s.sum, icon('next'))).join('')}</div>`) + `<div class="list">${item('go:configs', `<span class="ic">${icon('save')}</span>`, 'Mes configurations', 'Enregistrer ou rappeler vos réglages', icon('next'))}</div>`;
    return { head: headOf(A.modelName, 'Menu de la radio'), view: `<div class="row"><input class="q" id="q" data-i="query" aria-label="Chercher un réglage" placeholder="Un nom ou un numéro : bip, 38…" value="${esc(A.query)}"><button class="btn" data-a="tiles" aria-label="${A.tiles ? 'Liste' : 'Tuiles'}">${icon(A.tiles ? 'list' : 'tiles')}</button></div>${body}` };
  },
  sec(id) {
    const sec = CAT.sections.find(s => s.id === id), L = A.snap ? LAB[A.snap.sel] : '', l = A.snap && A.snap.lines[A.snap.sel];
    const rows = sec.set.filter(s => s.num[A.model] != null).map(s => { const k = kindOf(s, A.model), v = A.values[s.p], txt = v == null ? isAction(s) ? 'Choisir' : '…' : labelOf(s, v, A.model), open = A.open === s.p && (v != null || isAction(s)), num = `<span class="num">${numOf(s)}</span>`, mid = h => `<span class="grow"><strong>${esc(s.name)}</strong><small>${esc(s.radio)}${h && s.help ? '<br>' + esc(s.help) : ''}</small></span>`;
      if (k.s) return `<button class="it" data-pos="${s.p}" data-a="set:${s.p}:${v ? 0 : 1}" role="switch" aria-checked="${!!v}">${num}${mid(1)}<b>${txt}</b><span class="sw ${v ? 'on' : ''}"></span></button>`;
      if (k.r) return `<div data-pos="${s.p}"><div class="it">${num}${mid(1)}<b style="font-size:18px" id="rv${s.p}">${txt}</b></div>${v == null ? '' : `<div class="rg"><input type="range" aria-label="${esc(s.name)}" data-r="${s.p}" min="${k.r[0]}" max="${k.r[1]}" value="${v}"></div>`}</div>`;
      if (k.n !== undefined) return `<button class="it" data-pos="${s.p}" data-a="chnum:${s.p}">${num}${mid(1)}<span class="val">${txt}${icon('next')}</span></button>`;
      const ft = s.radio === 'SetFnt';
      return `<button class="it" data-pos="${s.p}" data-a="open:${s.p}" aria-expanded="${open}">${num}${mid(0)}<span class="val">${esc(txt)}${icon(open ? 'up' : 'down')}</span></button>` + (open ? `<div class="opts ${ft ? 'ft' : ''}">${s.help ? `<p>${esc(s.help)}</p>` : ''}<div class="sc">${k.c.map(([x, n]) => `<button data-a="set:${s.p}:${x}" class="${x === v ? 'on' : ''}">${ft ? `<span class="grow"><span style="font-size:14px">${x + 1} · ${esc(n)}</span><canvas data-font="${x}" width="112" height="26" style="width:224px;height:52px"></canvas></span>` : `<span class="grow">${esc(n)}</span>`}${x === v ? icon('check') : ''}</button>`).join('')}</div></div>` : ''); }).join('');
    return { head: headOf('Menu de la radio', sec.name, '<button class="btn" data-a="go:home">Quitter</button>'),
      view: (A.problem ? info(A.problem, 'reload', 'Relire') : '') + (id === 'safe' ? info('Mêmes réglages que sur la radio, avec une confirmation avant de les appliquer.') : sec.set.some(s => s.line) && L ? info((id === 'freq' ? `Vous réglez la ligne ${L}.` : id === 'tx' ? `La puissance est celle de la ligne ${L}.` : `« PTT ID » est celui de la ligne ${L}.`) + ' Touchez l’autre fréquence, en haut, pour changer de ligne.' + (l && l.kind === 0 ? ` Le canal ${l.number} est enregistré à chaque choix.` : '')) : '') + `<div class="list">${rows}</div>` };
  },
  configs() { const c = configs(); return { head: headOf('Menu de la radio', 'Mes configurations'), view: `<button class="btn main" style="width:100%" data-a="saveconf">Enregistrer les réglages actuels</button>` + (c.length ? `<div class="list">${c.map((x, i) => `<div class="it"><span class="grow"><strong>${esc(x.name)}</strong><small>${new Date(x.date).toLocaleDateString('fr-FR')} · ${MODELS[x.model]}</small></span><button class="btn" data-a="recall:${i}">Rappeler</button><button class="btn" data-a="delconf:${i}" aria-label="Supprimer ${esc(x.name)}">✕</button></div>`).join('')}</div>` : info('Aucune configuration pour l’instant.')) + info('« Rappeler » applique aussitôt la configuration à la radio, et peut être annulé. Les réglages de ligne et les réglages protégés n’en font pas partie.') }; },
  channels() {
    const c = A.chans || {}, ids = Object.keys(c).map(Number).sort((a, b) => a - b), q = A.cq.trim().toLowerCase(), lists = [...new Set(ids.map(i => c[i][27]))].filter(x => x > 0 && x < 25).sort((a, b) => a - b);
    const F = [['all', 'Tous'], ['tx', 'Émission'], ['rx', 'Écoute seule'], ...lists.map(x => ['l' + x, 'Liste ' + x])], show = ids.filter(i => { const e = Rec.edit(c[i]), f = A.filter; return (f === 'all' || (f === 'rx' ? e.rxOnly || e.mode : f === 'tx' ? !e.rxOnly && !e.mode : e.list === +f.slice(1) || e.list === 25)) && (!q || e.name.toLowerCase().includes(q) || String(i + 1) === q || mhz(e.hz).includes(q.replace('.', ','))); });
    return { head: headOf(A.read > 0 && A.read < 1024 ? `Lecture ${A.read} / 1 024…` : `${ids.length} sur 1 024`, 'Canaux', `<button class="btn" data-a="newchan" ${A.read < 1024 ? 'disabled' : ''}>Nouveau</button>`),
      view: `<input class="q" id="cq" data-i="cq" aria-label="Chercher un canal" placeholder="Nom, numéro ou fréquence" value="${esc(A.cq)}"><div class="chips">${F.map(([k, n]) => `<button data-a="filter:${k}" class="${A.filter === k ? 'on' : ''}">${n}</button>`).join('')}</div>` +
        (show.length ? `<div class="list two">${show.map(i => { const e = Rec.edit(c[i]), at = k => A.snap && A.snap.lines[k] && A.snap.lines[k].kind === 0 && A.snap.lines[k].number === i + 1; return `<div class="it" style="padding-right:10px"><button class="grow row" data-a="go:chan:${i}" aria-label="Modifier le canal ${i + 1}"><b class="mu" style="width:34px">${i + 1}</b><span class="grow"><strong>${esc(e.name || 'Sans nom')}</strong><small>${mhz(e.hz)} · ${e.rxOnly || e.mode ? 'écoute seule' : powerLabel(e.power, A.model)}${e.rx ? ' · ' + toneLabel(e.rx) : ''}</small></span></button>${[0, 1].map(k => `<button class="ab ${at(k) ? 'on' : ''}" data-a="place:${i}:${k}" aria-label="Mettre sur la ligne ${LAB[k]}">${LAB[k]}</button>`).join('')}</div>`; }).join('')}</div>` : info(A.read === 1024 ? 'Aucun canal trouvé.' : 'Lecture des canaux dans la radio…')) + `<button class="btn" style="width:100%;margin-top:10px" data-a="rechans">Relire la radio</button>` };
  },
  chan(n) {
    const i = +n, r = A.chans && A.chans[i]; if (!r) return { head: headOf('Canaux', 'Canal ' + (i + 1)), view: info('Ce canal est vide.') }; const e = Rec.edit(r), so = (f, o, v) => `<select data-f="${f}" id="f-${f}">${o.map(([x, t]) => `<option value="${x}" ${x == v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`, f = (n, c, h = '') => `<label class="fld"><span><b>${n}</b>${h ? `<small class="mu s">${h}</small>` : ''}</span>${c}</label>`, tones = [...Array(259)].map((_, v) => [v, toneLabel(v)]);
    return { head: headOf('Canaux', 'Canal ' + (i + 1), `<button class="btn bad" data-a="erase:${i}">Effacer</button>`), view: `<div class="list">` + f('Nom', `<input data-f="name" id="f-name" maxlength="10" value="${esc(e.name)}">`, '10 caractères au plus') + f('Fréquence', `<input data-f="hz" id="f-hz" inputmode="decimal" value="${mhz(e.hz)}">`, 'En MHz') +
      f('Puissance', so('power', [[0, 'Selon SetPwr'], ...CAT.powers[A.model].map((w, k) => [k + 1, w])], e.power)) + f('Largeur de bande', so('narrow', [[0, 'Large'], [1, 'Étroite']], +e.narrow)) + f('Modulation', so('mode', [[0, 'FM'], [1, 'AM'], [2, 'USB']], e.mode)) + f('Sous-canal reçu', so('rx', tones, e.rx)) + f('Sous-canal émis', so('tx', tones, e.tx)) + f('Liste de balayage', so('list', [[0, 'Aucune'], [25, 'Toutes'], ...[...Array(24)].map((_, k) => [k + 1, 'Liste ' + (k + 1)])], e.list)) +
      f('Décalage relais', so('dir', [[0, 'Aucun'], [1, '+'], [2, '−']], e.dir)) + (e.dir ? f('Valeur du décalage', `<input data-f="shift" id="f-shift" inputmode="decimal" value="${mhz(e.shift)}">`, `Émission sur ${mhz(e.dir === 1 ? e.hz + e.shift : e.hz - e.shift)}`) : '') + `<button class="it" data-a="rxonly:${i}" role="switch" aria-checked="${e.rxOnly}"><span class="grow"><strong>Écoute seule</strong><small>Bloque l’émission sur ce canal.</small></span><span class="sw ${e.rxOnly ? 'on' : ''}"></span></button></div>` + info('Chaque changement est enregistré aussitôt dans la radio, puis relu.') };
  },
  spectrum() {
    const f = A.frame, live = specLive(), i = f ? specIndex(f) : 0, k = (n, a) => `<button class="btn" data-a="${a}" ${live ? '' : 'disabled'}>${n}</button>`;
    return { head: headOf('Mesuré par la radio', 'Spectre'), view: `<div class="spec"><div class="box"><div class="row" style="align-items:baseline"><b style="font-size:26px">${f ? mhz(f.hz(i)) : '—'}</b><span class="mu">MHz</span><b class="grow" style="text-align:right">${f && f.levels[i] !== null ? '−' + Math.abs(f.levels[i]) + ' dBm' : ''}</b></div><canvas id="spec" aria-label="Spectre. Toucher pour choisir une fréquence"></canvas><div class="row s mu"><span>${f ? mhz(f.start) : ''}</span><span class="grow" style="text-align:right">${f ? mhz(f.start + f.span) : ''}</span></div></div>
<div class="box"><b>${A.specWhy ? esc(A.specWhy) : !f ? 'Ouverture du spectre sur la radio…' : !live ? 'Plus de nouvelles du spectre : boutons inactifs' : f.listening ? 'Arrêté sur un signal : ' + mhz(f.peak) + ' MHz' : 'Balayage en cours'}</b><p class="s mu">${f ? `Pas ${String(f.step / 1000).replace('.', ',')} kHz · ${f.steps} points · seuil −${Math.abs(f.threshold)} dBm` : '&nbsp;'}</p>${f && f.listening ? `<div style="display:grid;margin-top:8px"><button class="btn main" data-a="sk:12">Reprendre le balayage</button></div>` : ''}<div class="g2">${k('Mettre sur A', 'tune:0')}${k('Mettre sur B', 'tune:1')}${k('Plus bas', 'sk:11')}${k('Plus haut', 'sk:12')}</div><div class="g3">${k('Seuil −', 'sk:15')}${k('Seuil +', 'sk:14')}${k('Ignorer', 'sk:18')}${k('Pas −', 'sk:7')}${k('Pas +', 'sk:1')}${k('Largeur', 'sk:4')}</div></div></div>` };
  },
  team() { return { head: headOf('UV-Kx OPS', 'Équipe'), view: info('La maquette de cet écran n’est pas encore validée. Il sera essayé ici avant d’être codé sur Android.') }; },
  screen() { return { head: headOf(A.modelName, 'Écran radio'), view: A.real ? info('L’image de l’écran d’une vraie radio n’est pas encore lue par cette page.') : `<div class="box"><canvas class="lcd" id="lcd2" width="128" height="64"></canvas></div>` + info('Dessin simplifié du poste simulé, avec les vraies polices du firmware.') }; },
  log() {
    const t = d => new Date(d).toLocaleTimeString('fr-FR'), row = (b, s, r) => `<div class="it"><span class="grow"><strong>${esc(b)}</strong><small>${esc(s)}</small></span><b>${r}</b></div>`;
    return { head: headOf('UV-Kx OPS', 'Journal'), view: `<div class="seg"><button data-a="logtab:0" class="${A.rlog ? '' : 'on'}">Dans cette page</button><button data-a="logtab:1" class="${A.rlog ? 'on' : ''}">Dans la radio</button></div>` + (A.rlog ? A.rlog.length ? `<div class="list">${A.rlog.map(x => x.on ? row('Radio allumée', '', '') : row(x.tx ? 'Émission' : 'Réception', `${x.where} · ${mhz(x.hz)} MHz${x.tx ? '' : ' · S' + x.m}`, x.s + ' s')).join('')}</div>` : info('Lecture…') : A.calls.length ? `<div class="list">${A.calls.map(c => row((c.tx ? 'Émission' : 'Réception') + ' · ' + t(c.at), `${c.where} · ${mhz(c.hz)} MHz${c.dbm !== null ? ' · −' + Math.abs(Math.round(c.dbm)) + ' dBm' : ''}`, Math.max(1, Math.round((c.end - c.at) / 1000)) + ' s')).join('')}</div>` : info('Aucun appel depuis l’ouverture de la page.')) };
  }
};
function render() {
  $('app').dataset.theme = A.theme; const [p, arg] = A.page.split(':'), x = PAGES[p](arg), typing = document.activeElement && $('view').contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName) ? document.activeElement : null;
  paint('head', x.head);
  if (typing && typing.dataset.i && painted.view !== x.view) { const at = typing.selectionStart, id = typing.id; paint('view', x.view); const e = $(id); if (e) { e.focus(); try { e.setSelectionRange(at, at); } catch (_) {} } }
  else if (!typing || typing.type === 'range' && !held) { const list = document.querySelector('.opts .sc'), y = list && list.scrollTop, before = painted.view; paint('view', x.view); if (before !== painted.view) { const l = document.querySelector('.opts .sc'), on = l && l.querySelector('.on'); if (l) l.scrollTop = y != null ? y : on ? on.offsetTop - l.offsetTop - 96 : 0; fonts(); } }
  paint('foot', x.foot || ''); paint('bar', A.notice ? `<span>${esc(A.notice)}</span>${A.undo ? '<button data-a="undo">Annuler</button>' : ''}` : ''); paint('over', A.dialog || '');
  if (p === 'spectrum') drawSpectrum(); if (window.drawSet) drawSet();
}
function fonts() { document.querySelectorAll('canvas[data-font]').forEach(c => { const g = c.getContext('2d'); g.fillStyle = getComputedStyle(c).color; Lcd.small(g, 1, 0, 'ABCDabcd', +c.dataset.font); Lcd.big(g, 0, 10, '446,00625', +c.dataset.font); }); }
function dialog(t, text, ok, then, bad, input, more = '') { A.input = ''; A.then = then; A.dialog = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(t)}"><h2>${esc(t)}</h2><p>${esc(text)}</p>${input !== undefined ? `<input class="q" id="ask" data-i="input" placeholder="${esc(input)}" autocomplete="off">` : ''}${more}<div class="g2"><button class="btn" data-a="no">Annuler</button><button class="btn ${bad ? 'bad' : 'main'}" data-a="yes">${esc(ok)}</button></div></div>`; held = false; render(); const e = $('ask'); if (e) e.focus(); }
function sheet(t, rows) { A.dialog = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(t)}"><h2>${esc(t)}</h2>${rows}<button class="btn" data-a="no">Fermer</button></div>`; render(); }

const noBrowser = what => what === 'bt' ? 'Ce navigateur ne sait pas parler au Bluetooth. Utilisez Chrome ou Edge, sur ordinateur ou Android.' : 'Ce navigateur ne sait pas ouvrir un câble USB. Utilisez Chrome ou Edge, sur ordinateur ou Android.';
const ANDROID = /Android/.test(navigator.userAgent);
/** Le port existe mais refuse de s'ouvrir : presque toujours un autre programme qui le tient. */
function portHelp(e) {
  const b = (a, n, c = '') => `<button class="btn ${c}" data-a="${a}">${n}</button>`, ok = !e.port || e.port.startsWith('36B7');
  sheet('Le port de la radio ne s’ouvre pas', (ok ? `<p>Il est sans doute déjà pris par un autre programme.\n\n1. Fermez ${ANDROID ? 'l’appli UV-Kx OPS (retirez-la des applis récentes)' : 'UV Studio et tout autre onglet ou logiciel relié à la radio, y compris un second onglet de cette page'}.\n2. Débranchez la radio, attendez 3 secondes, rebranchez-la allumée.\n3. Réessayez.</p>` : `<p>Le port choisi (${esc(e.port)}) n’est pas celui d’une radio Quansheng. C’est peut-être le boîtier, ou un autre appareil.</p>`) +
    `<p class="s mu">Détail : ${esc(e.name + ' · ' + e.message + (e.port ? ' · ' + e.port : ''))}</p>` + b('plug:usb', 'Réessayer', 'main') + (ANDROID && UsbCable.ok ? b('plug:direct', 'Essayer en USB direct') : '') + b('plug:all', 'Voir tous les ports'));
}
// Deux onglets de la page ne peuvent pas tenir la même radio : le dernier qui la demande la prend, sauf pendant une émission.
const TABS = typeof BroadcastChannel === 'function' ? new BroadcastChannel('uvkx') : null;
if (TABS) TABS.onmessage = async e => { if (e.data !== 'prend' || !A.real || A.ptt) return; const old = A.port; A.gen++; A.link = null; A.real = false; await Promise.resolve(old.close()).catch(() => {}); connect(Sim, false); sheet('Radio reprise par un autre onglet', `<p>Une autre page UV-Kx OPS vient de prendre la radio. Celle-ci repasse en simulation.</p><button class="btn main" data-a="plug:usb">La reprendre ici</button>`); };
async function plug(what) {
  if (TABS) TABS.postMessage('prend');
  A.dialog = null; render(); const K = what === 'bt' ? RelayBox : what === 'direct' ? UsbCable : Cable;
  if (A.real) { const old = A.port; A.gen++; A.link = null; A.real = false; old.close(); await wait(400); }
  if (!K.ok) return say(noBrowser(what));
  try { const p = await K.open(what === 'all'); connect(p, true); say(p.label + ' connecté'); }
  catch (e) { if (!A.link) connect(Sim, false); if (e.name === 'NotFoundError') return what === 'usb' && SerialCable.ok ? sheet('Aucune radio choisie', `<p>Si la liste était vide : radio allumée ? câble de données, pas seulement de charge ?</p><button class="btn main" data-a="plug:usb">Réessayer</button><button class="btn" data-a="plug:all">Voir tous les ports</button>`) : say('Aucun appareil choisi'); if (e.step || e.name === 'NetworkError' || e.name === 'InvalidStateError') return portHelp(e); say(e.name === 'SecurityError' || e.name === 'NotAllowedError' ? 'Accès refusé. Dans Claude, la page reste en simulation : ouvrez-la à son adresse internet, dans Chrome.' : 'Connexion impossible : ' + (e.message || e.name)); }
}
const ACT = {
  go: (...p) => { A.dialog = null; const pos = p[0] === 'sec' ? +p[2] || 0 : 0; go(p[0] === 'sec' ? 'sec:' + p[1] : p.join(':'), pos); }, back: () => go(A.page.startsWith('sec:') || A.page === 'configs' ? 'menu' : A.page.startsWith('chan:') ? 'channels' : 'home'), pick: i => pick(+i), freq: i => askFreq(+i),
  async cell(i, r) { const s = byRadio(r); await pick(+i); if (A.snap && A.snap.sel === +i) go('sec:' + s.sec, s.p); }, open: p => { A.open = A.open === +p ? 0 : +p; render(); }, set: (p, v) => choose(byPos(+p), +v), bynum: n => { A.byNum = n === '1'; mem.set('byNum', A.byNum); render(); }, tiles: () => { A.tiles = !A.tiles; A.byNum = false; mem.set('tiles', A.tiles); render(); }, reload: () => { A.problem = null; A.values = {}; load(); },
  chnum(p) { const s = byPos(+p), k = kindOf(s, A.model); dialog(title(s), 'Numéro du canal, de 1 à 1 024.' + (k.n != null ? ' Vide : aucun.' : ''), 'Enregistrer', () => { const t = (A.input || '').trim(); if (!t && k.n != null) return choose(s, k.n); const n = +t; n >= 1 && n <= 1024 && Number.isInteger(n) ? choose(s, n - 1) : say('Numéro de canal de 1 à 1 024'); }, false, A.values[s.p] < 1024 ? String(A.values[s.p] + 1) : ''); },
  saveconf: saveConfig, recall: i => recall(configs()[i]), delconf: i => { const c = configs(), [x] = c.splice(+i, 1); mem.set('configs', c); say(`« ${x.name} » supprimée`, () => { mem.set('configs', [...configs(), x]); say('Configuration remise'); }); },
  filter: f => { A.filter = f; render(); }, place: (i, l) => place(+i, +l), newchan: newChannel, erase: i => eraseChannel(+i), rxonly: i => editField(+i, 'rxOnly'), rechans: () => readChannels(true),
  async call() { let v = A.values[44]; if (v === undefined) { const r = decodeSettings(await ask([0x0A, 1, 44]), [44]); v = r && r[44]; } if (v == null || v > 1023) return say('Canal d’appel inconnu : réglez-le dans Menu, Appels et codes'); place(v, A.snap ? A.snap.sel : 0); },
  scan() { if (A.link) A.link.send(Proto.key(Proto.KEYS.STAR, true)); }, async stealth() { const on = A.snap && A.snap.stealth, why = refusal(await ask([7, on ? 0 : 1])); say(why ? 'Furtif : ' + why : on ? 'Écran et voyants de la radio rallumés' : 'Écran et voyants de la radio éteints'); },
  spectrum: () => A.link && A.rev ? openSpectrum() : say('Radio non connectée'), sk: k => specKey(+k), tune: l => tune(+l), logtab: n => n === '1' ? readLog() : (A.rlog = null, render()),
  undo() { const u = A.undo; A.undo = null; A.notice = 'Retour au réglage d’avant…'; render(); u && u(); }, no: () => { A.dialog = null; render(); }, yes: () => { const t = A.then; A.dialog = null; render(); t(); }, theme: t => { A.theme = t; mem.set('theme', t); for (const k in painted) delete painted[k]; ACT.prefs(); },
  link() { const b = (a, n, on) => `<button class="btn ${on ? 'main' : ''}" data-a="${a}">${n}</button>`; sheet('Quelle radio ?', `<p class="mu">Radio simulée, pour essayer sans risque</p><div class="g2" style="margin:0">${b('sim:0', 'UV-K10 Pro', !A.real && Sim.model === 0)}${b('sim:1', 'UV-K1', !A.real && Sim.model === 1)}</div><p class="mu">Vraie radio, firmware Fusion PTT 0.95.043 ou plus</p><div class="g2" style="margin:0">${b('plug:usb', 'Câble USB', A.real && A.port.label.startsWith('Câble'))}${b('plug:bt', 'Boîtier Bluetooth', A.real && A.port.label.startsWith('Boîtier'))}</div>`); },
  sim: m => useSim(+m), plug, prefs() { sheet('Réglages de la page', `<p class="mu">Couleurs</p><div class="g3" style="margin:0">${[['ciel', 'Ciel'], ['clair', 'Clair'], ['nuit', 'Nuit rouge']].map(([k, n]) => `<button class="btn ${A.theme === k ? 'main' : ''}" data-a="theme:${k}">${n}</button>`).join('')}</div><button class="btn" data-a="bench">Banc d’essai</button><button class="btn" data-a="link">Choisir la radio</button>`); }, bench() { A.dialog = null; render(); $('bench').classList.add('open'); $('bench').scrollIntoView({ block: 'start' }); }
};
$('app').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; held = false; const [a, ...p] = b.dataset.a.split(':'); ACT[a](...p); });
$('app').addEventListener('input', e => { const t = e.target; if (t.dataset.i) { A[t.dataset.i] = t.value; if (t.dataset.i !== 'input') render(); } if (t.dataset.r) $('rv' + t.dataset.r).textContent = t.value; });
$('app').addEventListener('change', e => { const t = e.target; if (t.dataset.r) { t.blur(); choose(byPos(+t.dataset.r), +t.value); } if (t.dataset.f) { t.blur(); editField(+A.page.split(':')[1], t.dataset.f, t.value); } });
$('app').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'ask') ACT.yes(); if (e.key === 'Escape' && A.dialog) ACT.no(); if (e.key === ' ' && e.target.id === 'ptt' && !e.repeat) { e.preventDefault(); pttStart(); } });
$('app').addEventListener('keyup', e => { if (e.key === ' ' && A.ptt) { e.preventDefault(); pttStop(); } });
// Un appui en cours n'est jamais perdu : l'écran n'est pas redessiné tant que le doigt est posé.
addEventListener('pointerdown', e => { if (e.target.closest('#ptt')) { e.preventDefault(); pttStart(); return; } if (e.target.closest('#spec')) { const c = e.target, f = A.frame, r = c.getBoundingClientRect(); if (f) { A.chosen = f.hz(Math.max(0, Math.min(f.n - 1, Math.floor((e.clientX - r.left) / r.width * f.n)))); render(); } return; } held = !!e.target.closest('#app'); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { pttStop(); setTimeout(() => { if (held) { held = false; render(); } }, 60); });
addEventListener('blur', pttStop); addEventListener('pagehide', pttStop); document.addEventListener('visibilitychange', () => document.hidden && pttStop()); addEventListener('contextmenu', e => e.target.closest('#ptt') && e.preventDefault()); addEventListener('resize', () => drawSpectrum());
