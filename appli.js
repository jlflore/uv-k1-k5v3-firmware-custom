// L'appli : mêmes écrans que sur Android. Elle ne parle qu'à la liaison (protocole.js) et ne sait pas si la radio est simulée.
const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = (n, c = '') => `<svg class="i ${n === 'gear' ? 'gear' : ''} ${c}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
/** Attente qui ne se termine pas si la radio a changé entre-temps : une suite commencée pour un poste ne reprend jamais sur un autre. */
const wait = ms => { const g = A.gen; return new Promise(ok => setTimeout(() => g === A.gen && ok(), ms)); }, LAB = ['A', 'B'];
const mem = { get(k, d) { try { const v = localStorage.getItem('uvkx.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('uvkx.' + k, JSON.stringify(v)); } catch (e) {} } };
const A = { link: null, port: null, real: false, gen: 0, model: 0, modelName: MODELS[0], rev: 0, fw: '', snap: null, seen: 0, names: {}, values: {}, loading: false, problem: null, page: 'home', open: 0, query: '',
  notice: null, undo: null, chans: null, read: 0, filter: 'all', cq: '', pending: false, pickLine: null, ptt: null, frame: null, frameAt: 0, chosen: null, calls: [], rlog: null, txOk: false, dialog: null, waiting: '', theme: mem.get('theme', 'ciel'), tiles: mem.get('tiles', false), byNum: mem.get('byNum', false) };
const painted = {}; let held = false;
function paint(id, html) {
  if (painted[id] === html || (held && id !== 'foot')) return;
  const root = $(id), active = document.activeElement;
  const pickerOpen = id === 'head' && !!root.querySelector('.screen-picker[open]');
  let focus;
  if (id === 'head' && root.contains(active) && active.closest('.screen-picker')) {
    focus = active.dataset.a ? `[data-a="${CSS.escape(active.dataset.a)}"]` : '.screen-picker summary';
  } else if (root.contains(active) && active.matches('.lcd-line,.freq-row button,.key,.ia')) {
    if (active.dataset.k) focus = `[data-k="${active.dataset.k}"]`;
    else focus = `${active.matches('.freq-row button') ? '.freq-row ' : ''}[data-a="${CSS.escape(active.dataset.a)}"]`;
  }
  painted[id] = html;
  const keepScroll = id === 'view' && (A.page === 'prefs' || A.page === 'menu' || A.page.startsWith('sec:'));
  const top = keepScroll ? root.scrollTop : 0;
  root.innerHTML = html;
  if (keepScroll) root.scrollTop = top;
  if (pickerOpen && !A.ptt) { const picker = root.querySelector('.screen-picker'); if (picker) picker.open = true; }
  if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
}
/** Toujours le numéro du menu dans le F4HWN d'origine ; BlueTh, ajouté par Fusion PTT, vient après tous les autres (93). */
const numOf = s => s.num[A.model], title = s => numOf(s) + ' · ' + s.name;
/** Liaison par le Bluetooth de la radio : réglages simples seulement. */
const lite = () => !!(A.real && A.port && A.port.lite);
/** Arrêt volontaire d'une opération : plus rien ne part vers la radio. */
class Stop extends Error {}
/** À remettre à zéro quand la radio change (plus.js). */
const ONGEN = [];
/** Nouvelle radio, ou plus de radio : tout ce qui était commencé s'arrête ici, sans rien pouvoir écrire ensuite. */
function newGen() {
  finishCall(); cancelLogRead(true); A.gen++; if (A.link) A.link.cancel(); A.link = null; const o = A.op; Object.assign(A, { op: null, pending: false, pickLine: null, loading: false, logBusy: false, leaving: null, turning: false, typing: false, then: null, dialog: null });
  if (A.undo && !A.undo.local) { A.undo = null; A.notice = null; } for (const f of ONGEN) f(); if (o) o.cut(); return A.gen;
}
const isWrite = d => [1, 2, 3, 7, 0x0D, 0x10].includes(d[0]) || d[0] === 0x0F && d[1] !== 0x81 || d[0] === 0x0C && d.length === 5;      // 0x0C : aperçu de couleur (dernier octet 0) ou couleur enregistrée (1)
/** Toute écriture passe par ici : refusée si le poste n'est pas reconnu, ou si la radio a changé depuis le début de l'opération. */
function ask(d, t) {
  if (isWrite(d)) { if (A.locked) return Promise.reject(new Stop(A.locked)); if ((d[0] !== 0x0C || d[4]) && (!A.op || A.op.gen !== A.gen)) return Promise.reject(new Stop('la radio reliée a changé, rien de plus n’est écrit')); }
  return A.link ? A.link.request(d, lite() ? Math.max(t || 0, 1800) : t) : Promise.resolve(null);
}
/** Une seule opération d'écriture à la fois, attachée à la radio de son début. Rend faux si elle n'a pas pu se faire. */
async function op(fn) {
  if (A.op) { say('Un envoi est déjà en cours'); return false; } if (A.locked) { say(A.locked); return false; }
  if (!A.link || !A.snap && !A.frame) { say('Radio non connectée'); return false; } if (A.ptt) { say('Impossible pendant une émission'); return false; }
  const o = A.op = { gen: A.gen }, cut = new Promise((_, ko) => o.cut = () => ko(new Stop('la radio reliée a changé, rien de plus n’est écrit'))); A.pending = true; render();
  try { return await Promise.race([fn(o), cut]); }
  catch (e) { if (!(e instanceof Stop)) console.error(e); say('Interrompu : ' + (e instanceof Stop ? e.message : 'erreur de la page, ' + e.message)); return false; }
  finally { if (A.op === o) { A.op = null; A.pending = false; } if (o.gen === A.gen && (A.stale || A.chans && A.snap && A.chBank !== bank() && /^(channels|backups|lib)/.test(A.page))) readChannels(true); render(); }
}
const freshStatus = async () => { const s = decodeStatus(await ask(Proto.STATUS)); if (s) onStatus(s); return s; };
const shownOn = (s, i) => !!s && s.lines.some(l => l && l.kind === 0 && l.number === i + 1);
/** « Annuler » d'une action qui ne touche que la page, pas la radio. */
const local = f => Object.assign(f, { local: true });
/** Accord simple : 1 canal changé, 3 canaux changés. */
const many = (n, one, more) => `${n} ${n > 1 ? more : one}`;
const notHere = what => { if (!lite()) return false; say(`${what} : par le câble ou le boîtier. Le Bluetooth de la radio ne fait que les réglages simples.`); return true; };
const bank = () => A.snap ? A.snap.bank : 0;

// ------------------------------------------------------------------ liaison
async function connect(port, real) {
  if (A.ptt) pttStop(); const gen = newGen(); if (A.port && A.port !== port) { if (A.real) A.port.close(); else A.port.onData = null; }
  Object.assign(A, { port, real, link: new Link(port, (d, b) => window.trace && trace(d, b)), snap: null, seen: 0, names: {}, values: {}, chans: null, read: 0, frame: null, problem: null, rev: 0, txOk: !real, rlog: null, up: null, stale: false, agreed: null, unsure: false, heard: null, call: null, spec: null, locked: 'Radio pas encore reconnue', waiting: 'Recherche de la radio…' });
  if (!['home', 'menu'].includes(A.page)) go('home');
  A.calls = recentCalls();
  port.onLost = why => { if (gen === A.gen) { if (A.ptt) pttStop(); newGen(); A.snap = null; A.waiting = why; say(why); render(); } };
  // La radio disparaît derrière une liaison qui tient (boîtier) : tout s'arrête, et son retour repart de zéro.
  port.onRadio = on => { if (A.port !== port) return; if (on) return void connect(port, real); pttCut('Radio débranchée'); A.spec = null; newGen(); A.snap = null; A.frame = null; A.locked = 'Radio débranchée'; A.waiting = 'Radio débranchée'; if (!real) A.waiting = 'Radio simulée débranchée'; render(); };
  A.link.onPush = onSpectrum; A.link.onCode = onCaller; A.link.onScreen = () => window.drawSet && drawSet(); render(); if (window.bench) bench();
  while (gen === A.gen && A.link) {
    const r = await ask([4], 800);
    if (gen !== A.gen) return;
    if (r && r[1] === 0 && r[2] === 75 && r[3] === 49 && r[4] === 82 && r.length > 9) {
      const id = r[6]; A.model = id === 2 ? 0 : 1; A.modelName = ['UV-K1', 'UV-K5 V3', 'UV-K10 Pro'][id] || 'Modèle inconnu'; A.fw = String.fromCharCode(...r.slice(7)); A.rev = +(A.fw.match(/r(\d+)/) || [0, 0])[1]; Rev.now = A.rev; A.waiting = ''; if (A.draft && A.draftFor.split(',').slice(0, 2).join() !== [A.real, A.model].join()) { dropDraft(false); say('Autre radio. Le lot reste dans les préparations du poste d’origine.'); }
      A.locked = A.problem = id > 2 ? 'Cette page ne connaît pas ce modèle : rien ne sera écrit et l’émission est bloquée.' : r[5] < 7 || A.rev < 43 ? 'Il faut le firmware 0.95.043 ou plus dans la radio (trouvé : ' + (A.fw || 'ancien') + '). Rien ne sera écrit.' : null;
      break;
    }
    if (r && r[1] === 4) { const s = decodeStatus(await ask(Proto.STATUS, 800)); if (gen !== A.gen) return; if (s && s.spectrum) { A.waiting = 'Fermeture du spectre resté ouvert sur la radio…'; render(); if (await closeSpectrum()) { await wait(300); continue; } } }
    A.waiting = r && r[1] === 4 ? 'Une appli est ouverte sur la radio' : real && port.radio === false ? 'Boîtier connecté, pas de radio branchée' : 'La radio ne répond pas'; render(); await wait(700);
  }
  if (window.bench) bench();
  let misses = 0;
  while (gen === A.gen && A.link) {
    if (!(A.page === 'spectrum' && A.frame && performance.now() - A.frameAt < 1500)) {
      const s = decodeStatus(await ask(Proto.STATUS, 900)); if (gen !== A.gen) return;
      if (s) { misses = 0; onStatus(s); } else if (++misses === 3) { A.snap = null; A.waiting = 'La radio ne répond plus'; render(); }
    }
    await wait(lite() ? 900 : A.ptt ? 300 : 350);
  }
}
function onStatus(s) {
  if (A.ptt && A.ptt.aim && aimOf(s) !== A.ptt.aim) pttCut('La ligne ou le canal a changé sur la radio : émission coupée');
  if (!s.spectrum) A.spectrumLabels = false;
  if (A.channelPick && A.channelPick.bank!==s.bank) A.channelPick.invalid=true;
  const old = A.snap; A.snap = s; A.seen = performance.now(); A.waiting = ''; noteCall(s);
  const key = x => x && JSON.stringify(targetOf(x));
  if (key(s) !== key(old)) { A.values = Object.fromEntries(Object.entries(A.values).filter(([p]) => !byPos(+p).line)); if (A.page.startsWith('sec:') || A.page === 'menu') load(); }
  if (A.ptt && s.fn === 1 && !A.ptt.air) { A.ptt.air = true; }
  if (A.ptt && A.ptt.air && s.fn !== 1) { pttCut('La radio a arrêté l’émission'); }
  s.lines.forEach(l => { if (l && l.kind === 0 && A.names[l.number] === undefined) { A.names[l.number] = ''; ask(Proto.readChannel(l.number - 1, s.bank)).then(r => { const f = Rec.parse(r, l.number - 1); if (f) { A.names[l.number] = Rec.name(f); render(); } else delete A.names[l.number]; }); } });
  render();
}
const callPrefix = () => A.real ? 'uvkx.call.real.' : 'uvkx.call.sim.';
function recentCalls() {
  const calls = [];
  try {
    const prefix = callPrefix();
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const call = JSON.parse(localStorage.getItem(key));
      if (call && Number.isFinite(call.at)) { call.storageKey = key; calls.push([key, call]); }
    }
    calls.sort((a,b) => b[1].at - a[1].at);
    for (const [key] of calls.slice(300)) localStorage.removeItem(key);
  } catch (_) {}
  return calls.slice(0,300).map(([,call]) => call);
}
function finishCall() {
  const call = A.call;
  if (!call) return;
  A.call = null; call.end = call.lastAt || Date.now();
  if (A.heard) A.heard.live = false;
  try {
    const key = callPrefix() + lotId(); call.storageKey = key; localStorage.setItem(key, JSON.stringify(call));
    A.calls = recentCalls();
  } catch (_) { A.calls = [call, ...A.calls].slice(0,300); }
}
function noteSpectrumCall(f) {
  const id = 'spectre:' + f.peak;
  if (A.call && (!f.listening || A.call.id !== id)) finishCall();
  if (!f.listening || !f.peak) return;
  const at = Date.now(), index = f.index(f.peak), dbm = index === null ? null : f.levels[index];
  if (!A.call) A.call = { id, at, tx:false, hz:f.peak, where:'Spectre', dbm:null };
  A.call.lastAt = at;
  if (Number.isFinite(dbm)) A.call.dbm = Math.max(A.call.dbm ?? -999, dbm);
}
addEventListener('pagehide', finishCall);
function noteCall(s) {
  if (A.call?.where === 'Spectre' && s.spectrum && specLive()) return;
  const i = s.fn === 1 ? s.sel : s.fn === 2 && s.src < 2 ? s.src : -1, l = s.lines[i], tx = s.fn === 1;
  const id = l ? [tx ? 'tx' : 'rx', i, s.bank, l.kind, l.number, l.hz].join(':') : null, c = A.call;
  if (c && c.id !== id) finishCall();
  if (id && !A.call) A.call = { id, at: Date.now(), tx, hz: !tx ? l.hz : A.ptt?.tx || (l.shift || l.reverse ? null : l.hz), where: lineText(i).title, dbm: null };
  if (A.call) { A.call.lastAt = Date.now(); if (s.dbm !== null && !A.call.tx && s.sigLine === i) A.call.dbm = Math.max(A.call.dbm ?? -999, s.dbm); }
}
const callHz = c => c.hz ? mhz(c.hz) + ' MHz' : 'fréquence d’émission non lue';
function setNotice(text, undo = null) {
  clearTimeout(A.nt);
  A.notice = text;
  A.noticePage = A.page;
  A.undo = undo;
  if (undo) undo.gen = A.gen;
}
function say(text, undo) {
  setNotice(text, undo);
  if (text) A.nt = setTimeout(() => say(null), undo ? 12000 : 6000);
  render();
}
function showProgress(text) { setNotice(text); render(); }
const places = {};
// Une même fiche peut être ouverte depuis les paramètres, une recherche ou le menu du poste.
const pageTrail = [];
function openPageFromLink(page, open, trigger) {
  if (page !== A.page) {
    if (page==='map') M.panel=A.page==='prefs';
    pageTrail.push({to:page, from:A.page, open:A.open, query:A.query || '', top:$('view').scrollTop, trigger});
  }
  go(page, open);
}
function returnFromLink() {
  const previous = pageTrail[pageTrail.length - 1];
  if (!previous || previous.to !== A.page) return false;
  pageTrail.pop();
  go(previous.from, previous.open, previous);
  return true;
}
let go = function (p, open = 0, restore) {
  if (p !== A.page && A.ptt) pttStop();
  if (!restore && p !== A.page) {
    if (p === 'home') pageTrail.length = 0;
    else {
      const match = pageTrail.map(entry => entry.to).lastIndexOf(p);
      if (match >= 0) pageTrail.length = match + 1;
    }
  }
  if (A.page === 'log' && p !== 'log') cancelLogRead();
  if (A.page==='map' && p!=='map') leaveMap();
  if (A.page==='channelpick' && p!==A.page) A.channelPick=null;
  places[A.page] = $('view').scrollTop; if (A.page === 'spectrum' && p !== 'spectrum') leaveSpectrum(); A.keyHelp = false; A.page = p; A.open = open; A.query = restore?.query || ''; held = false; for (const k in painted) delete painted[k]; render(); $('view').scrollTop = 0;
  if (p.startsWith('sec:') || p === 'menu' || p === 'configs') load(); if (p === 'channels' || p === 'channelpick' || p.startsWith('lib:') || p === 'backups') readChannels(); if (ENTER[p.split(':')[0]]) ENTER[p.split(':')[0]](p); if (p.startsWith('lib:')) A.libOff = []; if (p === 'screen' && A.real) ask([4], 800); /* la radio renvoie tout son écran */ if (restore) {
    $('view').scrollTop = restore.top;
    if (restore.trigger) document.querySelector(`[data-a="${CSS.escape(restore.trigger)}"]`)?.focus({preventScroll:true});
  } else if (open) { const e = document.querySelector(`[data-pos="${open}"]`); if (e) e.scrollIntoView({ block: 'start' }); }
}

// ------------------------------------------------------------------ réglages
let loadGen = 0;
async function load() {
  const g = ++loadGen, gen = A.gen; if (!A.link || !A.rev) return;
  const all = settingsOf(A.model).filter(s => !isAction(s) && A.values[s.p] === undefined).map(s => s.p); if (!all.length) return;
  A.loading = true; render();
  for (let i = 0; i < all.length; i += 7) { const part = all.slice(i, i + 7), v = decodeSettings(await ask([0x0A, part.length, ...part]), part); if (g !== loadGen || gen !== A.gen) return; if (v) Object.assign(A.values, v); else { A.problem = 'Lecture des réglages incomplète.'; break; } }
  A.loading = false; render();
}
const PAIR = { 3: 4, 4: 3, 5: 6, 6: 5 };                     // CTCSS et DCS d'un même sens : choisir l'un efface l'autre
/** Écrit un réglage, puis le relit : il n'est annoncé enregistré que si la radio l'a vraiment. */
async function write(s, v, t) {
  if (s.line && !t) return 'ligne active inconnue';
  const why = refusal(await ask(Proto.set(s.p, v, s.line ? t : null))), at = PAIR[s.p] ? [s.p, PAIR[s.p]] : [s.p], r = decodeSettings(await ask([0x0A, at.length, ...at]), at);
  for (const p of at) delete A.values[p]; if (r) Object.assign(A.values, r); if (s.line && t.channel < 1024) await rereadChannel(t.channel, t.bank);
  return r && r[s.p] === v ? null : why || (!r ? 'pas relu dans la radio' : 'la radio a gardé ' + labelOf(s, r[s.p], A.model));      // c'est la relecture qui compte : l'accusé a pu se perdre
}
/** Retour en arrière d'un réglage : seulement s'il a encore la valeur que nous avions mise. */
async function unwrite(s, was, v, t) {
  const r = decodeSettings(await ask([0x0A, 1, s.p]), [s.p]); if (!r) return s.name + ' non relu'; if (r[s.p] === was) { A.values[s.p] = was; return null; }
  if (r[s.p] !== v) { A.values[s.p] = r[s.p]; return s.name + ' a changé depuis sur la radio, laissé à ' + labelOf(s, r[s.p], A.model); } return write(s, was, t);
}
/** Un réglage de ligne modifie aussi le canal affiché : sa fiche lue avant n'est plus bonne. */
async function rereadChannel(i, b) { if (!A.chans || A.chBank !== b || !A.read) return; if (A.real) await wait(120); const f = await readRec(i, b); if (!f) A.stale = true; else if (Rec.empty(f)) delete A.chans[i]; else A.chans[i] = f; }
async function readRec(i, b) { for (let k = 0; k < 3; k++) { const f = Rec.parse(await ask(Proto.readChannel(i, b), 1200), i); if (f) return f; await wait(150); } return null; }
function choose(s, v) {
  const old = A.values[s.p], t = targetOf(A.snap); A.open = 0;
  if (v === old && !isAction(s)) return render();
  if (A.op) return say('Un envoi est déjà en cours'); if (!t) return say('Ligne active inconnue, réessayez');
  if (s.warn) return guard(s, v, t);
  const pair = PAIR[s.p], was = pair && !old ? A.values[pair] : 0;      // l'autre sous-canal, effacé par ce choix
  return op(async () => { const why = await write(s, v, t);
    say(why ? `${title(s)} : non enregistré, ${why}` : `${title(s)} : ${labelOf(s, v, A.model)}, enregistré`, old == null || why && A.values[s.p] !== undefined ? null : async () => { const w = await unwrite(s, old, v, t) || (was ? await write(byPos(pair), was, t) : null); say(w ? 'Non annulé : ' + w : `${title(s)} : ${labelOf(s, old, A.model)}, remis`); }); });
}
function guard(s, v, t, after) {
  const where = s.line ? `\n\nLigne ${LAB[t.line]}${t.channel < 1024 ? ', canal ' + (t.channel + 1) : ''}.` : '';
  dialog(title(s) + ' : ' + labelOf(s, v, A.model), s.warn + where, s.p === 85 ? 'Effacer' : 'Confirmer', () => op(async () => {
    const why = await protectedWrite(s.p, v, t);
    if (why) return say(`${title(s)} : ${why}`);
    if (isAction(s)) { A.names = {}; A.values = {}; A.chans = null; return say('Remise à zéro faite, la radio redémarre'); }
    delete A.values[s.p]; await load(); say(`${title(s)} : ${labelOf(s, v, A.model)}, enregistré`);
  }), s.p === 85);
}
async function protectedWrite(p, v, t) {
  if (lite()) return 'réglage protégé : par le câble ou le boîtier seulement';
  const r = await ask(Proto.askProtected(p, v, t)); const no = refusal(r); if (no) return no;
  if (r.length !== 9 || [...r.slice(2, 8)].join() !== Proto.askProtected(p, v, t).slice(1).join()) return 'réponse inattendue';
  return refusal(await ask(Proto.confirm(p, v, t, r[8])));
}
async function pick(i, fromDisplay = false) {
  if (A.ptt || A.op || !A.snap || A.pickLine !== null) return;
  if (!fromDisplay && A.snap.sel === i) return;
  const gen = A.gen, page = A.page;
  A.pickLine = i;
  try {
    await op(async () => {
      if (fromDisplay) {
        const ctx = await ask([6], 800);
        if (gen !== A.gen || A.page !== page || A.dialog || document.hidden) return;
        if (!ctx || ctx[0] !== 6 || ctx[1] !== 0 || ctx.length < 8)
          return say('Le poste ne confirme pas son écran principal.');
        if (ctx[2] !== 0) return displayHelp(ctx);
      }
      if (!A.snap || gen !== A.gen || A.snap.sel === i) return;
      const why = refusal(await ask(Proto.select(i)));
      if (gen !== A.gen) return;
      const status = decodeStatus(await ask(Proto.STATUS));
      if (gen !== A.gen) return;
      if (status) onStatus(status);
      if (why || !status || status.sel !== i) {
        A.unsure = true;
        say('Ligne non confirmée. ' + (why || 'Vérifiez la ligne affichée par le poste.'));
      }
    });
  } finally {
    if (gen === A.gen) { A.pickLine = null; render(); }
  }
}

// ------------------------------------------------------------------ configurations
const configs = () => mem.get('configs', []), storable = () => settingsOf(A.model).filter(s => !s.line && !s.warn && A.values[s.p] !== undefined);
function saveConfig() {
  if (A.loading || !storable().length) return say('Réglages pas encore lus dans la radio');
  dialog('Enregistrer les réglages', 'Sous quel nom ?', 'Enregistrer', () => { const name = (A.input || '').trim() || 'Configuration ' + (configs().length + 1);
    mem.set('configs', [...configs().filter(c => c.name !== name), { name, model: A.model, date: Date.now(), values: Object.fromEntries(storable().map(s => [s.p, A.values[s.p]])) }]); say(`« ${name} » enregistrée dans ce navigateur`); }, false, 'Montagne, Partie de nuit…');
}
function recall(c) {
  if (c.model !== A.model) return say(`« ${c.name} » vient d’un autre modèle de radio : non appliquée`);
  return op(async () => {
    const all = settingsOf(A.model).filter(s => !s.line && !s.warn && !isAction(s) && c.values[s.p] !== undefined && accepts(s, c.values[s.p], A.model)), now = {}; showProgress('Lecture des réglages de la radio…');
    for (let i = 0; i < all.length; i += 7) { const at = all.slice(i, i + 7).map(s => s.p), r = decodeSettings(await ask([0x0A, at.length, ...at]), at); if (!r) return say('Réglages de la radio non lus : rien n’a été changé'); Object.assign(now, r); }
    Object.assign(A.values, now); const todo = all.filter(s => now[s.p] !== undefined && now[s.p] !== c.values[s.p]).map(s => [s, c.values[s.p]]); if (!todo.length) return say('La radio a déjà ces réglages');
    const run = async (list, undo) => { const back = []; for (const [s, v] of list) { showProgress(`Envoi à la radio, encore ${list.length - back.length}…`); const old = A.values[s.p], why = await (undo ? unwrite(s, v, old, null) : write(s, v, null)); if (why) { if (A.values[s.p] === undefined) back.push([s, old]); return [back, title(s) + ', ' + why]; } back.push([s, old]); } return [back, null]; };
    const [back, why] = await run(todo);
    say(why ? `Interrompue après ${many(back.length, 'réglage', 'réglages')} : ${why}` : `« ${c.name} » : ${many(back.length, 'réglage enregistré', 'réglages enregistrés')} dans la radio`, back.length ? async () => { const [, w] = await run(back.reverse(), true); say(w ? 'Retour interrompu : ' + w : 'Réglages d’avant remis'); } : null);
  });
}

// ------------------------------------------------------------------ canaux
const ENTER = {};                                            // ce que fait un écran quand on y entre (plus.js)
async function readChannels(again) {
  if (!A.link || !A.snap) { const g = A.gen; return void setTimeout(() => g === A.gen && (A.stale || /^(channels|channelpick|backups|lib)/.test(A.page)) && readChannels(again), 400); }
  if (A.chans && !again && A.chBank === bank()) return; if (A.op) return void (again && say('Un envoi est en cours : réessayez ensuite')); const gen = A.gen, b = bank(); A.chans = {}; A.read = 0; A.chBank = b; const job = A.job = {};
  for (let i = 0; i < 1024; i++) {
    let f = null; for (let k = 0; k < 4 && !f; k++) { f = Rec.parse(await ask(Proto.readChannel(i, b), 1200), i); if (gen !== A.gen || job !== A.job) return; if (!f) await wait(300); }
    if (!f) { A.problem = null; say(`Lecture arrêtée au canal ${i + 1}`); A.chans = A.chans || {}; A.read = -1; return render(); }
    if (!Rec.empty(f)) { A.chans[i] = f; A.names[i + 1] = Rec.name(f); } A.read = i + 1; if (i % 32 === 31 || (A.page === 'channelpick' && i < 32 && !Rec.empty(f))) render();
  }
  A.stale = false; render();
}
/** Écrit une fiche, la relit et la compare ; rend la raison d'un échec. Sans relecture sûre, toute la liste est à relire.
    [was] : contenu attendu (null : vide). Sans lui, celui de la liste lue ; un contenu inconnu n'est jamais remplacé. */
async function putChannel(i, rec, b = A.chBank, was) {
  if (b !== bank()) return 'la radio a changé de banque CFG : relisez les canaux'; const known = () => A.chans && A.chBank === b;
  const now = await readRec(i, b), had = was !== undefined ? was || Rec.blank() : !known() || !A.chans[i] && A.read <= i ? null : A.chans[i] || Rec.blank(); if (!now) return 'canal non relu'; if (!had) return 'contenu actuel inconnu : laissez finir la lecture des canaux';
  if (!Rec.same(had, now)) { if (known()) { if (Rec.empty(now)) delete A.chans[i]; else A.chans[i] = now; } return 'il a changé dans la radio depuis la lecture ; le voici à jour'; }
  let why = null; for (const d of Rec.deposits(rec)) if (!why) why = refusal(await ask(d)); if (!why) why = refusal(await ask(Rec.commit(i, rec, b)));
  const got = await readRec(i, b); if (!got) { A.stale = true; return 'contenu incertain, relecture des canaux nécessaire'; }
  if (Rec.empty(got)) { if (known()) delete A.chans[i]; delete A.names[i + 1]; } else { if (known()) A.chans[i] = got; A.names[i + 1] = Rec.name(got); }
  return Rec.same(rec, got) ? null : why || 'contenu relu différent';
}
/** Efface un canal : même banque, même contenu que celui montré, affiché sur aucune ligne, et vide à la relecture. */
async function wipeChannel(i, was, b) {
  const s = await freshStatus(); if (!s) return 'état de la radio inconnu'; if (s.bank !== b) return 'la radio a changé de banque CFG : relisez les canaux'; if (shownOn(s, i)) return 'ce canal est affiché sur une ligne';
  const now = await readRec(i, b); if (!now) return 'canal non relu'; if (!was) return 'contenu attendu inconnu : relisez les canaux'; if (!Rec.same(was, now)) { if (A.chans) { if (Rec.empty(now)) delete A.chans[i]; else A.chans[i] = now; } return 'il a changé dans la radio depuis son affichage'; }
  const why = Rec.empty(now) ? null : await protectedWrite(16, i, targetOf(s)), got = await readRec(i, b); if (!got) { A.stale = true; return 'contenu incertain, relecture des canaux nécessaire'; }
  if (!Rec.empty(got)) return why || 'le canal est toujours là'; if (A.chans) delete A.chans[i]; delete A.names[i + 1]; return null;
}
/** Canaux tels qu'ils seront : ceux de la radio, plus les changements préparés et pas encore envoyés (null = à effacer). */
function seen() { if (!A.draft) return A.chans || {}; const c = { ...A.chans, ...A.draft }; for (const i in c) if (!c[i]) delete c[i]; return c; }
/** Lot préparé : A.draft = { canal: fiche ou null }, A.lot = { id, base: contenu d'avant, from: canal d'où vient une fiche déplacée }. */
// Un lot est une copie locale. Sa reprise vérifie les fiches de départ avant tout envoi.
const LOT_PREFIX = 'uvkx.lot.';
const lotId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const encodeRecords = records => Object.entries(records).map(([id, bytes]) => [+id, bytes ? b64.to(bytes) : null]);
function decodeRecords(rows) {
  const values = {};
  for (const [id, data] of rows) {
    if (!Number.isInteger(id) || id < 0 || id >= 1024 || id in values) throw Error('Case invalide');
    const record = data === null ? null : b64.from(data);
    if (record && record.length !== 28) throw Error('Fiche invalide');
    values[id] = record;
  }
  return values;
}
function persistLot() {
  const lot = A.lot;
  if (!lot || !A.draft) return;
  try {
    let key = LOT_PREFIX + lot.file;
    const former = JSON.parse(localStorage.getItem(key) || 'null');
    if (former && former.rev !== lot.rev) { lot.file = lotId(); key = LOT_PREFIX + lot.file; }
    if (!Object.keys(A.draft).length) { localStorage.removeItem(key); lot.rev = null; lot.failed = false; return; }
    const rev = lotId();
    const snapshot = { v: 1, rev, target: A.draftFor, at: Date.now(), records: encodeRecords(A.draft), base: encodeRecords(lot.base), from: lot.from };
    localStorage.setItem(key, JSON.stringify(snapshot));
    lot.rev = rev; lot.failed = false;
  } catch (_) { lot.failed = true; }
}
function savedLots() {
  if (A.draft || !A.snap || A.read !== 1024 || A.chBank !== bank()) return '';
  const found = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(LOT_PREFIX)) continue;
      const snapshot = JSON.parse(localStorage.getItem(key));
      if (snapshot?.v === 1 && snapshot.target === draftKey())
        found.push([key.slice(LOT_PREFIX.length), snapshot]);
    }
  } catch (_) { return ''; }
  return found.sort((a,b) => b[1].at - a[1].at).map(([id,s]) =>
    `<button class="btn saved-lot" data-a="lotresume:${esc(id)}">Reprendre le lot · ${many(s.records.length, 'changement', 'changements')} · ${esc(new Date(s.at).toLocaleString('fr-FR'))}</button>`).join('');
}
function resumeLot(id) {
  if (A.draft || A.op || !A.snap || A.read !== 1024 || A.chBank !== bank()) return;
  try {
    const s = JSON.parse(localStorage.getItem(LOT_PREFIX + id));
    if (s?.v !== 1 || s.target !== draftKey()) return say('Lot indisponible pour cette radio et cette banque.');
    const d = decodeRecords(s.records), base = decodeRecords(s.base);
    if (Object.keys(d).length !== Object.keys(base).length || Object.keys(d).some(k => !(k in base))) throw Error('Origine incomplète');
    const changed = Object.keys(base).find(k => !Rec.same(base[k] || Rec.blank(), A.chans[k] || Rec.blank()));
    if (changed !== undefined) return say(`Le canal ${Number(changed)+1} a changé. Le lot reste sauvegardé.`);
    const from = s.from || {};
    if (Object.entries(from).some(([k,v]) => !(k in d) || !Number.isInteger(v) || v < 0 || v >= 1024)) throw Error('Origine invalide');
    A.draftFor = s.target; A.draft = d; A.lot = { id:{}, file:id, rev:s.rev, base, from };
    say('Lot repris. Vérifiez-le avant de choisir Envoyer.');
  } catch (_) { say('Ce lot ne peut pas être relu.'); }
}
function newDraft() { A.draft = {}; A.lot = { id: {}, file: lotId(), rev: null, base: {}, from: {} }; A.draftFor = draftKey(); }
function dropDraft(discard = true) {
  const lot = A.lot;
  if (lot && discard && lot.rev) { try { const k = LOT_PREFIX + lot.file; if (JSON.parse(localStorage.getItem(k) || 'null')?.rev === lot.rev) localStorage.removeItem(k); } catch (_) {} }
  A.draft = null; A.lot = null; if (A.undo && A.undo.lot) { A.undo = null; A.notice = null; } }
/** Garde l'état du lot ; l'annulation ne vaut que pour ce lot-là, jamais pour un autre. */
function draftUndo(done) { const L = A.lot, d = { ...A.draft }, base = { ...L.base }, from = { ...L.from }; return Object.assign(local(() => { if (A.lot !== L || !A.draft || A.op) return say('Ce lot n’existe plus : rien n’est changé'); A.draft = d; L.base = base; L.from = from; persistLot(); say(done || 'Changement retiré'); }), { lot: true }); }
function prepare(i, rec, text, from) {
  if (A.op) { say('Un envoi est en cours : réessayez ensuite'); return false; } if (A.draftFor !== draftKey()) { say('Ce lot a été préparé pour une autre radio ou une autre banque : abandonnez-le'); return false; }
  const back = draftUndo(), L = A.lot; if (!(i in L.base)) L.base[i] = A.chans[i] || null; A.draft[i] = rec; if (from !== undefined) L.from[i] = from; if (rec && L.base[i] && Rec.same(rec, L.base[i]) || !rec && !L.base[i]) { delete A.draft[i]; delete L.base[i]; delete L.from[i]; } persistLot(); say(text, back); return true;
}
/** Pour quelle radio le lot a été préparé : il survit à une liaison perdue, pas à un changement de poste ou de banque. */
const draftKey = () => [A.real, A.model, bank()].join();
/** Ordre d'envoi : une fiche déplacée est écrite à sa nouvelle place avant que l'ancienne soit réutilisée. Un échange passe par une place libre. */
function draftOrder(D, L, chans) {
  const left = new Map(Object.keys(D).map(k => [+k, { i: +k, rec: D[k], was: L.base[k] ?? null, from: L.from[k] }])), out = [], after = [];
  while (left.size) {
    // Prêt : aucune fiche encore à écrire ne vient de cette place.
    const ready = [...left.values()].filter(x => ![...left.values()].some(y => y !== x && y.rec && y.from === x.i)), x = ready.find(y => y.rec) || ready[0]; if (x) { out.push(x); left.delete(x.i); continue; }
    const y = [...left.values()][0]; let t = 1023; while (t >= 0 && (chans[t] || t in D || out.some(z => z.i === t))) t--; if (t < 0) return null;
    out.push({ i: t, rec: y.was, was: null, temp: true }); after.push({ i: t, rec: null, was: y.was, temp: true }); for (const z of left.values()) if (z.from === y.i) z.from = t;
  }
  return [...out, ...after];
}
// Le choix reste lié aux fiches et à la banque présentées dans le récapitulatif.
function reviewDraft() {
  const d=A.draft, lot=A.lot, gen=A.gen, target=A.draftFor;
  if (!lot || !d || !Object.keys(d).length) return say('Aucun changement préparé');
  if (target!==draftKey() || canRestore()) return say('Relisez les canaux de cette banque avant l’envoi.');
  const signature=JSON.stringify(encodeRecords(d)), groups={add:[],mod:[],del:[]};
  for (const k of Object.keys(d).map(Number)) groups[!d[k]?'del':lot.base[k]?'mod':'add'].push(k);
  sheet('Vérifier le lot', radioDestination() + channelChanges(lot.base,d,groups) +
    '<p class="s mu">Une sauvegarde des canaux précède l’envoi. Chaque fiche écrite est relue.</p>' +
    '<button class="btn main wide" data-a="yes">Envoyer à la radio</button>');
  A.then=()=>{
    if (A.gen!==gen || A.lot!==lot || target!==draftKey() || !A.draft || JSON.stringify(encodeRecords(A.draft))!==signature)
      return say('Le lot ou sa destination a changé. Vérifiez-le à nouveau.');
    return sendDraft();
  };
}
function sendDraft() {
  if (A.op) return say('Un envoi est déjà en cours'); if (!A.draft || A.draftFor !== draftKey()) return say('Ce lot a été préparé pour une autre radio ou une autre banque : abandonnez-le');
  const D = { ...A.draft }, L = A.lot, b = A.chBank, ids = Object.keys(D).map(Number); if (A.stale || A.read !== 1024 || b !== bank()) return say('Canaux de la radio pas encore relus : réessayez dans un instant'); if (!ids.length) return say('Aucun changement préparé'); if (ids.some(i => !D[i] && shownOn(A.snap, i))) return say('Un canal à effacer est affiché sur une ligne : mettez-y d’abord un autre canal');
  const list = draftOrder(D, L, A.chans); if (!list) return say('Ces canaux s’échangent leurs places et la mémoire est pleine : libérez un canal d’abord');
  return op(async () => {
    if (!storeBackup('Avant envoi groupé', A.chans)) return noRoom('Rien n’a été envoyé à la radio : il faut d’abord pouvoir garder ses canaux actuels.'); let n = 0, why = null, temp = null;
    for (const x of list) { showProgress(x.temp ? `Copie provisoire au canal ${x.i + 1}` : `Canal ${x.i + 1}, ${n + 1} sur ${ids.length}`); why = x.rec ? await putChannel(x.i, x.rec, b, x.was) : await wipeChannel(x.i, x.was, b); if (why) { why = `canal ${x.i + 1}, ${why}`; break; } if (x.temp) { temp = x.rec ? x.i : null; continue; } delete A.draft[x.i]; delete L.base[x.i]; delete L.from[x.i]; persistLot(); n++; }
    if (!why) dropDraft(); say(why ? `Interrompu après ${n} sur ${ids.length} : ${why}. Le reste est toujours préparé.${temp !== null ? ` Une copie provisoire est au canal ${temp + 1}.` : ''}` : `${many(n, 'changement', 'changements')} dans la radio. L’état d’avant est dans les sauvegardes.`);
  });
}
function saveChannel(i, rec, text) {
  if (notHere('Modifier un canal')) return Promise.resolve(); if (A.draft) return Promise.resolve(prepare(i, rec, `Canal ${i + 1} préparé, pas encore envoyé`)); const old = A.chans[i], b = A.chBank;
  return op(async () => { const why = await putChannel(i, rec, b); say(why ? `Canal ${i + 1} non enregistré : ${why}` : text || `Canal ${i + 1} enregistré`, why ? null : async () => { const w = old ? await putChannel(i, old, b, rec) : await wipeChannel(i, rec, b); if (!w && !old && A.page === 'chan:' + i) go('channels'); say(w ? 'Non annulé : ' + w : old ? `Canal ${i + 1} remis` : `Canal ${i + 1} retiré`); }); return !why; });
}
function eraseChannel(i) {
  if (notHere('Effacer un canal')) return; if (A.draft) return prepare(i, null, `Effacement du canal ${i + 1} préparé`) && go('channels'); const old = A.chans[i], b = A.chBank, name = Rec.name(old) || 'sans nom';
  if (shownOn(A.snap, i)) return say('Ce canal est affiché sur une ligne : mettez-y d’abord un autre canal');
  dialog(`Effacer le canal ${i + 1} ?`, `« ${name} » sera effacé de la radio, banque ${b || 'M'}.`, 'Effacer', () => op(async () => { const why = await wipeChannel(i, old, b); if (!why) go('channels'); say(why ? 'Non effacé : ' + why : `Canal ${i + 1} effacé`, why ? null : async () => { const w = await putChannel(i, old, b, null); say(w ? 'Non remis : ' + w : `Canal ${i + 1} remis`); }); }), true);
}
/** Ajoute les canaux choisis d'une liste dans des places libres, un par un, chacun relu dans la radio. */
function addList(n) {
  if (notHere('Ajouter des canaux')) return; if (A.read !== 1024) return say('Canaux pas encore lus dans la radio');
  const start = +(A.libFrom ?? 101); if (!Number.isInteger(start) || start < 1 || start > 1024) return say('Numéro de canal de 1 à 1 024');
  const list = BIB[n].ch.filter((c, i) => !(A.libOff || []).includes(i)), done = [], b = A.chBank, tone = t => t ? TONE_CTCSS.find(x => x[1] === t)[0] : 0;
  const recOf = c => { const r = Rec.apply(null, { name: c.name, hz: c.hz, dir: 0, shift: 0, mode: c.mode, power: c.power, narrow: c.narrow, rxOnly: c.rxOnly, rx: tone(c.rx), tx: tone(c.tx), list: 0 }); r[14] = c.step; return r; };
  // Un lot est en préparation : la liste s'y ajoute, dans des places libres une fois le lot envoyé.
  if (A.draft) { if (A.op || A.draftFor !== draftKey()) return prepare(0, null, ''); const back = draftUndo('Liste retirée du lot'), L = A.lot; let i = start - 1, n = 0; for (const c of list) { while (i < 1024 && (seen()[i] || i in A.draft || A.chans[i])) i++; if (i > 1023) break; L.base[i] = null; A.draft[i] = recOf(c); n++; } persistLot(); return say(`${many(n, 'canal ajouté', 'canaux ajoutés')} au lot, pas encore ${n > 1 ? 'envoyés' : 'envoyé'}${n < list.length ? ' ; plus de place libre ensuite' : ''}`, back); }
  return op(async () => { let i = start - 1, why = '';
    for (const c of list) {
      while (i < 1024 && A.chans[i]) i++; if (i > 1023) { why = 'plus de place libre après ce numéro'; break; }
      const r = recOf(c);
      showProgress(`Ajout ${done.length + 1} sur ${list.length} : ${c.name}`); why = await putChannel(i, r, b); if (why) break; done.push([i, r]);
    }
    const where = done.length > 1 ? `canaux ${done[0][0] + 1} à ${done.at(-1)[0] + 1}` : done.length ? `canal ${done[0][0] + 1}` : '';
    say(why ? `${done.length} sur ${list.length} ajoutés : ${why}` : `Ajouté : ${where}`, !done.length ? null : async () => { let left = 0; for (const [k, r] of done) if (await wipeChannel(k, r, b)) left++; say(left ? `${left} canaux non retirés : affichés, modifiés depuis, ou refusés par la radio` : 'Canaux retirés'); }); });
}
function place(i, line) { return op(async () => { const why = refusal(await ask(Proto.select(line, i))); await freshStatus(); if (why) A.unsure = true; say(why ? 'Non changé : ' + why : `Ligne ${LAB[line]} : canal ${i + 1}${A.names[i + 1] ? ', ' + A.names[i + 1] : ''}`); }); }
/** « 446.00625 », « 446,00625 » ou « 446 006 25 » -> Hz, ou null hors de 18 à 1 300 MHz. Sans virgule, les trois premiers chiffres sont les MHz, comme au clavier du poste. */
function parseMhz(t) { let s = String(t).replace(/[\s\u202f]|mhz/gi, '').replace(',', '.'); if (!/^\d+(\.\d+)?$/.test(s)) return null; if (!s.includes('.') && s.length > 4) s = s.slice(0, 3) + '.' + s.slice(3); const x = Math.round(parseFloat(s) * 1e5) * 10; return x >= 18e6 && x <= 1.3e9 ? x : null; }
function askFreq(line, err, previous) {
  const l = A.snap && A.snap.lines[line]; if (!l) return say('Radio non connectée'); const cur = mhz(l.hz), typed = previous ?? (err ? A.input : '');
  dialog(`Fréquence de la ligne ${LAB[line]}`, err || (l.kind === 0 ? `La ligne quitte le ${lineText(line).where.toLowerCase()} et passe en fréquence libre. Le canal enregistré n’est pas modifié.` : 'En MHz, de 18 à 1 300.'), 'Régler', () => { const hz = parseMhz(A.input); hz ? setFreq(line, hz) : askFreq(line, 'Fréquence illisible ou hors limites. Exemple : 446,00625'); }, false, cur, `<button class="btn" data-a="pickmemory:${line}">Choisir un canal enregistré</button>`);
  const e = $('ask'); if (e) { e.inputMode = 'decimal'; e.value = typed; A.input = typed; }
}
function openChannelPicker(line) {
  if (notHere('Choisir un canal') || !A.snap?.lines[line] || A.op || A.ptt) return;
  A.channelPick={line,bank:bank(),gen:A.gen,typed:A.input || ''};
  A.pickQuery='';
  A.dialog=null; A.then=null;
  openPageFromLink('channelpick',0,'freq:'+line);
}
function cancelChannelPicker() {
  const request=A.channelPick;
  if (!returnFromLink()) go('home');
  if (request && request.gen===A.gen) askFreq(request.line,undefined,request.typed);
}
function chooseStoredChannel(i, expected) {
  const request=A.channelPick;
  const here=()=>request && A.gen===request.gen && A.page==='channelpick' && A.channelPick===request;
  if (!here() || !Number.isInteger(i) || i<0 || i>=1024 || !A.chans?.[i]) return;
  return op(async () => {
    const {line,bank:b}=request;
    const before=await freshStatus();
    if (!here()) return;
    if (request.invalid || !before || before.bank!==b || A.chBank!==b) return say('La banque a changé ou ne répond plus. Revenez au choix de fréquence.');
    const record=await readRec(i,b);
    if (!here()) return;
    if (!record) return say('Le poste ne confirme pas le contenu du canal. Réessayez.');
    if (Rec.empty(record) || b64.to(record)!==expected) {
      if (Rec.empty(record)) delete A.chans[i]; else A.chans[i]=record;
      return say('Ce canal a changé dans la radio. La liste est actualisée.');
    }
    const why=refusal(await ask(Proto.select(line,i)));
    if (A.gen!==request.gen) return;
    const after=await freshStatus();
    if (A.gen!==request.gen) return;
    const l=after?.lines[line];
    if (why || !after || after.sel!==line || after.bank!==b || l?.kind!==0 || l.number!==i+1 || l.hz!==Rec.hz(record)) {
      A.unsure=true; return say('Choix du canal non confirmé. '+(why || 'Vérifiez la ligne affichée.'));
    }
    if (here() && !returnFromLink()) go('home');
    say(`Ligne ${LAB[line]} · ${Rec.name(record) || 'Canal '+(i+1)} · ${mhz(l.hz)} MHz`);
  });
}
function channelPickerPage() {
  const request=A.channelPick;
  const heading=headOf('Fréquence','Choisir un canal'+(request?' pour la ligne '+LAB[request.line]:''),'',false);
  if (!request || request.invalid || !A.snap || request.gen!==A.gen || request.bank!==bank())
    return {head:heading,view:info('La radio ou la banque a changé. Revenez au choix de fréquence.')};
  const normalize=s=>s.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{M}/gu,'').replace(/,/g,'.').trim();
  const q=normalize(A.pickQuery || ''), records=A.chBank===request.bank ? A.chans || {} : {};
  const rows=Object.entries(records).filter(([k,r])=>normalize((Number(k)+1)+' '+Rec.name(r)+' '+mhz(Rec.hz(r))).includes(q));
  const buttons=rows.map(([k,r])=>{
    const slot=Number(k)+1, label=Rec.name(r) || 'Sans nom', hz=mhz(Rec.hz(r));
    return `<button class="it" data-a="usememory:${k}:${b64.to(r)}" ${A.pending?'disabled':''}><span class="tag">${slot}</span><span class="grow"><strong>${esc(label)}</strong><small>${hz} MHz</small></span>${icon('next')}</button>`;
  }).join('');
  const progress=A.read<0?'<button class="btn" data-a="pickretry">Reprendre la lecture</button>':
    A.read<1024?`<p class="s mu">Lecture des canaux · ${A.read} / 1 024</p>`:'';
  return {head:heading,view:`<input id="pickquery" class="q" type="search" data-i="pickQuery" aria-label="Rechercher un canal" placeholder="Nom, numéro ou fréquence" value="${esc(A.pickQuery || '')}">`+
    (buttons?'<div class="list">'+buttons+'</div>':A.read===1024?info(q?'Aucun canal ne correspond à la recherche.':'Aucun canal enregistré dans cette banque.'):'')+progress};
}
function editField(i, f, v) {
  const copy = A.page.startsWith('bkchan:') ? copyOf() : null, now = A.page.startsWith('bkchan:') ? copy?.chans[i] : seen()[i]; if (!now) return say('La fiche n’est plus disponible.'); const e = Rec.edit(now);
  if (f === 'name') e.name = v; else if (f === 'hz' || f === 'shift') { const t = String(v).replace(/[\s\u202f]|mhz/gi, '').replace(',', '.'), x = f === 'hz' ? parseMhz(v) : /^\d+(\.\d+)?$/.test(t) ? Math.round(parseFloat(t) * 1e5) * 10 : 0; if (f === 'hz' ? !x : !(x > 0 && x < 1e9)) { painted.view = null; return say(f === 'hz' ? 'Fréquence de 18 à 1 300 MHz, pas enregistrée' : 'Décalage illisible, pas enregistré'); } e[f] = x; }
  else if (f === 'rxOnly') e.rxOnly = !e.rxOnly; else if (f === 'narrow') e.narrow = v === '1'; else { e[f] = +v; if (f === 'dir' && e.dir && !e.shift) e.shift = e.hz < 3e8 ? 600000 : 7600000; }
  copy ? copySave(i, Rec.apply(now, e)) : saveChannel(i, Rec.apply(now, e));
}
function newChannel() {
  if (notHere('Créer un canal') || !A.snap || A.op || A.read !== 1024 || A.stale) return;
  const occupied = seen(), gen = A.gen, bk = A.chBank, lot = A.lot;
  let i = 0;
  while (i < 1024 && (occupied[i] || A.chans[i])) i++;
  if (i === 1024) return say('Mémoire pleine');
  const draft = { name: '', hz: '', slot: String(i + 1) };
  function edit(error = '') {
    const field = (k, title, mode, max) => `<label class="fld"><b>${title}</b><input data-newfield="${k}" value="${esc(draft[k])}" inputmode="${mode}" maxlength="${max}"></label>`;
    const form = field('slot','Numéro du canal','numeric',4) + field('name','Nom','text',10) + field('hz','Fréquence en MHz','decimal',14);
    A.then = async () => {
      if (gen !== A.gen || bk !== bank() || A.lot !== lot || A.read !== 1024 || !A.chans || A.stale) return say('La radio, la banque ou le lot a changé. Rouvrez la fiche.');
      const hz = parseMhz(draft.hz), slot = Number(draft.slot) - 1;
      if (!Number.isInteger(slot) || slot < 0 || slot > 1023) return edit('Choisissez un numéro de 1 à 1 024.');
      if (seen()[slot] || A.chans[slot]) return edit('Cette case est occupée. Choisissez un autre numéro.');
      if (!hz) return edit('Indiquez une fréquence entre 18 et 1 300 MHz.');
      const record = Rec.apply(null, { name: draft.name.trim(), hz, power: 1, narrow: true, mode: 0, rx: 0, tx: 0, list: 0, rxOnly: false, dir: 0, shift: 0 });
      if (lot) {
        if (prepare(slot, record, `Canal ${slot + 1} préparé dans le lot`)) go('chan:' + slot);
        return;
      }
      await op(async () => {
        const reason = await putChannel(slot, record, bk, null);
        if (gen !== A.gen) return;
        if (reason) return say('Création interrompue. ' + reason);
        go('chan:' + slot);
        say(`Canal ${slot + 1} créé et relu dans la radio.`);
      });
    };
    A.dialog = `<div class="dlg" role="dialog" aria-modal="true" aria-label="Nouveau canal"><h2>Nouveau canal</h2><p>${lot ? 'Ajouter à votre lot préparé.' : 'Créer une mémoire sur la radio.'}</p>${form}${error ? `<p role="alert">${esc(error)}</p>` : ''}<div class="g2"><button class="btn" data-a="no">Annuler</button><button class="btn main" data-a="yes">${lot ? 'Ajouter au lot' : 'Créer le canal'}</button></div></div>`;
    held = false; render();
    $('over').querySelectorAll('[data-newfield]').forEach(input => {
      input.oninput = () => { draft[input.dataset.newfield] = input.value; };
    });
  }
  edit();
}

// ------------------------------------------------------------------ PTT
/** Ce sur quoi la radio va émettre : ligne, banque, canal, fréquence écoutée, mode et droits d'émission. */
const aimOf = s => { const l = s && s.lines[s.sel]; return l ? [s.sel, s.bank, l.kind, l.number, l.hz, l.mode, l.rxOnly, l.txLock, l.shift].join() : null; };
/** Fréquence d'émission réelle, lue dans la radio (0x05) ; 0 si la réponse n'est pas sûre. */
const txOf = r => { const hz = r && r[1] === 0 && r.length > 13 ? u32(r, 10) * 10 : 0; return hz >= 18e6 && hz <= 1.3e9 ? hz : 0; };
/** Pendant l'émission : la cible et la fréquence d'émission sont relues sans arrêt, et tout écart coupe. */
async function pttWatch(s) {
  let bad = 0; while (A.ptt === s) { const st = decodeStatus(await ask(Proto.STATUS, 600)); if (A.ptt !== s) return; if (st) onStatus(st); if (A.ptt !== s) return; const r = await ask([5], 600); if (A.ptt !== s) return;
    if (r) { bad = 0; if (txOf(r) !== s.tx) return pttCut('La fréquence d’émission a changé sur la radio : émission coupée'); } else if (++bad > 1) return pttCut('Plus de nouvelles de la radio : émission coupée'); await wait(120); }
}
async function pttStart() {
  if (A.dialog || A.ptt || !A.link) return;                // jamais d'émission derrière une fenêtre
  if (notHere('Émettre')) return; if (A.locked) return say(A.locked);
  if (!A.snap || A.op || A.pickLine !== null) return say(A.op ? 'Un envoi est en cours : réessayez ensuite' : 'État de la radio en cours de vérification, réessayez');
  const shown = A.snap, s = A.ptt = { since: performance.now(), air: false, gen: A.gen }; A.link.send(Proto.ptt(false)); render();
  // Relu à chaque appui : la ligne a pu changer sur le poste, et la fréquence d'émission n'est pas toujours celle d'écoute.
  const st = decodeStatus(await ask(Proto.STATUS, 700)), r = st && A.ptt === s ? await ask([5], 700) : null; if (A.ptt !== s) return;
  const no = why => { A.ptt = null; say(why); }, tx = txOf(r), l = st && st.lines[st.sel]; if (!l || !tx || s.gen !== A.gen) return no('La radio ne répond pas : pas d’émission');
  const was = shown.lines[shown.sel], moved = A.unsure || shown.sel !== st.sel || !was || was.hz !== l.hz || was.kind !== l.kind || was.number !== l.number, aim = aimOf(st), id = aim + ',' + tx, where = `${mhz(tx)} MHz${tx !== l.hz ? `, écoute sur ${mhz(l.hz)}` : ''}`; onStatus(st); if (A.ptt !== s) return;
  if (st.fn === 5) return no('La radio balaie : arrêtez d’abord le scan');
  if (A.real && !A.txOk) { A.ptt = null; return dialog('Émettre avec la vraie radio ?', `Ligne ${LAB[st.sel]} : la radio émettra sur ${where}, tant que vous tenez le bouton. Antenne ou charge fictive branchée, sur une fréquence où vous y êtes autorisé.\n\nValable jusqu’à la fin de cette connexion.`, 'Autoriser', () => { A.txOk = true; A.agreed = id; A.unsure = false; say('Émission permise : tenez le bouton PTT'); }); }
  if (moved || tx !== l.hz && A.agreed !== id) { A.agreed = id; A.unsure = false; return no(`Ligne ${LAB[st.sel]} : émission sur ${where}. Réappuyez pour émettre.`); }
  // Relu une dernière fois après la fréquence d'émission : les deux lectures doivent parler de la même ligne et du même canal.
  const again = decodeStatus(await ask(Proto.STATUS, 700)); if (A.ptt !== s) return; if (!again || aimOf(again) !== aim || again.fn === 5) return no('La ligne vient de changer sur la radio : réappuyez');
  s.since = performance.now(); s.sel = st.sel; s.hz = l.hz; s.tx = tx; s.aim = aim; A.link.send(Proto.ptt(true)); pttWatch(s);
  s.timer = setInterval(() => { const t = performance.now() - s.since; if (!A.link || s.gen !== A.gen) return pttStop(); if (t > 29500) return pttCut('Émission coupée après 30 s'); if (!s.air && t > 2500) return pttCut('La radio n’émet pas : ' + whyNoTx()); if (s.air && performance.now() - A.seen > 1800) return pttCut('Plus de nouvelles de la radio : émission coupée'); A.link.send(Proto.ptt(true)); }, 200); render();
}
const whyNoTx = () => { const l = A.snap && A.snap.lines[A.snap.sel]; return l && l.rxOnly ? 'ce canal est en écoute seule' : l && l.mode ? 'pas d’émission en ' + ['FM', 'AM', 'USB'][l.mode] : 'émission refusée sur cette fréquence'; };
function pttStop() { const s = A.ptt; if (!s) return; clearInterval(s.timer); A.ptt = null; if (A.link) { A.link.send(Proto.ptt(false)); A.link.send(Proto.ptt(false)); } render(); }
function pttCut(why) { if (A.ptt) pttStop(); say(why); }

// ------------------------------------------------------------------ spectre
/** État lu dans l'appli Spectrum : { view: 0 courbe, 1 saisie ou 2 vue fixe ; f } ou null si elle est fermée. */
async function specView() { const r = await ask([6], 800); return r && r.length === 24 && r[1] === 0 ? { view: r[3], f: u32(r, 8) * 10 } : null; }
/** Ferme l'appli Spectrum de la radio, depuis n'importe laquelle de ses vues. Rend vrai quand c'est fait. */
async function closeSpectrum() {
  const gen = A.gen; let s = null;
  for (let i = 0; i < 8 && gen === A.gen; i++) { s = decodeStatus(await ask(Proto.STATUS, 800)); if (s && !s.spectrum) return true; await ask([0x0B, 2, Proto.KEYS.EXIT], 800); await wait(350); }
  return false;
}
async function openSpectrum() {
  if (notHere('Spectre')) return;
  go('spectrum'); Object.assign(A, { frame: null, chosen: null, fall: [], hold: [], axis: null, specWhy: '', want: null, turning: false, typing: false }); const gen = A.gen, me = A.spec = {}, mine = () => me === A.spec && gen === A.gen && A.link;
  if (A.leaving) await A.leaving; if (!mine()) return;
  let s = decodeStatus(await ask(Proto.STATUS, 800));
  // Déjà ouverte : surtout pas F + 5, dont le 5 ouvrirait la saisie de fréquence.
  if (s && s.spectrum) { for (let i = 0; i < 5 && mine(); i++) { const v = await specView(); if (v && v.view === 0) break; if (v) await ask([0x0B, 2, Proto.KEYS.EXIT]); await wait(300); } }
  else if (mine()) { A.link.send(Proto.key(Proto.KEYS.F)); await wait(350); if (!mine()) return; A.link.send(Proto.key(5)); }
  const from = performance.now();
  while (mine()) {
    if (A.typing) { await wait(200); continue; }      // la demande est renouvelée même pendant un réglage, sinon la radio arrête d'envoyer
    const r = await ask([0x0B, 1], 800); if (!mine()) return;
    A.specWhy = A.frame || performance.now() - from < 4000 ? '' : r ? 'Le spectre ne s’est pas ouvert : l’appli Spectrum est-elle installée dans la radio ?' : 'La radio ne répond pas.';
    if (A.frame && !specLive() && !A.turning) { const v = await specView(); if (mine() && v && v.view) await ask([0x0B, 2, Proto.KEYS.EXIT]); }      // quelqu'un a ouvert une autre vue sur le poste
    specPaint(); await wait(A.frame && specLive() ? 2000 : 500);
  }
}
function leaveSpectrum() { if (A.call?.where === 'Spectre') finishCall(); A.spec = null; A.frame = null; A.want = null; if (!A.link) return; A.leaving = (async () => { await ask([0x0B, 0], 800); await closeSpectrum(); A.leaving = null; })(); }
const specLive = () => !!A.frame && performance.now() - A.frameAt < 1500;
function onSpectrum(r) {
  const f = decodeSpectrum(r); if (!f || A.page !== 'spectrum') return; const p = A.frame;
  if (!p || p.start !== f.start || p.step !== f.step || p.steps !== f.steps) { A.fall = []; A.hold = []; A.axis = null; if (A.chosen !== null && !A.want && !A.turning && f.index(A.chosen) === null) A.chosen = null; }
  noteSpectrumCall(f);
  A.frame = f; A.frameAt = performance.now(); A.hold = f.levels.map((d, i) => Math.max((A.hold[i] ?? -200) - .25, d ?? -200));
  if (p && !f.listening && Math.sign(f.pos - p.pos) !== A.dir) { A.dir = Math.sign(f.pos - p.pos); A.fall.unshift(f.levels); A.fall.length = Math.min(A.fall.length, 60); }
  specPaint(); drawSpectrum();
}
/** Point montré : celui touché ; sinon le signal sur lequel la radio s'est arrêtée ; sinon le plus fort au-dessus du seuil ; sinon aucun. */
function specIndex(f) {
  if (A.chosen !== null) return f.index(A.chosen); if (f.listening) return f.index(f.peak);
  let b = null; A.hold.forEach((d, i) => { if (f.levels[i] !== null && d >= f.threshold && (b === null || d > A.hold[b])) b = i; }); return b;
}
const specHz = f => { const i = specIndex(f); return i === null ? null : A.chosen === null && f.listening ? f.peak : Math.round(f.hz(i) / 10) * 10; };

// --- Réglages du spectre. La radio n'offre que des touches qui tournent en rond et ne traite qu'une touche à la fois :
// la page retient ce qu'on veut, appuie, regarde l'image suivante, et recommence jusqu'à l'obtenir.
const SP_STEPS = [10, 100, 500, 1000, 2500, 5000, 6250, 8330, 10000, 12500, 15000, 20000, 25000, 50000, 100000], SP_POINTS = [16, 32, 64, 128];
const khz = hz => hz >= 1e6 ? String(+(hz / 1e6).toFixed(3)).replace('.', ',') + ' MHz' : String(+(hz / 1e3).toFixed(2)).replace('.', ',') + ' kHz';
const specNow = () => { const f = A.frame, w = A.want || {}; return f ? { step: w.step ?? SP_STEPS.indexOf(f.step), points: w.points ?? SP_POINTS.indexOf(f.steps) } : null; };
async function specPress(key, done, ms = 1600) {
  const r = await ask([0x0B, 2, key], 800); if (!r || r[1]) return false; const end = performance.now() + ms;
  while (performance.now() < end) { await wait(40); if (A.frame && performance.now() - A.frameAt < 300 && done(A.frame)) return true; if (!A.spec) return false; }
  return false;
}
function specWant(what) {
  if (!specLive() && !A.turning) return; const f = A.frame; A.want = Object.assign(A.want || { mid: A.chosen ?? f.start + f.span / 2 }, what); specPaint(); if (!A.turning) specWork();
}
async function specWork() {
  const me = A.spec; A.turning = true; let bad = 0, why = '';
  const same = () => me === A.spec && A.link;
  while (A.want && same() && bad < 4) {
    const f = A.frame, w = A.want, s = SP_STEPS.indexOf(f.step), n = SP_POINTS.indexOf(f.steps);
    if (w.points !== undefined && n !== w.points) { if (await specPress(4, g => g.steps !== f.steps)) bad = 0; else bad++; }
    else if (w.step !== undefined && s !== w.step) { if (await specPress(w.step > s ? 1 : 7, g => g.step !== f.step)) bad = 0; else bad++; }
    else if (w.auto !== undefined && f.manual === w.auto) { if (await specPress(10, g => g.manual !== f.manual)) bad = 0; else bad++; }
    else if (w.thr) { if (!f.manual) { if (!await specPress(10, g => g.manual)) bad++; continue; } const up = w.thr > 0; if (await specPress(up ? 14 : 15, g => g.threshold !== f.threshold, 700)) { bad = 0; } else bad++; w.thr -= up ? 1 : -1; }
    else if (w.move) {
      const up = w.move > 0, ok = await specPress(up !== !!A.flip ? 12 : 11, g => g.start !== f.start, 900), g = A.frame;
      if (!ok) { bad++; continue; } bad = 0; if (g.start > f.start !== up) { A.flip = !A.flip; w.move += up ? 1 : -1; } else w.move -= up ? 1 : -1; w.mid = undefined; if (A.chosen !== null && g.index(A.chosen) === null) A.chosen = null;
    }
    else if (w.mid !== undefined) {
      await wait(250); if (A.want !== w || w.points !== undefined && SP_POINTS.indexOf(A.frame.steps) !== w.points || w.step !== undefined && SP_STEPS.indexOf(A.frame.step) !== w.step) continue;      // on a encore appuyé entre-temps
      const g = A.frame, off = w.mid - (g.start + g.span / 2); if (Math.abs(off) < g.span / 8 && !w.exact || Math.abs(off) < g.step * .6) { w.mid = undefined; continue; }
      A.typing = true; const gone = await specGo(w.mid); A.typing = false; if (gone) { bad = 0; w.mid = undefined; } else bad += 2;
    }
    else A.want = null;
  }
  if (bad >= 4) { why = 'La radio n’a pas suivi ce réglage'; A.want = null; }
  A.turning = false; if (!same()) return; if (why) say(why); specPaint();
}
/** Centre le spectre sur [mid] : tape la fréquence de départ dans la radio, comme au clavier (touche 5, chiffres, MENU). */
async function specGo(mid) {
  const f = A.frame, lim = x => Math.max(18e6, Math.min(1.3e9 - f.span, x)), low = f.step < 2500, want = low ? mid : lim(mid - f.span / 2);
  let hz = Math.round(want / 10) * 10; if (!low) for (let k = 1; k <= f.steps / 16; k++) for (const c of [hz + k * f.step, hz - k * f.step]) if (lim(c) === c && String(c / 1e6).length < String(hz / 1e6).length && Math.abs(c - want) < f.span / 12) hz = c;
  const text = String(+(hz / 1e6).toFixed(5)), me = A.spec, hit = async k => { const r = await ask([0x0B, 2, k], 800); await wait(170); return me === A.spec && r && !r[1]; };
  if (!await hit(5)) return false; await wait(80); let v = await specView(); if (!v || !v.view) return false;
  for (const c of text) if (!await hit(c === '.' ? 14 : +c)) return false;
  await hit(10); await wait(120); v = await specView();
  if (!v || v.view || Math.abs(v.f - hz) > 10) { for (let i = 0; i < 12 && me === A.spec; i++) { v = await specView(); if (v && !v.view) break; await hit(Proto.KEYS.EXIT); } await ask([0x0B, 1]); return false; }
  const at = performance.now(); await ask([0x0B, 1]); while (me === A.spec && performance.now() - at < 2500 && !(A.frameAt > at && Math.abs((low ? A.frame.start + A.frame.span / 2 : A.frame.start) - hz) < 20)) await wait(40);
  return true;
}
function specAsk(err) {
  if (!specLive()) return; const typed = err ? A.input : '', f = A.frame;
  dialog('Centrer le spectre sur', err || 'Fréquence en MHz, de 18 à 1 300.', 'Aller', () => { const hz = parseMhz(A.input); if (!hz) return specAsk('Fréquence illisible ou hors limites. Exemple : 446,00625'); A.chosen = hz; specWant({ mid: hz, exact: true }); }, false, mhz(specHz(f) ?? Math.round((f.start + f.span / 2) / 10) * 10));
  const e = $('ask'); if (e) { e.inputMode = 'decimal'; e.value = typed; A.input = typed; }
}
function specNudge(d) { const f = A.frame; if (!specLive()) return; const i = specIndex(f) ?? f.n >> 1, k = Math.max(0, Math.min(f.n - 1, i + d)); A.chosen = Math.round(f.hz(k) / 10) * 10; specPaint(); drawSpectrum(); }
/** Un doigt n'est pas précis au point près : on prend le plus fort des points voisins s'il dépasse nettement. */
function specTouch(x) {
  const f = A.frame; if (!f) return; const i = Math.max(0, Math.min(f.n - 1, Math.floor(x * f.n))), r = Math.round(f.n / 50); let b = i;
  for (let k = Math.max(0, i - r); k <= Math.min(f.n - 1, i + r); k++) if (f.levels[k] !== null && A.hold[k] >= f.threshold && A.hold[k] > A.hold[b]) b = k;
  A.chosen = Math.round(f.hz(b) / 10) * 10; specPaint(); drawSpectrum();
}
/** L'écran reste en place : seuls les textes changent, 20 fois par seconde, sans toucher aux boutons. */
function specPaint() {
  if (A.page !== 'spectrum' || !$('sp-f')) return; const f = A.frame, live = specLive(), on = live || A.turning, set = (id, t) => { const e = $(id); if (e.textContent !== t) e.textContent = t; }, off = (id, v) => { const e = $(id); if (e.disabled !== v) e.disabled = v; }, show = (id, v) => { const e = $(id); if (e.hidden !== !v) e.hidden = !v; };
  const i = f ? specIndex(f) : null, hz = f ? specHz(f) : null, q = specNow(), dbm = v => '−' + Math.abs(Math.round(v)) + ' dBm';
  set('sp-f', hz === null ? f ? 'Aucun signal' : '—' : mhz(hz)); set('sp-u', hz === null ? '' : 'MHz'); set('sp-d', i !== null && f.levels[i] !== null ? dbm(f.levels[i]) : ''); set('sp-m', i !== null && A.hold[i] > -200 ? 'max ' + dbm(A.hold[i]) : '');
  set('sp-l', f ? mhz(f.start).slice(0, -2) : ''); set('sp-c', f ? mhz(f.start + f.span / 2).slice(0, -2) : ''); set('sp-r', f ? mhz(f.start + f.span).slice(0, -2) : '');
  set('sp-s', A.specWhy || (!f ? 'Ouverture du spectre sur la radio…' : A.turning ? 'Réglage en cours…' : !live ? 'Plus de nouvelles du spectre' : f.listening ? 'Arrêté sur ' + mhz(f.peak) + ' MHz' : A.chosen !== null ? 'Point choisi' : 'Balayage. Touchez la courbe.'));
  show('sp-go', live && f.listening); show('sp-x', A.chosen !== null);
  for (const id of ['sp-a', 'sp-b', 'sp-k']) off(id, !live || hz === null || A.turning); for (const id of ['sp-n1', 'sp-n2']) off(id, !live); for (const id of ['sp-v1', 'sp-v2', 'sp-j']) off(id, !on);
  const step = q && q.step >= 0 ? SP_STEPS[q.step] : f && f.step, pts = q && q.points >= 0 ? SP_POINTS[q.points] : f && f.steps;
  set('sp-w', f ? khz(step * pts) : '—'); set('sp-wn', f ? pts + ' points' : ''); set('sp-p', f ? khz(step) : '—'); set('sp-pn', 'entre deux points');
  off('sp-w1', !on || !q || q.points <= 0); off('sp-w2', !on || !q || q.points < 0 || q.points > 2); off('sp-p1', !on || !q || q.step <= 0); off('sp-p2', !on || !q || q.step < 0 || q.step > 13);
  set('sp-t', f ? dbm(f.threshold) : '—'); set('sp-tn', f ? f.manual ? 'réglé à la main' : 'automatique' : ''); off('sp-t1', !on); off('sp-t2', !on); off('sp-ta', !on || !f || !f.manual);
}
/** Cascade des balayages passés : fermée tant qu'on ne l'ouvre pas ; le choix est gardé. */
function specFall() { return A.fallOpen ?? (A.fallOpen = mem.get('fall', false)); }
function drawSpectrum() {
  const c = $('spec'), f = A.frame; if (!c || !f) return; const d = devicePixelRatio || 1, W = Math.round(c.clientWidth * d), H = Math.round(c.clientHeight * d); if (c.width !== W) c.width = W; if (c.height !== H) c.height = H;
  const g = c.getContext('2d'), st = getComputedStyle($('app')), col = v => st.getPropertyValue(v).trim(), fall = specFall(), h = fall ? H * .6 : H, x = W / f.n, wave = col('--wave'); g.setLineDash([]); g.clearRect(0, 0, W, H);
  // Échelle : suit le bruit lentement et s'agrandit d'un coup pour un signal fort, sans trembler à chaque image.
  const sorted = f.levels.filter(v => v !== null).sort((a, b) => a - b), floor = sorted[sorted.length >> 2] ?? -120, top = Math.max(f.threshold + 8, floor + 36, ...A.hold.map(v => v + 6)), ax = A.axis || (A.axis = { lo: floor - 8, hi: top });
  ax.lo += (floor - 8 - ax.lo) * .05; ax.hi += (top - ax.hi) * (top > ax.hi ? 1 : .03); const lo = ax.lo, hi = ax.hi, y = v => h - Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * (h - 4 * d);
  g.font = `${11 * d}px ${st.fontFamily}`; g.textBaseline = 'bottom'; for (let v = Math.ceil(lo / 20) * 20; v < hi; v += 20) { g.fillStyle = col('--bd'); g.fillRect(0, Math.round(y(v)), W, d); g.fillStyle = col('--mu'); if (y(v) > 15 * d) g.fillText('−' + Math.abs(v), 4 * d, y(v) - 1); }
  f.levels.forEach((v, i) => { const w = Math.max(d, x - Math.min(2 * d, x * .25)); if (v !== null) { g.fillStyle = v >= f.threshold ? `rgb(${wave})` : `rgba(${wave},.45)`; g.fillRect(i * x, y(v), w, h - y(v)); } if (A.hold[i] > -200) { g.fillStyle = col('--tx'); g.fillRect(i * x, y(A.hold[i]) - d, w, d); } });
  g.strokeStyle = '#C47A12'; g.lineWidth = 1.5 * d; g.setLineDash([6 * d, 5 * d]); g.beginPath(); g.moveTo(0, y(f.threshold)); g.lineTo(W, y(f.threshold)); g.stroke(); g.setLineDash([]);
  const t = h + 20 * d, row = (H - t) / 60; if (fall) { g.fillStyle = col('--bd'); g.fillRect(0, h + 2 * d, W, d); g.fillStyle = col('--mu'); g.textBaseline = 'top'; g.fillText(A.fall.length ? 'Cascade : balayage le plus récent en haut' : 'Cascade : se remplit quand la radio balaie', 4 * d, h + 5 * d); } if (fall) A.fall.forEach((l, r) => l.forEach((v, i) => { const a = v === null ? 0 : Math.max(0, Math.min(1, (v - lo - 8) / (hi - lo - 8))); if (a > .12) { g.fillStyle = `rgba(${wave},${Math.min(1, a * 1.4)})`; g.fillRect(i * x, t + r * row, x + .5, row + .5); } }));
  const i = specIndex(f); if (i !== null) { const m = (i + .5) * x; g.strokeStyle = g.fillStyle = col('--tx'); g.lineWidth = 2 * d; g.setLineDash(A.chosen === null ? [3 * d, 4 * d] : []); g.beginPath(); g.moveTo(m, 0); g.lineTo(m, H); g.stroke(); g.setLineDash([]); g.beginPath(); g.moveTo(m - 7 * d, 0); g.lineTo(m + 7 * d, 0); g.lineTo(m, 9 * d); g.fill(); }
}
async function tune(line) {
  const f = A.frame, hz = f && specHz(f); if (!specLive() || hz === null || A.turning) return; return setFreq(line, hz);
}
/** Met une fréquence libre sur une ligne : ferme l'appli de la radio au besoin, choisit la ligne, écrit, relit. */
async function setFreq(line, hz) {
  if (A.pickLine !== null) return say('Impossible pendant une émission ou un envoi');
  const done = await op(async () => {      // le verrou est pris avant tout : la demande reste attachée à cette radio
    A.pickLine = line; go('home'); if (A.leaving) await A.leaving; if (!await closeSpectrum()) return say('Fréquence non réglée : le spectre ne se ferme pas sur la radio');
    let why = refusal(await ask(Proto.select(line, 0xFFFE))), s, tx = hz; if (!why) why = refusal(await ask(Proto.freq(hz, line)));
    if (!why) { s = decodeStatus(await ask(Proto.STATUS)); const l = s && s.lines[line], d = await ask([5]); tx = txOf(d); if (!l || s.sel !== line || l.kind !== 1 || l.hz !== hz || !tx) why = 'la radio n’affiche pas la fréquence demandée'; }
    if (s) onStatus(s); else A.unsure = true; say(why ? 'Fréquence non réglée : ' + why : `Ligne ${LAB[line]} : ${mhz(hz)} MHz${tx !== hz ? '. Attention, émission sur ' + mhz(tx) + ' MHz' : ''}`);
  }); A.pickLine = null; render(); return done;
}

// ------------------------------------------------------------------ journal
function cancelLogRead(reset = false) {
  A.logJob = null; A.logBusy = false;
  if (reset) A.rlog = null;
}
function decodeRadioLog(r) {
  if (!r || r[0] !== 0x11 || r[1] !== 0 || ![5, 33].includes(r.length)) return null;
  const enabled = !!(r[2] & 1), slot = u16(r, 3);
  if (r.length === 5) return slot === 0xFFFF ? { enabled, row: null } : null;
  if (slot >= 1024) return null;
  const flags = r[13], tx = !!(flags & 1), on = !!(flags & 8), ch = u16(r, 11);
  const name = String.fromCharCode(...r.slice(19, 29)).match(/^[ -~]*/)[0].trim();
  return { enabled, row: { at: slot, on, tx, monitor: !!(flags & 4), hz: u32(r, 5) * 10, s: u16(r, 9),
    where: name ? name + (ch < 1024 ? ' (canal ' + (ch + 1) + ')' : '') : ch < 1024 ? 'Canal ' + (ch + 1) : 'Fréquence libre',
    m: tx || on || r[14] === 255 ? null : r[14], volts: on || r[15] === 255 ? null : 6 + r[15] / 100 } };
}
const logTitle = x => x.on ? 'Radio allumée ou journal remis en marche' : x.tx ? 'Émission' : x.monitor ? 'Écoute forcée' : 'Réception';
const logMeter = m => m <= 9 ? 'S' + m : 'S9 + ' + (m - 9) + ' dB';
const logDetail = x => x.on ? '' : [x.where, mhz(x.hz) + ' MHz', x.m == null ? '' : logMeter(x.m), x.tx && x.volts != null ? 'batterie ' + x.volts.toFixed(1).replace('.', ',') + ' V' : ''].filter(Boolean).join(' · ');
async function readLog(more = false) {
  if (A.page !== 'log') return;
  if (!A.link || A.waiting || A.ptt || A.op) { if (!more) A.rlog = []; if (A.rlog) A.rlog.error = 'Radio indisponible : reliez-la ou attendez la fin de l’opération.'; render(); return; }
  const gen = A.gen, link = A.link, mine = A.logJob = {}, list = more && A.rlog ? A.rlog : [];
  A.rlog = list; delete list.error; A.logBusy = true; render();
  const current = () => A.gen === gen && A.link === link && A.page === 'log' && A.logJob === mine && A.rlog === list;
  try {
    for (let i = 0; i < 30 && current() && !A.ptt && !A.op; i++) {
      const from = list.length ? list.at(-1).at : 0xFFFF, r = await ask([0x11, from & 255, from >> 8]);
      if (!current()) return;
      const d = decodeRadioLog(r);
      if (!d) { list.error = 'Journal non lu · ' + (refusal(r) || 'réponse incomplète'); break; }
      list.enabled = d.enabled;
      if (!d.row || list.some(x => x.at === d.row.at)) { list.end = true; break; }
      list.push(d.row);
      if (list.length >= 1024) { list.end = true; break; }
    }
  } finally { if (current()) { A.logBusy = false; render(); } }
}
async function enableRadioLog() {
  if (A.logBusy || !A.link || A.ptt || A.op || A.rlog?.enabled !== false) return;
  const gen = A.gen, s = byRadio('RfLog');
  const ok = await op(async () => { const why = await write(s, 1, null); if (why) { say('Journal non mis en marche : ' + why); return false; } return true; });
  if (ok && A.gen === gen && A.page === 'log' && A.rlog) await readLog();
}
function clearCallLog() {
  const prefix = callPrefix(), records = recentCalls(), keys = records.map(c => c.storageKey).filter(Boolean);
  if (!keys.length) return say('Aucun appel enregistré');
  dialog('Effacer le journal des appels ?', `${keys.length} appel(s) de ce journal seront supprimés. Le journal de la radio, les autres données et le journal technique ne sont pas touchés.`, 'Effacer', () => {
    if (prefix !== callPrefix()) return say('La liaison a changé : aucun appel effacé');
    for (const key of keys) { try { localStorage.removeItem(key); } catch (_) {} }
    A.calls = recentCalls(); say('Journal des appels actualisé');
  }, true);
}
const callDate = d => new Date(d).toLocaleDateString('fr-FR', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
const callDuration = c => Math.max(1, Math.round((c.end - c.at) / 1000)) + ' s';
function logText(callsOnly) {
  const t = d => new Date(d).toLocaleString('fr-FR'), calls = ['JOURNAL DES APPELS', ...A.calls.map(c => `${t(c.at)} · ${c.tx ? 'Émission' : c.who || 'Réception'} · ${c.where} · ${callHz(c)} · ${callDuration(c)}`)];
  const out = ['UV-Kx OPS · ' + t(Date.now()), `${A.real ? A.port?.label || 'Radio' : 'Simulation'} · ${A.modelName} · ${A.fw}`, '', ...calls];
  if (!callsOnly) out.push('', 'DANS LA RADIO' + (A.rlog ? A.rlog.end ? '' : ' (lecture incomplète)' : ' (pas lu : ouvrez « Dans la radio » avant d’exporter)'), ...(A.rlog || []).map(x => [logTitle(x), logDetail(x), x.on ? '' : x.s + ' s'].filter(Boolean).join(' · ')), '', 'DERNIÈRES TRAMES DE CETTE SESSION', ...(typeof lines !== 'undefined' ? lines.map(x => x.join(' ')) : []));
  return out.join('\r\n');
}
async function exportLog(callsOnly = false) {
  const gen = A.gen, link = A.link, list = A.rlog;
  if (!callsOnly && list && !list.end && !list.error && !A.logBusy) {
    say('Lecture du reste du journal…');
    for (let k = 0; k < 35 && gen === A.gen && A.page === 'log' && A.rlog === list && !list.end && !list.error; k++) {
      const n = list.length; await readLog(true); if (list.length === n) break;
    }
  }
  if (gen !== A.gen || link !== A.link || A.page !== 'log' || A.rlog !== list) return;
  saveFile(callsOnly ? 'appels-uvkx.txt' : 'journal-uvkx.txt', new Blob([logText(callsOnly)], {type:'text/plain;charset=utf-8'}));
}
function logShare() {
  sheet('Exporter', '<button class="btn main wide" data-a="logexport:1">Journal des appels uniquement</button><button class="btn wide" data-a="logexport:0">Rapport complet (appels, radio et trames)</button>');
}

// ------------------------------------------------------------------ écrans
function lineText(i) {
  const l = A.snap && A.snap.lines[i]; if (!l) return { freq: '—', title: A.waiting || 'Ligne inconnue', where: '', power: '—', cells: ['—', '—', '—', '—', '—', '—'] };
  const m = l.kind === 0, pw = l.rxOnly ? 'Écoute seule' : powerLabel(l.power, A.model);
  return { freq: mhz(l.hz), title: m ? A.names[l.number] || 'Canal ' + l.number : l.kind === 2 ? 'Météo' : 'Fréquence libre', where: m ? 'Canal ' + l.number : 'Hors canal', power: pw, rx: l.rx.type, tx: l.tx.type,
    cells: [pw, toneText(l.rx), toneText(l.tx), ['Large', 'Étroite', 'Étroite +'][l.width] || '—', ['FM', 'AM', 'USB'][l.mode] || '—', l.list === 0 ? 'Aucune' : l.list === 25 ? 'Toutes' : 'Liste ' + l.list] };
}
function activity(i) { const s = A.snap; if (!s) return ['', 0]; const lv = s.sigLine === i && s.dbm !== null ? Math.max(0, Math.min(9, Math.trunc((s.dbm + 93) / 6) + 9)) : 0;
  return s.fn === 1 && s.sel === i ? ['ÉMISSION', 0] : s.fn === 2 && s.src === i ? [(A.heard && A.heard.live ? A.heard.who : 'Reçoit') + ' · S' + lv, lv] : s.fn === 5 ? [s.spectrum ? 'Spectre' : s.sel === i ? 'Balayage' : 'Silence', 0] : ['Silence', 0]; }
const sel = i => !!A.snap && A.snap.sel === i;
const strip = () => `<div class="strip">${[0, 1].map(i => { const t = lineText(i); return `<button data-a="pick:${i}" class="${sel(i) ? 'on' : ''}" aria-pressed="${sel(i)}"><span class="tag">${LAB[i]}</span><span><b>${t.freq}</b><small>${esc(t.title)} · ${esc(t.power)}</small></span></button>`; }).join('')}</div>`;
/** Bandeau toujours visible : à quoi la page est reliée, quel modèle, quelle ligne ; et la banque là où l'on écrit. */
function modeBar() {
  const on = A.link && A.snap && !A.waiting, kind = !on ? 'off' : A.real ? 'real' : 'sim', write = /^(sec:|chan|lib:|configs|backups|team|crew)/.test(A.page), b = bank(), lost = A.waiting || 'Radio non connectée';
  const right = [A.modelName && A.modelName.replace('UV-', ''), on && 'ligne ' + LAB[A.snap.sel], on && write && 'CFG ' + (b || 'M')].filter(Boolean).join(' · ');
  return `<div id="notice-top"><button id="mode" class="${kind}" data-a="link" aria-label="Liaison : ${esc((A.real ? A.port.label : 'Simulation') + (on ? '' : ', ' + lost) + ', ' + right)}. Changer de radio"><i class="dot ${on ? '' : 'off'}"></i><b>${esc(A.real ? A.port.label : 'Simulation')}</b><span>${esc(on ? right : lost)}</span></button></div>`;
}
function powerButtonAttrs(line) {
  return `data-power-line="${line}" aria-haspopup="dialog" title="Appui long pour choisir la puissance"`;
}
function pttButton() {
  const hint = lite() ? 'PTT par le câble ou le boîtier' : 'Maintenir pour émettre, relâcher pour écouter';
  const state = A.ptt ? A.ptt.air ? 'ÉMISSION' : 'Demande…' : 'PTT';
  const detail = lite() ? 'Câble / boîtier' : 'Maintenir';
  return `<button id="ptt" class="ptt ${lite() ? 'dim' : ''} ${A.ptt ? A.ptt.air ? 'air' : 'ask' : ''}" title="${hint}" aria-label="${A.ptt ? state : hint}"><b>${state}</b>${A.ptt ? '' : `<small>${detail}</small>`}</button>`;
}
const headOf = (small, big, right = '', showLines = true) => `<div><div class="row"><button class="rnd" data-a="back" aria-label="Revenir">${icon('back')}</button><div class="grow"><div class="s mu">${esc(small)}</div><h1 class="title">${esc(big)}</h1></div>${right}</div>${showLines ? strip() : ''}</div>`;
const info = (t, a, label) => `<div class="info"><span class="grow">${esc(t)}</span>${a ? `<button class="btn" data-a="${a}">${label}</button>` : ''}</div>`;
const item = (a, left, b, small, right) => `<button class="it" data-a="${a}">${left}<span class="grow"><strong>${esc(b)}</strong><small>${esc(small)}</small></span>${right}</button>`;
/** Une ligne de réglage et, à sa droite, l'aide du menu (aidemenus.js). L'ouvrir ne change rien au réglage ni à la place dans la liste. */
const withAide = (radio, row) => AIDE_MENUS[radio] ? `<div class="ih">${row}<button class="ii" data-a="aide:${esc(radio)}" aria-label="Aide : ${esc(radio)}"><i>i</i></button></div>` : row;
/** Lignes ajoutées à un thème du menu (plus.js). */
const EXTRA = {};
/** Menus sans réglage direct, à montrer aussi par numéro et dans la recherche (plus.js). */
let MORE = () => [];
const PAGES = {
  channelpick: channelPickerPage,
  home() {
    const on = A.snap && !A.waiting, card = i => { const t = lineText(i), [doing, lv] = activity(i), R = ['Power', t.rx >= 2 ? 'RxDCS' : 'RxCTCS', t.tx >= 2 ? 'TxDCS' : 'TxCTCS', 'W/N', 'Mode', 'ChList'], N = ['Puissance', (t.rx >= 2 ? 'DCS' : 'CTCSS') + ' reçu', (t.tx >= 2 ? 'DCS' : 'CTCSS') + ' émis', 'Bande', 'Modulation', 'Balayage'];
      return `<div class="card ${sel(i) ? 'on' : ''}"><button class="top" data-a="pick:${i}" aria-pressed="${sel(i)}"><span class="tag">${LAB[i]}</span><span>${esc(t.title)}</span><span class="s mu">${t.title === t.where ? '' : esc(t.where)}</span></button><div class="freq-row"><button class="f" data-a="pick:${i}" aria-pressed="${sel(i)}" aria-label="Sélectionner la ligne ${LAB[i]}, ${t.freq} mégahertz"><b>${t.freq}</b><span class="mu">MHz</span><i>${esc(doing)}</i></button><button class="freq-edit" data-a="freq:${i}" aria-label="Modifier la fréquence de la ligne ${LAB[i]}" title="Modifier la fréquence">${icon('edit')}</button></div><div class="lv">${[...Array(9)].map((_, n) => `<u class="${n < lv ? 'on' : ''}"></u>`).join('')}</div><div class="cells">${R.map((r, n) => `<button data-a="cell:${i}:${r}"${r === 'Power' ? ' ' + powerButtonAttrs(i) : ''}><small>${N[n]}</small><b>${esc(t.cells[n])}</b></button>`).join('')}</div></div>`; };
    return { head: homeToolbar() + '<div class="logo">UV-Kx OPS</div>',
      view: (A.problem ? info(A.problem) : '') + `<div class="cards">${card(0)}${card(1)}</div><div class="g4 quick"><button class="btn" data-a="call">Appel</button><button class="btn ${A.snap && A.snap.fn === 5 && !A.snap.spectrum ? 'main' : ''} ${lite() ? 'dim' : ''}" data-a="scan">Scan</button><button class="btn ${window.inStealth && inStealth() ? 'main' : ''}" data-a="stealth" data-light-toggle="stealth" aria-pressed="${typeof stealthState==='function' ? stealthState() ?? 'mixed' : 'mixed'}">Furtif<small class="quick-state">${typeof lightBadge==='function'?lightBadge('stealth').text:'À vérifier'}</small></button><button class="btn" data-a="go:cuts">Raccourcis</button></div>
<div class="g4">${[['list', 'Canaux', 'go:channels'], ['bars', 'Spectre', 'spectrum'], ['team', 'Équipe', 'go:team'], ['radio', 'Écran radio', 'go:screen']].map(([i, n, a]) => `<button class="short ${lite() && (a === 'spectrum' || a === 'go:screen') ? 'dim' : ''}" data-a="${a}">${icon(i)}${n}</button>`).join('')}</div>`,
      foot: `<div class="row dashboard-foot"><button class="short" data-a="go:log">${icon('list')}Journal</button>${pttButton()}</div>` };
  },
  menu() {
    const q = A.query.trim(), plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, ''), list = settingsOf(A.model);
    const row = (s, two) => withAide(s.radio, item(`go:sec:${s.sec}:${s.p}`, `<b style="width:44px;font-size:20px">${numOf(s)}</b>`, s.name, two, `<b style="max-width:130px;text-align:right;font-size:15px">${esc(A.values[s.p] == null ? isAction(s) ? 'Choisir' : '…' : labelOf(s, A.values[s.p], A.model))}</b>`));
    const hits = q ? list.filter(s => /^\d+$/.test(q) ? String(numOf(s)).startsWith(q) : plain(s.name).includes(plain(q)) || plain(s.radio).includes(plain(q))) : null, own = MORE().filter(s => q && (/^\d+$/.test(q) ? String(s.num[A.model]).startsWith(q) : plain(s.name + ' ' + s.radio).includes(plain(q))));
    const body = hits ? hits.length + own.length ? `<div class="list two">${hits.map(s => row(s, CAT.sections.find(x => x.id === s.sec).name)).join('')}${own.map(s => s.row).join('')}</div>` : info('Aucun réglage trouvé. Essayez le nom affiché par la radio, par exemple « Sql ».')
      : `<div class="seg"><button data-a="bynum:0" class="${A.byNum ? '' : 'on'}">Par thème</button><button data-a="bynum:1" class="${A.byNum ? 'on' : ''}">Par numéro</button></div>` + (A.byNum ? `<div class="list two">${[...list.map(s => [numOf(s), row(s, s.radio)]), ...MORE().filter(s => s.num[A.model] != null).map(s => [s.num[A.model], s.row])].sort((a, b) => a[0] - b[0]).map(x => x[1]).join('')}</div>`
        : A.tiles ? `<div class="tiles">${CAT.sections.map(s => `<button data-a="go:sec:${s.id}">${icon(s.icon)}<span><strong>${s.name}</strong><br><small class="mu">${s.set.filter(x => list.includes(x)).length} réglages</small></span></button>`).join('')}</div>`
        : `<div class="list two">${CAT.sections.map(s => item('go:sec:' + s.id, `<span class="ic">${icon(s.icon)}</span>`, s.name, s.sum, icon('next'))).join('')}</div>`) + `<div class="list">${item('go:configs', `<span class="ic">${icon('save')}</span>`, 'Mes configurations', 'Enregistrer ou rappeler vos réglages', icon('next'))}</div>`;
    return { head: headOf(pageTrail.at(-1)?.from==='prefs' ? 'Paramètres · ' + A.modelName : A.modelName, 'Menu de la radio'), view: `<div class="row"><input class="q" id="q" data-i="query" aria-label="Chercher un réglage" placeholder="Un nom ou un numéro : bip, 38…" value="${esc(A.query)}"><button class="btn" data-a="tiles" aria-label="${A.tiles ? 'Liste' : 'Tuiles'}">${icon(A.tiles ? 'list' : 'tiles')}</button></div>${body}` };
  },
  sec(id) {
    const sec = CAT.sections.find(s => s.id === id), L = A.snap ? LAB[A.snap.sel] : '', l = A.snap && A.snap.lines[A.snap.sel];
    const known = settingsOf(A.model), rows = sec.set.filter(s => known.includes(s)).map(s => { const k = kindOf(s, A.model), v = A.values[s.p], txt = v == null ? isAction(s) ? 'Choisir' : A.loading ? '…' : 'Non disponible' : labelOf(s, v, A.model), open = A.open === s.p && (v != null || isAction(s)), num = `<span class="num">${numOf(s)}</span>`, mid = h => `<span class="grow"><strong>${esc(s.name)}</strong><small>${esc(s.radio)}${h && s.help ? '<br>' + esc(s.help) : ''}</small></span>`;
      if (k.s) return withAide(s.radio, `<button class="it" data-pos="${s.p}" data-a="set:${s.p}:${v ? 0 : 1}" role="switch" aria-checked="${!!v}">${num}${mid(1)}<b>${txt}</b><span class="sw ${v ? 'on' : ''}"></span></button>`);
      if (k.r) return withAide(s.radio, `<div data-pos="${s.p}"><div class="it">${num}${mid(1)}<b style="font-size:18px" id="rv${s.p}">${txt}</b></div>${v == null ? '' : `<div class="rg"><input type="range" aria-label="${esc(s.name)}" data-r="${s.p}" min="${k.r[0]}" max="${k.r[1]}" value="${v}"></div>`}</div>`);
      if (k.n !== undefined) return withAide(s.radio, `<button class="it" data-pos="${s.p}" data-a="chnum:${s.p}">${num}${mid(1)}<span class="val">${txt}${icon('next')}</span></button>`);
      const ft = s.radio === 'SetFnt';
      return withAide(s.radio, `<button class="it" data-pos="${s.p}" data-a="open:${s.p}" aria-expanded="${open}">${num}${mid(0)}<span class="val">${esc(txt)}${icon(open ? 'up' : 'down')}</span></button>`) + (open ? `<div class="opts ${ft ? 'ft' : ''}">${s.help ? `<p>${esc(s.help)}</p>` : ''}<div class="sc">${k.c.map(([x, n]) => `<button data-a="set:${s.p}:${x}" class="${x === v ? 'on' : ''}">${ft ? `<span class="grow"><span style="font-size:14px">${x + 1} · ${esc(n)}</span><canvas data-font="${x}" width="112" height="26" style="width:224px;height:52px"></canvas></span>` : `<span class="grow">${esc(n)}</span>`}${x === v ? icon('check') : ''}</button>`).join('')}</div></div>` : ''); }).join('');
    return { head: headOf('Menu de la radio', sec.name, '<button class="btn" data-a="go:home">Quitter</button>'),
      view: (A.problem ? info(A.problem, 'reload', 'Relire') : '') + (id === 'safe' ? info('Mêmes réglages que sur la radio, avec une confirmation avant de les appliquer.') : sec.set.some(s => s.line) && L ? info((id === 'freq' ? `Vous réglez la ligne ${L}.` : id === 'tx' ? `La puissance est celle de la ligne ${L}.` : `« PTT ID » est celui de la ligne ${L}.`) + ' Touchez l’autre fréquence, en haut, pour changer de ligne.' + (l && l.kind === 0 ? ` Le canal ${l.number} est enregistré à chaque choix.` : '')) : '') + `<div class="list">${rows}${EXTRA[id] ? EXTRA[id]() : ''}</div>` };
  },
  configs() { const c = configs(); return { head: headOf('Menu de la radio', 'Mes configurations'), view: `<button class="btn main" style="width:100%" data-a="saveconf">Enregistrer les réglages actuels</button>` + (c.length ? `<div class="list">${c.map((x, i) => `<div class="it"><span class="grow"><strong>${esc(x.name)}</strong><small>${new Date(x.date).toLocaleDateString('fr-FR')} · ${MODELS[x.model]}</small></span><button class="btn" data-a="recall:${i}">Rappeler</button><button class="btn" data-a="delconf:${i}" aria-label="Supprimer ${esc(x.name)}">✕</button></div>`).join('')}</div>` : info('Aucune configuration pour l’instant.')) + info('« Rappeler » applique aussitôt la configuration à la radio, et peut être annulé. Les réglages de ligne et les réglages protégés n’en font pas partie.') }; },
  channels() {
    const c = seen(), D = A.draft, ids = Object.keys(c).map(Number).sort((a, b) => a - b), q = A.cq.trim().toLowerCase(), lists = [...new Set(ids.map(i => c[i][27]))].filter(x => x > 0 && x < 25).sort((a, b) => a - b);
    const F = [['all', 'Tous'], ['tx', 'Émission'], ['rx', 'Écoute seule'], ['named', 'Avec nom'], ...lists.map(x => ['l' + x, 'Liste ' + x])], show = ids.filter(i => { const e = Rec.edit(c[i]), f = A.filter; return (f === 'all' || (f === 'named' ? !!e.name.trim() : f === 'rx' ? e.rxOnly || e.mode : f === 'tx' ? !e.rxOnly && !e.mode : e.list === +f.slice(1) || e.list === 25)) && (!q || e.name.toLowerCase().includes(q) || String(i + 1) === q || mhz(e.hz).includes(q.replace('.', ','))); });
    return { head: headOf(A.read > 0 && A.read < 1024 ? `Lecture ${A.read} / 1 024…` : `${ids.length} sur 1 024`, 'Canaux', `<button class="btn" data-a="newchan" ${A.read < 1024 ? 'disabled' : ''}>Nouveau</button>`),
      view: `<input class="q" id="cq" data-i="cq" aria-label="Chercher un canal" placeholder="Nom, numéro ou fréquence" value="${esc(A.cq)}"><div class="chips">${F.map(([k, n]) => `<button data-a="filter:${k}" class="${A.filter === k ? 'on' : ''}">${n}</button>`).join('')}</div><div class="g2 tools"><button class="btn" data-a="go:lib">Bibliothèque</button><button class="btn" data-a="go:backups">Sauvegardes</button><button class="btn" data-a="storeline" ${A.read < 1024 ? 'disabled' : ''}>Enregistrer la ligne</button><button class="btn" data-a="draft" ${A.read < 1024 || D ? 'disabled' : ''}>Préparer un lot</button></div>` + savedLots() + (D && A.lot.failed ? info('Le navigateur ne peut pas garder ce lot après fermeture. Gardez cette page ouverte.') : '') + (D ? `<div class="info"><span class="grow"><b>${Object.keys(D).length} changement${Object.keys(D).length > 1 ? 's' : ''} préparé${Object.keys(D).length > 1 ? 's' : ''}</b>, rien n’est encore dans la radio.</span></div><div class="g2" style="margin:8px 0 0"><button class="btn" data-a="draftoff" ${A.op ? 'disabled' : ''}>Abandonner</button><button class="btn main" data-a="draftsend" ${Object.keys(D).length && !A.op ? '' : 'disabled'}>Vérifier et envoyer</button></div>` : '') +
        (show.length ? `<div class="list two">${show.map(i => { const e = Rec.edit(c[i]), at = k => A.snap && A.snap.lines[k] && A.snap.lines[k].kind === 0 && A.snap.lines[k].number === i + 1; return `<div class="it" style="padding-right:10px"><button class="grow row" data-a="go:chan:${i}" aria-label="Modifier le canal ${i + 1}"><b class="mu" style="width:34px">${i + 1}</b><span class="grow"><strong>${esc(e.name || 'Sans nom')}${D && D[i] ? ' · préparé' : ''}</strong><small>${mhz(e.hz)} · ${e.rxOnly || e.mode ? 'écoute seule' : powerLabel(e.power, A.model)}${e.rx ? ' · ' + toneLabel(e.rx) : ''}</small></span></button>${[0, 1].map(k => `<button class="ab ${at(k) ? 'on' : ''}" data-a="place:${i}:${k}" aria-label="Mettre sur la ligne ${LAB[k]}">${LAB[k]}</button>`).join('')}</div>`; }).join('')}</div>` : info(A.read === 1024 ? 'Aucun canal trouvé.' : 'Lecture des canaux dans la radio…')) + `<button class="btn" style="width:100%;margin-top:10px" data-a="rechans">Relire la radio</button>` };
  },
  lib(n) {
    const what = c => `${mhz(c.hz)} · ${['FM', 'AM', 'USB'][c.mode]} · ${c.rxOnly || c.mode ? 'écoute seule' : 'émission permise'}${c.tx ? ' · ' + c.tx : ''}`, quiet = p => p.ch.every(c => c.rxOnly || c.mode);
    if (n === undefined) return { head: headOf('Canaux', 'Bibliothèque'), view: `<p class="mu s" style="padding:4px 2px 10px">Listes prêtes à ajouter à la radio, les mêmes que dans l’appli Android. Rien n’est écrasé.</p><div class="list two">${BIB.map((p, i) => item(`go:lib:${i}`, '', p.title, `${p.ch.length} ${p.ch.length > 1 ? 'canaux' : 'canal'}${quiet(p) ? ' · écoute seule' : ''}`, icon('next'))).join('')}</div>` };
    const p = BIB[+n], off = A.libOff || [], left = p.ch.length - off.length, ready = A.read === 1024;
    return { head: headOf('Bibliothèque', p.title), view: (p.warn ? `<div class="info"><span>${esc(p.warn)}</span></div>` : '') + `<div class="list two">${p.ch.map((c, i) => `<button class="it" data-a="libpick:${i}" aria-pressed="${!off.includes(i)}"><span class="tick ${off.includes(i) ? '' : 'on'}">${off.includes(i) ? '' : icon('check')}</span><span class="grow"><strong>${esc(c.name)}</strong><small>${esc(what(c))}</small></span></button>`).join('')}</div><p class="s mu" style="padding:12px 2px">Source : ${esc(p.source)}</p>`, foot: `<label class="fld"><span><b>Placer à partir du canal</b><small class="mu s">Dans des places libres</small></span><input id="libfrom" data-i="libFrom" inputmode="numeric" value="${esc(A.libFrom ?? '101')}"></label><button class="btn main" style="width:100%;margin-top:6px" data-a="libadd:${n}" ${ready && left && !A.pending ? '' : 'disabled'}>${A.pending ? 'Ajout en cours…' : ready ? `Ajouter ${left} ${left > 1 ? 'canaux' : 'canal'} à la radio` : 'Lecture des canaux de la radio…'}</button>` };
  },
  chan(n, copy) {
    const i = +n, r = copy ? copy.chans[i] : A.chans && seen()[i], over = copy ? copy.name : 'Canaux', model = copy && copy.model != null ? copy.model : A.model; if (!r) return { head: headOf(over, 'Canal ' + (i + 1)), view: info('Ce canal est vide.') }; const e = Rec.edit(r), so = (f, o, v) => `<select data-f="${f}" id="f-${f}">${o.map(([x, t]) => `<option value="${x}" ${x == v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`, f = (n, c, h = '') => `<label class="fld"><span><b>${n}</b>${h ? `<small class="mu s">${h}</small>` : ''}</span>${c}</label>`, tones = [...Array(259)].map((_, v) => [v, toneLabel(v)]);
    const names = scanListNames(copy?.b?.image);
    const listOptions = [[0, 'Aucune'], ...Array.from({length:24}, (_, k) => {
      const n = k + 1;
      return [n, 'Liste ' + n + (names[n] ? ' · ' + names[n] : '')];
    }), [25, 'Toutes les listes']];
    const txHz = e.hz + (e.dir === 1 ? e.shift : e.dir === 2 ? -e.shift : 0);
    const details = '<section class="box"><h2>Informations du canal</h2>' +
      '<p>Émission · ' + (e.rxOnly || e.mode ? 'Écoute seule' : mhz(txHz) + ' MHz') + '</p>' +
      '<p>Verrou canal occupé (BCL) · ' + ((r[12] & 32) ? 'Oui' : 'Non') + '</p>' +
      '<p>TX Lock (plan de bandes) · ' + (Rec.lock(r) ? 'Oui' : 'Non') + '</p>' +
      '<details><summary>Octets des paramètres</summary><code>' + hex(r.slice(0,16)) + '</code></details></section>';
    return { head: headOf(over, 'Canal ' + (i + 1)), view: `<div class="info where"><span><b>${copy ? 'Sauvegarde' : A.draft ? 'Lot préparé' : 'Radio'}</b> · ${copy ? 'une copie, gardée ici. Ni la radio ni la sauvegarde d’origine ne changent.' : A.draft ? 'rien n’est écrit dans la radio avant « Envoyer », dans Canaux.' : 'chaque changement est enregistré aussitôt, puis relu.'}</span></div>` + `<div class="list">` + f('Nom', `<input data-f="name" id="f-name" maxlength="10" value="${esc(e.name)}">`, '10 caractères au plus') + (copy ? '' : f('Numéro du canal', `<input id="f-move" data-move="${i}" inputmode="numeric" value="${i + 1}">`, 'Changer le numéro déplace le canal')) + f('Pas de fréquence', `<select id="f-step" data-step="${i}">${STEP_ENUM.map((x, k) => [x, k]).sort((a, b) => a[0] - b[0]).map(([x, k]) => `<option value="${k}" ${k === r[14] ? 'selected' : ''}>${String(x / 1000).replace('.', ',')} kHz</option>`).join('')}</select>`) + f('Fréquence', `<input data-f="hz" id="f-hz" inputmode="decimal" value="${mhz(e.hz)}">`, 'En MHz') +
      f('Puissance', so('power', [[0, 'Selon SetPwr'], ...CAT.powers[model].map((w, k) => [k + 1, w])], e.power)) + f('Largeur de bande', so('narrow', [[0, 'Large'], [1, 'Étroite']], +e.narrow)) + f('Modulation', so('mode', [[0, 'FM'], [1, 'AM'], [2, 'USB']], e.mode)) + f('Sous-canal reçu', so('rx', tones, e.rx)) + f('Sous-canal émis', so('tx', tones, e.tx)) + f('Liste de balayage', so('list', listOptions, e.list)) +
      f('Décalage relais', so('dir', [[0, 'Aucun'], [1, '+'], [2, '−']], e.dir)) + (e.dir ? f('Valeur du décalage', `<input data-f="shift" id="f-shift" inputmode="decimal" value="${mhz(e.shift)}">`, `Émission sur ${mhz(e.dir === 1 ? e.hz + e.shift : e.hz - e.shift)}`) : '') + `<button class="it" data-a="rxonly:${i}" role="switch" aria-checked="${e.rxOnly}"><span class="grow"><strong>Écoute seule</strong><small>Bloque l’émission sur ce canal.</small></span><span class="sw ${e.rxOnly ? 'on' : ''}"></span></button></div>` + details + `<button class="btn bad" style="width:100%;margin-top:16px" data-a="${copy ? 'copydel' : 'erase'}:${i}">Effacer ce canal ${copy ? 'de la copie' : A.draft ? 'dans le lot' : 'de la radio'}</button>` };
  },
  spectrum() {
    const B = (id, n, a, c = '', l = '') => `<button class="btn ${c}" id="${id}" data-a="${a}" ${l ? `aria-label="${l}"` : ''} disabled>${n}</button>`;
    const row = (name, id, less, more) => `<div class="stp"><span class="nm">${name}</span>${B(`sp-${id}1`, '−', less, '', name + ' moins')}<span class="sv"><b id="sp-${id}"></b><small id="sp-${id}n"></small></span>${B(`sp-${id}2`, '+', more, '', name + ' plus')}</div>`;
    return { head: headOf(A.real ? 'Mesuré par la radio' : 'Signaux simulés', 'Spectre', `<button class="btn" id="sp-fall" data-a="spfall" aria-expanded="${specFall()}">Cascade ${specFall() ? '▴' : '▾'}</button>`), view: `<div class="spec"><div class="box"><div class="spt"><button class="big" data-a="spask" aria-label="Centrer le spectre sur une fréquence"><b id="sp-f"></b><span id="sp-u" class="mu"></span>${icon('edit')}</button><span class="lv2"><b id="sp-d"></b><small id="sp-m" class="mu"></small></span></div>
<canvas id="spec" class="${specFall() ? 'fall' : ''}" aria-label="Spectre. Toucher pour choisir une fréquence"></canvas><div class="ax s mu"><span id="sp-l"></span><span id="sp-c"></span><span id="sp-r"></span></div><div class="stat"><span id="sp-s" class="s"></span><button class="lnk" id="sp-x" data-a="spclear" hidden>Lâcher le point</button><button class="btn main" id="sp-go" data-a="spgo" hidden>Reprendre</button></div>
<div class="nav">${B('sp-v1', '◀◀', 'spmove:-1', '', 'Plage plus basse')}${B('sp-n1', '◀', 'spnudge:-1', '', 'Point précédent')}${B('sp-k', 'Centrer', 'spmid')}${B('sp-n2', '▶', 'spnudge:1', '', 'Point suivant')}${B('sp-v2', '▶▶', 'spmove:1', '', 'Plage plus haute')}</div></div>
<div class="box"><div class="g3" style="margin:0">${B('sp-a', 'Mettre sur A', 'tune:0')}${B('sp-b', 'Mettre sur B', 'tune:1')}${B('sp-j', 'Ignorer', 'spskip')}</div>${row('Largeur', 'w', 'spset:points:-1', 'spset:points:1')}${row('Pas', 'p', 'spset:step:-1', 'spset:step:1')}<div class="thr">${row('Seuil', 't', 'spthr:-1', 'spthr:1')}${B('sp-ta', 'Auto', 'spauto', '', 'Seuil automatique')}</div></div></div>` };
  },
  screen() {
    return {
      head: headOf(A.modelName, 'Écran radio', '', false),
      view: `<div class="scr mirror"><div class="box">${lcdBox()}</div>
        <div class="old">${topKeys()}${padKeys()}</div></div>`
    };
  },
  log() {
    const t = d => new Date(d).toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'}), row = (b, s, r) => `<div class="it"><span class="grow"><strong>${esc(b)}</strong><small>${esc(s)}</small></span><b>${esc(r)}</b></div>`;
    const tabs = `<div class="seg"><button data-a="logtab:0" class="${A.rlog ? '' : 'on'}">Dans cette page</button><button data-a="logtab:1" class="${A.rlog ? 'on' : ''}">Dans la radio</button></div>`;
    let body;
    if (A.rlog) {
      const list = A.rlog;
      body = info(list.error || (A.logBusy ? 'Lecture dans la radio…' : list.enabled === false ? 'Le journal du poste est arrêté.' : list.length ? 'Le plus récent en haut. La radio ne connaît pas l’heure.' : 'Aucun appel enregistré dans la radio.'));
      if (list.length) body += `<div class="list">${list.map(x => row(logTitle(x), logDetail(x), x.on ? '' : x.s + ' s')).join('')}</div>`;
      if (!A.logBusy && list.enabled === false && !list.error) body += '<button class="btn main wide" data-a="logen">Mettre le journal en marche</button>';
      body += `<div class="g2"><button class="btn" data-a="logtab:1" ${A.logBusy ? 'disabled' : ''}>Relire</button>${!list.end && list.length ? `<button class="btn" data-a="logmore" ${A.logBusy ? 'disabled' : ''}>Lire la suite</button>` : ''}</div>`;
    } else {
      const rx = A.calls.filter(c=>!c.tx).length, tx=A.calls.length-rx; let day='';
      body=info(A.calls.length ? `${rx} réception(s) · ${tx} émission(s) · Le plus récent en haut` : 'Aucun appel enregistré dans cette page.');
      body += `<div class="list">${A.calls.map(c=>{const d=callDate(c.at), h=d!==day?`<h3 class="log-day">${esc(d)}</h3>`:''; day=d; return h+row((c.tx?'Émission':c.who||'Réception')+' · '+t(c.at), `${c.where} · ${callHz(c)}${c.dbm != null ? ' · '+Math.round(c.dbm)+' dBm':''}`, callDuration(c));}).join('')}</div>`;
    }
    return {head:headOf('UV-Kx OPS','Journal','<button class="btn" data-a="logout">Exporter</button>'), view:tabs+body, foot: A.rlog ? '' : '<div class="g2"><button class="btn" data-a="logclear">Effacer les appels</button><button class="btn" data-a="go:logtechnical">Technique</button></div>'};
  },
  logtechnical() {
    return {head:headOf('Journal','Technique','<button class="btn" data-a="logtechout">Exporter</button>'),view:info('Dernières trames de cette session, les plus récentes en haut.')+`<div class="list">${typeof lines !== 'undefined' ? lines.slice().reverse().map(x=>`<div class="it"><span class="grow"><strong>${esc(x[0]+' '+x[1])}</strong><small>${esc(x[2])}</small></span></div>`).join('') : ''}</div>`};

  }
};
const noticeBar = $('bar');
function renderNotice(page) {
  const menu = ['menu', 'sec', 'configs', 'rgb'].includes(page);
  $('app').classList.toggle('radio-menu', menu);
  const bottom = menu && A.noticePage === A.page;
  const dock = $(bottom ? 'notice-bottom' : 'notice-top');
  if (dock && noticeBar.parentElement !== dock) dock.append(noticeBar);
  const message = esc(A.notice || '');
  const copy = bottom ? `<span class="notice-copy">${message}</span>` :
    `<button type="button" class="notice-read" data-a="readnotice" title="${message}" aria-haspopup="dialog"><span>${message}</span></button>`;
  paint('bar', message ? copy + (A.undo ? '<button class="notice-undo" data-a="undo">Annuler</button>' : '') : '');
}
function render() {
  camouflage(); $('app').dataset.theme = A.theme; const [p, arg] = A.page.split(':'), x = PAGES[p](arg), typing = document.activeElement && $('view').contains(document.activeElement) && (/INPUT|SELECT/.test(document.activeElement.tagName) || (p==='callers' && document.activeElement.matches('textarea[data-names]'))) ? document.activeElement : null;
  paint('head', (p === 'home' ? '' : (p === 'screen' || p === 'map') ? homeToolbar() : modeBar()) + x.head);
  if (typing && typing.dataset.i && painted.view !== x.view) { const at = typing.selectionStart, id = typing.id; paint('view', x.view); const e = $(id); if (e) { e.focus(); try { e.setSelectionRange(at, at); } catch (_) {} } }
  else if (!typing || typing.type === 'range' && !held) { const list = document.querySelector('.opts .sc'), y = list && list.scrollTop, before = painted.view; paint('view', x.view); if (before !== painted.view) { const l = document.querySelector('.opts .sc'), on = l && l.querySelector('.on'); if (l) l.scrollTop = y != null ? y : on ? on.offsetTop - l.offsetTop - 96 : 0; fonts(); } }
  paint('foot', x.foot || ''); renderNotice(p); paint('over', A.dialog || ''); modal();
  if (p === 'spectrum') { specPaint(); drawSpectrum(); } if (window.drawSet) drawSet();
  if ((p === 'screen' || p === 'home') && typeof refreshKeyLabels === 'function') refreshKeyLabels();
  if (p === 'map') mapPaint();
}
function fonts() { document.querySelectorAll('canvas[data-font]').forEach(c => { const g = c.getContext('2d'); g.fillStyle = getComputedStyle(c).color; Lcd.small(g, 1, 0, 'ABCDabcd', +c.dataset.font); Lcd.big(g, 0, 10, '446,00625', +c.dataset.font); }); }
/** Fenêtre ouverte : tout le reste est hors d'atteinte, souris et clavier, et le curseur est dedans. Fermée : il revient où il était. */
let opener = null, modalHtml = '';
function modal() {
  const open = !!A.dialog; if (open && A.ptt) pttStop();
  const now = document.activeElement, mark = e => e && e !== document.body && !e.closest('#over') ? e.id ? '#' + e.id : e.dataset.a ? `[data-a="${CSS.escape(e.dataset.a)}"]` : e.dataset.b ? `[data-b="${CSS.escape(e.dataset.b)}"]` : null : null;
  if (open && !modalHtml) opener = mark(now);
  for (const id of ['head', 'view', 'foot', 'bar', 'bench']) $(id).inert = open;
  if (open && modalHtml !== A.dialog) { const d = $('over').querySelector('.dlg'); if (d) { d.tabIndex = -1; (d.querySelector('input') || d.querySelector('button:not(.bad)') || d).focus(); } }
  if (!open && modalHtml && opener) { const e = document.querySelector(opener); if (e) e.focus({ preventScroll: true }); opener = null; }
  modalHtml = open ? A.dialog : '';
}
function dialog(t, text, ok, then, bad, input, more = '', initial = '') { A.input = initial; A.then = then; A.dialog = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(t)}"><h2>${esc(t)}</h2><p>${esc(text)}</p>${input !== undefined ? `<input class="q" id="ask" data-i="input" placeholder="${esc(input)}" value="${esc(initial)}" autocomplete="off">` : ''}${more}<div class="g2"><button class="btn" data-a="no">Annuler</button><button class="btn ${bad ? 'bad' : 'main'}" data-a="yes">${esc(ok)}</button></div></div>`; held = false; render(); const e = $('ask'); if (e) e.focus(); }
function sheet(t, rows) { A.dialog = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(t)}"><h2>${esc(t)}</h2>${rows}<button class="btn" data-a="no">Fermer</button></div>`; render(); }

const noBrowser = what => what === 'bt' ? 'Ce navigateur ne sait pas parler au Bluetooth. Utilisez Chrome ou Edge, sur ordinateur ou Android.' : 'Ce navigateur ne sait pas ouvrir un câble USB. Utilisez Chrome ou Edge, sur ordinateur ou Android.';
const ANDROID = /Android/.test(navigator.userAgent);
/** Le port existe mais refuse de s'ouvrir : presque toujours un autre programme qui le tient. */
function portHelp(e) {
  const b = (a, n, c = '') => `<button class="btn ${c}" data-a="${a}">${n}</button>`, ok = !e.port || e.port.startsWith('36B7');
  sheet('Le port de la radio ne s’ouvre pas', (ok ? `<p>Il est sans doute déjà pris par un autre programme.\n\n1. Si la radio affiche le spectre ou une autre appli, sortez-en avec EXIT.\n2. Fermez ${ANDROID ? 'l’appli UV-Kx OPS (retirez-la des applis récentes)' : 'UV Studio et tout autre onglet ou logiciel relié à la radio, y compris un second onglet de cette page'}.\n3. Débranchez le câble, éteignez la radio, rallumez-la, rebranchez.\n4. Réessayez.</p>` : `<p>Le port choisi (${esc(e.port)}) n’est pas celui d’une radio Quansheng. C’est un port de l’ordinateur, le boîtier ou un autre appareil.\n\nSi la radio n’apparaît pas dans la liste, l’ordinateur ne la voit pas : elle doit être allumée, et branchée directement à lui avec un câble de données, pas au boîtier.</p>`) +
    `<p class="s mu">Détail : ${esc(e.name + ' · ' + e.message + (e.port ? ' · ' + e.port : ''))}</p>` + b('plug:usb', 'Réessayer', 'main') + (ANDROID && UsbCable.ok ? b('plug:direct', 'Essayer en USB direct') : '') + b('plug:all', 'Voir tous les ports'));
}
// Deux onglets ne peuvent pas tenir la même radio. Celui qui la veut choisit d'abord l'appareil ; l'autre la lui prête alors, et ne la perd
// que si la liaison aboutit. En cas d'échec ou d'abandon, elle lui revient. Jamais pendant une émission.
const TABS = typeof BroadcastChannel === 'function' ? new BroadcastChannel('uvkx') : null, TAB = Math.random().toString(36).slice(2);
/** Famille de liaison : un onglet au câble et un autre au boîtier ne se gênent pas. */
const linkKind = p => p instanceof RelayBox ? 'bt' : p instanceof NativeRadio ? 'nat' : 'usb';
let lent = null; const asked = { on: '', seen: 0, free: 0, no: false };
async function takeBack(why) {
  const l = lent; if (!l) return; lent = null; clearTimeout(l.t); if (A.real) return;
  try { const p = await l.port.again(); if (A.real) return void p.close(); connect(p, true); say(why); } catch (e) { if (!A.real) { connect(Sim, false); say(why + ' La radio n’a pas pu être reprise : reliez-la de nouveau'); } }
}
if (TABS) TABS.onmessage = async e => {
  const m = e.data || {}; if (m.from === TAB) return; const tell = t => TABS.postMessage({ t, from: TAB, to: m.from });
  if (m.to && m.to !== TAB) return;
  if (m.t === 'prend') {
    if (!A.real || APK || linkKind(A.port) !== m.kind) return; if (A.ptt || A.op) return tell('occupé');
    tell('vu'); const port = A.port; newGen(); A.real = false; A.snap = null; A.waiting = 'Un autre onglet demande la radio…'; lent = { to: m.from, port, t: setTimeout(() => takeBack('L’autre onglet n’a pas répondu.'), 90000) }; render(); await port.close(); tell('libre');
  }
  if (m.t === 'pris' && lent && lent.to === m.from) { clearTimeout(lent.t); lent = null; connect(Sim, false); sheet('Radio reprise par un autre onglet', `<p>Une autre page UV-Kx OPS vient de prendre la radio. Celle-ci repasse en simulation.</p><button class="btn main" data-a="plug:usb">La reprendre ici</button>`); }
  if (m.t === 'rends' && lent && lent.to === m.from) takeBack('L’autre onglet n’a pas pris la radio : elle est revenue ici.');
  if (asked.on) { if (m.t === 'vu') asked.seen++; if (m.t === 'libre') asked.free++; if (m.t === 'occupé') asked.no = true; }
};
/** Demande aux autres onglets de prêter la radio ; faux si l'un d'eux émet ou écrit. */
async function borrow(kind) { if (!TABS) return true; Object.assign(asked, { on: kind, seen: 0, free: 0, no: false }); TABS.postMessage({ t: 'prend', from: TAB, kind }); const pause = ms => new Promise(r => setTimeout(r, ms)); await pause(250); for (let k = 0; k < 40 && asked.free < asked.seen && !asked.no; k++) await pause(100); asked.on = ''; return !asked.no; }
/** Le boîtier s'affiche dans la liste mais raccroche : il ne connaît pas encore cet appareil, ou il est pris par un autre. */
function boxHelp(e) {
  sheet('Le boîtier refuse la connexion', `<p>Il n’accepte un nouvel appareil que si vous l’autorisez, et un seul à la fois.\n\n1. Déconnectez l’appli Android du boîtier, ou coupez le Bluetooth du téléphone.\n2. Maintenez le bouton BOOT du boîtier 3 secondes, jusqu’au clignotement violet.\n3. Réessayez dans les 2 minutes et acceptez la demande d’association.\n\nÀ faire une seule fois par appareil. S’il était déjà associé, oubliez « K1 Relais » dans les réglages Bluetooth, puis recommencez.</p><p class="s mu">Détail : ${esc(e.name + ' · ' + e.message)}</p><button class="btn main" data-a="plug:bt">Réessayer</button>`);
}
function natHelp(e) {
  sheet('Radio non connectée en Bluetooth', `<p>1. Il faut un UV-K10 Pro avec le firmware 0.95.044 ou plus.\n2. Sur la radio : MENU, puis BlueTh sur ON.\n3. Fermez l’appli KISS BT et déconnectez tout autre téléphone.\n4. Si la radio n’est pas dans la liste, affichez tous les appareils.</p><p class="s mu">Détail : ${esc(e.name + ' · ' + e.message)}</p><button class="btn main" data-a="plug:nat">Réessayer</button><button class="btn" data-a="plug:natall">Voir tous les appareils</button>`);
}
async function plug(what) {
  if (what === 'app') { A.dialog = null; render(); return appPlug(); }
  const K = what === 'bt' ? RelayBox : what === 'nat' || what === 'natall' ? NativeRadio : what === 'direct' ? UsbCable : Cable, kind = what === 'bt' ? 'bt' : what.startsWith('nat') ? 'nat' : 'usb';
  A.dialog = null; render(); if (!K.ok) return say(noBrowser(what)); if (A.op) return say('Un envoi est en cours : réessayez ensuite');
  let old = null, asking = false;
  try {
    const dev = await K.pick(what === 'all' || what === 'natall');      // tant que rien n'est choisi, aucune liaison n'est touchée, ni ici ni dans un autre onglet
    if (A.op || A.ptt) return say('Impossible pour l’instant, réessayez'); if (!await borrow(kind)) { TABS.postMessage({ t: 'rends', from: TAB }); return say('La radio émet ou enregistre depuis un autre onglet : réessayez ensuite'); } asking = true;
    if (A.real) { old = A.port; newGen(); A.real = false; A.snap = null; A.waiting = 'Changement de liaison…'; render(); await old.close(); await new Promise(r => setTimeout(r, 400)); }
    if (what === 'bt') { showProgress('Connexion au boîtier… Acceptez l’association si l’ordinateur la demande.'); }
    const p = await K.from(dev); if (TABS) TABS.postMessage({ t: 'pris', from: TAB }); lent = null; connect(p, true); return say(p.label + ' connecté');
  } catch (e) {
    if (asking && TABS) TABS.postMessage({ t: 'rends', from: TAB });
    // Échec après avoir quitté une liaison qui marchait : on y revient
    if (old && linkKind(old) !== kind && !A.real) try { const p = await old.again(); connect(p, true); plugFail(e, what); if (!A.dialog) say(`${p.label} gardé : ${e.message}`); return; } catch (_) { /* plus là non plus */ }
    plugFail(e, what);
  }
}
/** Dit pourquoi la liaison n'a pas abouti, et quoi faire. */
function plugFail(e, what) {
  if (!A.link && !lent) connect(Sim, false); if (e.name === 'NotFoundError' && !e.step && what !== 'nat') return what === 'usb' && SerialCable.ok ? sheet('Aucune radio choisie', `<p>Si la liste était vide : radio allumée ? câble de données, pas seulement de charge ?</p><button class="btn main" data-a="plug:usb">Réessayer</button><button class="btn" data-a="plug:all">Voir tous les ports</button>`) : say('Aucun appareil choisi'); if (what.startsWith('nat') && e.name !== 'SecurityError' && e.name !== 'NotAllowedError' || what === 'nat' && e.name === 'NotFoundError') return natHelp(e); if (what === 'bt' && e.name !== 'SecurityError' && e.name !== 'NotAllowedError') return boxHelp(e); if (e.step || e.name === 'NetworkError' || e.name === 'InvalidStateError') return portHelp(e); say(e.name === 'SecurityError' || e.name === 'NotAllowedError' ? 'Accès refusé. Dans Claude, la page reste en simulation : ouvrez-la à son adresse internet, dans Chrome.' : 'Connexion impossible : ' + (e.message || e.name));
}
const ACT = {
  pickmemory:l=>openChannelPicker(+l), usememory:(i,r)=>chooseStoredChannel(+i,r), pickretry:()=>readChannels(true),
  readnotice() { if (A.notice) sheet('Message de la console', `<p>${esc(A.notice)}</p>`); },
  aide(radio) {
    const h = AIDE_MENUS[radio], s = byRadio(radio), m = s && s.num[A.model] != null ? s : MORE().find(x => x.radio === radio); if (!h || !m) return; const n = m.num[A.model], t = (k, x) => x ? `<h3>${k}</h3><p>${esc(x)}</p>` : '';
    sheet(`${n} · ${m.name}`, `<div class="am"><p class="mu s">Affiché « ${esc(radio)} » sur la radio</p>${t('À quoi ça sert', h.w)}${t('Quand l’utiliser', h.q)}${h.v ? `<h3>Ce que changent les valeurs</h3><dl>${h.v.map(([x, y]) => `<div><dt>${esc(x)}</dt><dd>${esc(y)}</dd></div>`).join('')}</dl>` : ''}${t('Pour débuter', h.c)}${h.a ? `<p class="at"><b>Attention.</b> ${esc(h.a)}</p>` : ''}</div>`);
  },
  go: (...p) => { A.dialog = null; if (p[0] === 'screen' && notHere('Écran et touches')) return; const pos = p[0] === 'sec' ? +p[2] || 0 : 0; openPageFromLink(p[0] === 'sec' ? 'sec:' + p[1] : p.join(':'), pos, ['go', ...p].join(':')); }, back: () => { if (A.page==='channelpick') return cancelChannelPicker(); if (returnFromLink()) return; const to = (A.page.startsWith('sec:') || A.page === 'configs' ? 'menu' : A.page.startsWith('chan:') || A.page === 'lib' || A.page === 'backups' ? 'channels' : A.page.startsWith('lib:') ? 'lib' : A.page.startsWith('bkchan:') ? 'bkview:' + A.copyId : A.page.startsWith('bkview:') ? 'backups' : /^(night|box|help)$/.test(A.page) ? 'prefs' : A.page === 'rgb' ? 'sec:screen' : A.page.startsWith('crew:') || A.page === 'callers' || A.page === 'map' ? 'team' : A.page.startsWith('cut:') ? 'cuts' : A.page.startsWith('help:') ? 'help' : 'home'); go(to); $('view').scrollTop = places[to] || 0; }, pick: i => pick(+i), freq: i => askFreq(+i),
  async cell(i, r) { const s = byRadio(r); await pick(+i); if (A.snap && A.snap.sel === +i) openPageFromLink('sec:' + s.sec, s.p, 'cell:' + i + ':' + r); }, open: p => { A.open = A.open === +p ? 0 : +p; render(); }, set: (p, v) => choose(byPos(+p), +v), bynum: n => { A.byNum = n === '1'; mem.set('byNum', A.byNum); render(); }, tiles: () => { A.tiles = !A.tiles; A.byNum = false; mem.set('tiles', A.tiles); render(); }, reload: () => { A.problem = null; A.values = {}; load(); },
  chnum(p) { const s = byPos(+p), k = kindOf(s, A.model); dialog(title(s), 'Numéro du canal, de 1 à 1 024.' + (k.n != null ? ' Vide : aucun.' : ''), 'Enregistrer', () => { const t = (A.input || '').trim(); if (!t && k.n != null) return choose(s, k.n); const n = +t; n >= 1 && n <= 1024 && Number.isInteger(n) ? choose(s, n - 1) : say('Numéro de canal de 1 à 1 024'); }, false, A.values[s.p] < 1024 ? String(A.values[s.p] + 1) : ''); },
  saveconf: saveConfig, recall: i => recall(configs()[i]), delconf: i => { const c = configs(), [x] = c.splice(+i, 1); mem.set('configs', c); say(`« ${x.name} » supprimée`, local(() => { mem.set('configs', [...configs(), x]); say('Configuration remise'); })); },
  lotresume: resumeLot,
  filter: f => { A.filter = f; render(); }, place: (i, l) => place(+i, +l), newchan: newChannel, libadd: n => addList(+n), libpick(i) { const o = A.libOff || []; A.libOff = o.includes(+i) ? o.filter(x => x !== +i) : [...o, +i]; render(); }, erase: i => eraseChannel(+i), rxonly: i => editField(+i, 'rxOnly'), rechans: () => A.draft ? say('Envoyez ou abandonnez d’abord les changements préparés') : readChannels(true), draft() { if (A.op) return say('Un envoi est en cours : réessayez ensuite'); newDraft(); say('Vos changements seront gardés ici jusqu’à « Envoyer »'); }, draftsend: reviewDraft, draftoff() { const d = A.draft; if (!d) return; if (A.op) return say('L’envoi est en cours : attendez la fin, puis abandonnez le reste'); const go2 = () => { if (A.op) return say('Un envoi est en cours'); dropDraft(); say('Changements abandonnés. Ce qui n’était pas envoyé ne le sera pas.'); }; Object.keys(d).length ? dialog('Abandonner les changements ?', 'Ce qui n’a pas encore été envoyé sera oublié.', 'Abandonner', go2, true) : go2(); },
  async call() { let v = A.values[44]; if (v === undefined) { const r = decodeSettings(await ask([0x0A, 1, 44]), [44]); v = r && r[44]; } if (v == null || v > 1023) return say('Canal d’appel inconnu : réglez-le dans Menu, Appels et codes'); place(v, A.snap ? A.snap.sel : 0); },
  scan() {
    if (notHere('Scan')) return; if (!A.link || !A.snap || A.locked || A.ptt || A.op) return say(A.locked || 'Impossible pour l’instant, réessayez'); const star = () => A.link && A.link.send(Proto.key(Proto.KEYS.STAR, true)), l = A.snap.lines[A.snap.sel]; if (A.snap.fn === 5 || !l || l.kind === 0) return star();
    sheet('Scan en mode fréquence', `<p>La ligne ${LAB[A.snap.sel]} est en fréquence libre : le scan y balaierait les fréquences, pas vos canaux.</p><button class="btn main" data-a="scanch">Passer sur un canal et scanner les canaux</button><button class="btn" data-a="scanf">Scanner les fréquences</button>`); ACT.scanf = () => { A.dialog = null; render(); star(); };
    ACT.scanch = async () => { A.dialog = null; render(); const sel = A.snap.sel, other = A.snap.lines[1 - sel]; let ch = A.chans ? +Object.keys(A.chans)[0] : other && other.kind === 0 ? other.number - 1 : null; if (ch === null || Number.isNaN(ch)) { for (let i = 0; i < 64 && ch === null; i++) { const f = await readRec(i, bank()); if (f && !Rec.empty(f)) ch = i; } } if (ch === null || Number.isNaN(ch)) return say('Aucun canal trouvé à scanner'); await place(ch, sel); if (A.snap && A.snap.lines[sel].kind === 0) { await wait(300); star(); } };
  }, stealth: () => toggleStealth(),
  spectrum: () => A.locked ? say(A.locked) : A.op || A.ptt ? say('Un envoi est en cours : réessayez ensuite') : A.link && A.rev ? openSpectrum() : say('Radio non connectée'), spask: () => specAsk(), spclear() { A.chosen = null; specPaint(); drawSpectrum(); }, spnudge: d => specNudge(+d), spmove(d) { const w = A.want || {}; A.chosen = null; if (!specLive() && !A.turning) return; A.want = Object.assign(w, { move: (w.move || 0) + +d, mid: undefined }); specPaint(); if (!A.turning) specWork(); },
  spset(k, d) { const q = specNow(); if (!q) return; const max = k === 'step' ? 14 : 3, v = q[k] + +d; if (q[k] >= 0 && v >= 0 && v <= max) specWant({ [k]: v }); }, spthr(d) { if (!specLive() && !A.turning) return; const w = A.want || {}; A.want = Object.assign(w, { thr: (w.thr || 0) + +d }); if (!A.turning) specWork(); }, spauto() { if (specLive()) { A.want = Object.assign(A.want || {}, { auto: true, thr: 0 }); if (!A.turning) specWork(); } },
  spmid() { const hz = A.frame && specHz(A.frame); if (hz != null) { A.chosen = hz; specWant({ mid: hz, exact: true }); } }, async spgo() { A.chosen = null; await ask([0x0B, 2, Proto.KEYS.DOWN]); },
  async spskip() { const f = A.frame; if (!specLive() || !f.listening) return say('Ignorer sert quand la radio s’arrête sur un signal : elle ne s’y arrêtera plus'); A.chosen = null; await ask([0x0B, 2, Proto.KEYS.F1]); say(`${mhz(f.peak)} MHz ignoré jusqu’au prochain changement de plage`); }, tune: l => tune(+l), logtab: n => n === '1' ? readLog() : (cancelLogRead(true), render()), logmore: () => readLog(true), logen: enableRadioLog, logout: logShare, logclear: clearCallLog, logexport: n => { A.dialog=null; render(); return exportLog(n === '1'); }, logtechout: () => saveFile('technique-uvkx.txt',new Blob([logText(false)],{type:'text/plain;charset=utf-8'})),
  undo() { const u = A.undo; if (!u) return; if (A.op) return say('Un envoi est déjà en cours', u); A.undo = null; if (u.local) return u(); if (u.gen !== A.gen) return say('La radio a changé : rien n’est annulé'); showProgress('Retour au réglage d’avant…'); op(u); }, no: () => { A.then = null; A.dialog = null; render(); }, yes: () => { const t = A.then; A.then = null; A.dialog = null; render(); if (t) t(); }, theme: t => { A.theme = t; mem.set('theme', t); for (const k in painted) delete painted[k]; render(); },
  link() { const b = (a, n, on) => `<button class="btn ${on ? 'main' : ''}" data-a="${a}">${n}</button>`; sheet('Quelle radio ?', `<p class="mu">Radio simulée, pour essayer sans risque</p><div class="g2" style="margin:0">${b('sim:0', 'UV-K10 Pro', !A.real && Sim.model === 0)}${b('sim:1', 'UV-K1', !A.real && Sim.model === 1)}</div><p class="mu">Vraie radio, firmware Fusion PTT 0.95.043 ou plus</p>${APK ? `${b('plug:app', 'Radio reliée à l’appli', A.real)}` : `<div class="g2" style="margin:0">${b('plug:usb', 'Câble USB', A.real && A.port.label.startsWith('Câble'))}${b('plug:bt', 'Boîtier Bluetooth', A.real && A.port.label.startsWith('Boîtier'))}</div><button class="btn ${lite() ? 'main' : ''}" data-a="plug:nat">Bluetooth de la radio (K10 Pro)</button><p class="s mu">Sans boîtier, réglages simples seulement. Allumez d’abord BlueTh dans le menu de la radio (0.95.044).</p>`}`); },
  sim: m => useSim(+m), plug, prefs: () => openPageFromLink('prefs', 0, 'prefs'), bench() { A.dialog = null; render(); $('bench').classList.add('open'); $('bench').scrollIntoView({ block: 'start' }); }
};
// Touches du poste : appui court au relâchement, appui long à 0,6 s, comme sur la radio.
let keyDown = null;
/** Mêmes conditions au doigt, à la souris et au clavier. */
function keyOk() { if (!A.link) return false; if (A.locked || A.op || A.ptt) { say(A.locked || (A.ptt ? 'Impossible pendant une émission' : 'Un envoi est en cours : réessayez ensuite')); return false; } return true; }
function keyStart(b) {
  if (A.keyHelp || !keyOk()) return;
  keyEnd(false);
  const press = keyDown = { b, k: Number(b.dataset.k), gen: A.gen, long: false };
  b.classList.add('down');
  press.t = setTimeout(() => {
    if (keyDown !== press || press.gen !== A.gen || !b.isConnected || A.dialog || !keyOk()) return;
    press.long = true;
    A.link.send(Proto.key(press.k, true));
    b.classList.add('long');
    buzz();
  }, 600);
}
function keyEnd(ok) {
  const press = keyDown;
  if (!press) return;
  keyDown = null; clearTimeout(press.t);
  press.b.classList.remove('down', 'long');
  if (ok && !press.long && press.gen === A.gen && press.b.isConnected && !A.dialog && keyOk())
    A.link.send(Proto.key(press.k));
}
ONGEN.push(() => keyEnd(false));
addEventListener('blur', () => keyEnd(false));
document.addEventListener('visibilitychange', () => { if (document.hidden) keyEnd(false); });
$('app').addEventListener('keydown', e => {
  const key = e.target.closest('.key');
  if (!key || !['Enter', ' '].includes(e.key)) return;
  e.preventDefault();
  if (e.repeat || A.keyHelp) return;
  if (keyOk()) A.link.send(Proto.key(+key.dataset.k));
});
$('app').addEventListener('keyup', e => {
  const key = e.target.closest('.key');
  if (key && A.keyHelp && ['Enter', ' '].includes(e.key)) { e.preventDefault(); radioKeyHelp(+key.dataset.k); }
});
$('app').addEventListener('click', e => {
  const key = e.target.closest('.key');
  if (key && A.keyHelp) radioKeyHelp(+key.dataset.k);
});
$('app').addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b || b.disabled) return; held = false; const [a, ...p] = b.dataset.a.split(':'); ACT[a](...p); });
$('app').addEventListener('input', e => { const t = e.target; if (t.dataset.i) { A[t.dataset.i] = t.value; if (t.dataset.i !== 'input') render(); } if (t.dataset.r) $('rv' + t.dataset.r).textContent = t.value; });
$('app').addEventListener('change', e => { const t = e.target; if (t.dataset.r) { t.blur(); choose(byPos(+t.dataset.r), +t.value); } if (t.dataset.f) { t.blur(); editField(+A.page.split(':')[1], t.dataset.f, t.value); } });
$('app').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'ask') ACT.yes(); if (e.key === 'Escape' && A.dialog) ACT.no(); if (e.key === ' ' && e.target.id === 'ptt' && !e.repeat) { e.preventDefault(); pttStart(); } });
addEventListener('keyup', e => { if (e.key === ' ' && A.ptt) { e.preventDefault(); pttStop(); } });
// Un appui en cours n'est jamais perdu : l'écran n'est pas redessiné tant que le doigt est posé.
addEventListener('pointerdown', e => { if (e.target.closest('#ptt')) { e.preventDefault(); if (e.button === 0 && e.isPrimary !== false) pttStart(); return; } if (e.target.closest('#spec')) { const r = e.target.getBoundingClientRect(); specTouch((e.clientX - r.left) / r.width); return; } const key = e.target.closest('.key'); if (key) keyStart(key); held = !!e.target.closest('#app'); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { keyEnd(n === 'pointerup' && e.target.closest && e.target.closest('.key') === (keyDown && keyDown.b)); pttStop(); setTimeout(() => { if (held) { held = false; render(); } }, 60); });
addEventListener('blur', pttStop); addEventListener('pagehide', () => { pttStop(); if (!A.link || !A.real) return; A.port.close(A.page === 'spectrum' || A.leaving ? Proto.command(0x0B, 2, Proto.KEYS.EXIT) : null); });
 document.addEventListener('visibilitychange', () => document.hidden && pttStop()); addEventListener('contextmenu', e => e.target.closest('#ptt') && e.preventDefault()); addEventListener('resize', () => drawSpectrum());
