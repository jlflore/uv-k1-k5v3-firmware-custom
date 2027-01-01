// Écrans repris de l'appli Android : sauvegardes des canaux, équipe, couleur de l'écran, code d'appel, thèmes camouflage.

// ------------------------------------------------------------------ sauvegardes des canaux
const b64 = { to: r => btoa(String.fromCharCode(...r)), from: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)) };
const backups = () => mem.get('backups', []);
/** Une sauvegarde ne garde que les canaux occupés : environ 40 caractères par canal. Rend faux si le navigateur n'a plus de place. */
function storeBackup(name, chans, more = {}) {
  const b = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name, date: Date.now(), model: A.model, fw: A.fw, bank: A.chBank ?? 0, sim: !A.real, ch: Object.entries(chans).map(([i, r]) => [+i, b64.to(r)]), ...more }, list = [b, ...backups()];      // aucune limite : une sauvegarde ne disparaît que si l'utilisateur la supprime
  mem.set('backups', list); return !!backups()[0] && backups()[0].id === b.id;
}
const backupId = b => b.id || 'd' + b.date, backupOf = id => backups().find(b => backupId(b) === id);
function saveChannels() {
  if (canRestore()) return say('Canaux pas encore lus dans la radio');
  dialog('Sauvegarder les canaux', `${Object.keys(A.chans).length} canaux seront gardés dans ce navigateur. Sous quel nom ?`, 'Sauvegarder', () => { const n = (A.input || '').trim() || 'Canaux du ' + new Date().toLocaleDateString('fr-FR'); storeBackup(n, A.chans) ? say(`« ${n} » sauvegardée dans ce navigateur`) : noRoom('Les canaux de la radio n’ont pas été sauvegardés.'); }, false, 'Partie de samedi…');
}
const CRC = (() => { const t = [...Array(256)].map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n >>> 0; }); return b => { let c = ~0; for (const x of b) c = t[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; }; })();
/** Fichier .k1r, le même que sur Android : un zip avec l'image de la mémoire (adresses du firmware) et sa fiche. */
function k1rWrite(b) {
  const img = new Uint8Array(0xA178); img.fill(0xFF, 0, 0x4000); for (let i = 0; i < 1024; i++) img[0x8000 + i * 2] = 7;
  for (const [i, s] of [...b.ch, ...(b.raw || [])]) { const r = b64.from(s);      // les fiches illisibles repartent telles quelles : elles restent signalées
    img.set(r.slice(0, 16), i * 16); img.set(r.slice(16, 26), 0x4000 + i * 16); img.set(r.slice(26, 28), 0x8000 + i * 2); }
  const meta = { format: 'K1 Remote mémoire v1', modele: (MODELS[b.model] || 'Modèle inconnu') + ' · page UV-Kx OPS, canaux seulement', poste: b.model, simulation: !!b.sim, firmware: b.fw || '', date: b.date, nom: b.name, banque: b.bank, zones: '0000-87FF (canaux, noms, attributs)', crc32: CRC(img) };
  const enc = new TextEncoder(), files = [['manifest.json', enc.encode(JSON.stringify(meta, null, 2))], ['memoire.bin', img], ['canaux.csv', enc.encode(k1rCsv(b))]], parts = [], dir = []; let at = 0;
  for (const [n, d] of files) {
    const name = enc.encode(n), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), crc = CRC(d);
    h.setUint32(0, 0x04034B50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, name.length, true); h.setUint16(12, 0x21, true);
    c.setUint32(0, 0x02014B50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, name.length, true); c.setUint32(42, at, true);
    parts.push(new Uint8Array(h.buffer), name, d); dir.push(new Uint8Array(c.buffer), name); at += 30 + name.length + d.length;
  }
  const size = dir.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054B50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
async function k1rRead(buf) {
  const d = new DataView(buf), bad = m => { throw new Error(m); }; let e = buf.byteLength - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054B50) e--; if (e < 0) bad('ce n’est pas une sauvegarde .k1r');
  const files = {}; let p = d.getUint32(e + 16, true);
  for (let n = d.getUint16(e + 10, true); n > 0; n--) {
    if (d.getUint32(p, true) !== 0x02014B50) bad('fichier abîmé'); const how = d.getUint16(p + 10, true), len = d.getUint32(p + 20, true), full = d.getUint32(p + 24, true), nl = d.getUint16(p + 28, true), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)), o = d.getUint32(p + 42, true), from = o + 30 + d.getUint16(o + 26, true) + d.getUint16(o + 28, true);
    if (full < 1e6 && (name === 'memoire.bin' || name === 'manifest.json')) { const raw = new Uint8Array(buf, from, len); files[name] = how === 0 ? raw.slice() : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  const img = files['memoire.bin'], form = files['manifest.json']; if (!img || img.length !== 0xA178 || !form) bad('sauvegarde incomplète'); let meta; try { meta = JSON.parse(new TextDecoder().decode(form)); } catch (e) { bad('fiche illisible'); }
  if (!String(meta.format || '').startsWith('K1 Remote mémoire')) bad('format inconnu'); if (meta.crc32 !== undefined && meta.crc32 !== CRC(img)) bad('sauvegarde abîmée (contrôle CRC)'); const ch = {}, odd = [], raw = [];
  for (let i = 0; i < 1024; i++) { const r = new Uint8Array(28); r.set(img.slice(i * 16, i * 16 + 16)); r.set(img.slice(0x4000 + i * 16, 0x4000 + i * 16 + 10), 16); r.set(img.slice(0x8000 + i * 2, 0x8000 + i * 2 + 2), 26); const hz = Rec.hz(r); if (Rec.empty(r)) continue; if (hz >= 18e6 && hz <= 1.3e9 && r[27] <= 25) ch[i] = r; else { odd.push(i); raw.push([i, b64.to(r)]); } }
  return { ch, name: String(meta.nom || ''), date: +meta.date || Date.now(), fw: String(meta.firmware || ''), bank: meta.banque ?? -1, model: meta.poste === 0 || meta.poste === 1 ? meta.poste : null, sim: !!meta.simulation, odd, raw };
}
/** Plus de place : rien n'est effacé d'office, c'est à l'utilisateur de choisir. */
const noRoom = what => sheet('Plus de place pour les sauvegardes', `<p>${esc(what)}\n\nAucune sauvegarde n’a été effacée : ${backups().length} sont gardées. Exportez celles qui comptent, puis supprimez celles dont vous n’avez plus besoin.</p><button class="btn main" data-a="go:backups">Choisir dans mes sauvegardes</button>`);
const fileName = s => s.normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\w .-]+/g, ' ').trim() || 'canaux';
function exportBackup(i) { const b = backupOf(i),  x = k1rWrite(b); saveFile(fileName(b.name) + '.k1r', x); }
function importBackup() {
  const f = document.createElement('input'); f.type = 'file'; f.accept = '.k1r';
  f.onchange = async () => { const x = f.files[0]; if (!x) return; try { const b = await k1rRead(await x.arrayBuffer()); const n = b.name || x.name.replace(/\.k1r$/i, ''); storeBackup(n, b.ch, { fw: b.fw, bank: b.bank, model: b.model, sim: b.sim, date: b.date, odd: b.odd.length ? b.odd : undefined, raw: b.raw.length ? b.raw : undefined }) ? say(`« ${n} » ouverte : ${Object.keys(b.ch).length} canaux${b.odd.length ? `, ${b.odd.length} illisibles laissés de côté` : ''}. Touchez-la pour la comparer à la radio.`) : noRoom('Le fichier n’a pas été gardé.'); } catch (e) { say('Fichier non ouvert : ' + e.message); } };
  f.click(); A.picker = f;
}
/** Ce qui change si l'on remet la sauvegarde dans la radio : ajouts, remplacements, effacements. [lock] : protections TXLock différentes, jamais modifiées. */
function backupDiff(b) { const want = Object.fromEntries(b.ch.map(([i, s]) => [i, b64.from(s)])), add = [], mod = [], del = [], lock = [], odd = b.odd || []; for (const i in want) { const now = A.chans[i]; if (!now) { add.push(+i); if (Rec.lock(want[i])) lock.push(+i); } else { if (!Rec.same(want[i], now)) mod.push(+i); if (Rec.lock(want[i]) !== Rec.lock(now)) lock.push(+i); } } for (const i in A.chans) if (!want[i] && !odd.includes(+i)) del.push(+i); return { want, add, mod, del, lock }; }
const canRestore = () => A.read !== 1024 || A.stale || A.chBank !== bank() ? 'Canaux de la radio pas encore relus : réessayez dans un instant' : null;
function restoreBackup(id, exact, sure) {
  if (notHere('Remettre une sauvegarde')) return; if (A.draft) return say('Envoyez ou abandonnez d’abord les changements préparés dans Canaux'); const wait0 = canRestore(); if (wait0) { if (A.chBank !== bank()) readChannels(true); return say(wait0); }
  const b = backupOf(id); if (!b) return say('Cette sauvegarde n’existe plus'); const from = b.model === null || b.model === undefined ? 'un poste non précisé' : b.model !== A.model ? 'un ' + MODELS[b.model] : b.sim && A.real ? 'la radio simulée' : null;
  if (from && !sure) return dialog('Autre radio', `« ${b.name} » vient d’${from.replace(/^la /, 'une ').replace('une radio simulée', 'une radio simulée')}. Les canaux se copient, mais les puissances peuvent se nommer autrement sur ce ${MODELS[A.model]}. Vérifiez-les avant d’émettre.`, 'Continuer', () => restoreBackup(id, exact, true), true);
  const d = backupDiff(b), put = [...d.add, ...d.mod].sort((x, y) => x - y), del = exact && !(b.odd && b.odd.length) ? d.del : [], total = put.length + del.length, bk = A.chBank; if (!total) return say('La radio a déjà ces canaux');
  if (del.some(k => shownOn(A.snap, k))) return say('Un canal à effacer est affiché sur une ligne : mettez-y d’abord une fréquence ou un autre canal');
  return op(async () => {
    const s = await freshStatus(); if (!s || s.bank !== bk) return say('La radio a changé de banque CFG : rien n’a été changé');
    if (!storeBackup('Avant « ' + b.name + ' »', A.chans)) return noRoom('Rien n’a été changé dans la radio : il faut d’abord pouvoir garder ses canaux actuels.');
    let n = 0, why = null;
    const had = { ...A.chans }; for (const k of put) { A.notice = `Canal ${k + 1}, ${n + 1} sur ${total}`; render(); why = await putChannel(k, d.want[k], bk, had[k] || null); if (why) { why = `canal ${k + 1}, ${why}`; break; } n++; }
    if (!why) for (const k of del) { A.notice = `Effacement ${n + 1} sur ${total}`; render(); why = await wipeChannel(k, had[k], bk); if (why) { why = `effacement du canal ${k + 1}, ${why}`; break; } n++; }
    say(why ? `Interrompu après ${n} sur ${total} : ${why}. L’état d’avant est gardé en tête des sauvegardes.` : `« ${b.name} » est dans la radio : ${many(n, 'canal changé', 'canaux changés')}. L’état d’avant est gardé en tête de liste.`);
  });
}
function openBackup(id) {
  const b = backupOf(id), no = canRestore(); if (!b) return say('Cette sauvegarde n’existe plus');
  const tools = `<button class="btn" data-a="bkview:${id}">Voir les canaux</button><button class="btn" data-a="bkexp:${id}">Exporter le fichier .k1r</button><div class="g2" style="margin:0"><button class="btn" data-a="bkname:${id}">Renommer</button><button class="btn" data-a="bkdel:${id}">Supprimer</button></div>`, head = `<p class="mu s">${b.ch.length} canaux · ${new Date(b.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}${b.sim ? ' · radio simulée' : ''}${b.model === null || b.model === undefined ? ' · poste non précisé' : b.model !== A.model ? ' · venue d’un ' + MODELS[b.model] : ''}${b.bank >= 0 ? ' · banque ' + (b.bank || 'M') : ''}</p>`;
  if (no) return sheet(b.name, head + `<p>${esc(no)}.</p>` + tools);
  const d = backupDiff(b), n = d.add.length + d.mod.length, odd = (b.odd || []).length, list = (t, ks, src) => ks.length ? `<p class="s"><b>${t} : ${ks.length}</b><br>${ks.slice(0, 6).map(k => `${k + 1} ${esc(Rec.name(src[k]) || 'sans nom')}`).join(', ')}${ks.length > 6 ? '…' : ''}</p>` : '';
  sheet(b.name, head + (n + d.del.length ? list('À ajouter', d.add, d.want) + list('À remplacer', d.mod, d.want) + list('Seulement dans la radio', d.del, A.chans) : d.lock.length ? '' : '<p>La radio a déjà exactement ces canaux.</p>') + (d.lock.length ? `<p class="s">Protection TXLock différente sur ${d.lock.length} ${d.lock.length > 1 ? 'canaux' : 'canal'} : elle ne change pas avec une sauvegarde, réglez-la dans le menu.</p>` : '') + (odd ? `<p class="s">${odd} ${odd > 1 ? 'fiches illisibles' : 'fiche illisible'} dans le fichier : rien ne sera effacé.</p>` : '') +
    (n ? `<button class="btn main" data-a="bkput:${id}:0">Ajouter et remplacer, ne rien effacer</button>` : '') + (d.del.length && !odd ? `<button class="btn bad" data-a="bkput:${id}:1">Remettre à l’identique, ${d.del.length} effacé${d.del.length > 1 ? 's' : ''}</button>` : '') + tools);
}
// Lecture et modification d'une sauvegarde, sans la radio : la première modification crée une copie, l'original reste tel quel.
function copyOf() { const b = backupOf(A.copyId); return b && { b, name: b.name, model: b.model, chans: Object.fromEntries(b.ch.map(([i, s]) => [i, b64.from(s)])) }; }
function copySave(i, rec) {
  const l = backups(), at = l.findIndex(b => backupId(b) === A.copyId), b = l[at]; if (!b) return say('Cette sauvegarde n’existe plus');
  const before = b.ch, old = before.find(x => x[0] === i), ch = before.filter(x => x[0] !== i); if (rec) ch.push([i, b64.to(rec)]); if (rec && old && old[1] === b64.to(rec)) return render(); ch.sort((x, y) => x[0] - y[0]);
  const fresh = !b.copy, c = fresh ? { ...b, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: b.name + ', modifiée', date: Date.now(), copy: true, ch } : { ...b, ch }, first = A.copyId;
  if (fresh) l.unshift(c); else l[at] = c; mem.set('backups', l); if (!backupOf(c.id) || backupOf(c.id).ch.length !== ch.length) return noRoom('La copie n’a pas été modifiée.');
  A.copyId = c.id; const back = local(() => { const n = backups(), k = n.findIndex(y => backupId(y) === c.id); if (k < 0) return; if (fresh) n.splice(k, 1); else n[k] = { ...n[k], ch: before }; mem.set('backups', n); if (fresh) A.copyId = first; if (/^bk(view|chan)/.test(A.page)) go(A.page.startsWith('bkchan') && old ? 'bkchan:' + i : 'bkview:' + A.copyId); say('Modification retirée'); });
  if (!rec) go('bkview:' + c.id); else { delete painted.view; render(); } say(fresh ? `Copie « ${c.name} » créée, l’original ne change pas` : 'Copie modifiée, rien n’est écrit dans la radio', back);
}
PAGES.bkview = id => {
  const b = backupOf(id); if (!b) return { head: headOf('Sauvegardes', 'Sauvegarde'), view: info('Cette sauvegarde n’existe plus.') }; const q = (A.bq || '').trim().toLowerCase(), m = b.model ?? A.model, all = b.ch.map(([i, s]) => [i, Rec.edit(b64.from(s))]);
  const show = all.filter(([i, e]) => !q || e.name.toLowerCase().includes(q) || String(i + 1) === q || mhz(e.hz).includes(q.replace('.', ',')));
  return { head: headOf(`Sauvegarde · ${all.length} ${all.length > 1 ? 'canaux' : 'canal'}`, b.name), view: `<input class="q" id="bq" data-i="bq" aria-label="Chercher un canal" placeholder="Nom, numéro ou fréquence" value="${esc(A.bq || '')}">` + (show.length ? `<div class="list two">${show.map(([i, e]) => item('bkchan:' + i, `<b class="mu" style="width:38px">${i + 1}</b>`, e.name || 'Sans nom', `${mhz(e.hz)} · ${e.rxOnly || e.mode ? 'écoute seule' : powerLabel(e.power, m)}${e.rx ? ' · ' + toneLabel(e.rx) : ''}`, icon('next'))).join('')}</div>` : info('Aucun canal trouvé.')) + info('Lecture ici, sans la radio. Toucher un canal permet de le modifier dans une copie.'),
    foot: `<button class="btn main" style="width:100%" data-a="bkopen:${id}">Comparer à la radio, restaurer, exporter</button>` };
};
PAGES.bkchan = i => { const c = copyOf(); return c ? PAGES.chan(i, c) : { head: headOf('Sauvegardes', 'Canal'), view: info('Cette sauvegarde n’existe plus.') }; };
PAGES.backups = () => { const l = backups(), ready = A.read === 1024; return { head: headOf(ready ? 'Canaux' : `Lecture ${Math.max(0, A.read)} / 1 024…`, 'Sauvegardes'), view: `<button class="btn main" style="width:100%" data-a="bksave" ${ready ? '' : 'disabled'}>Sauvegarder les canaux de la radio</button><button class="btn" style="width:100%;margin-top:8px" data-a="bkimp">Ouvrir un fichier .k1r</button>` + (l.length ? `<div class="list">${l.map(b => item(`bkopen:${backupId(b)}`, '', b.name, `${b.ch.length} canaux · ${new Date(b.date).toLocaleDateString('fr-FR')}${b.sim ? ' · simulation' : ''}`, icon('next'))).join('')}</div>` : info('Aucune sauvegarde pour l’instant.')) + info('Gardées dans ce navigateur, sur cet appareil. Exportez en .k1r pour les mettre à l’abri ou les ouvrir dans l’appli Android.') }; };

// ------------------------------------------------------------------ équipe
const CREW0 = { name: '', f: '446.00625', rx: 0, tx: 0, p: 1, n: 1, s: 3, c: 1, b: 0, m: 'f', st: -1 };       // rx, tx : 0 aucun, 1 à 50 CTCSS, 51 à 258 DCS
/** Chaque profil a un identifiant qui ne change ni avec son nom ni avec sa place : les raccourcis s'y attachent. */
const crews = () => { const l = mem.get('crews', []); let n = 0; for (const c of l) if (!c.id) { c.id = 'e-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); n++; } if (n) mem.set('crews', l); return l; }, keepCrews = l => mem.set('crews', l), crewHz = c => parseMhz(String(c.f).replace(',', '.'));
const stepFits = (hz, s) => hz % (s >= 10000 ? s / 2 : s) === 0;
const toneCode = v => v === 0 ? '0' : v <= 50 ? 'c' + v : 'd' + (v - 50), toneFrom = s => { const m = /^([cd])(\d+)$/.exec(s || ''); if (!m) return 0; const n = +m[2]; return m[1] === 'c' ? n >= 1 && n <= 50 ? n : 0 : n >= 1 && n <= 208 ? n + 50 : 0; };
function crewProblem(c) { return !c.name.trim() ? 'Donnez un nom' : !crewHz(c) ? 'Fréquence de 18 à 1 300 MHz, par exemple 446,00625' : !(c.c >= 1 && c.c <= 999) ? 'Canal de 1 à 999' : c.st >= 0 && !stepFits(crewHz(c), STEP_HZ[c.st]) ? 'La fréquence ne tombe pas sur ce pas : choisissez-en un autre, ou Automatique' : null; }
/** Nom d'un profil : 14 caractères avec accents, comme sur Android. Le canal de la radio n'en garde que 10, sans accent (Rec.apply). */
const crewName = s => [...String(s).replace(/[\u0000-\u001f]/g, '').trim()].slice(0, 14).join('');
/** Même lien que l'appli Android : k1remote://equipe?… */
const crewLink = c => 'k1remote://equipe?' + Object.entries({ n: c.name, f: (crewHz(c) / 1e6).toFixed(5).replace(/0{1,2}$/, ''), t: toneCode(c.rx), x: toneCode(c.tx), p: c.p, w: c.n ? 'n' : 'w', s: c.s, c: c.c, b: c.b ? 1 : 0, m: c.m, ...(c.st >= 0 ? { st: c.st } : {}) }).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
function crewFrom(text) {
  const m = /k1remote:\/\/equipe\?\S+/.exec(text || ''); if (!m) return null; let ok = true; const q = new URLSearchParams(m[0].split('?')[1].replace(/\+/g, '%2B'));
  // Une valeur absente (ancien lien) prend sa valeur par défaut ; une valeur présente mais fausse fait refuser le profil.
  const n = (k, d, a, b) => { if (!q.has(k)) return d; const v = Number(q.get(k)); if (q.get(k).trim() === '' || !Number.isInteger(v) || v < a || v > b) ok = false; return v; }, pick1 = (k, d, map) => { if (!q.has(k)) return d; if (!(q.get(k) in map)) ok = false; return map[q.get(k)]; }, tone = k => { const t = q.get(k); if (t !== '0' && t !== '' && !toneFrom(t)) ok = false; return toneFrom(t); };
  const rx = q.has('t') ? tone('t') : 0, c = { name: crewName(q.get('n') || 'Équipe'), f: q.get('f') || '', rx, tx: q.has('x') ? tone('x') : rx, p: n('p', 1, 1, 7), n: pick1('w', 1, { n: 1, w: 0 }), s: n('s', 3, 0, 9), c: n('c', 1, 1, 999), b: pick1('b', 0, { 0: 0, 1: 1 }), m: pick1('m', 'f', { c: 'c', f: 'f' }), st: n('st', -1, -1, STEP_HZ.length - 1) };
  return !ok || crewProblem(c) ? null : c;
}
const crewText = c => `${mhz(crewHz(c))} · ${c.rx === c.tx ? toneLabel(c.rx) : toneLabel(c.rx) + ' / ' + toneLabel(c.tx)} · ${powerLabel(c.p, A.model)} · ${c.n ? 'étroite' : 'large'} · canal ${c.c}`;
const CREW_SEE = [54, 40, 50, 67, 68, 47, 1], CREW_SEE2 = [48, 49];
/** Ce qui diffère entre le profil et la radio ; null si l'état n'est pas encore lu. La ligne d'abord, puis les réglages généraux. */
function crewDiff(c) {
  const l = A.snap && A.snap.lines[A.snap.sel], t = (v, x) => toneText(x) === toneLabel(v), my = mem.get('mycode', null), v = A.values, out = []; if (!l) return null;
  if (l.hz !== crewHz(c)) return ['fréquence']; if (c.m === 'c' && !lite() ? l.kind !== 0 || l.number !== c.c : l.kind !== 1) out.push(c.m === 'c' ? 'canal ' + c.c : 'mode fréquence'); if (!t(c.rx, l.rx) || !t(c.tx, l.tx)) out.push('sous-canal'); if (l.power !== c.p) out.push('puissance'); if ((l.width > 0) !== !!c.n) out.push('largeur'); if (l.mode !== 0 || l.rxOnly || l.shift) out.push('émission');
  if (v[54] === undefined || v[40] === undefined) return null; if (v[54] !== c.s) out.push('squelch'); if (v[40] !== c.b) out.push('bip'); if (v[50] !== undefined && v[50] !== 1) out.push('affichage des codes'); if (v[67] !== undefined && v[67] !== 0) out.push('extinction automatique'); if (v[68] !== undefined && v[68] !== 0) out.push('largeur étroite');
  if (!lite() && my !== null && (my ? v[47] !== 1 || A.up !== my || v[48] !== 0 || v[49] !== 60 : v[47] !== 0)) out.push('code d’appel'); if (c.st >= 0 && v[1] !== undefined && v[1] !== c.st) out.push('pas'); return out;
}
const crewOn = c => { const d = crewDiff(c); return !!d && !d.length; };
/** Relit ce que la ligne n'affiche pas : il a pu changer sur le poste. */
async function crewSee() { const r = decodeSettings(await ask([0x0A, CREW_SEE.length, ...CREW_SEE]), CREW_SEE), q = decodeSettings(await ask([0x0A, 2, ...CREW_SEE2]), CREW_SEE2), u = await readUp(); if (r) Object.assign(A.values, r, q || {}); if (u !== null) A.up = u; return !!r; }
ENTER.team = ENTER.crew = async () => { const gen = A.gen; if (await crewSee() && gen === A.gen) render(); }; setInterval(() => { if (/^(team|crew)/.test(A.page) && A.link && A.snap && !A.op && !A.ptt && !A.dialog && !document.hidden) ENTER.team().catch(() => {}); }, 4000);
/** Plus grand pas qui tombe juste sur la fréquence, comme l'appli : la radio compte en demi-pas à partir de 10 kHz. */
const crewStep = hz => { for (const s of [25000, 12500, 10000, 6250, 5000, 2500, 1250, 1000]) if (hz % (s >= 10000 ? s / 2 : s) === 0) return s; return 10; };
/** Règle la radio comme le profil. Chaque étape note comment revenir en arrière ; la ligne visée est figée, la radio refuse si elle change. */
function applyCrew(c, sure) {
  const hz = crewHz(c), ch = c.c - 1, full = !lite(), my = mem.get('mycode', null), pid = !full || my === null ? null : my ? 1 : 0; if (crewProblem(c)) return say(crewProblem(c)); if (A.ptt) return;
  return op(async () => {
    const s0 = await freshStatus(); if (!s0) return say('La radio ne répond pas : rien n’a été changé'); if (s0.fn === 5) return say('Arrêtez d’abord le scan de la radio'); if (s0.fn === 1) return say('La radio émet : réessayez ensuite');
    const line = s0.sel, b = s0.bank, l0 = s0.lines[line], step = c.st >= 0 ? STEP_HZ[c.st] : crewStep(hz), back = [], toCh = c.m === 'c' && full; let old = null, rec = null;
    if (!await crewSee()) return say('Réglages de la radio non lus : rien n’a été changé');
    if (full) {
      old = await readRec(ch, b); if (!old) return say('Canal ' + c.c + ' non lu : rien n’a été changé'); const empty = Rec.empty(old);
      rec = Rec.apply(empty ? null : old, { name: radioName(c.name).trim() || 'EQUIPE', hz, dir: 0, shift: 0, mode: 0, power: c.p, narrow: !!c.n, rxOnly: false, rx: c.rx, tx: c.tx, list: empty ? 0 : old[27] }); rec[14] = STEP_ENUM.indexOf(step); if (pid !== null) rec[13] = rec[13] & ~14 | pid << 1;
      if (!empty && !Rec.same(old, rec) && !(Rec.name(old) === Rec.name(rec) && Rec.hz(old) === hz) && !(sure && Rec.same(sure, old))) { setTimeout(() => dialog(`Remplacer le canal ${c.c} ?`, `« ${Rec.name(old) || 'sans nom'} », ${mhz(Rec.hz(old))} MHz, sera remplacé par « ${c.name} ».`, 'Remplacer', () => applyCrew(c, old)), 0); return; }
    }
    let n = 0, T = null; const total = 2 + (pid && A.up !== my ? 1 : 0) + (toCh ? 1 : 4) + (rec && !(Rec.same(old, rec) && !Rec.empty(old)) ? 1 : 0), at = t => { A.notice = `« ${c.name} » : ${t}, ${++n} sur ${total}`; render(); };
    const set = async (p, v, t) => { const s = byPos(p); if (A.values[p] === undefined) { const r = decodeSettings(await ask([0x0A, 1, p]), [p]); if (r) A.values[p] = r[p]; } const was = A.values[p]; if (was === undefined) return s.name + ' non lu'; if (was === v) return null; back.unshift(() => unwrite(s, was, v, t)); const why = await write(s, v, t); return why && s.name + ', ' + why; };
    const tones = async (v, ct, dc, t) => { const r = decodeSettings(await ask([0x0A, 2, ct, dc]), [ct, dc]); if (!r) return 'sous-canal non lu'; const was = r[dc] ? r[dc] + 50 : r[ct]; if (was === v) return null; const put = x => x > 50 ? write(byPos(dc), x - 50, t) : write(byPos(ct), x, t); back.unshift(async () => { const q = decodeSettings(await ask([0x0A, 2, ct, dc]), [ct, dc]), is = q ? q[dc] ? q[dc] + 50 : q[ct] : -1; return is === was ? null : is === v ? put(was) : 'sous-canal changé depuis, laissé'; }); const why = await put(v); return why && 'sous-canal, ' + why; };
    const select = async (to, kind, num) => { const why = refusal(await ask(Proto.select(line, to))); back.unshift(async () => refusal(await ask(Proto.select(line, l0 && l0.kind === 0 ? l0.number - 1 : 0xFFFE)))); const s = await freshStatus(), l = s && s.lines[line]; return why ? 'ligne, ' + why : !l || s.sel !== line || s.bank !== b || l.kind !== kind || num && l.number !== num ? 'la ligne a changé sur la radio' : null; };
    const run = async () => {
      let why; at('réglages généraux'); for (const [p, v] of [[54, c.s], [40, c.b], [50, 1], [67, 0], [68, 0], ...(pid ? [[48, 0], [49, 60]] : [])]) if (why = await set(p, v, null)) return why;
      if (pid && A.up !== my) { at('code d’appel'); const was = A.up, put = async x => { const w = refusal(await ask([3, ...[...x].map(k => k.charCodeAt(0))])); A.up = await readUp(); return w || (A.up === x ? null : 'code non gardé'); }; if (was && CODE.test(was)) back.unshift(async () => { const u = await readUp(); return u === was ? null : u === my ? put(was) : 'code d’appel changé depuis, laissé'; }); if (why = await put(my)) return 'code d’appel, ' + why; }
      if (!toCh) {
        at('ligne'); if (why = await select(0xFFFE, 1)) return why; T = { line, bank: b, channel: 0xFFFF }; for (const p of [1, 2, 7, 9, 12, 47]) delete A.values[p]; const s = A.snap.lines[line].hz;
        at('fréquence'); if (why = await set(1, STEP_HZ.indexOf(step), T)) return why; if (s !== hz) { back.unshift(async () => { const q = await freshStatus(), l = q && q.lines[line]; return !l || q.sel !== line || l.kind !== 1 || l.hz !== hz ? 'fréquence changée depuis, laissée' : refusal(await ask(Proto.freq(s, line))); }); if (why = refusal(await ask(Proto.freq(hz, line)))) return 'fréquence, ' + why; }
        at('émission'); for (const [p, v] of [[12, 0], [7, 0], [2, c.p], [9, c.n]]) if (why = await set(p, v, T)) return why; at('sous-canaux'); if (why = await tones(c.rx, 4, 3, T) || await tones(c.tx, 6, 5, T)) return why; if (pid !== null && (why = await set(47, pid, T))) return why;
      }
      if (rec && !(Rec.same(old, rec) && !Rec.empty(old))) { at(`canal ${c.c}`); why = await putChannel(ch, rec, b, Rec.empty(old) ? null : old); if (!why || A.stale) back.unshift(() => Rec.empty(old) ? wipeChannel(ch, rec, b) : putChannel(ch, old, b, rec)); if (why) return `canal ${c.c}, ${why}`; }
      if (toCh) { at('passage sur le canal'); if (why = await select(ch, 0, c.c)) return why; if (pid !== null) { T = { line, bank: b, channel: ch }; delete A.values[47]; if (why = await set(47, pid, T)) return why; } }
      at('contrôle'); const s = await freshStatus(); if (!s || !await crewSee()) return 'état final non lu'; if (s.sel !== line) return 'la ligne a changé sur la radio'; const d = crewDiff(c); return !d ? 'état final non lu' : d.length ? 'différences : ' + d.join(', ') : null;
    };
    const why = await run(), undo = async () => { const bad = []; for (const f of back) { const w = await f(); if (w) bad.push(w); } await freshStatus(); await crewSee(); say(bad.length ? 'Retour incomplet : ' + bad.join(' ; ') : 'État d’avant remis : ligne, canal et réglages'); };
    say(why ? `« ${c.name} » interrompue : ${why}` : `« ${c.name} » est sur la radio` + (rec ? `, canal ${c.c}` : ' ; canal et code d’appel s’enregistrent par le câble ou le boîtier'), back.length ? undo : null);
  });
}
function qrOf(text, size) { const q = qrcode(0, 'M'); q.addData(text, 'Byte'); q.make(); const n = q.getModuleCount(), m = 4; let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`; return `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" width="${size}" height="${size}" role="img" aria-label="Code QR de l’équipe" style="display:block;margin:auto;background:#fff;border-radius:8px"><path d="${d}" fill="#000"/></svg>`; }
PAGES.team = () => { const l = crews(); return { head: headOf('UV-Kx OPS', 'Équipe', '<button class="btn" data-a="crewnew">Nouvelle</button>'), view: info('Un appui règle la radio comme décidé avec vos coéquipiers et enregistre le tout dans un canal.') + (l.length ? l.map((c, i) => `<div class="card crew ${crewOn(c) ? 'on' : ''}"><div class="top"><span class="grow">${esc(c.name)}</span>${(d => !d ? '' : !d.length ? '<b class="s">Sur la radio</b>' : d[0] === 'fréquence' ? '' : `<b class="s mu">Sauf ${esc(d.join(', '))}</b>`)(crewDiff(c))}</div><p class="s mu">${esc(crewText(c))}</p><div class="g3"><button class="btn main" data-a="crewgo:${i}" ${A.pending ? 'disabled' : ''}>Appliquer</button><button class="btn" data-a="go:crew:${i}">Modifier</button><button class="btn" data-a="crewqr:${i}">Partager</button></div></div>`).join('') : '') + `<button class="btn" style="width:100%;margin-top:10px" data-a="crewpaste">Coller un profil reçu</button><div class="list">${item('mycode', '', 'Mon code d’appel', 'Envoyé au début de mes émissions, pour que les autres voient mon nom', `<b>${esc(mem.get('mycode', '') || 'Aucun')}</b>`)}${item('go:map', '', 'Carte', typeof M !== 'undefined' && M.on ? 'Votre position est partagée en ce moment' : 'Voir les coéquipiers, partager sa position si on le veut', icon('next'))}${item('go:callers', '', 'Noms des appelants', 'Qui se cache derrière chaque code reçu', icon('next'))}</div>` }; };
PAGES.crew = n => {
  const c = crews()[+n]; if (!c) return { head: headOf('Équipe', 'Profil'), view: info('Ce profil n’existe plus.') }; const so = (k, o, v) => `<select data-crew="${k}">${o.map(([x, t]) => `<option value="${x}" ${String(x) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`, f = (t, x, h = '') => `<label class="fld"><span><b>${t}</b>${h ? `<small class="mu s">${h}</small>` : ''}</span>${x}</label>`, tones = [...Array(259)].map((_, v) => [v, toneLabel(v)]), why = crewProblem(c);
  return { head: headOf('Équipe', c.name || 'Nouveau profil'), view: (why ? info(why) : '') + '<div class="list">' + f('Nom', `<input data-crew="name" maxlength="14" value="${esc(c.name)}">`, radioName(c.name).trim() === c.name ? 'Aussi celui du canal' : `Dans la radio : « ${esc(radioName(c.name).trim() || 'EQUIPE')} »`) + f('Fréquence', `<input data-crew="f" inputmode="decimal" value="${esc(crewHz(c) ? mhz(crewHz(c)) : c.f)}">`, 'En MHz') + f('Sous-canal reçu', so('rx', tones, c.rx)) + f('Sous-canal émis', so('tx', tones, c.tx)) + f('Puissance', so('p', CAT.powers[A.model].map((w, k) => [k + 1, w]), c.p)) + f('Largeur de bande', so('n', [[1, 'Étroite'], [0, 'Large']], c.n)) + f('Squelch', so('s', [...Array(10)].map((_, k) => [k, k]), c.s)) + f('Pas de fréquence', so('st', [[-1, 'Automatique'], ...STEP_HZ.map((x, k) => [k, String(x / 1000).replace('.', ',') + ' kHz'])], c.st ?? -1)) + f('Canal', `<input data-crew="c" inputmode="numeric" value="${c.c}">`, 'De 1 à 999') + f('Bip des touches', so('b', [[0, 'Non'], [1, 'Oui']], c.b)) + f('Ensuite, la radio', so('m', [['f', 'reste en fréquence'], ['c', 'passe sur le canal']], c.m)) + `</div><button class="btn bad" style="width:100%;margin-top:16px" data-a="crewdel:${n}">Supprimer ce profil</button>`,
    foot: `<p class="s mu aim">${esc(why || (L => !L ? 'Radio non connectée' : lite() ? `Règle la ligne ${L}` : c.m === 'c' ? `Ligne ${L}, sur le canal ${c.c}` : `Ligne ${L}, et copie dans le canal ${c.c}`)(A.snap && LAB[A.snap.sel]))}</p><button class="btn main" style="width:100%" data-a="crewgo:${n}" ${why || A.pending || !A.snap ? 'disabled' : ''}>Appliquer à la radio</button>` };
};
document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.crew; if (!k) return; const n = +A.page.split(':')[1], l = crews(); if (!l[n]) return; const v = e.target.value; l[n][k] = k === 'name' ? crewName(v) : k === 'f' || k === 'm' ? v.trim() : +v || 0; keepCrews(l); e.target.blur(); delete painted.view; render(); });

// ------------------------------------------------------------------ code d'appel
const CODE = /^[0-9A-D*#]{1,8}$/;
async function readUp() { const r = await ask([0x0A, 1, 45]); return r && r[1] === 0 && r[4] === 45 && r[5] === 0 ? String.fromCharCode(...r.slice(7, 7 + r[6])) : null; }
function askCode(title, text, now, then) { dialog(title, text, 'Enregistrer', () => { const v = (A.input || '').trim().toUpperCase(); CODE.test(v) ? then(v) : say('1 à 8 caractères : 0 à 9, A à D, * ou #'); }, false, now || '12345'); }
EXTRA.calls = () => withAide('UPCode', `<button class="it" data-a="upcode"><span class="num">${47 - (A.model === 1 ? 2 : 0)}</span><span class="grow"><strong>Code envoyé au début</strong><small>UPCode<br>Chiffres, A à D, * ou #. Envoyé si « Envoi du code d’appel » est réglé sur le début.</small></span><span class="val">${esc(A.up ?? '…')}${icon('next')}</span></button>`);
ENTER.sec = async p => { if (p === 'sec:calls') { const gen = A.gen, v = await readUp(); if (gen === A.gen) { A.up = v ?? 'Non lu'; render(); } } };

// ------------------------------------------------------------------ couleur de l'écran (UV-K10 Pro)
const RGB = [['Jaune', 255, 255, 0], ['Blanc', 255, 255, 255], ['Vert', 0, 255, 0], ['Bleu', 0, 80, 255], ['Rouge', 255, 0, 0], ['Orange', 255, 110, 0]];
EXTRA.screen = () => A.model === 0 ? withAide('SetRGB', `<button class="it" data-a="go:rgb"><span class="num">87</span><span class="grow"><strong>Couleur de l’écran</strong><small>SetRGB</small></span><span class="val">Régler${icon('next')}</span></button>`) : '';
ENTER.rgb = async () => { A.rgb = A.rgb0 = null; const gen = A.gen, r = await ask([0x0C, 1]); if (gen !== A.gen || A.page !== 'rgb') return; if (r && r.length === 5 && r[1] === 0) { A.rgb = [...r.slice(2)]; A.rgb0 = [...A.rgb]; } else A.rgb = 'non'; render(); };
let rgbBusy = false, rgbNext = null; ONGEN.push(() => { rgbBusy = false; rgbNext = null; });
/** Aperçu sur la radio : la dernière couleur demandée part dès que la précédente est faite. */
async function rgbShow() { rgbNext = [...A.rgb]; if (rgbBusy) return; rgbBusy = true; const gen = A.gen; try { while (rgbNext && gen === A.gen) { const c = rgbNext; rgbNext = null; if (!c.some(x => x)) continue; const why = refusal(await ask([0x0C, ...c, 0])); if (why) { say('Aperçu : ' + why); break; } } } catch (e) { say('Aperçu : ' + e.message); } rgbBusy = false; }
/** Abandonne les aperçus en attente et remet la couleur enregistrée, vérifiée par une relecture. */
async function rgbBack(c) { const gen = A.gen; rgbNext = null; while (rgbBusy) await wait(40); for (let k = 0; k < 3 && gen === A.gen; k++) { try { await ask([0x0C, ...c, 0]); const r = await ask([0x0C]); if (r && String([...r.slice(2, 5)]) === String(c)) return; } catch (e) { return; } await wait(200); } if (gen === A.gen) say('Couleur d’avant non confirmée par la radio'); }
PAGES.rgb = () => { const c = A.rgb, h = headOf('Écran', 'Couleur de l’écran'); if (!Array.isArray(c)) return { head: h, view: info(c === 'non' ? 'La radio n’a pas donné sa couleur : UV-K10 Pro seulement.' : 'Lecture dans la radio…') };
  return { head: h, view: `<div class="box"><div id="rgbs" style="height:72px;border-radius:12px;background:rgb(${c})"></div>${['Rouge', 'Vert', 'Bleu'].map((n, i) => `<label class="rgb"><b>${n}</b><input type="range" min="0" max="255" value="${c[i]}" data-rgb="${i}"><span id="rgbv${i}">${c[i]}</span></label>`).join('')}<div class="g3">${RGB.map(([n, ...v]) => `<button class="btn" data-a="rgbset:${v.join(':')}"><i class="dot" style="background:rgb(${v})"></i> ${n}</button>`).join('')}</div><div class="g2"><button class="btn" data-a="rgbno">Annuler</button><button class="btn main" data-a="rgbok">Enregistrer</button></div></div>` + info('L’aperçu se voit sur la radio. Sans « Enregistrer », elle retrouve sa couleur.') }; };
document.addEventListener('input', e => { const i = e.target.dataset && e.target.dataset.rgb; if (i === undefined || !Array.isArray(A.rgb)) return; A.rgb[+i] = +e.target.value; $('rgbs').style.background = `rgb(${A.rgb})`; $('rgbv' + i).textContent = e.target.value; rgbShow(); });
const goPlain = go; go = function (p, open) { if (A.page === 'rgb' && p !== 'rgb' && A.rgb0 && !A.rgbSaved && (rgbBusy || String(A.rgb) !== String(A.rgb0))) rgbBack([...A.rgb0]); A.rgbSaved = false; return goPlain(p, open); };

// ------------------------------------------------------------------ thèmes camouflage
const CAMO_VARS = ['--bg', '--sf', '--bd', '--tx', '--mu', '--cb', '--ce', '--ct', null, '--pb', '--ph', '--pt'];
let camoDone = '';
function camouflage() {
  const c = CAMOS[A.theme], app = $('app'), key = c ? A.theme : ''; if (camoDone === key) return; camoDone = key;
  for (const v of [...CAMO_VARS, '--pe', '--warn']) if (v) app.style.removeProperty(v); app.style.backgroundImage = ''; app.classList.toggle('camo', !!c); if (!c) return;
  c.pal.forEach((x, i) => CAMO_VARS[i] && app.style.setProperty(CAMO_VARS[i], x)); app.style.setProperty('--pe', c.pal[3]); app.style.setProperty('--warn', c.pal[9]);
  let seed = c.seed * 7919; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, W = 430, H = 900, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.fillStyle = c.base; g.fillRect(0, 0, W, H);
  const blobs = ls => { for (const [col, n, a, b, irr, sx, sy, rot, pts] of ls) { g.fillStyle = col; for (let k = 0; k < n * 1.2; k++) { const cx = -30 + rnd() * (W + 60), cy = -30 + rnd() * (H + 60), r = a + rnd() * (b - a), t = (rnd() * 2 - 1) * rot, P = [...Array(pts)].map((_, i) => { const q = 2 * Math.PI * i / pts + rnd() * .5 - .25, rr = r * (1 - irr + rnd() * 2 * irr), x = Math.cos(q) * rr * sx, y = Math.sin(q) * rr * sy; return [cx + x * Math.cos(t) - y * Math.sin(t), cy + x * Math.sin(t) + y * Math.cos(t)]; }), at = i => P[(i + pts) % pts]; g.beginPath(); g.moveTo(...P[0]); for (let i = 0; i < pts; i++) { const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2); g.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, ...p2); } g.fill(); } } };
  if (c.pixel) for (const [col, n, a, b] of c.layers) { g.fillStyle = col; for (let k = 0; k < n * 1.2; k++) { const cx = Math.floor(rnd() * W / c.pixel), cy = Math.floor(rnd() * H / c.pixel), r = a + rnd() * (b - a), rx = r * (1 + rnd() * .8), ry = r * (.6 + rnd() * .4); for (let x = -Math.ceil(rx); x <= rx + 1; x++) for (let y = -Math.ceil(ry); y <= ry + 1; y++) if ((x / rx) ** 2 + (y / ry) ** 2 <= .6 + rnd() * .6) g.fillRect((cx + x) * c.pixel, (cy + y) * c.pixel, c.pixel, c.pixel); } }
  else { if (c.blur) g.filter = 'blur(5px)'; blobs(c.layers); g.filter = 'none'; blobs(c.extra); }
  app.style.backgroundImage = `url(${cv.toDataURL('image/png')})`;
}

Object.assign(ACT, {
  bkview(id) { A.copyId = id; A.bq = ''; A.dialog = null; go('bkview:' + id); }, bkchan: i => go('bkchan:' + i), copydel: i => copySave(+i, null),
  bksave: saveChannels, bkimp: importBackup, bkopen: openBackup, bkexp: exportBackup, bkput: (i, x) => { A.dialog = null; render(); restoreBackup(i, x === '1'); },
  bkdel(id) { const l = backups(), i = l.findIndex(b => backupId(b) === id); if (i < 0) return; const [x] = l.splice(i, 1); A.dialog = null; mem.set('backups', l); say(`« ${x.name} » supprimée`, local(() => { const n = backups(); n.splice(i, 0, x); mem.set('backups', n); say('Sauvegarde remise'); })); },
  crewnew() { const l = crews(), s = A.snap && A.snap.lines[A.snap.sel]; l.push({ ...CREW0, name: 'EQUIPE ' + (l.length + 1), ...(s && s.kind !== 2 ? { f: (s.hz / 1e6).toFixed(5) } : {}) }); keepCrews(l); go('crew:' + (l.length - 1)); },
  crewgo: i => crews()[+i] && applyCrew(crews()[+i]), crewdel(i) { const l = crews(), [x] = l.splice(+i, 1); keepCrews(l); go('team'); say(`« ${x.name} » supprimée`, local(() => { const n = crews(); n.splice(+i, 0, x); keepCrews(n); say('Profil remis'); })); },
  crewqr(i) { const c = crews()[+i], t = crewLink(c); sheet('Partager « ' + c.name + ' »', qrOf(t, 230) + `<p class="s mu">À scanner avec le téléphone d’un coéquipier qui a l’appli UV-Kx OPS, ou à envoyer.</p><button class="btn main" data-a="crewcopy:${i}">Copier le lien</button>`); },
  async crewcopy(i) { const t = crewLink(crews()[+i]); try { await navigator.clipboard.writeText(t); A.dialog = null; say('Lien copié'); } catch (e) { dialog('Copier ce lien', 'Sélectionnez-le puis copiez-le.', 'Fermer', () => {}, false, ''); $('ask').value = t; $('ask').select(); } },
  crewpaste() { dialog('Coller un profil reçu', 'Le lien commence par k1remote://equipe', 'Ajouter', () => { const c = crewFrom(A.input); if (!c) return say('Ce lien n’est pas un profil d’équipe valable'); keepCrews([...crews(), c]); say(`« ${c.name} » ajoutée. Rien n’a encore changé sur la radio.`); }, false, 'k1remote://equipe?…'); },
  mycode() { dialog('Mon code d’appel', 'De 1 à 8 caractères : 0 à 9, A à D, * ou #. Vide : aucun code envoyé.', 'Enregistrer', () => { const v = (A.input || '').trim().toUpperCase(); if (v && !CODE.test(v)) return say('1 à 8 caractères : 0 à 9, A à D, * ou #'); mem.set('mycode', v); say(v ? `Code ${v} : envoyé à la radio avec votre prochain profil` : 'Aucun code : le prochain profil coupera l’envoi du code dans la radio'); }, false, mem.get('mycode', '') || '12'); },
  upcode: () => notHere('Code d’appel') || askCode('Code envoyé au début', 'De 1 à 8 caractères : 0 à 9, A à D, * ou #.', A.up, v => op(async () => { const old = A.up, put = async x => { const why = refusal(await ask([3, ...[...x].map(c => c.charCodeAt(0))])); A.up = await readUp(); return why || (A.up === x ? null : 'la radio a gardé ' + A.up); }, why = await put(v); say(why ? 'Code non enregistré : ' + why : `Code ${v} enregistré`, why || !CODE.test(old || '') ? null : async () => { const w = await put(old); say(w ? 'Non annulé : ' + w : `Code ${old} remis`); }); })),
  rgbset(...v) { A.rgb = v.map(Number); render(); rgbShow(); }, rgbno() { go('sec:screen'); },
  async rgbok() { const c = [...A.rgb], old = A.rgb0; if (!c.some(x => x)) return say('Le noir laisserait l’écran éteint : choisissez une couleur'); rgbNext = null; while (rgbBusy) await wait(50); await op(async () => { const put = async x => refusal(await ask([0x0C, ...x, 1])), why = await put(c); if (!why) { A.rgb0 = c; } say(why ? 'Couleur non enregistrée : ' + why : 'Couleur enregistrée', why ? null : async () => { const w = await put(old); if (!w) { A.rgb0 = old; A.rgb = [...old]; } say(w ? 'Non annulé : ' + w : 'Couleur d’avant remise'); }); }); }
});

// ------------------------------------------------------------------ noms des appelants (codes DTMF reçus)
const callers = () => mem.get('callers', '');
/** Même choix que l'appli : la radio double parfois un caractère ou colle deux codes ; on garde le code connu le plus tardif, puis le plus long. */
function callerOf(raw) {
  const code = raw.trim().toUpperCase(); let best = null, at = -1;
  for (const l of callers().split('\n')) { const i = l.search(/[=:]/); if (i < 1) continue; const k = l.slice(0, i).trim().toUpperCase(), n = l.slice(i + 1).trim(), p = k && n ? code.lastIndexOf(k) : -1; if (p < 0) continue; const e = p + k.length; if (e > at || e === at && k.length > best.k.length) { best = { k, n }; at = e; } }
  return best ? { name: best.n, code: best.k } : { name: null, code };
}
function onCaller(raw) {
  const c = callerOf(raw), now = Date.now(); if (!c.code || A.heard && A.heard.raw === raw && now - A.heard.at < 4000) return;
  const last = A.call && !A.call.tx ? A.call : A.calls[0] && !A.calls[0].tx && now - A.calls[0].end < 3000 ? A.calls[0] : null, who = c.name || 'Code ' + c.code; A.heard = { raw, at: now, who, live: !!(A.call && !A.call.tx) }; if (last) last.who = who;
  say(c.name ? `Appel de ${c.name} (${c.code})` : `Code reçu : ${c.code}, inconnu`);
}
PAGES.callers = () => ({ head: headOf('Équipe', 'Noms des appelants'), view: info('Une ligne par coéquipier : son code d’appel, le signe =, puis son nom.') + `<textarea class="big" data-names rows="8" placeholder="A2 = Paul&#10;A3 = Nina" aria-label="Noms des appelants">${esc(callers())}</textarea>` + info('Le nom s’affiche quand le coéquipier envoie son code au début de son émission. Gardés dans ce navigateur.') });
document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.names !== undefined) mem.set('callers', e.target.value); });

// ------------------------------------------------------------------ couleurs de jour et de nuit
const night0 = () => mem.get('night', { on: false, from: '20:00', to: '07:00', day: 'ciel', night: 'nuit', last: null }), hm = t => { const [h, m] = t.split(':'); return +h * 60 + +m; };
const isNight = (n, d = new Date()) => { const m = d.getHours() * 60 + d.getMinutes(), s = hm(n.from), e = hm(n.to); return s === e ? false : s < e ? m >= s && m < e : m >= s || m < e; };
/** Ne change qu'au passage de l'heure : un thème choisi à la main reste jusqu'au passage suivant, comme dans l'appli. */
function autoNight(force) { const n = night0(), want = isNight(n); if (!n.on || n.last === want && !force) return; n.last = want; mem.set('night', n); A.theme = want ? n.night : n.day; mem.set('theme', A.theme); for (const k in painted) delete painted[k]; render(); }
setInterval(autoNight, 30000);
const THEMES = [['ciel', 'Ciel'], ['clair', 'Clair'], ['nuit', 'Nuit rouge'], ...Object.entries(CAMOS).map(([k, c]) => [k, c.name])], fld = (t, x, h = '') => `<label class="fld"><span><b>${t}</b>${h ? `<small class="mu s">${h}</small>` : ''}</span>${x}</label>`, opts = (a, o, v) => `<select ${a}>${o.map(([x, t]) => `<option value="${esc(String(x))}" ${String(x) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
PAGES.night = () => { const n = night0(); return { head: headOf('Paramètres', 'Jour et nuit'), view: '<div class="list">' + fld('Changer seul', opts('data-night="on"', [[false, 'Non'], [true, 'Oui']], n.on)) + fld('La nuit commence', `<input type="time" data-night="from" value="${n.from}">`) + fld('La nuit finit', `<input type="time" data-night="to" value="${n.to}">`) + fld('Couleurs de jour', opts('data-night="day"', THEMES, n.day)) + fld('Couleurs de nuit', opts('data-night="night"', THEMES, n.night)) + '</div>' + info('Selon l’heure de cet appareil. Change les couleurs de la page, pas l’éclairage de la radio.') }; };

// ------------------------------------------------------------------ raccourcis personnalisés
const cuts = () => mem.get('cuts', []), keepCuts = l => mem.set('cuts', l), CUT_ACTS = [['ab', 'A ⇄ B'], ['call', 'Appel'], ['scan', 'Scan'], ['stealth', 'Furtif'], ['lock', 'Verrou du clavier'], ['power', 'Puissance suivante'], ['reverse', 'Écouter l’entrée du relais'], ['fm', 'Radio FM'], ['spectrum', 'Spectre'], ['dark', 'Écran éteint']];
const cutKeys = { lock: 15, power: 6, reverse: 8, fm: 0 };
/** Profil visé par un raccourci : par identifiant ; un ancien raccourci ne connaît qu'un nom, que plusieurs profils peuvent porter. */
const cutCrews = c => { const l = crews(), k = l.filter(x => x.id === c.v); return k.length ? k : l.filter(x => x.name === c.v); };
const SEQ = [['F1', 18, 'F1'], ['F2', 17, 'F2'], ['MENU', 10, 'MENU'], ['LEFT', 11, '▲ ◀'], ['RIGHT', 12, '▼ ▶'], ['EXIT', 13, 'EXIT'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [String(n), n, String(n)]), ['*', 14, '✱'], ['0', 0, '0'], ['F', 15, 'F'], ['WAIT', null, 'Pause']];
const seqText = s => s.map(x => (SEQ.find(k => k[0] === x.k) || [0, 0, '?'])[2].split(' ')[0] + (x.l ? ' long' : '')).join(' · ');
/** Joue la suite sur la radio, touche par touche, au même rythme que l'appli. Jamais le PTT ; s'arrête si la radio change. */
function runKeys(c) {
  const s = c.seq || []; if (!s.length) return say('Cette suite est vide : ajoutez des touches'); if (notHere('Suite de touches')) return; if (A.snap.fn === 1) return say('Impossible pendant une émission'); if (A.snap.spectrum) return say('Le spectre est ouvert sur la radio : fermez-le d’abord');
  if (A.snap.locked && !(s[0].k === 'F' && s[0].l)) return say('Clavier verrouillé sur la radio : déverrouillez-le, ou commencez la suite par F long');
  return op(async () => { let n = 0; for (const x of s) { const k = SEQ.find(y => y[0] === x.k); A.notice = `Touche ${++n} sur ${s.length}`; render(); if (!k) continue; if (k[1] === null) { await wait(900); continue; } if (A.ptt || !A.link) return say('Suite arrêtée'); A.link.send(Proto.key(k[1], !!x.l)); await wait(x.l ? 1200 : 280); } await freshStatus(); A.values = {}; say(`« ${c.name || 'Suite de touches'} » envoyée : ${many(s.length, 'touche', 'touches')}`); });
}
/** Ancien raccourci, plusieurs profils du même nom : on demande lequel, et on retient la réponse. */
ACT.cutcrew = (i, id) => { const l = cuts(), c = l[+i]; A.dialog = null; if (!c) return render(); c.v = id; keepCuts(l); runCut(+i); };
function cutText(c) {
  if (c.t === 'act') return (CUT_ACTS.find(x => x[0] === c.v) || [0, '?'])[1]; if (c.t === 'ch') return 'Canal ' + c.v;
  if (c.t === 'team') { const k = cutCrews(c); return k.length === 1 ? 'Équipe : ' + k[0].name : k.length ? `Équipe « ${c.v} » : à choisir` : 'Profil d’équipe supprimé'; } if (c.t === 'keys') return (c.seq || []).length ? 'Touches : ' + seqText(c.seq) : 'Suite de touches vide'; const s = byPos(c.p); return s && s.num[A.model] != null ? `${title(s)} : ${labelOf(s, c.v, A.model)}` : 'Réglage absent de ce poste';
}
async function runCut(i) {
  const c = cuts()[i]; if (!c) return; A.dialog = null; render(); if (!A.link || !A.snap) return say('Radio non connectée');
  if (c.t === 'team') {
    const k = cutCrews(c); if (!k.length) return say('Ce profil d’équipe n’existe plus'); if (k.length > 1) return sheet('Quel profil ?', `<p>Plusieurs profils s’appellent « ${esc(c.v)} ». Choisissez celui de ce raccourci : il s’en souviendra.</p>` + k.map(x => `<button class="btn" data-a="cutcrew:${i}:${x.id}">${esc(x.name)} · ${esc(crewText(x))}</button>`).join(''));
    if (c.v !== k[0].id) { const l = cuts(); l[i].v = k[0].id; keepCuts(l); } return applyCrew(k[0]);
  }
  if (c.t === 'keys') return runKeys(c);
  if (c.t === 'ch') return place(c.v - 1, A.snap.sel);
  if (c.t === 'set') { const s = byPos(c.p); if (!s || !accepts(s, c.v, A.model)) return say('Ce réglage n’existe pas sur ce poste'); if (A.values[s.p] === undefined) { const r = decodeSettings(await ask([0x0A, 1, s.p]), [s.p]); if (r) A.values[s.p] = r[s.p]; } return A.values[s.p] === c.v ? say(`${title(s)} est déjà sur ${labelOf(s, c.v, A.model)}`) : choose(s, c.v); }
  if (c.v === 'ab') return pick(1 - A.snap.sel); if (c.v === 'dark') return screenDark(); if (cutKeys[c.v] === undefined) return ACT[c.v](); if (notHere(cutText(c))) return; if (A.locked || A.ptt || A.op) return say(A.locked || 'Impossible pour l’instant, réessayez'); A.link.send(Proto.key(cutKeys[c.v], true)); say(cutText(c) + ' : touche envoyée à la radio');
}
PAGES.cuts = () => { const l = cuts(); return { head: headOf('UV-Kx OPS', 'Mes raccourcis', l.length < 9 ? '<button class="btn" data-a="cutnew">Nouveau</button>' : ''), view: l.length ? `<div class="list">${l.map((c, i) => `<div class="it"><button class="grow cutgo" data-a="cutgo:${i}"><strong>${esc(c.name || cutText(c))}</strong><small>${esc(c.name ? cutText(c) : 'Toucher pour lancer')}</small></button><button class="btn" data-a="go:cut:${i}">Modifier</button></div>`).join('')}</div>` : info('Aucun raccourci. Un raccourci lance d’un appui un réglage, un canal, une action, un profil d’équipe ou une suite de touches. Neuf au plus.') }; };
PAGES.cut = n => {
  const c = cuts()[+n]; if (!c) return { head: headOf('Raccourcis', 'Raccourci'), view: info('Ce raccourci n’existe plus.') }; const sets = settingsOf(A.model).filter(s => !s.warn && !isAction(s) && (kindOf(s, A.model).c || kindOf(s, A.model).s || kindOf(s, A.model).r)), s = c.t === 'set' ? byPos(c.p) : null, k = s && kindOf(s, A.model), vals = k ? k.c || (k.s ? [[0, 'Non'], [1, 'Oui']] : [...Array(k.r[1] - k.r[0] + 1)].map((_, i) => [k.r[0] + i, String(k.r[0] + i)])) : [];
  return { head: headOf('Raccourcis', c.name || 'Nouveau raccourci'), view: '<div class="list">' + fld('Nom', `<input data-cut="name" maxlength="18" value="${esc(c.name)}">`, 'Vide : nom automatique') + fld('Ce qu’il fait', opts('data-cut="t"', [['act', 'Une action'], ['set', 'Un réglage'], ['ch', 'Aller à un canal'], ['team', 'Un profil d’équipe'], ['keys', 'Une suite de touches']], c.t)) + (c.t === 'act' ? fld('Action', opts('data-cut="v"', CUT_ACTS, c.v)) : c.t === 'ch' ? fld('Canal', `<input data-cut="v" inputmode="numeric" value="${c.v}">`, 'De 1 à 1 024') : c.t === 'team' ? crews().length ? fld('Profil', opts('data-cut="v"', [...(cutCrews(c).length === 1 ? [] : [['', 'À choisir']]), ...crews().map(x => [x.id, `${x.name} · canal ${x.c}`])], cutCrews(c).length === 1 ? cutCrews(c)[0].id : '')) : info('Aucun profil : créez-en un dans Équipe.') : c.t === 'keys' ? `<div class="seq"><p><b>${esc((c.seq || []).length ? seqText(c.seq) : 'Touchez les touches dans l’ordre')}</b></p><p class="s mu">Comme sur le clavier de la radio, 30 au plus. Le PTT n’en fait jamais partie.</p><div class="g4">${SEQ.map(([id, , t]) => `<button class="btn" data-a="seqadd:${n}:${id}" ${(c.seq || []).length > 29 ? 'disabled' : ''}>${t}</button>`).join('')}</div><div class="g2"><button class="btn ${A.seqLong ? 'main' : ''}" data-a="seqlong" aria-pressed="${!!A.seqLong}">Prochaine : appui long</button><button class="btn" data-a="seqback:${n}" ${(c.seq || []).length ? '' : 'disabled'}>Retirer la dernière</button></div></div>` : fld('Réglage', opts('data-cut="p"', sets.map(x => [x.p, `${numOf(x)} ${x.name}`]), c.p)) + fld('Valeur', opts('data-cut="v"', vals, c.v))) + `</div><button class="btn main" style="width:100%;margin-top:10px" data-a="cutgo:${n}">Essayer</button><button class="btn bad" style="width:100%;margin-top:16px" data-a="cutdel:${n}">Supprimer ce raccourci</button>` };
};
document.addEventListener('change', e => {
  const d = e.target.dataset || {}, v = e.target.value;
  if (d.night) { const n = night0(); n[d.night] = d.night === 'on' ? v === 'true' : v || n[d.night]; mem.set('night', n); e.target.blur(); delete painted.view; n.on ? autoNight(true) : render(); }
  if (d.cut) { const i = +A.page.split(':')[1], l = cuts(), c = l[i]; if (!c) return; const first = p => { const k = kindOf(byPos(p), A.model); return A.values[p] ?? (k.c ? k.c[0][0] : k.s ? 0 : k.r[0]); };
    if (d.cut === 'name') c.name = v.trim(); else if (d.cut === 't') { c.t = v; c.p = 2; c.v = v === 'act' ? 'ab' : v === 'ch' ? 1 : v === 'team' ? (crews()[0] || { id: '' }).id : v === 'keys' ? '' : first(2); if (v === 'keys') c.seq = c.seq || []; } else if (d.cut === 'p') { c.p = +v; c.v = first(c.p); } else if (c.t === 'ch') { const n = +v; if (!(Number.isInteger(n) && n >= 1 && n <= 1024)) say('Canal de 1 à 1 024'); else c.v = n; } else c.v = c.t === 'set' ? +v : v;
    keepCuts(l); e.target.blur(); delete painted.view; render(); }
});

/** canaux.csv du fichier .k1r : mêmes colonnes que l'appli. Lecture seule, la restauration se fait depuis memoire.bin. */
function k1rCsv(b) {
  const P = ['USER', 'LOW 1', 'LOW 2', 'LOW 3', 'LOW 4', 'LOW 5', 'MID', 'HIGH'], M = ['FM', 'AM', 'USB'], f = hz => (hz / 1e6).toFixed(5).replace(/0{1,4}$/, '').replace('.', ',');
  return 'Canal;Nom;Réception (MHz);Émission (MHz);Mode;Puissance;Largeur;Sous-ton RX;Sous-ton TX;Pas (kHz);Listes;Écoute seule\n' + b.ch.map(([i, s]) => { const r = b64.from(s), e = Rec.edit(r), tone = t => t ? toneLabel(t) : ''; const q = s => /^[=+\-@]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; return [i + 1, q(e.name), f(e.hz), f(e.hz + (e.dir === 1 ? e.shift : e.dir === 2 ? -e.shift : 0)), M[e.mode] || '', P[e.power] || '', e.narrow ? 'étroite' : 'large', tone(e.rx), tone(e.tx), ((STEP_ENUM[r[14]] || 12500) / 1000).toFixed(2).replace('.', ','), e.list === 0 ? '' : e.list === 25 ? 'toutes' : e.list, e.rxOnly || e.mode ? 'oui' : ''].join(';') + '\n'; }).join('');
}
Object.assign(ACT, {
  seqadd(i, k) { const l = cuts(), c = l[+i]; if (!c) return; c.seq = [...(c.seq || []), { k, l: !!A.seqLong && k !== 'WAIT' }].slice(0, 30); A.seqLong = false; keepCuts(l); render(); }, seqback(i) { const l = cuts(), c = l[+i]; if (c && c.seq) c.seq.pop(); keepCuts(l); render(); }, seqlong() { A.seqLong = !A.seqLong; render(); },
  cutnew() { const l = cuts(); l.push({ name: '', t: 'act', v: 'ab', p: 2 }); keepCuts(l); go('cut:' + (l.length - 1)); }, cutgo: i => runCut(+i), cutdel(i) { const l = cuts(), [x] = l.splice(+i, 1); keepCuts(l); go('cuts'); say('Raccourci supprimé', local(() => { const n = cuts(); n.splice(+i, 0, x); keepCuts(n); say('Raccourci remis'); })); },
  bkname(id) { const b = backupOf(id); if (!b) return; dialog('Renommer la sauvegarde', `Nom actuel : « ${b.name} ».`, 'Renommer', () => { const t = (A.input || '').trim(); if (!t) return say('Donnez un nom'); const l = backups(), x = l.find(y => backupId(y) === id); if (!x) return; x.name = t; mem.set('backups', l); say(`Renommée « ${t} »`); }, false, b.name); },
  spfall() { A.fallOpen = !specFall(); mem.set('fall', A.fallOpen); delete painted.view; render(); specPaint(); drawSpectrum(); }
});

// ------------------------------------------------------------------ menus que la radio ne règle que sur son écran
const SELF = [
  { sec: 'calls', name: 'Code envoyé à la fin', radio: 'DWCode', num: [48, 46], help: 'Chiffres, A à D, * ou #.' },
  { sec: 'sys', name: 'Charger une banque de réglages', radio: 'SetCfg', num: [75, 73], help: 'Change tous les réglages et les canaux d’un coup.' },
  { sec: 'sys', name: 'Indicatif de la station', radio: 'MyCall', num: [80, 75], help: 'Utilisé par les applis de la radio, 10 caractères.' },
  { sec: 'sys', name: 'Informations système', radio: 'SysInf', num: [54, 52], help: 'Version, date et batterie, vues sur la radio.' },
  { sec: 'sys', name: 'Aide des touches', radio: 'KeyInf', num: [86, null], help: 'Rappel des raccourcis du clavier.' }
];
const selfRow = s => withAide(s.radio, `<button class="it" data-a="self:${s.radio}"><span class="num">${s.num[A.model]}</span><span class="grow"><strong>${esc(s.name)}</strong><small>${esc(s.radio)}<br>${esc(s.help)} Se règle sur l’écran de la radio.</small></span>${icon('radio')}</button>`);
const selfList = id => SELF.filter(s => s.sec === id && s.num[A.model] != null);
for (const id of ['calls', 'keys', 'sys']) { const was = EXTRA[id]; EXTRA[id] = () => (was ? was() : '') + selfList(id).map(selfRow).join(''); }
/** Ouvre le menu sur la radio et montre son écran ; ne valide jamais rien : c'est à l'utilisateur d'appuyer sur MENU. */
async function openSelf(name) {
  const s = SELF.find(x => x.radio === name), n = s && s.num[A.model]; if (!n || notHere(s.name)) return; if (!A.link || !A.snap) return say('Radio non connectée'); if (A.locked) return say(A.locked);
  if (!A.real) return say(`La radio simulée n’a pas d’écran de menus. Sur une vraie radio, le menu ${n} (${s.radio}) s’ouvrirait ici.`);
  if (A.ptt || A.pending || A.snap.fn === 1) return say('Impossible pendant une émission ou un envoi'); if (A.snap.fn === 5) return say('Arrêtez d’abord le balayage'); if (A.snap.locked) return say('Clavier verrouillé sur la radio : déverrouillez-le d’abord');
  const gen = A.gen, at = performance.now(); go('screen'); say(`Ouverture du menu ${n}, ${s.radio}…`);
  for (const k of [13, 13, 10, Math.floor(n / 10), n % 10]) { if (gen !== A.gen || A.page !== 'screen' || !A.link) return; A.link.send(Proto.key(k)); await wait(280); }
  await wait(500); if (gen === A.gen && A.page === 'screen') say(A.link.screenAt > at ? `Touches envoyées. Vérifiez à l’écran : menu ${n}, ${s.radio}. MENU pour modifier, EXIT pour sortir.` : `Touches envoyées, mais la radio n’a pas renvoyé d’image : regardez son écran avant d’appuyer sur MENU.`);
}
ACT.self = openSelf;
/** Bluetooth demandé sur un poste qui ne l'a pas : la raison, et le bon chemin. */
ACT.nobt = () => sheet('Bluetooth de la radio', `<p>${A.model === 1 ? `L’${esc(A.modelName)} n’a pas de Bluetooth. Pour se passer de câble, il faut le boîtier K1 Relais.` : `UV-K10 Pro : firmware r44 minimum (0.95.044). Le vôtre est en r${Rev.now}. Prenez la 0.96.046 : elle garde les numéros d’origine, et BlueTh y est le menu 93.\n\nSans mettre à jour, le boîtier K1 Relais donne déjà toutes les fonctions sans fil.`}</p>${APK ? '' : `<button class="btn main" data-a="plug:bt">Relier par le boîtier</button>`}${A.model === 1 || APK ? '' : '<button class="btn" data-a="plug:nat">J’ai mis à jour : liaison directe</button>'}`);
const noBt = () => A.model === 1 || Rev.now < 44;
const btRow = () => { const t = A.model === 1 ? 'Pas de Bluetooth sur ce poste : passez par le boîtier' : `K10 : firmware r44 minimum, le vôtre est en r${Rev.now}`, b = `<button class="it na" data-a="nobt"><span class="num">${A.model === 1 ? '–' : 93}</span><span class="grow"><strong>Bluetooth de la radio</strong><small>BlueTh<br>${t}</small></span>${icon('next')}</button>`; return A.model === 1 ? b : withAide('BlueTh', b); };
const BATT = withAide('BatTyp', `<div class="it"><span class="num">91</span><span class="grow"><strong>Type de batterie</strong><small>BatTyp<br>Un seul type admis sur ce poste.</small></span><b>2600 mAh K10</b></div>`);
// Menus d'origine que ce firmware n'a pas : ils gardent leur numéro, grisés, comme sur la radio.
const NONE = [['SetKey', 'Touche RescueOps', [72, 70]], ['AprsRx', 'Messages APRS en arrière-plan', [81, 76]], ['AprsAk', 'Accusé de réception APRS', [82, 77]], ['AprsBn', 'Balise de position APRS', [83, 78]]];
const noneRow = ([radio, name, num]) => withAide(radio, `<div class="it na"><span class="num">${num[A.model]}</span><span class="grow"><strong>${name}</strong><small>${radio}<br>Non disponible dans ce firmware.</small></span><b>N/A</b></div>`);
{ const was = EXTRA.sys; EXTRA.sys = () => was() + (A.model === 0 ? BATT : '') + NONE.slice(1).map(noneRow).join('') + (A.model === 0 && noBt() ? btRow() : ''); const keys = EXTRA.keys; EXTRA.keys = () => keys() + noneRow(NONE[0]); const safe = EXTRA.safe; EXTRA.safe = () => (safe ? safe() : '') + (A.model === 0 && (Rev.now === 44 || Rev.now === 45) ? info(`Votre radio (r${Rev.now}) affiche F Lock, 350 En, BatCal, BatTyp et Reset un numéro trop haut. Le firmware 0.96.046 remet les numéros d’origine.`) : ''); }
MORE = () => [...(A.model === 0 ? [{ name: 'Type de batterie', radio: 'BatTyp', num: [91, null], row: BATT }] : []), ...SELF.filter(s => s.num[A.model] != null).map(s => ({ ...s, row: selfRow(s) })), ...(noBt() ? [{ radio: 'BlueTh', name: 'Bluetooth de la radio, sans fil', num: [93, null], row: btRow() }] : []), ...NONE.map(x => ({ radio: x[0], name: x[1], num: x[2], row: noneRow(x) })),
  ...[['UPCode', 'Code envoyé au début', [47, 45], 'sec:calls'], ['SetRGB', 'Couleur de l’écran', [87, null], 'rgb'], ['TxOffs', 'Décalage d’émission', [8, 8], 'channels'], ['ChSave', 'Enregistrer un canal', [15, 15], 'channels'], ['ChDele', 'Effacer un canal', [16, 16], 'channels'], ['ChName', 'Nom du canal', [17, 17], 'channels']].filter(x => x[2][A.model] != null).map(([radio, name, num, to]) => ({ radio, name, num, row: withAide(radio, item('go:' + to, `<b style="width:44px;font-size:20px">${num[A.model]}</b>`, name, radio + (to === 'channels' ? ' · dans Canaux' : ''), icon('next'))) }))];

// ------------------------------------------------------------------ écran éteint, sans toucher au reste (39 BLTxRx, 36 BLTime)
function screenDark() {
  return op(async () => { const at = [39, 36], r = decodeSettings(await ask([0x0A, 2, ...at]), at); if (!r) return say('Éclairage non lu : rien n’a été changé'); const key = 'dark' + A.model, was = mem.get(key, null), on = !(r[39] === 0 && r[36] === 0), want = on ? { 39: 0, 36: 0 } : was || { 39: 1, 36: 4 }; if (on) mem.set(key, { 39: r[39], 36: r[36] });
    for (const p of at) { const why = r[p] === want[p] ? null : await write(byPos(p), want[p], null); if (why) return say('Éclairage : ' + why); } say(on ? 'Éclairage de la radio coupé, même pendant les appels' : 'Éclairage de la radio rétabli'); });
}

// ------------------------------------------------------------------ canaux : déplacer, changer le pas, enregistrer la ligne affichée
function moveChannel(i, to) {
  const r = seen()[i], b = A.chBank, n = to - 1, back = () => { delete painted.view; render(); }; if (n === i) return; if (A.read !== 1024 || A.stale || b !== bank()) { back(); return say('Laissez finir la lecture des canaux avant d’en déplacer un'); } if (!Number.isInteger(n) || n < 0 || n > 1023) { back(); return say('Numéro de canal de 1 à 1 024'); }
  if (seen()[n]) { back(); return say(`Le canal ${to} est occupé par « ${Rec.name(seen()[n]) || 'sans nom'} » : choisissez un numéro libre`); } if (shownOn(A.snap, i)) { back(); return say('Ce canal est affiché sur une ligne : mettez-y d’abord un autre canal'); } if (notHere('Déplacer un canal')) return back(); if (A.draft) { if (A.op || A.draftFor !== draftKey()) { back(); return prepare(i, r, ''); } const undo = draftUndo(), f = A.lot.from[i] ?? i; prepare(n, r, '', f); prepare(i, null, ''); go('chan:' + n); return say(`Déplacement au ${to} préparé`, undo); }
  return op(async () => { const go2 = async (x, y) => { const w = await putChannel(y, r, b, null); if (w) return w; const v = await wipeChannel(x, r, b); return v && `copié, mais l’ancien reste : ${v}`; }, why = await go2(i, n); if (!why) go('chan:' + n); say(why ? 'Déplacement : ' + why : `Canal ${i + 1} déplacé au ${to}${Rec.lock(r) ? '. Protection TXLock à remettre dans le menu' : ''}`, why ? null : async () => { const w = await go2(n, i); if (!w) go('chan:' + i); say(w ? 'Non annulé : ' + w : `Canal remis au ${i + 1}`); }); });
}
document.addEventListener('change', e => { const d = e.target.dataset || {}; if (d.move !== undefined) { e.target.blur(); moveChannel(+d.move, +e.target.value); } if (d.step !== undefined) { e.target.blur(); const c = A.page.startsWith('bkchan:') ? copyOf() : null, r = Uint8Array.from((c ? c.chans : seen())[+d.step]); r[14] = +e.target.value; c ? copySave(+d.step, r) : saveChannel(+d.step, r); } });
/** Comme ChSave sur la radio : la fréquence et les réglages de la ligne active deviennent un canal. */
async function lineRecord(aim) {
  const s = await freshStatus(), l = s && s.lines[s.sel]; if (!l) return 'ligne non lue'; if (aimOf(s) !== aim) return 'la ligne a changé sur la radio, recommencez'; if (l.kind === 0) { const r = await readRec(l.number - 1, s.bank); return r || 'canal non relu'; }
  const at = [1, 2, 9, 12, 7, 47], v = decodeSettings(await ask([0x0A, at.length, ...at]), at), tn = decodeSettings(await ask([0x0A, 4, 3, 4, 5, 6]), [3, 4, 5, 6]), d = await ask([5]), tx = txOf(d); if (!v || !tn || !tx) return 'réglages de la ligne non lus';
  const off = tx - l.hz, r = Rec.apply(null, { name: '', hz: l.hz, dir: off > 0 ? 1 : off < 0 ? 2 : 0, shift: Math.abs(off), mode: v[12] || 0, power: v[2] ?? 1, narrow: !!v[9], rxOnly: l.rxOnly, rx: tn[3] ? tn[3] + 50 : tn[4] || 0, tx: tn[5] ? tn[5] + 50 : tn[6] || 0, list: l.list <= 25 ? l.list : 0 });
  r[14] = Math.max(0, STEP_ENUM.indexOf(STEP_HZ[v[1]])); if (v[47]) r[13] = v[47] << 1; return r;
}
ACT.storeline = () => {
  if (notHere('Enregistrer un canal') || A.read !== 1024 || !A.snap) return; if (A.draft) return say('Envoyez ou abandonnez d’abord les changements préparés'); let free = 0; while (A.chans[free]) free++; const L = LAB[A.snap.sel], b = A.chBank, aim = aimOf(A.snap);
  dialog(`Enregistrer la ligne ${L}`, `${lineText(A.snap.sel).freq} MHz et ses réglages. Dans quel canal, de 1 à 1 024 ?`, 'Enregistrer', () => { const n = (A.input || '').trim() === '' ? free + 1 : +A.input, i = n - 1; if (!Number.isInteger(n) || n < 1 || n > 1024) return say('Numéro de canal de 1 à 1 024');
    const put = () => op(async () => { const r = await lineRecord(aim); if (typeof r === 'string') return say('Non enregistré : ' + r); if (aimOf(await freshStatus()) !== aim) return say('Non enregistré : la ligne a changé sur la radio, recommencez'); const old = A.chans[i], rec = Uint8Array.from(r); if (!Rec.name(rec)) { rec.fill(0, 16, 26); [...('CANAL ' + n)].forEach((c, k) => rec[16 + k] = c.charCodeAt(0)); } const why = await putChannel(i, rec, b); say(why ? 'Non enregistré : ' + why : `Ligne ${L} enregistrée dans le canal ${n}`, why ? null : async () => { const w = old ? await putChannel(i, old, b, rec) : await wipeChannel(i, rec, b); say(w ? 'Non annulé : ' + w : 'État d’avant remis'); }); });
    A.chans[i] ? dialog(`Remplacer le canal ${n} ?`, `« ${Rec.name(A.chans[i]) || 'sans nom'} », ${mhz(Rec.hz(A.chans[i]))} MHz, sera remplacé.`, 'Remplacer', put, true) : put(); }, false, String(free + 1));
};

// ------------------------------------------------------------------ boîtier : lumière et veille, mêmes commandes que l'appli
const BOX = { led: [[0, 'Éteinte'], [1, 'Faible'], [2, 'Normale']], sleep: [[0, 'Jamais'], [5, '5 min'], [10, '10 min'], [30, '30 min']] };
PAGES.box = () => ({ head: headOf('Paramètres', 'Boîtier'), view: A.real && A.port.ctl ? '<div class="list">' + fld('Lumière', opts('data-box="led"', BOX.led, mem.get('boxled', 1)), 'Le boîtier ne la relit pas : valeur choisie ici') + fld('Veille sans radio', opts('data-box="sleep"', BOX.sleep, mem.get('boxsleep', 10))) + '</div>' : info('Aucun boîtier relié, ou version trop ancienne.') });
async function boxSend(op1, v) { const c = A.real && A.port.ctl; if (!c) return false; for (let k = 0; k < 10; k++) { try { await c.writeValueWithResponse(Uint8Array.of(op1, v)); return true; } catch (e) { await wait(150); } } return false; }
document.addEventListener('change', async e => { const k = e.target.dataset && e.target.dataset.box; if (!k) return; const v = +e.target.value; e.target.blur(); const ok = await boxSend(k === 'led' ? 1 : 2, v); if (ok) mem.set('box' + k, v); delete painted.view; say(ok ? 'Réglage envoyé au boîtier' : 'Le boîtier n’a pas accepté le réglage'); });

// ------------------------------------------------------------------ aide embarquée
PAGES.help = n => n ? { head: headOf('Aide', n === 'mode' ? 'Mode d’emploi de l’appli' : 'Fonctions de la radio'), view: `<iframe class="aide" sandbox="allow-scripts" title="Aide" srcdoc="${esc(AIDES[n])}"></iframe>` } : { head: headOf('Paramètres', 'Aide'), view: `<div class="list">${item('go:help:radio', '', 'Fonctions de la radio', 'Le firmware F4HWN Fusion, touche par touche', icon('next'))}${item('go:help:mode', '', 'Mode d’emploi de l’appli', 'Écrit pour Android, valable ici pour l’essentiel', icon('next'))}</div>` };
// Fenêtre ouverte : Tab tourne dans ses boutons au lieu de sortir de la page.
addEventListener('keydown', e => { if (e.key !== 'Tab' || !A.dialog) return; const l = [...$('over').querySelectorAll('button:not(:disabled),input,select,textarea')], now = document.activeElement, i = l.indexOf(now); if (!l.length || i > 0 && i < l.length - 1 || i === 0 && !e.shiftKey && l.length > 1 || i === l.length - 1 && e.shiftKey && l.length > 1) return; e.preventDefault(); l[e.shiftKey ? l.length - 1 : 0].focus(); });

// ------------------------------------------------------------------ écran principal d'origine : « Complète » et « En opération », au choix avec le nouvel accueil
/** 0 Complète, 1 En opération, 2 Nouvel accueil : mêmes numéros que dans l'appli Android. */
const uiMode = () => mem.get('ui', 2), LABELS = ['Complète', 'En opération', 'Nouvel accueil'];
/** Sept raccourcis de départ, ceux de l'appli ; une liste vidée volontairement reste vide. */
const CUTS0 = [['A ⇄ B', 'ab'], ['Puissance', 'power'], ['Appel', 'call'], ['Scan', 'scan'], ['Verrou', 'lock'], ['Furtif', 'stealth'], ['Écran éteint', 'dark']].map(([name, v]) => ({ name, t: 'act', v, p: 2 }));
if (mem.get('cuts', null) === null) mem.set('cuts', CUTS0);
/** Inscription sous chaque touche : la fonction en français, ou celle de la radio. */
const PAD = [[1, '1', 'BAND', 'Bande'], [2, '2', 'A/B', 'A/B'], [3, '3', 'VFO/MR', 'Fréq/Can'], [4, '4', 'FC', 'Copie'], [5, '5', 'NOAA', 'Spectre'], [6, '6', 'H/M/L', 'Puiss.'], [7, '7', 'VOX', 'VOX'], [8, '8', 'R', 'Inv. relais'], [9, '9', 'CALL', 'Appel'], [14, '✱', 'SCAN', 'Scan'], [0, '0', 'FM', 'Radio FM'], [15, 'F', '#', 'Verrou']];
const padKey = (k, n, s = '') => `<button class="key" data-k="${k}"><b>${n}</b>${s ? `<small>${esc(s)}</small>` : ''}</button>`;
const topKeys = () => `<div class="topk">${[[18, 'F1'], [17, 'F2'], [10, 'MENU'], ...(mem.get('arrows', 'h') === 'v' ? [[11, '▲'], [12, '▼']] : [[11, '◀'], [12, '▶']]), [13, 'EXIT']].map(([k, n]) => padKey(k, n)).join('')}</div>`;
const padKeys = () => `<div class="pad">${PAD.map(([k, n, r, f]) => padKey(k, n, mem.get('labels', 'f') === 'f' ? f : r)).join('')}</div>`;
const chipOf = (c, i) => { const s = A.snap, L = s ? LAB[s.sel] : ''; return `<button class="chip" data-a="cutgo:${i}">${c.t === 'act' && c.v === 'power' && s ? `<small>Puiss. ${L}</small> <b>${esc(lineText(s.sel).power)}</b>` : `<b>${esc(c.name || cutText(c))}</b>`}</button>`; };
const lcdBox = () => `<div class="lcdf"><canvas class="lcd" id="lcd2" width="128" height="64" aria-label="Écran de la radio"></canvas><button class="ia" data-a="go:help:radio">i&nbsp; aide</button></div>`;
const pttBig = () => `<button id="ptt" class="ptt ${lite() ? 'dim' : ''} ${A.ptt ? A.ptt.air ? 'air' : 'ask' : ''}">${A.ptt ? A.ptt.air ? 'ÉMISSION' : 'Demande d’émission…' : lite() ? 'PTT : par le câble ou le boîtier' : 'Maintenir pour émettre (PTT)'}</button>`;
function opBand() { const s = A.snap; if (!s || A.waiting) return ['', A.waiting || 'Radio non connectée']; if (s.fn === 1) return ['tx', '●  ÉMISSION']; if (s.fn === 2) return ['rx', '●  RÉCEPTION' + (A.heard && A.heard.live ? '  ·  ' + A.heard.who : '')]; return ['', `Veille  ·  Ligne ${LAB[s.sel]}  ·  ${lineText(s.sel).power}`]; }
const homeNew = PAGES.home;
const showPtt = () => mem.get('showptt', true), noPtt = x => showPtt() ? x : { ...x, foot: '' };
PAGES.home = () => noPtt(homeAny());
const homeAny = () => {
  const ui = uiMode(); if (ui === 2) { const x = homeNew(); return showPtt() ? x : { ...x, view: x.view + `<button class="btn" style="width:100%;margin-top:8px" data-a="go:log">Journal</button>` }; } const l = cuts(), head = homeNew().head;
  if (ui === 1) { const [k, t] = opBand(); return { head, view: `<div class="old op"><div class="row"><button class="btn sm" data-a="ui:0">‹ Complète</button></div><div class="band ${k}" role="status">${esc(t)}</div>${lcdBox()}${A.opKeys ? `<button class="btn sm wide" data-a="opkeys">Masquer le clavier ▴</button>${topKeys()}${padKeys()}` : `<div class="chips2">${l.map(chipOf).join('')}</div><button class="btn sm wide" data-a="opkeys">Clavier de la radio ▾</button>`}</div>`, foot: pttBig() }; }
  return { head, view: `<div class="old">${lcdBox()}${mem.get('showcuts', true) ? `<div class="panel"><div class="row"><span class="grow s mu"><b>RACCOURCIS ${l.length}/9</b></span><button class="btn sm" data-a="ui:1">En opération</button><button class="btn sm" data-a="go:cuts">Modifier</button></div><div class="chips3">${l.map(chipOf).join('')}${l.length < 9 ? '<button class="chip add" data-a="cutnew" aria-label="Nouveau raccourci">+</button>' : ''}</div></div>` : ''}${topKeys()}${padKeys()}<div class="g4 links">${[['Menu', 'go:menu'], ['Canaux', 'go:channels'], ['Équipe', 'go:team'], ['Journal', 'go:log']].map(([n, a]) => `<button class="btn sm" data-a="${a}">${n}</button>`).join('')}</div></div>`, foot: pttBig() };
};
ENTER.home = () => { if (uiMode() < 2 && A.real && !lite()) ask([4], 800); };      // la radio renvoie alors tout son écran
Object.assign(ACT, {
  ui(n) { mem.set('ui', +n); A.opKeys = false; go('home'); }, opkeys() { A.opKeys = !A.opKeys; render(); },
  
  cutreset() { const old = cuts(); keepCuts(CUTS0.map(c => ({ ...c }))); A.dialog = null; say('Raccourcis de départ remis', local(() => { keepCuts(old); say('Vos raccourcis sont remis'); })); }
});

// ------------------------------------------------------------------ mode furtif : mêmes trois niveaux que l'appli Android
const STEALTH = ['Très sombre', 'Éteint', 'Profond'], stealthMem = () => mem.get('furtif' + A.model, null);
/** Furtif en cours : noté ici (réglages à remettre), ou signalé par la radio. */
window.inStealth = () => !!(A.snap && A.snap.stealth || A.rev && stealthMem());
/** Entre : les réglages présents sont lus, gardés, puis assombris. Sort : ils sont remis tels qu'ils étaient. */
function toggleStealth() {
  return op(async () => {
    const at = [39, 36, 38, 60], on = inStealth(), was = stealthMem(), level = mem.get('furtifniveau', 2), inv = mem.get('furtifinverse', false); const deep = async x => refusal(await ask([7, x]));
    const put = async want => { for (const q of at) if (want[q] !== undefined) { const r = decodeSettings(await ask([0x0A, 1, q]), [q]); if (!r) return byPos(q).name + ' non lu'; if (r[q] === want[q]) continue; const why = await write(byPos(q), want[q], null); if (why) return byPos(q).name + ', ' + why; } return null; };
    if (on) { const why = A.snap && A.snap.stealth ? await deep(0) : null; const why2 = why || (was ? await put(was) : null); if (!why2) mem.set('furtif' + A.model, null); await freshStatus(); return say(why2 ? 'Furtif : ' + why2 : 'Écran et voyants de la radio rallumés'); }
    if (level < 2 || inv) { const r = decodeSettings(await ask([0x0A, at.length, ...at]), at); if (!r) return say('Éclairage non lu : rien n’a été changé'); mem.set('furtif' + A.model, r); const why = await put({ ...(level === 0 ? { 39: 0, 38: 1 } : level === 1 ? { 39: 0, 36: 0 } : {}), ...(inv ? { 60: 1 } : {}) }); if (why) return say('Furtif incomplet : ' + why + '. Touchez encore Furtif pour tout remettre'); }
    const why = level === 2 ? await deep(1) : null; await freshStatus(); say(why ? 'Furtif : ' + why : level === 2 ? 'Écran et voyants de la radio éteints' : level === 1 ? 'Éclairage de la radio coupé, même pendant les appels' : 'Éclairage de la radio au minimum, éteint pendant les appels');
  });
}

// ------------------------------------------------------------------ Paramètres : les mêmes rubriques que dans l'appli Android
const canBuzz = () => 'vibrate' in navigator && (navigator.maxTouchPoints > 0 || ANDROID);
function buzz() { if (canBuzz() && mem.get('vibre', true)) navigator.vibrate(30); }
const VERSION = '0.97', CREDITS = [['D’jé', 'Idée, conception, essais sur le terrain'], ['Claude (Anthropic)', 'Développement de l’appli, du firmware Fusion PTT et du boîtier K1 Relais'], ['Armel F4HWN', 'Firmware F4HWN, sur lequel repose Fusion PTT'], ['ChatGPT (OpenAI)', 'Revues de code et propositions de design']];
const YN = [[true, 'Oui'], [false, 'Non']];
PAGES.prefs = () => {
  const sec = (t, body, note = '') => `<h2 class="ps">${t}</h2><div class="list">${body}</div>${note ? `<p class="s mu pn">${note}</p>` : ''}`, pick1 = (t, k, o, now, h = '') => fld(t, opts(`data-pref="${k}"`, o, now), h), to = (a, t, h, r = icon('next')) => item(a, '', t, h, r), t = mapTeam(), K10 = A.model === 0;
  return { head: headOf('UV-Kx OPS', 'Paramètres'), view:
    sec('Liaison avec la radio', to('link', 'Radio reliée', A.real ? A.port.label : 'Simulation', icon('next')) + (A.real && A.port.ctl ? to('go:box', 'Lumière et veille du boîtier', 'Commandes du boîtier K1 Relais') : ''), A.real && A.port.ctl ? '' : 'Lumière et veille apparaissent ici avec un boîtier K1 Relais relié.') +
    sec('Commandes de la radio', to('go:menu', 'Menu complet', 'Par thème ou par numéro') + to('go:sec:keys', 'Touches latérales et verrou', 'F1, F2' + (K10 ? ', F3' : '') + ', MENU long') + to('go:sec:screen', 'Écran et éclairage', 'Durée, luminosité, polices') + to('go:sec:rx', 'Son et réception', 'Squelch, volume, bip des touches') + (K10 ? to('go:rgb', 'Couleur de l’écran', 'Menu 87, SetRGB') : ''), 'Ces réglages sont écrits dans la radio. Le reste de cette page ne concerne que cet appareil.') +
    sec('Interface', pick1('Écran principal', 'ui', LABELS.map((n, i) => [i, n]), uiMode(), 'Complète et En opération : les écrans d’origine') + pick1('Bouton PTT', 'showptt', [[true, 'Affiché'], [false, 'Masqué']], showPtt()) + pick1('Bandeau de raccourcis', 'showcuts', [[true, 'Affiché'], [false, 'Masqué']], mem.get('showcuts', true), 'Écran Complète') + pick1('Étiquettes des touches', 'labels', [['f', '5 · Spectre'], ['r', '5 · NOAA']], mem.get('labels', 'f')) + pick1('Flèches', 'arrows', [['h', '◀ ▶'], ['v', '▲ ▼']], mem.get('arrows', 'h')) +
      (canBuzz() ? pick1('Vibrer aux appuis longs', 'vibre', YN, mem.get('vibre', true)) : fld('Vibrer aux appuis longs', '<b class="mu">Indisponible</b>', 'Cet appareil n’a pas de vibreur ; la touche change de couleur')) + to('go:cuts', 'Mes raccourcis', `${cuts().length} sur 9`) + to('cutreset', 'Rétablir les sept raccourcis de départ', 'Peut être annulé', '')) +
    sec('Couleurs', pick1('Thème', 'theme', THEMES, A.theme) + to('go:night', 'Jour et nuit', night0().on ? `Automatique, de ${night0().from} à ${night0().to}` : 'Changement automatique éteint')) +
    sec('Mode furtif', pick1('Écran de la radio', 'furtifniveau', STEALTH.map((n, i) => [i, n]), mem.get('furtifniveau', 2)) + pick1('Inverser l’écran', 'furtifinverse', YN, mem.get('furtifinverse', false), 'Fond noir, chiffres clairs'), ['Très sombre : la radio s’éclaire au minimum quand on la touche, plus aux appels.', 'Éteint : elle ne s’éclaire plus du tout, même en touchant ses touches.', 'Profond : écran entièrement noir et voyants éteints.'][mem.get('furtifniveau', 2)] + ' À la sortie, la page remet les réglages lus à l’entrée.') +
    sec('Identités', to('self:MyCall', 'Indicatif de la station', `Menu ${K10 ? 80 : 75}, MyCall. Pour les applis de la radio`) + to('mycode', 'Code d’appel', 'Tonalités envoyées au début de vos émissions', `<b>${esc(mem.get('mycode', '') || 'Aucun')}</b>`) + to('mapname', 'Nom sur la carte', 'Vu par votre équipe, par Internet seulement', `<b>${esc(mem.get('mapname', '') || 'À choisir')}</b>`) + to('go:callers', 'Noms des appelants', 'Qui se cache derrière chaque code reçu'), 'Trois identités distinctes : aucune ne remplace les autres.') +
    sec('Carte d’équipe', pick1('Envoi de ma position', 'mapevery', [5, 15, 30, 60].map(x => [x, x + ' s']), mem.get('mapevery', 15), 'Seulement pendant un partage') + to('go:map', 'Équipe', t ? `« ${esc(t.n)} »` : 'Aucune : créez-en une ou collez un lien')) +
    sec('Journal et aide', to('go:log', 'Journal', 'Appels vus ici, et journal de la radio') + to('go:help:mode', 'Mode d’emploi de l’appli', 'Écrit pour Android, valable ici pour l’essentiel') + to('go:help:radio', 'Aide du firmware', 'Fonctions F4HWN Fusion, touche par touche') + (APK ? '' : to('bench', 'Banc d’essai', 'Radio simulée et trames échangées'))) +
    `<h2 class="ps">À propos</h2><div class="box about"><h3>UV-Kx OPS · page ${VERSION}</h3><p class="mu s">Télécommande pour Quansheng UV-K1, UV-K5 V3 et UV-K10 Pro sous firmware Fusion PTT, par câble USB, boîtier K1 Relais ou Bluetooth du K10.</p><p class="s mu"><b>CRÉDITS</b></p>${CREDITS.map(([w, x]) => `<p><b>${w}</b><br><span class="mu s">${x}</span></p>`).join('')}<p class="mu s">Internet ne sert qu’à la carte d’équipe (positions chiffrées) et aux fonds de carte. Sources publiques : github.com/jlflore/uv-k1-k5v3-firmware-custom</p></div>` };
};
document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.pref; if (!k) return; const v = e.target.value, w = v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v; e.target.blur(); if (k === 'theme') ACT.theme(v); else { mem.set(k, w); if (k === 'vibre') buzz(); delete painted.view; render(); } });
