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
const copyRadioChannels = () => Object.fromEntries(Object.entries(A.chans).map(([k,r])=>[k,Uint8Array.from(r)]));
function radioDestination() {
  const mode=A.real?'Poste connecté':'Simulation';
  return `<p class="s"><b>${mode} · ${esc(A.modelName)} · banque ${bank() || 'M'}</b></p>`;
}
function saveChannels() {
  if (canRestore()) return say('Canaux pas encore lus dans la radio');
  const records=copyRadioChannels(), source={model:A.model,fw:A.fw,bank:A.chBank,sim:!A.real};
  dialog('Sauvegarder les canaux', `${Object.keys(records).length} canaux du ${A.modelName}, banque ${A.chBank || 'M'}. Sous quel nom ?`, 'Sauvegarder', () => {
    const name=(A.input || '').trim() || 'Canaux du ' + new Date().toLocaleDateString('fr-FR');
    storeBackup(name,records,source) ? say(`« ${name} » sauvegardée dans ce navigateur`) : noRoom('Les canaux de la radio n’ont pas été sauvegardés.');
  },false,'Partie de samedi…');
}
const CRC = (() => { const t = [...Array(256)].map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? n >>> 1 ^ 0xEDB88320 : n >>> 1; return n >>> 0; }); return b => { let c = ~0; for (const x of b) c = t[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; }; })();
/** Fichier .k1r, le même que sur Android : un zip avec l'image de la mémoire (adresses du firmware) et sa fiche. */
function k1rWrite(b) {
  const source = b.image ? b64.from(b.image) : null;
  const img = source || new Uint8Array(0xA178);
  if (!source) {
    img.fill(0xFF, 0, 0x4000);
    for (let i = 0; i < 1024; i++) img[0x8000 + i * 2] = 7;
  } else {
    // Une copie modifiée peut contenir des suppressions. Conserver tous les octets hors de ces fiches.
    const kept = new Set([...b.ch, ...(b.raw || [])].map(([i]) => i));
    for (let i = 0; i < 1024; i++) {
      if (kept.has(i) || (img[0x8000 + i * 2] & 7) === 7) continue;
      img.fill(0xFF, i * 16, i * 16 + 16);
      img.fill(0, 0x4000 + i * 16, 0x4000 + i * 16 + 10);
      img[0x8000 + i * 2] = 7; img[0x8001 + i * 2] = 0;
    }
  }
  for (const [i, s] of [...b.ch, ...(b.raw || [])]) { const r = b64.from(s);      // les fiches illisibles repartent telles quelles : elles restent signalées
    img.set(r.slice(0, 16), i * 16); img.set(r.slice(16, 26), 0x4000 + i * 16); img.set(r.slice(26, 28), 0x8000 + i * 2); }
  const meta = { ...b.sourceMeta, format: 'K1 Remote mémoire v1', modele: b.sourceMeta?.modele || ((MODELS[b.model] || 'Modèle inconnu') + ' · page UV-Kx OPS, canaux seulement'), poste: b.model, simulation: !!b.sim, firmware: b.fw || '', date: b.date, nom: b.name, banque: b.bank, zones: b.sourceMeta?.zones || '0000-87FF (canaux, noms, attributs)', crc32: CRC(img) };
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
  return { ch, image: b64.to(img), sourceMeta: meta, name: String(meta.nom || ''), date: +meta.date || Date.now(), fw: String(meta.firmware || ''), bank: meta.banque ?? -1, model: meta.poste === 0 || meta.poste === 1 ? meta.poste : null, sim: !!meta.simulation, odd, raw };
}
/** Plus de place : rien n'est effacé d'office, c'est à l'utilisateur de choisir. */
const noRoom = what => sheet('Plus de place pour les sauvegardes', `<p>${esc(what)}\n\nAucune sauvegarde n’a été effacée : ${backups().length} sont gardées. Exportez celles qui comptent, puis supprimez celles dont vous n’avez plus besoin.</p><button class="btn main" data-a="go:backups">Choisir dans mes sauvegardes</button>`);
const fileName = s => s.normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\w .-]+/g, ' ').trim() || 'canaux';
function exportBackup(i) { const b = backupOf(i),  x = k1rWrite(b); saveFile(fileName(b.name) + '.k1r', x); }
function importBackup() {
  const f = document.createElement('input'); f.type = 'file'; f.accept = '.k1r';
  f.onchange = async () => { const x = f.files[0]; if (!x) return; try { const b = await k1rRead(await x.arrayBuffer()); const n = b.name || x.name.replace(/\.k1r$/i, ''); storeBackup(n, b.ch, { image: b.image, sourceMeta: b.sourceMeta, fw: b.fw, bank: b.bank, model: b.model, sim: b.sim, date: b.date, odd: b.odd.length ? b.odd : undefined, raw: b.raw.length ? b.raw : undefined }) ? say(`« ${n} » ouverte : ${Object.keys(b.ch).length} canaux${b.odd.length ? `, ${b.odd.length} illisibles laissés de côté` : ''}. Touchez-la pour la comparer à la radio.`) : noRoom('Le fichier n’a pas été gardé.'); } catch (e) { say('Fichier non ouvert : ' + e.message); } };
  f.click(); A.picker = f;
}
/** Ce qui change si l'on remet la sauvegarde dans la radio : ajouts, remplacements, effacements. [lock] : protections TXLock différentes, jamais modifiées. */
function backupDiff(b, current = A.chans) { const want = Object.fromEntries(b.ch.map(([i, s]) => [i, b64.from(s)])), add = [], mod = [], del = [], lock = [], odd = b.odd || []; for (const i in want) { const now = current[i]; if (!now) { add.push(+i); if (Rec.lock(want[i])) lock.push(+i); } else { if (!Rec.same(want[i], now)) mod.push(+i); if (Rec.lock(want[i]) !== Rec.lock(now)) lock.push(+i); } } for (const i in current) if (!want[i] && !odd.includes(+i)) del.push(+i); return { want, add, mod, del, lock }; }
const canRestore = () => !A.link || !A.snap || A.waiting || !A.chans || A.read !== 1024 || A.stale || A.chBank !== bank() ? 'Canaux de la radio pas encore relus : réessayez dans un instant' : null;
function channelChangeText(before,after) {
  const a=Rec.edit(before), b=Rec.edit(after), changes=[];
  const field=(label,oldValue,newValue,format=String)=>{
    if (oldValue!==newValue) changes.push(label+' '+format(oldValue)+' → '+format(newValue));
  };
  field('Nom',a.name,b.name,v=>v || 'Sans nom');
  field('Fréquence',a.hz,b.hz,v=>mhz(v)+' MHz');
  field('Puissance',a.power,b.power,v=>powerLabel(v,A.model));
  field('Mode',a.mode,b.mode,v=>['FM','AM','USB'][v] ?? v);
  field('Bande',a.narrow,b.narrow,v=>v?'étroite':'large');
  field('Pas',before[14],after[14],v=>STEP_ENUM[v] ? STEP_ENUM[v]/1000+' kHz' : String(v));
  field('Tonalité RX',a.rx,b.rx,toneLabel); field('Tonalité TX',a.tx,b.tx,toneLabel);
  field('Liste',a.list,b.list,v=>v===25?'toutes':v===0?'aucune':String(v));
  field('Écoute seule',a.rxOnly,b.rxOnly,v=>v?'oui':'non');
  field('Décalage',a.dir,b.dir,v=>['aucun','+','−'][v] ?? v);
  field('Écart',a.shift,b.shift,v=>mhz(v)+' MHz');
  return changes.join(' · ') || 'Autres paramètres de la fiche modifiés';
}
function channelChanges(before,after,groups,extraLabel='À supprimer') {
  return [['add','À ajouter'],['mod','À modifier'],['del',extraLabel]].map(([key,title])=>{
    const ids=groups[key];
    if (!ids.length) return '';
    const rows=ids.map(i=>{
      const r=after[i] || before[i], name=Rec.name(r) || 'Sans nom';
      const desc=key==='mod'?channelChangeText(before[i],after[i]):mhz(Rec.hz(r))+' MHz';
      return `<li><strong>${i+1} · ${esc(name)}</strong><small>${esc(desc)}</small></li>`;
    }).join('');
    return `<details class="change-list" ${ids.length<=6?'open':''}><summary>${title} · ${ids.length}</summary><ul>${rows}</ul></details>`;
  }).join('');
}
let backupReview=null;
ONGEN.push(()=>{ backupReview=null; });
function restoreBackup(id, exact, sure, plan=backupReview) {
  if (notHere('Remettre une sauvegarde')) return;
  if (A.draft) return say('Envoyez ou abandonnez d’abord les changements préparés dans Canaux');
  const b=backupOf(id);
  if (!b || !plan || plan.id!==id || plan.gen!==A.gen || plan.bank!==bank() || canRestore() ||
      JSON.stringify(b)!==plan.backup) return say('La sauvegarde ou la destination a changé. Rouvrez la comparaison.');
  const from=b.model==null?'un modèle non précisé':b.model!==A.model?MODELS[b.model]:b.sim && A.real?'la simulation':null;
  if (from && !sure) return dialog('Autre radio', `Provenance de « ${b.name} » · ${from}. Destination · ${A.modelName}, banque ${plan.bank || 'M'}. Vérifiez les niveaux de puissance pour ce poste.`, 'Continuer', ()=>restoreBackup(id,exact,true,plan),true);
  const d=plan.diff, put=[...d.add,...d.mod].sort((a,b)=>a-b), del=exact && !b.odd?.length?d.del:[], total=put.length+del.length, bk=plan.bank;
  if (!total) return say('La radio a déjà ces canaux');
  if (del.some(k => shownOn(A.snap, k))) return say('Un canal à effacer est affiché sur une ligne : mettez-y d’abord une fréquence ou un autre canal');
  return op(async () => {
    const s = await freshStatus(); if (!s || s.bank !== bk) return say('La radio a changé de banque CFG : rien n’a été changé');
    if (plan.gen!==A.gen) return;
    if (!storeBackup('Avant « ' + b.name + ' »', A.chans)) return noRoom('Rien n’a été changé dans la radio : il faut d’abord pouvoir garder ses canaux actuels.');
    let n = 0, why = null;
    const had = plan.before; for (const k of put) { showProgress(`Canal ${k + 1}, ${n + 1} sur ${total}`); why = await putChannel(k, d.want[k], bk, had[k] || null); if (why) { why = `canal ${k + 1}, ${why}`; break; } n++; }
    if (!why) for (const k of del) { showProgress(`Effacement ${n + 1} sur ${total}`); why = await wipeChannel(k, had[k], bk); if (why) { why = `effacement du canal ${k + 1}, ${why}`; break; } n++; }
    say(why ? `Interrompu après ${n} sur ${total} : ${why}. L’état d’avant est gardé en tête des sauvegardes.` : `« ${b.name} » est dans la radio : ${many(n, 'canal changé', 'canaux changés')}. L’état d’avant est gardé en tête de liste.`);
  });
}
function openBackup(id) {
  backupReview=null;
  const b = backupOf(id), no = canRestore(); if (!b) return say('Cette sauvegarde n’existe plus');
  const tools = `<button class="btn" data-a="bkview:${id}">Voir les canaux</button><button class="btn" data-a="bkexp:${id}">Exporter le fichier .k1r</button><div class="g2" style="margin:0"><button class="btn" data-a="bkname:${id}">Renommer</button><button class="btn" data-a="bkdel:${id}">Supprimer</button></div>`, head = `<p class="mu s">${b.ch.length} canaux · ${new Date(b.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}${b.sim ? ' · radio simulée' : ''}${b.model === null || b.model === undefined ? ' · poste non précisé' : b.model !== A.model ? ' · venue d’un ' + MODELS[b.model] : ''}${b.bank >= 0 ? ' · banque ' + (b.bank || 'M') : ''}</p>`;
  if (no) return sheet(b.name, head + `<p>${esc(no)}.</p>` + tools);
  const before=copyRadioChannels(), d=backupDiff(b,before), n=d.add.length+d.mod.length, odd=(b.odd || []).length;
  backupReview={id,gen:A.gen,bank:A.chBank,backup:JSON.stringify(b),before,diff:d};
  sheet(b.name, head + radioDestination() + (n+d.del.length ? channelChanges(before,d.want,d,'Seulement dans la radio') : d.lock.length?'':'<p>La radio a déjà exactement ces canaux.</p>') + (d.lock.length ? `<p class="s">Protection TXLock différente sur ${d.lock.length} ${d.lock.length > 1 ? 'canaux' : 'canal'} : elle ne change pas avec une sauvegarde, réglez-la dans le menu.</p>` : '') + (odd ? `<p class="s">${odd} ${odd > 1 ? 'fiches illisibles' : 'fiche illisible'} dans le fichier : rien ne sera effacé.</p>` : '') +
    (n ? `<button class="btn main" data-a="bkput:${id}:0">Ajouter et remplacer, ne rien effacer</button>` : '') + (d.del.length && !odd ? `<button class="btn bad" data-a="bkput:${id}:1">Remettre à l’identique, ${d.del.length} effacé${d.del.length > 1 ? 's' : ''}</button>` : '') + tools);
}
// Lecture et modification d'une sauvegarde, sans la radio : la première modification crée une copie, l'original reste tel quel.
function scanListNames(image) {
  const names = {};
  if (!image) return names;
  const bytes = b64.from(image);
  for (let n = 1; n <= 24; n++) {
    const start = 0x880E + 4 * (n - 1);
    let name = '';
    for (const byte of bytes.subarray(start, start + 3)) {
      if (byte < 32 || byte > 126) break;
      name += String.fromCharCode(byte);
    }
    if (name.trim()) names[n] = name.trim();
  }
  return names;
}
function copyOf() { const b = backupOf(A.copyId); return b && { b, name: b.name, model: b.model, chans: Object.fromEntries(b.ch.map(([i, s]) => [i, b64.from(s)])) }; }
function copySave(i, rec) {
  const l = backups(), at = l.findIndex(b => backupId(b) === A.copyId), b = l[at]; if (!b) return say('Cette sauvegarde n’existe plus');
  const before = b.ch, old = before.find(x => x[0] === i), ch = before.filter(x => x[0] !== i); if (rec) ch.push([i, b64.to(rec)]); if (rec && old && old[1] === b64.to(rec)) return render(); ch.sort((x, y) => x[0] - y[0]);
  const fresh = !b.copy, c = fresh ? { ...b, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: b.name + ', modifiée', date: Date.now(), copy: true, ch } : { ...b, ch }, first = A.copyId;
  if (fresh) l.unshift(c); else l[at] = c; mem.set('backups', l); if (JSON.stringify(backupOf(c.id)?.ch)!==JSON.stringify(ch)) return noRoom('La copie n’a pas été modifiée.');
  function followCopy(from,to) {
    for (const step of pageTrail) {
      if (step.from==='bkview:'+from) step.from='bkview:'+to;
      if (step.to==='bkview:'+from) step.to='bkview:'+to;
    }
  }
  if (fresh) followCopy(first,c.id);
  A.copyId = c.id; const back = local(() => { const n = backups(), k = n.findIndex(y => backupId(y) === c.id); if (k<0 || JSON.stringify(n[k].ch)!==JSON.stringify(ch)) return say('Cette copie a changé depuis. Elle a été conservée.'); if (fresh) { followCopy(c.id,first); n.splice(k,1); } else n[k] = { ...n[k], ch: before }; mem.set('backups', n); if (fresh) A.copyId = first; if (/^bk(view|chan)/.test(A.page)) go(A.page.startsWith('bkchan') && old ? 'bkchan:' + i : 'bkview:' + A.copyId); say('Modification retirée'); });
  if (!rec) go('bkview:' + c.id); else { delete painted.view; render(); } say(fresh ? `Copie « ${c.name} » créée, l’original ne change pas` : 'Copie modifiée, rien n’est écrit dans la radio', back);
}
PAGES.bkview = id => {
  const b = backupOf(id); if (!b) return { head: headOf('Sauvegardes', 'Sauvegarde'), view: info('Cette sauvegarde n’existe plus.') }; const q = (A.bq || '').trim().toLowerCase(), m = b.model ?? A.model, all = b.ch.map(([i, s]) => [i, Rec.edit(b64.from(s))]);
  const show = all.filter(([i, e]) => !q || e.name.toLowerCase().includes(q) || String(i + 1) === q || mhz(e.hz).includes(q.replace('.', ',')));
  return { head: headOf(`Sauvegarde · ${all.length} ${all.length > 1 ? 'canaux' : 'canal'}`, b.name), view: `<input class="q" id="bq" data-i="bq" aria-label="Chercher un canal" placeholder="Nom, numéro ou fréquence" value="${esc(A.bq || '')}">` + (show.length ? `<div class="list two">${show.map(([i, e]) => item('bkchan:' + i, `<b class="mu" style="width:38px">${i + 1}</b>`, e.name || 'Sans nom', `${mhz(e.hz)} · ${e.rxOnly || e.mode ? 'écoute seule' : powerLabel(e.power, m)}${e.rx ? ' · ' + toneLabel(e.rx) : ''}`, icon('next'))).join('')}</div>` : info('Aucun canal trouvé.')) + info('Lecture ici, sans la radio. Toucher un canal permet de le modifier dans une copie.'),
    foot: `<button class="btn main" style="width:100%" data-a="bkopen:${id}">Comparer à la radio, restaurer, exporter</button>` };
};
PAGES.bkchan = i => { const c = copyOf(); return c ? PAGES.chan(i, c) : { head: headOf('Sauvegardes', 'Canal'), view: info('Cette sauvegarde n’existe plus.') }; };
PAGES.backups = () => { const l = backups(), ready = !canRestore(); return { head: headOf(ready ? 'Canaux' : `Lecture ${Math.max(0, A.read)} / 1 024…`, 'Sauvegardes'), view: `<button class="btn main" style="width:100%" data-a="bksave" ${ready ? '' : 'disabled'}>Sauvegarder les canaux de la radio</button><button class="btn" style="width:100%;margin-top:8px" data-a="bkimp">Ouvrir un fichier .k1r</button>` + (l.length ? `<div class="list">${l.map(b => item(`bkopen:${backupId(b)}`, '', b.name, `${b.ch.length} canaux · ${new Date(b.date).toLocaleDateString('fr-FR')}${b.sim ? ' · simulation' : ''}`, icon('next'))).join('')}</div>` : info('Aucune sauvegarde pour l’instant.')) + info('Gardées dans ce navigateur, sur cet appareil. Exportez en .k1r pour les mettre à l’abri ou les ouvrir dans l’appli Android.') }; };

// ------------------------------------------------------------------ équipe
const CREW0 = { name: '', f: '446.00625', rx: 0, tx: 0, p: 1, n: 1, s: 3, c: 1, b: 0, m: 'f', st: -1 };       // rx, tx : 0 aucun, 1 à 50 CTCSS, 51 à 258 DCS
/** Chaque profil a un identifiant qui ne change ni avec son nom ni avec sa place : les raccourcis s'y attachent. */
const newCrewId = ()=>'e-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
const crews = () => { const l = mem.get('crews', []); let n = 0; for (const c of l) if (!c.id) { c.id = newCrewId(); n++; } if (n) mem.set('crews', l); return l; }, keepCrews = l => mem.set('crews', l), crewHz = c => parseMhz(String(c.f).replace(',', '.'));
const stepFits = (hz, s) => hz % (s >= 10000 ? s / 2 : s) === 0;
const toneCode = v => v === 0 ? '0' : v <= 50 ? 'c' + v : 'd' + (v - 50), toneFrom = s => { const m = /^([cd])(\d+)$/.exec(s || ''); if (!m) return 0; const n = +m[2]; return m[1] === 'c' ? n >= 1 && n <= 50 ? n : 0 : n >= 1 && n <= 208 ? n + 50 : 0; };
function crewProblem(c) { if (c.recovering) return 'Les réglages du profil restent à récupérer.'; return !c.name.trim() ? 'Donnez un nom' : !crewHz(c) ? 'Fréquence de 18 à 1 300 MHz, par exemple 446,00625' : !(Number.isInteger(c.c) && c.c >= 1 && c.c <= 999) ? 'Canal de 1 à 999' : c.st >= 0 && c.st!==10 && !stepFits(crewHz(c), STEP_HZ[c.st]) ? 'La fréquence ne tombe pas sur ce pas : choisissez-en un autre, ou Automatique' : null; }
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
const crewText = c => c.recovering ? 'Réglages à récupérer' : `${mhz(crewHz(c))} · ${c.rx === c.tx ? toneLabel(c.rx) : toneLabel(c.rx) + ' / ' + toneLabel(c.tx)} · ${powerLabel(c.p, A.model)} · ${c.n ? 'étroite' : 'large'} · canal ${c.c}`;
const CREW_SEE = [54, 40, 50, 67, 68, 47, 1], CREW_SEE2 = [48, 49];
/** Ce qui diffère entre le profil et la radio ; null si l'état n'est pas encore lu. La ligne d'abord, puis les réglages généraux. */
function crewDiff(c) {
  if (c.recovering) return null;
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
    let n = 0, T = null; const total = 2 + (pid && A.up !== my ? 1 : 0) + (toCh ? 1 : 4) + (rec && !(Rec.same(old, rec) && !Rec.empty(old)) ? 1 : 0), at = t => { showProgress(`« ${c.name} » : ${t}, ${++n} sur ${total}`); };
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
const crewByKey = (key,list=crews()) => list.find(c=>c.id===key) || (/^\d+$/.test(String(key)) ? list[Number(key)] : null);
let crewEditor=null;
function beginCrew(value, original, trigger) {
  const page='crew:draft';
  crewEditor={page,original:original || null,value:{...value},pin:false};
  openPageFromLink(page,0,trigger);
}
function crewForm(key) {
  const page='crew:'+key;
  if (crewEditor?.page===page) return crewEditor;
  const original=crewByKey(key);
  if (!original) return null;
  crewEditor={page,original,value:{...original},pin:false};
  return crewEditor;
}
function hasCrewShortcut(c) {
  return !!c && cuts().some(k=>k.t==='team' && (k.v===c.id || k.v===c.name));
}
function saveCrewForm() {
  const edit=crewEditor;
  if (!edit || A.page!==edit.page) return;
  const why=crewProblem(edit.value); if (why) return say(why);
  const list=crews(), i=edit.original ? list.findIndex(c=>c.id===edit.original.id) : -1;
  if (edit.original && (i<0 || JSON.stringify(list[i])!==JSON.stringify(edit.original)))
    return say('Le profil enregistré a changé. Votre saisie reste ouverte.');
  const saved={...edit.value,id:edit.original?.id || newCrewId()};
  if (edit.original?.recovering) saved.recovering=false;
  if (i<0) list.push(saved); else list[i]=saved;
  keepCrews(list);
  if (JSON.stringify(crewByKey(saved.id))!==JSON.stringify(saved))
    return say('Enregistrement impossible dans le navigateur. Votre saisie reste ouverte.');
  let message='Profil « '+saved.name+' » enregistré.';
  if (edit.pin && !hasCrewShortcut(saved)) {
    const shortcuts=cuts();
    if (shortcuts.length<MAX_SHORTCUTS) {
      keepCuts([...shortcuts,{t:'team',v:saved.id,name:saved.name}]);
      message+=hasCrewShortcut(saved)?' Raccourci ajouté.':' Le raccourci n’a pas pu être enregistré.';
    } else message+=' Les huit raccourcis sont déjà utilisés.';
  }
  crewEditor=null;
  ACT.back(); say(message);
}
function receivedCrew(text,id) {
  const c=crewFrom(text); if (!c) return say('Le lien ne contient pas de profil d’équipe valable.');
  const list=crews(), sameName=x=>x.name.toLowerCase()===c.name.toLowerCase();
  const matches=list.filter(x=>x.recovering && (id?x.id===id:sameName(x)));
  if (id && (matches.length!==1 || !sameName(matches[0])))
    return say('Le nom du profil reçu doit correspondre à la fiche à récupérer.');
  const original=matches.length===1?matches[0]:null;
  if (!original) {
    const signature=x=>crewLink({...x,name:''});
    const same=list.find(x=>!x.recovering && signature(x)===signature(c));
    if (same) return say('Ces réglages figurent déjà dans « '+same.name+' ».');
  }
  beginCrew(c,original,'crewpaste'+(id?':'+id:''));
}
PAGES.team = () => { const l = crews(); return { head: headOf('UV-Kx OPS', 'Équipe', '<button class="btn" data-a="crewnew">Nouvelle</button>'), view: info('Créez ou importez un profil ici. « Appliquer » règle la radio et enregistre le canal choisi.') + (l.length ? l.map(c => c.recovering ? `<div class="card crew"><div class="top">${esc(c.name)}</div><p class="s mu">Réglages à récupérer</p><button class="btn" data-a="go:crew:${esc(c.id)}">Compléter le profil</button></div>` : `<div class="card crew ${crewOn(c) ? 'on' : ''}"><div class="top"><span class="grow">${esc(c.name)}</span>${(d => !d ? '' : !d.length ? '<b class="s">Sur la radio</b>' : d[0] === 'fréquence' ? '' : `<b class="s mu">Sauf ${esc(d.join(', '))}</b>`)(crewDiff(c))}</div><p class="s mu">${esc(crewText(c))}</p><div class="g3"><button class="btn main" data-a="crewgo:${esc(c.id)}" ${A.pending ? 'disabled' : ''}>Appliquer</button><button class="btn" data-a="go:crew:${esc(c.id)}">Modifier</button><button class="btn" data-a="crewqr:${esc(c.id)}">Partager</button></div></div>`).join('') : '') + `<button class="btn" style="width:100%;margin-top:10px" data-a="crewpaste">Coller un profil reçu</button><div class="list">${item('mycode', '', 'Mon code d’appel', 'Envoyé au début de mes émissions, pour que les autres voient mon nom', `<b>${esc(mem.get('mycode', '') || 'Aucun')}</b>`)}${item('go:map', '', 'Carte', typeof M !== 'undefined' && M.on ? 'Votre position est partagée en ce moment' : 'Voir les coéquipiers, partager sa position si on le veut', icon('next'))}${item('go:callers', '', 'Noms des appelants', 'Qui se cache derrière chaque code reçu', icon('next'))}</div>` }; };
PAGES.crew = n => {
  const edit=crewForm(n), c=edit?.value, original=edit?.original;
  if (c?.recovering) return {
    head: headOf('Équipe', c.name),
    view: info('Le raccourci est relié à cette fiche. Pour retrouver sa configuration, importez le lien partagé depuis Android.') +
      `<button class="btn main wide" data-a="crewpaste:${esc(c.id)}">Importer le profil Android</button><button class="btn wide" data-a="crewdel:${esc(c.id)}">Supprimer cette fiche</button>`
  };
  if (!c) return { head: headOf('Équipe', 'Profil'), view: info('Ce profil n’existe plus.') }; const so = (k, o, v) => `<select data-crew="${k}">${o.map(([x, t]) => `<option value="${x}" ${String(x) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`, f = (t, x, h = '') => `<label class="fld"><span><b>${t}</b>${h ? `<small class="mu s">${h}</small>` : ''}</span>${x}</label>`, tones = [...Array(259)].map((_, v) => [v, toneLabel(v)]), why = crewProblem(c);
  const dirty=!original || JSON.stringify(original)!==JSON.stringify(c);
  const pin=!hasCrewShortcut(original) && cuts().length<MAX_SHORTCUTS
    ? `<label class="crew-pin"><input type="checkbox" data-crewpin ${edit.pin?'checked':''}> Ajouter aux raccourcis de l’accueil</label>` : '';
  return { head: headOf('Équipe', c.name || 'Nouveau profil'), view: (why ? info(why) : '') + '<div class="list">' + f('Nom', `<input data-crew="name" maxlength="14" value="${esc(c.name)}">`, radioName(c.name).trim() === c.name ? 'Aussi celui du canal' : `Dans la radio : « ${esc(radioName(c.name).trim() || 'EQUIPE')} »`) + f('Fréquence', `<input data-crew="f" inputmode="decimal" value="${esc(crewHz(c) ? mhz(crewHz(c)) : c.f)}">`, 'En MHz') + f('Sous-canal reçu', so('rx', tones, c.rx)) + f('Sous-canal émis', so('tx', tones, c.tx)) + f('Puissance', so('p', CAT.powers[A.model].map((w, k) => [k + 1, w]), c.p)) + f('Largeur de bande', so('n', [[1, 'Étroite'], [0, 'Large']], c.n)) + f('Squelch', so('s', [...Array(10)].map((_, k) => [k, k]), c.s)) + f('Pas de fréquence', so('st', [[-1, 'Automatique'], ...STEP_HZ.map((x, k) => [k, String(x / 1000).replace('.', ',') + ' kHz'])], c.st ?? -1)) + f('Canal', `<input data-crew="c" inputmode="numeric" value="${c.c}">`, 'De 1 à 999') + f('Bip des touches', so('b', [[0, 'Non'], [1, 'Oui']], c.b)) + f('Ensuite, la radio', so('m', [['f', 'reste en fréquence'], ['c', 'passe sur le canal']], c.m)) + '</div>' + pin +
      (original && !original.recovering ? `<button class="btn wide" data-a="crewgo:${esc(original.id)}" ${dirty || A.pending || !A.snap?'disabled':''}>Appliquer à la radio</button><button class="btn bad wide" data-a="crewdel:${esc(original.id)}">Supprimer ce profil</button>` : ''),
    foot: `<div class="g2 crew-actions"><button class="btn" data-a="back">Annuler</button><button class="btn main" data-a="crewsave" ${why?'disabled':''}>Enregistrer</button></div>` };
};
function updateCrewField(e) {
  const input=e.target, edit=crewEditor;
  if (!edit || edit.page!==A.page) return;
  if (input.hasAttribute('data-crewpin')) { edit.pin=input.checked; return; }
  const key=input.dataset.crew;
  if (!key || !Object.hasOwn(CREW0,key)) return;
  const value=input.value;
  edit.value[key]=key==='name' ? crewName(value) : key==='f' || key==='m' ? value.trim() : Number(value);
  render();
}
document.addEventListener('input',updateCrewField);
document.addEventListener('change',updateCrewField);

// ------------------------------------------------------------------ code d'appel
const CODE = /^[0-9A-D*#]{1,8}$/;
async function readUp() { const r = await ask([0x0A, 1, 45]); return r && r[1] === 0 && r[4] === 45 && r[5] === 0 ? String.fromCharCode(...r.slice(7, 7 + r[6])) : null; }
function askCode(title, text, now, then) { dialog(title, text, 'Enregistrer', () => { const v = (A.input || '').trim().toUpperCase(); CODE.test(v) ? then(v) : say('1 à 8 caractères : 0 à 9, A à D, * ou #'); }, false, now || '12345'); }
EXTRA.calls = () => withAide('UPCode', `<button class="it" data-a="upcode"><span class="num">${47 - (A.model === 1 ? 2 : 0)}</span><span class="grow"><strong>Code envoyé au début</strong><small>UPCode<br>Chiffres, A à D, * ou #. Envoyé si « Envoi du code d’appel » est réglé sur le début.</small></span><span class="val">${esc(A.up ?? '…')}${icon('next')}</span></button>`);
ENTER.sec = async p => { if (p === 'sec:calls') { const gen = A.gen, v = await readUp(); if (gen === A.gen) { A.up = v ?? 'Non lu'; render(); } } };

// ------------------------------------------------------------------ couleur de l'écran (UV-K10 Pro)
const RGB = [['Jaune', 255, 255, 0], ['Blanc', 255, 255, 255], ['Vert', 0, 255, 0], ['Bleu', 0, 80, 255], ['Rouge', 255, 0, 0], ['Orange', 255, 200, 0]];
EXTRA.screen = () => A.model === 0 ? withAide('SetRGB', `<button class="it" data-a="go:rgb"><span class="num">87</span><span class="grow"><strong>Couleur de l’écran</strong><small>SetRGB</small></span><span class="val">Régler${icon('next')}</span></button>`) : '';
ENTER.rgb = async () => { A.rgb = A.rgb0 = null; const gen = A.gen, r = await ask([0x0C, 1]); if (gen !== A.gen || A.page !== 'rgb') return; if (r && r.length === 5 && r[1] === 0) { A.rgb = [...r.slice(2)]; A.rgb0 = [...A.rgb]; } else A.rgb = 'non'; render(); };
let rgbBusy = false, rgbNext = null; ONGEN.push(() => { rgbBusy = false; rgbNext = null; });
/** Aperçu sur la radio : la dernière couleur demandée part dès que la précédente est faite. */
async function rgbShow() { rgbNext = [...A.rgb]; if (rgbBusy) return; rgbBusy = true; const gen = A.gen; try { while (rgbNext && gen === A.gen) { const c = rgbNext; rgbNext = null; if (!c.some(x => x)) continue; const why = refusal(await ask([0x0C, ...c, 0])); if (why) { say('Aperçu : ' + why); break; } } } catch (e) { say('Aperçu : ' + e.message); } rgbBusy = false; }
/** Abandonne les aperçus en attente et remet la couleur enregistrée, vérifiée par une relecture. */
async function rgbBack(c) { const gen = A.gen; rgbNext = null; while (rgbBusy) await wait(40); for (let k = 0; k < 3 && gen === A.gen; k++) { try { await ask([0x0C, ...c, 0]); const r = await ask([0x0C]); if (r && String([...r.slice(2, 5)]) === String(c)) return; } catch (e) { return; } await wait(200); } if (gen === A.gen) say('Couleur d’avant non confirmée par la radio'); }
PAGES.rgb = () => { const c = A.rgb, h = headOf('Écran du K10 Pro', 'Couleur de l’écran (RVB)'); if (!Array.isArray(c)) return { head: h, view: info(c === 'non' ? 'La radio n’a pas donné sa couleur : UV-K10 Pro seulement.' : 'Lecture dans la radio…') };
  return { head: h, view: `<div class="box"><div id="rgbs" style="height:72px;border-radius:12px;background:rgb(${c})"></div>${['Rouge', 'Vert', 'Bleu'].map((n, i) => `<label class="rgb"><b>${n}</b><input type="range" min="0" max="255" value="${c[i]}" data-rgb="${i}"><span id="rgbv${i}">${c[i]}</span></label>`).join('')}<div class="g3">${RGB.map(([n, ...v]) => `<button class="btn" data-a="rgbset:${v.join(':')}"><i class="dot" style="background:rgb(${v})"></i> ${n}</button>`).join('')}</div><div class="g2"><button class="btn" data-a="rgbno">Annuler</button><button class="btn main" data-a="rgbok">Enregistrer</button></div></div>` + info('L’aperçu se voit sur la radio. Sans « Enregistrer », elle retrouve sa couleur.') }; };
document.addEventListener('input', e => { const i = e.target.dataset && e.target.dataset.rgb; if (i === undefined || !Array.isArray(A.rgb)) return; A.rgb[+i] = +e.target.value; $('rgbs').style.background = `rgb(${A.rgb})`; $('rgbv' + i).textContent = e.target.value; rgbShow(); });
const goPlain = go; go = function (p, open, restore) { if (crewEditor && crewEditor.page===A.page && p!==A.page) crewEditor=null; if (A.page === 'rgb' && p !== 'rgb' && A.rgb0 && !A.rgbSaved && (rgbBusy || String(A.rgb) !== String(A.rgb0))) rgbBack([...A.rgb0]); A.rgbSaved = false; return goPlain(p, open, restore); };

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
  bkview(id) { A.copyId = id; A.bq = ''; A.dialog = null; openPageFromLink('bkview:' + id,0,'bkview:'+id); }, bkchan: i => openPageFromLink('bkchan:' + i,0,'bkchan:'+i), copydel: i => copySave(+i, null),
  bksave: saveChannels, bkimp: importBackup, bkopen: openBackup, bkexp: exportBackup, bkput: (i, x) => { A.dialog = null; render(); restoreBackup(i, x === '1'); },
  bkdel(id) { const l = backups(), i = l.findIndex(b => backupId(b) === id); if (i < 0) return; const [x] = l.splice(i, 1); A.dialog = null; mem.set('backups', l); say(`« ${x.name} » supprimée`, local(() => { const n = backups(); n.splice(i, 0, x); mem.set('backups', n); say('Sauvegarde remise'); })); },
  crewnew() {
    const line=A.snap?.lines[A.snap.sel], c={...CREW0,name:'EQUIPE '+(crews().length+1)};
    if (line && line.kind!==2) c.f=(line.hz/1e6).toFixed(5);
    beginCrew(c,null,'crewnew');
  },
  crewsave:saveCrewForm,
  crewgo(key) { const c=crewByKey(key); if (c) return applyCrew(c); },
  crewdel(key) {
    const list=crews(), profile=crewByKey(key,list);
    if (!profile) return say('Ce profil n’existe plus.');
    const i=list.indexOf(profile); list.splice(i,1); keepCrews(list);
    if (crewByKey(profile.id)) return say('La suppression n’a pas été enregistrée.');
    crewEditor=null; go('team'); say('« '+profile.name+' » supprimée',local(()=>{
      const now=crews(); if (now.some(c=>c.id===profile.id)) return;
      now.splice(i,0,profile); keepCrews(now); say('Profil remis');
    }));
  },
  crewqr(key) {
    const c=crewByKey(key); if (!c || c.recovering) return;
    const native=typeof navigator.share==='function' ? `<button class="btn wide" data-a="crewshare:${esc(c.id)}">Partager avec une application…</button>` : '';
    sheet('Partager « '+c.name+' »',qrOf(crewLink(c),230)+`<p class="s mu">Scannez ce code avec le téléphone d’un coéquipier ou transmettez-lui le lien.</p><button class="btn main wide" data-a="crewcopy:${esc(c.id)}">Copier le lien</button>`+native);
  },
  async crewshare(key) {
    const c=crewByKey(key); if (!c || c.recovering || typeof navigator.share!=='function') return;
    try { await navigator.share({title:c.name,text:crewLink(c)}); }
    catch (e) { if (e.name!=='AbortError') say('Partage indisponible sur cet appareil. Vous pouvez copier le lien.'); }
  },
  async crewcopy(key) {
    const c=crewByKey(key); if (!c || c.recovering) return;
    const t=crewLink(c);
    try { await navigator.clipboard.writeText(t); A.dialog=null; say('Lien copié'); }
    catch (e) { dialog('Copier ce lien','Sélectionnez-le puis copiez-le.','Fermer',()=>{},false,''); $('ask').value=t; $('ask').select(); }
  },
  crewpaste(id) {
    dialog('Coller un profil reçu','Ouvrez le lien Android pour vérifier ses réglages.','Vérifier le profil',()=>receivedCrew(A.input,id),false,'k1remote://equipe?…');
  },
  mycode() { dialog('Mon code d’appel', 'De 1 à 8 caractères : 0 à 9, A à D, * ou #. Vide : aucun code envoyé.', 'Enregistrer', () => { const v = (A.input || '').trim().toUpperCase(); if (v && !CODE.test(v)) return say('1 à 8 caractères : 0 à 9, A à D, * ou #'); mem.set('mycode', v); say(v ? `Code ${v} : envoyé à la radio avec votre prochain profil` : 'Aucun code : le prochain profil coupera l’envoi du code dans la radio'); }, false, 'Aucun code', '', mem.get('mycode', '')); },
  upcode: () => notHere('Code d’appel') || askCode('Code envoyé au début', 'De 1 à 8 caractères : 0 à 9, A à D, * ou #.', A.up, v => op(async () => { const old = A.up, put = async x => { const why = refusal(await ask([3, ...[...x].map(c => c.charCodeAt(0))])); A.up = await readUp(); return why || (A.up === x ? null : 'la radio a gardé ' + A.up); }, why = await put(v); say(why ? 'Code non enregistré : ' + why : `Code ${v} enregistré`, why || !CODE.test(old || '') ? null : async () => { const w = await put(old); say(w ? 'Non annulé : ' + w : `Code ${old} remis`); }); })),
  rgbset(...v) { A.rgb = v.map(Number); render(); rgbShow(); }, rgbno() { ACT.back(); },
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
  const last = A.call && !A.call.tx ? A.call : A.calls[0] && !A.calls[0].tx && now - A.calls[0].end < 3000 ? A.calls[0] : null, who = c.name || 'Code ' + c.code; A.heard = { raw, at: now, who, live: !!(A.call && !A.call.tx) }; if (last) { last.who = who; if (last.storageKey && last.storageKey.startsWith(callPrefix())) { try { if (localStorage.getItem(last.storageKey)) localStorage.setItem(last.storageKey, JSON.stringify(last)); } catch (_) {} } }
  say(c.name ? `Appel de ${c.name} (${c.code})` : `Code reçu : ${c.code}, inconnu`);
}
PAGES.callers = () => ({ head: headOf('Équipe', 'Noms des appelants'), view: info('Une ligne par coéquipier : son code d’appel, le signe =, puis son nom.') + `<textarea class="big" data-names rows="8" placeholder="A2 = Paul&#10;A3 = Nina" aria-label="Noms des appelants">${esc(callers())}</textarea>` + info('Le nom s’affiche quand le coéquipier envoie son code au début de son émission. Gardés dans ce navigateur.') });
document.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.names !== undefined) mem.set('callers', e.target.value); });

// ------------------------------------------------------------------ couleurs de jour et de nuit
const night0 = () => mem.get('night', { on: false, from: '20:00', to: '07:00', day: 'ciel', night: 'nuit', last: null }), hm = t => { const [h, m] = t.split(':'); return +h * 60 + +m; };
const isNight = (n, d = new Date()) => { const m = d.getHours() * 60 + d.getMinutes(), s = hm(n.from), e = hm(n.to); return s === e ? false : s < e ? m >= s && m < e : m >= s || m < e; };
/** Ne change qu'au passage de l'heure : un thème choisi à la main reste jusqu'au passage suivant, comme dans l'appli. */
function nightActive(n) {
  return n.active ?? (A.theme === n.night && n.day !== n.night);
}
function setNightPalette(n, active, theme) {
  n.active = active;
  mem.set('night', n);
  ACT.theme(theme);
}
function toggleNightNow() {
  const n = night0();
  if (n.on) n.last = isNight(n);
  n.automatic = false;
  if (nightActive(n)) {
    const day = n.returnTheme || n.day;
    delete n.returnTheme;
    setNightPalette(n, false, day);
  } else {
    n.returnTheme = A.theme;
    setNightPalette(n, true, n.night);
  }
}
ACT.nightnow = toggleNightNow;
function autoNight(force) {
  const n = night0(), want = isNight(n);
  if (!n.on || n.last === want && !force) return;
  n.last = want;
  n.automatic = true;
  delete n.returnTheme;
  setNightPalette(n, want, want ? n.night : n.day);
}
function nightButton() {
  const active = nightActive(night0());
  return '<button class="it" data-a="nightnow" aria-pressed="'+active+'"><span class="grow"><strong>Mode nuit maintenant</strong><small>Couleurs de la console</small></span><b>'+(active ? 'Activé' : 'Désactivé')+'</b></button>';
}
setInterval(autoNight, 30000);
const THEMES = [['ciel', 'Ciel'], ['clair', 'Clair'], ['nuit', 'Nuit rouge'], ...Object.entries(CAMOS).map(([k, c]) => [k, c.name])], fld = (t, x, h = '') => `<label class="fld"><span><b>${t}</b>${h ? `<small class="mu s">${h}</small>` : ''}</span>${x}</label>`, opts = (a, o, v) => `<select ${a}>${o.map(([x, t]) => `<option value="${esc(String(x))}" ${String(x) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
PAGES.night = () => { const n = night0(); return { head: headOf('Paramètres', 'Jour et nuit'), view: '<div class="list">' + nightButton() + fld('Changer seul', opts('data-night="on"', [[false, 'Non'], [true, 'Oui']], n.on)) + fld('La nuit commence', `<input type="time" data-night="from" value="${n.from}">`) + fld('La nuit finit', `<input type="time" data-night="to" value="${n.to}">`) + fld('Couleurs de jour', opts('data-night="day"', THEMES, n.day)) + fld('Couleurs de nuit', opts('data-night="night"', THEMES, n.night)) + '</div>' + info('Selon l’heure de cet appareil. Change les couleurs de la page, pas l’éclairage de la radio.') }; };

// ------------------------------------------------------------------ raccourcis personnalisés
const MAX_SHORTCUTS = 8;
const cuts = () => mem.get('cuts', []), keepCuts = l => mem.set('cuts', l), CUT_ACTS = [['ab', 'A ⇄ B'], ['call', 'Appel'], ['scan', 'Scan'], ['stealth', 'Furtif'], ['lock', 'Verrou du clavier'], ['power', 'Puissance suivante'], ['reverse', 'Écouter l’entrée du relais'], ['fm', 'Radio FM'], ['spectrum', 'Spectre'], ['dark', 'Écran éteint'], ['nightnow', 'Mode nuit maintenant']];
const cutKeys = { lock: 15, reverse: 8, fm: 0 };
/** Profil visé par un raccourci : par identifiant ; un ancien raccourci ne connaît qu'un nom, que plusieurs profils peuvent porter. */
const cutCrews = c => { const l = crews(), k = l.filter(x => x.id === c.v); return k.length ? k : l.filter(x => x.name === c.v); };
const SEQ = [['F1', 18, 'F1'], ['F2', 17, 'F2'], ['MENU', 10, 'MENU'], ['LEFT', 11, '▲ ◀'], ['RIGHT', 12, '▼ ▶'], ['EXIT', 13, 'EXIT'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [String(n), n, String(n)]), ['*', 14, '✱'], ['0', 0, '0'], ['F', 15, 'F'], ['WAIT', null, 'Pause']];
const seqText = s => s.map(x => (SEQ.find(k => k[0] === x.k) || [0, 0, '?'])[2].split(' ')[0] + (x.l ? ' long' : '')).join(' · ');
/** Joue la suite sur la radio, touche par touche, au même rythme que l'appli. Jamais le PTT ; s'arrête si la radio change. */
ACT.beepchecked = () => { mem.set(lightStoreKey('bipSuite'),false); delete painted.view; render(); };
function runKeys(c) {
  const s = c.seq || []; if (!s.length) return say('Cette suite est vide : ajoutez des touches'); if (notHere('Suite de touches')) return; if (A.snap.fn === 1) return say('Impossible pendant une émission'); if (A.snap.spectrum) return say('Le spectre est ouvert sur la radio : fermez-le d’abord');
  if (A.snap.locked && !(s[0].k === 'F' && s[0].l)) return say('Clavier verrouillé sur la radio : déverrouillez-le, ou commencez la suite par F long');
  return op(async operation => {
    const link = A.link, checkLink = () => {
      if (A.op !== operation || A.gen !== operation.gen || A.link !== link) throw new Stop('liaison changée');
    };
    const checkState = () => {
      checkLink();
      if (!A.snap || A.ptt || A.snap.fn === 1 || A.snap.spectrum || A.locked || A.waiting)
        throw new Stop('état du poste incompatible avec la suite');
    };
    const marker = lightStoreKey('bipSuite');
    const readBeep = async () => {
      checkLink();
      const values = decodeSettings(await ask([0x0A, 1, 40]), [40]);
      checkLink();
      if (!values || ![0,1].includes(values[40])) throw new Stop('bip des touches non relu');
      return values[40];
    };
    const setBeep = async value => {
      checkState();
      await ask(Proto.set(40, value, null));
      return await readBeep() === value;
    };
    let restore = false;
    try {
      checkState();
      if (s.length > 12 && mem.get('silentSequences', true) && stealthState() === false && await readBeep() === 1) {
        restore = true;
        mem.set(marker, true);
        if (!await setBeep(0)) throw new Stop('coupure du bip refusée');
      }
      for (const [i, x] of s.entries()) {
        checkState();
        const key = SEQ.find(k => k[0] === x.k);
        if (!key) throw new Stop('touche inconnue dans la suite');
        showProgress(`Touche ${i + 1} sur ${s.length}`);
        if (key[1] !== null) link.send(Proto.key(key[1], !!x.l));
        await wait(key[1] === null ? 900 : x.l ? 1200 : 280);
      }
    } finally {
      if (restore) {
        checkLink();
        if (await readBeep() !== 1 && !await setBeep(1)) throw new Stop('bip à vérifier dans Paramètres');
        mem.set(marker, false);
      }
    }
    checkLink();
    await freshStatus();
    checkLink();
    A.values = {};
    say(`« ${c.name || 'Suite de touches'} » envoyée : ${many(s.length, 'touche', 'touches')}`);
  });
}
/** Ancien raccourci, plusieurs profils du même nom : on demande lequel, et on retient la réponse. */
ACT.crewrecover = i => {
  const list = cuts(), cut = list[+i];
  if (!cut || cut.t !== 'team' || cutCrews(cut).length) return;
  const profiles = crews(), name = crewName(cut.name || 'Équipe');
  const id = /^e-[a-z0-9-]+$/.test(cut.v || '') ? cut.v : 'e-' + crypto.randomUUID();
  profiles.push({id, name, recovering:true});
  keepCrews(profiles);
  cut.v = id; keepCuts(list);
  A.dialog = null; openPageFromLink('crew:' + (profiles.length - 1),0,'cutgo:'+i);
};
ACT.cutcrew = (i, id) => { const l = cuts(), c = l[+i]; A.dialog = null; if (!c) return render(); c.v = id; keepCuts(l); runCut(+i); };
function cutText(c) {
  if (c.t === 'act') return (CUT_ACTS.find(x => x[0] === c.v) || [0, '?'])[1]; if (c.t === 'ch') return 'Canal ' + c.v;
  if (c.t === 'team') { const k = cutCrews(c); return k.length === 1 ? 'Équipe : ' + k[0].name : k.length ? `Équipe « ${c.v} » : à choisir` : 'Profil d’équipe supprimé'; } if (c.t === 'keys') return (c.seq || []).length ? 'Touches : ' + seqText(c.seq) : 'Suite de touches vide'; const s = byPos(c.p); return s && s.num[A.model] != null ? `${title(s)} : ${labelOf(s, c.v, A.model)}` : 'Réglage absent de ce poste';
}
async function runCut(i) {
  const c = cuts()[i]; if (!c) return; A.dialog = null; render();
  if (c.t === 'act' && c.v === 'nightnow') return toggleNightNow();
  if (!A.link || !A.snap) return say('Radio non connectée');
  if (c.t === 'team') {
    const k = cutCrews(c); if (!k.length) return sheet(c.name || 'Profil d’équipe', `<p>La fiche associée au raccourci manque.</p><button class="btn main" data-a="crewrecover:${i}">Recréer la fiche d’équipe</button>`); if (k.length === 1 && k[0].recovering) return openPageFromLink('crew:' + crews().findIndex(x => x.id === k[0].id),0,'cutgo:'+i); if (k.length > 1) return sheet('Quel profil ?', `<p>Plusieurs profils s’appellent « ${esc(c.v)} ». Choisissez celui de ce raccourci : il s’en souviendra.</p>` + k.map(x => `<button class="btn" data-a="cutcrew:${i}:${x.id}">${esc(x.name)} · ${esc(crewText(x))}</button>`).join(''));
    if (c.v !== k[0].id) { const l = cuts(); l[i].v = k[0].id; keepCuts(l); } return applyCrew(k[0]);
  }
  if (c.t === 'keys') return runKeys(c);
  if (c.t === 'ch') return place(c.v - 1, A.snap.sel);
  if (c.t === 'set') { const s = byPos(c.p); if (!s || !accepts(s, c.v, A.model)) return say('Ce réglage n’existe pas sur ce poste'); if (A.values[s.p] === undefined) { const r = decodeSettings(await ask([0x0A, 1, s.p]), [s.p]); if (r) A.values[s.p] = r[s.p]; } return A.values[s.p] === c.v ? say(`${title(s)} est déjà sur ${labelOf(s, c.v, A.model)}`) : choose(s, c.v); }
  if (c.v === 'power') return ACT.nextpower();
  if (c.v === 'ab') return pick(1 - A.snap.sel); if (c.v === 'dark') return screenDark(); if (cutKeys[c.v] === undefined) return ACT[c.v](); if (notHere(cutText(c))) return; if (A.locked || A.ptt || A.op) return say(A.locked || 'Impossible pour l’instant, réessayez'); A.link.send(Proto.key(cutKeys[c.v], true)); say(cutText(c) + ' : touche envoyée à la radio');
}
PAGES.cuts = () => { const l = cuts(); return { head: headOf('UV-Kx OPS', 'Mes raccourcis', l.length < MAX_SHORTCUTS ? '<button class="btn" data-a="cutnew">Nouveau</button>' : ''), view: l.length ? `<div class="list">${l.map((c, i) => `<div class="it"><button class="grow cutgo" data-a="cutgo:${i}"><strong>${esc(c.name || cutText(c))}</strong><small>${esc(c.name ? cutText(c) : 'Toucher pour lancer')}</small></button><button class="btn" data-a="go:cut:${i}">Modifier</button></div>`).join('')}</div>` : info('Aucun raccourci. Un raccourci lance d’un appui un réglage, un canal, une action, un profil d’équipe ou une suite de touches. Huit au plus.') }; };
PAGES.cut = n => {
  const c = cuts()[+n]; if (!c) return { head: headOf('Raccourcis', 'Raccourci'), view: info('Ce raccourci n’existe plus.') }; const sets = settingsOf(A.model).filter(s => !s.warn && !isAction(s) && (kindOf(s, A.model).c || kindOf(s, A.model).s || kindOf(s, A.model).r)), s = c.t === 'set' ? byPos(c.p) : null, k = s && kindOf(s, A.model), vals = k ? k.c || (k.s ? [[0, 'Non'], [1, 'Oui']] : [...Array(k.r[1] - k.r[0] + 1)].map((_, i) => [k.r[0] + i, String(k.r[0] + i)])) : [];
  return { head: headOf('Raccourcis', c.name || 'Nouveau raccourci'), view: '<div class="list">' + fld('Nom', `<input data-cut="name" maxlength="18" value="${esc(c.name)}">`, 'Vide : nom automatique') + fld('Ce qu’il fait', opts('data-cut="t"', [['act', 'Une action'], ['set', 'Un réglage'], ['ch', 'Aller à un canal'], ['team', 'Un profil d’équipe'], ['keys', 'Une suite de touches']], c.t)) + (c.t === 'act' ? fld('Action', opts('data-cut="v"', CUT_ACTS, c.v)) : c.t === 'ch' ? fld('Canal', `<input data-cut="v" inputmode="numeric" value="${c.v}">`, 'De 1 à 1 024') : c.t === 'team' ? crews().length ? fld('Profil', opts('data-cut="v"', [...(cutCrews(c).length === 1 ? [] : [['', 'À choisir']]), ...crews().map(x => [x.id, x.recovering ? x.name + ' · à compléter' : `${x.name} · canal ${x.c}`])], cutCrews(c).length === 1 ? cutCrews(c)[0].id : '')) : info('Aucun profil : créez-en un dans Équipe.') : c.t === 'keys' ? `<div class="seq"><p><b>${esc((c.seq || []).length ? seqText(c.seq) : 'Touchez les touches dans l’ordre')}</b></p><p class="s mu">Comme sur le clavier de la radio, 30 au plus. Le PTT n’en fait jamais partie.</p><div class="g4">${SEQ.map(([id, , t]) => `<button class="btn" data-a="seqadd:${n}:${id}" ${(c.seq || []).length > 29 ? 'disabled' : ''}>${t}</button>`).join('')}</div><div class="g2"><button class="btn ${A.seqLong ? 'main' : ''}" data-a="seqlong" aria-pressed="${!!A.seqLong}">Prochaine : appui long</button><button class="btn" data-a="seqback:${n}" ${(c.seq || []).length ? '' : 'disabled'}>Retirer la dernière</button></div></div>` : fld('Réglage', opts('data-cut="p"', sets.map(x => [x.p, `${numOf(x)} ${x.name}`]), c.p)) + fld('Valeur', opts('data-cut="v"', vals, c.v))) + `</div><button class="btn main" style="width:100%;margin-top:10px" data-a="cutgo:${n}">Essayer</button><button class="btn bad" style="width:100%;margin-top:16px" data-a="cutdel:${n}">Supprimer ce raccourci</button>` };
};
document.addEventListener('change', e => {
  const d = e.target.dataset || {}, v = e.target.value;
  if (d.night) { const n = night0(); const restoreDay = d.night === 'on' && v === 'false' && n.on && (n.automatic ?? true) && n.last === true && nightActive(n); n[d.night] = d.night === 'on' ? v === 'true' : v || n[d.night]; mem.set('night', n); e.target.blur(); delete painted.view; if (restoreDay) { n.automatic = false; setNightPalette(n, false, n.day); } else if (n.on) autoNight(true); else render(); }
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
  cutnew() { const l = cuts(); if (l.length >= MAX_SHORTCUTS) return say('Les huit raccourcis sont déjà utilisés.'); l.push({ name: '', t: 'act', v: 'ab', p: 2 }); keepCuts(l); openPageFromLink('cut:' + (l.length - 1),0,'cutnew'); }, cutgo: i => runCut(+i), cutdel(i) { const l = cuts(), oldCount = l.length, [x] = l.splice(+i, 1); keepCuts(l); go('cuts'); say('Raccourci supprimé', local(() => { const n = cuts(); if (n.length >= Math.max(MAX_SHORTCUTS, oldCount)) return say('Libérez une place pour remettre ce raccourci.'); n.splice(+i, 0, x); keepCuts(n); say('Raccourci remis'); })); },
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
  const gen = A.gen, at = performance.now(); openPageFromLink('screen', 0, 'self:' + name); say(`Ouverture du menu ${n}, ${s.radio}…`);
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

// Les réglages du poste et ceux du simulateur ont des sauvegardes distinctes.
const lightStoreKey = kind => [kind,A.real?'poste':'simulation',A.model].join('.');
const savedLight = kind => mem.get(lightStoreKey(kind), A.real ? mem.get(kind+A.model,null) : null);
const DARK_SETTINGS = [39,37,36]; // BLTxRx, BLMin et BLTime
const lightingKnown = () => A.link && A.snap && !A.waiting && !A.locked;
function stealthTarget(level,invert) {
  return {...(level===0?{39:0,38:1}:level===1?{39:0,36:0,37:0}:{}),...(invert?{60:1}:{})};
}
function stealthState() {
  if (!lightingKnown()) return null;
  if (A.snap.stealth) return true;
  const record=savedLight('furtif');
  if (!record) return false;
  if (record.phase && record.phase!=='active') return null;
  if (record.level===2) return false;
  const expected=record.target || (A.values[36]===0?{39:0,36:0}:{39:0,38:1});
  if (Object.keys(expected).some(p=>A.values[p]==null)) return null;
  return Object.entries(expected).every(([p,v])=>A.values[p]===v);
}
function darkState() {
  if (!lightingKnown()) return null;
  if (A.snap.stealth) return true;
  if (DARK_SETTINGS.some(p=>A.values[p]==null)) return null;
  return DARK_SETTINGS.every(p=>A.values[p]===0);
}
function lightBadge(kind) {
  const stealth=kind==='stealth', value=stealth?stealthState():darkState();
  const byStealth=!stealth && value===true && (A.snap.stealth || (savedLight('furtif')?.level===1 && stealthState()===true));
  const text=value===null?'À vérifier':stealth?(value?'Actif':'Inactif'):(byStealth?'Par furtif':value?'Forcé':'Auto');
  const tip=value===null?'En attente d’une lecture du poste':stealth?'Mode furtif du poste':value?'Extinction du rétroéclairage confirmée':'Éclairage géré par le poste';
  return {value,text,tip};
}
async function screenDark() {
  return op(async operation => {
    const status=await freshStatus();
    if (operation.gen!==A.gen) return;
    if (!status) return say('État du poste non confirmé');
    if (stealthState()===true) return say('Le mode furtif gère l’éclairage. Quittez-le avec la touche Furtif.');
    const at=DARK_SETTINGS, r=decodeSettings(await ask([0x0A,at.length,...at]),at);
    if (operation.gen!==A.gen) return;
    if (!r || at.some(p=>r[p]==null)) { for(const p of at) delete A.values[p]; return say('État de l’éclairage non lu'); }
    Object.assign(A.values,r);
    const record=savedLight('dark');
    const before=record?.before || record;
    const turnOff=record?.phase==='restoring'?false:!at.every(p=>r[p]===0);
    const original=turnOff && record?.phase!=='applying' ? Object.fromEntries(at.map(p=>[p,r[p]])) : before;
    const want=turnOff?{39:0,37:0,36:0}:(original||{39:1,36:4});
    mem.set(lightStoreKey('dark'),{before:original,phase:turnOff?'applying':'restoring'});
    for (const p of at) {
      if (want[p]==null || r[p]===want[p]) continue;
      const why=await write(byPos(p),want[p],null);
      if (operation.gen!==A.gen) return;
      if (why) return say('Éclairage · '+why);
    }
    mem.set(lightStoreKey('dark'),turnOff?{before:original,phase:'active'}:null);
    say(turnOff?'Extinction forcée · confirmée par le poste':'Éclairage automatique rétabli');
  });
}

// ------------------------------------------------------------------ canaux : déplacer, changer le pas, enregistrer la ligne affichée
function moveChannel(i, to) {
  const r = seen()[i], b = A.chBank, n = to - 1, back = () => { delete painted.view; render(); }; if (n === i) return; if (A.read !== 1024 || A.stale || b !== bank()) { back(); return say('Laissez finir la lecture des canaux avant d’en déplacer un'); } if (!Number.isInteger(n) || n < 0 || n > 1023) { back(); return say('Numéro de canal de 1 à 1 024'); }
  if (seen()[n]) { back(); return say(`Le canal ${to} est occupé par « ${Rec.name(seen()[n]) || 'sans nom'} » : choisissez un numéro libre`); } if (shownOn(A.snap, i)) { back(); return say('Ce canal est affiché sur une ligne : mettez-y d’abord un autre canal'); } if (notHere('Déplacer un canal')) return back(); if (A.draft) { if (A.op || A.draftFor !== draftKey()) { back(); return prepare(i, r, ''); } const undo = draftUndo(), f = A.lot.from[i] ?? i; prepare(n, r, '', f); prepare(i, null, ''); go('chan:' + n); return say(`Déplacement au ${to} préparé`, undo); }
  return op(async () => { const go2 = async (x, y) => { const w = await putChannel(y, r, b, null); if (w) return w; const v = await wipeChannel(x, r, b); return v && `copié, mais l’ancien reste : ${v}`; }, why = await go2(i, n); if (!why) go('chan:' + n); say(why ? 'Déplacement : ' + why : `Canal ${i + 1} déplacé au ${to}${Rec.lock(r) ? '. Protection TXLock à remettre dans le menu' : ''}`, why ? null : async () => { const w = await go2(n, i); if (!w) go('chan:' + i); say(w ? 'Non annulé : ' + w : `Canal remis au ${i + 1}`); }); });
}
document.addEventListener('change', e => { const d = e.target.dataset || {}; if (d.move !== undefined) { e.target.blur(); moveChannel(+d.move, +e.target.value); } if (d.step !== undefined) { e.target.blur(); const c = A.page.startsWith('bkchan:') ? copyOf() : null, source = A.page.startsWith('bkchan:') ? c?.chans[+d.step] : seen()[+d.step]; if (!source) return say('La fiche n’est plus disponible.'); const r = Uint8Array.from(source); r[14] = +e.target.value; c ? copySave(+d.step, r) : saveChannel(+d.step, r); } });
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

// Les valeurs enregistrées correspondent aux trois écrans principaux de l’appli Android.
const uiMode = () => mem.get('ui', 2), LABELS = ['Complet', 'Opération', 'Tableau de bord'];
function homeToolbar() {
  const active = A.page === 'map' ? 'map' : A.page === 'screen' ? 'radio' : String(uiMode());
  const screens = [['0', LABELS[0]], ['1', LABELS[1]], ['2', LABELS[2]], ['radio', 'Écran radio'], ['map', 'Carte topo']];
  const choices = screens.map(([key, name]) => `<button type="button" data-a="display:${key}" aria-pressed="${key === active}" ${key === 'radio' && lite() ? 'disabled' : ''}><span>${name}</span>${key === active ? icon('check') : ''}</button>`).join('');
  const book=A.page==='home' && [0,2].includes(uiMode()) ? `<button type="button" class="rnd" data-a="go:menu" aria-label="Menu de la radio" title="Menu de la radio">${icon('book')}</button>` : '';
  return `<div class="row hm">${modeBar()}${book}<details class="screen-picker"><summary class="rnd" role="button" title="Choisir l’écran" aria-label="Choisir l’écran" aria-expanded="false" aria-controls="screen-options">${icon('screen')}</summary><div id="screen-options" class="screen-options" role="group" aria-label="Écrans de pilotage">${choices}</div></details><button class="rnd" data-a="prefs" aria-label="Paramètres">${icon('gear')}</button></div>`;
}
document.addEventListener('toggle', e => {
  if (e.target.matches?.('.screen-picker')) e.target.querySelector('summary').setAttribute('aria-expanded', String(e.target.open));
}, true);
document.addEventListener('pointerdown', e => {
  const picker = document.querySelector('.screen-picker[open]');
  if (picker && !picker.contains(e.target)) picker.open = false;
}, true);
document.addEventListener('focusin', e => {
  const picker = document.querySelector('.screen-picker[open]');
  if (picker && !picker.contains(e.target)) picker.open = false;
});
document.addEventListener('keydown', e => {
  const picker = e.target.closest?.('.screen-picker');
  if (!picker) return;
  if (e.key === 'Escape' && picker.open) {
    e.preventDefault(); picker.open = false; picker.querySelector('summary').focus();
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const items = [...picker.querySelectorAll('button:not(:disabled)')], i = items.indexOf(e.target);
  picker.open = true;
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1;
  items[next].focus();
});
/** Sept raccourcis de départ, ceux de l'appli ; une liste vidée volontairement reste vide. */
const CUTS0 = [['A ⇄ B', 'ab'], ['Puissance', 'power'], ['Appel', 'call'], ['Scan', 'scan'], ['Verrou', 'lock'], ['Furtif', 'stealth'], ['Écran éteint', 'dark']].map(([name, v]) => ({ name, t: 'act', v, p: 2 }));
if (mem.get('cuts', null) === null) mem.set('cuts', CUTS0);
const PAD_ORDER = [1, 2, 3, 14, 4, 5, 6, 0, 7, 8, 9, 15];
const K1_LEGENDS = ['FM', 'BAND', 'A/B', 'VFO/MR', 'FC', 'NOAA', 'H/M/L', 'VOX', 'R', 'CALL'];
const K1_FUNCTIONS = ['Radio FM', 'Bande', 'A/B', 'Fréq/Can', 'Copie', 'Spectre', 'Puiss.', 'VOX', 'Inv. relais', 'Canal d’appel'];
const K10_LEGENDS = ['RADIO', 'SQL', 'MSG', 'MOD', 'FC', 'SER', 'WX', 'H/L', 'SPEC', 'CALL'];
const K10_LETTERS = ['', '', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ'];
const padKey = (k, n, s = '') => `<button class="key" data-k="${k}"><b>${n}</b>${s ? `<small>${esc(s)}</small>` : ''}</button>`;
const SIDE_SETTINGS = [23, 24, 25, 26];
let sideReadAt=-Infinity, visualReadAt=-Infinity, panelReadBusy=false;
ONGEN.push(()=>{ sideReadAt=visualReadAt=-Infinity; panelReadBusy=false; A.spectrumLabels=false; A.keyHelp=false; });
function refreshKeyLabels() {
  const keysShown=!!document.querySelector('#app .topk'), visual=!!document.querySelector('#app .lcd-native-power,#app [data-light-toggle]');
  if (!A.snap || !A.link || A.op || A.ptt || A.dialog || document.hidden || A.locked || A.snap.spectrum ||
      [1,5].includes(A.snap.fn) || !(keysShown || visual) || panelReadBusy || A.link.waiting || A.link.queue.length) return;
  const now=performance.now(), gen=A.gen, groups=[];
  if (visual && now-visualReadAt>=6500) { visualReadAt=now; groups.push([74,39,36,37,38,60,34]); }
  if (keysShown && !lite() && now-sideReadAt>=30000) { sideReadAt=now; groups.push(A.model===0?[...SIDE_SETTINGS,129,130,134]:SIDE_SETTINGS); }
  if (!groups.length) return;
  panelReadBusy=true;
  (async()=>{
    for (const positions of groups) {
      if (gen!==A.gen || A.ptt || A.op || A.dialog || document.hidden) return;
      const reply=await ask([0x0A,positions.length,...positions],700);
      if (gen!==A.gen) return;
      const values=decodeSettings(reply,positions);
      for (const p of positions) {
        if (values && values[p]!=null) A.values[p]=values[p];
        else if (positions.includes(36)) delete A.values[p];
      }
    }
  })().catch(()=>{}).finally(()=>{ if(gen===A.gen) { panelReadBusy=false; render(); } });
}
function sideLabel(code, long) {
  const pos = (code === 18 ? 23 : 25) + Number(long), value = A.values[pos];
  return value == null ? '' : labelOf(byPos(pos), value, A.model);
}
const topKeys = () => {
  const arrows = mem.get('arrows', 'h') === 'v' ? ['▲', '▼'] : ['◀', '▶'];
  const showActions = mem.get('labels','f') === 'f';
  const side = (k, name) => {
    const short = sideLabel(k, false), long = sideLabel(k, true);
    const subtitle = showActions ? [short, long].find(s => s && s !== 'Rien') : '';
    const hint = short || long ? `Appui court · ${short || '…'} / Appui long · ${long || '…'}` : name;
    return `<button type="button" class="key side-key" data-k="${k}" title="${esc(hint)}"><b>${name}</b>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</button>`;
  };
  const third = A.model === 0 ? '<button type="button" class="key-config" data-a="f3settings" aria-label="F3 · régler les appuis court et long"><b>F3</b><small>Réglages</small></button>' : '';
  return `<div class="topk${third ? ' k10' : ''}">${side(18,'F1')}${side(17,'F2')}${third}${padKey(10,'MENU')}${padKey(11,arrows[0])}${padKey(12,arrows[1])}${padKey(13,'EXIT')}</div>`;
};
const SPECTRUM_LABELS = {1:'Pas +', 7:'Pas −', 2:'Saut +', 8:'Saut −', 3:'Échelle +', 9:'Échelle −', 14:'Seuil +', 15:'Seuil −', 4:'Largeur', 5:'Fréq.', 6:'Filtre', 0:'Modul.'};
const padKeys = () => {
  const spectrum = A.spectrumLabels && A.snap && A.snap.spectrum;
  const k10 = A.model === 0, functions = mem.get('labels', 'f') === 'f';
  return `<div class="pad">${PAD_ORDER.map(k => {
    const digit = k === 14 ? '*' : k === 15 ? '#' : String(k);
    if (spectrum) return padKey(k, digit, SPECTRUM_LABELS[k]);
    if (k === 15) return padKey(k, '#', 'Fonction');
    if (k === 14) return padKey(k, '*', 'SCAN');
    if (!k10) return padKey(k, digit, functions ? K1_FUNCTIONS[k] : K1_LEGENDS[k]);
    const legend = K10_LEGENDS[k], letters = K10_LETTERS[k];
    const reading = [digit, legend, letters].filter(Boolean).join(' · ');
    const keyFace = `<span class="key-face"><b>${digit}</b><span class="key-legend">${legend}</span></span>`;
    return `<button type="button" class="key" data-k="${k}" aria-label="${reading}">${keyFace}${letters ? `<small class="key-letters">${letters}</small>` : ''}</button>`;
  }).join('')}</div>`;
};
function chipOf(c, i) {
  const name = esc(c.name || cutText(c)), power = c.t === 'act' && c.v === 'power';
  if (c.t==='act' && ['dark','stealth'].includes(c.v)) {
    const state=lightBadge(c.v), pressed=state.value===null?'mixed':String(state.value);
    return `<button type="button" class="chip light-toggle" data-light-toggle="${c.v}" data-a="cutgo:${i}" aria-pressed="${pressed}" title="${esc(state.tip)}"><b>${name}</b><small>${esc(state.text)}</small></button>`;
  }
  const content = power && A.snap ? `<small>Puiss. ${LAB[A.snap.sel]}</small> <b>${esc(lineText(A.snap.sel).power)}</b>` : `<b>${name}</b>`;
  return `<button class="chip" data-a="cutgo:${i}" ${power ? powerButtonAttrs('active') : `title="${name}"`}>${content}</button>`;
}
function landscapeReadout() {
  const s = A.snap;
  if (A.page !== 'home' || !s || A.waiting || !s.lines[0] || !s.lines[1]) return '';
  const row = i => {
    const t = lineText(i), current = s.sel === i, l = s.lines[i];
    const name = l.kind === 0 && t.title !== t.where ? `${t.where} · ${t.title}` : t.title;
    const state = s.fn === 2 && s.src === i ? activity(i)[0] : s.fn === 5 && s.sel === i ? 'Balayage' : '';
    return `<button type="button" class="wide-line" data-a="lcdline:${i}" aria-pressed="${current}" aria-label="Sélectionner la ligne ${LAB[i]}, ${t.freq} mégahertz">
      <span class="wide-identity"><b>${LAB[i]}</b><span>${esc(name)}</span>${state ? `<small>${esc(state)}</small>` : ''}</span>
      <span class="wide-frequency"><span>${esc(t.freq.slice(0,-2))}</span><small class="wide-tail">${esc(t.freq.slice(-2))}</small> <small>MHz</small></span>
      <span class="wide-flags"><canvas width="128" height="8" data-lcd-band="${24 + 32*i}" aria-label="${esc(t.cells[4])}, ${esc(t.power)}, ${esc(t.cells[3])}"></canvas><span class="wide-power"></span></span><small class="wide-plain-flags">${esc([t.cells[4],t.power,t.cells[3]].join(' · '))}</small>
    </button>`;
  };
  return `<div class="landscape-readout"><div class="wide-status"><span class="wide-band"><canvas width="128" height="8" data-lcd-band="0" aria-label="Bandeau d’état du poste"></canvas><span class="wide-power"></span></span><span class="wide-band"><canvas width="128" height="8" data-lcd-band="32" aria-label="Indicateur central du poste"></canvas><span class="wide-power"></span></span></div><div class="wide-lines">${row(0)}${row(1)}</div></div>`;
}
function lcdBox() {
  const regions = LAB.map((letter, i) => `<button type="button" class="lcd-line" data-a="lcdline:${i}" aria-label="Sélectionner la ligne ${letter}"></button>`).join('');
  return `<div class="lcdf"><div class="lcd-surface"><canvas class="lcd" id="lcd2" width="128" height="64" aria-label="Écran de la radio"></canvas>
    ${A.page === 'home' ? '<div class="lcd-native-power"></div>' : ''}
    <div class="lcd-lines" role="group" aria-label="Lignes du poste">${regions}</div></div>
    ${landscapeReadout()}<div class="lcd-actions"><span class="s mu" id="lcds">${A.real ? '' : 'Écran simulé'}</span>
    ${A.page === 'home' && (uiMode() === 1 || (uiMode() === 0 && mem.get('showcuts', true))) ? `<button class="edit-home-cuts" data-a="go:cuts" aria-label="Modifier les raccourcis" title="Modifier les raccourcis">${icon('edit')}<span>Raccourcis</span></button>` : ''}
    ${A.snap && A.snap.spectrum ? `<button class="spec-labels" data-a="speclabels" aria-pressed="${!!A.spectrumLabels}">Touches du spectre</button>` : ''}<button class="ia" data-a="keyhelp" aria-label="Aide sur une touche" aria-pressed="${!!A.keyHelp}">?&nbsp; Aide</button></div></div>`;
}
/* Fonctions des touches, d’après KeyHelp.kt de l’application Android historique. */
const KEY_HELP = {
  "0": {"title":"Touche 0 · Radio FM","rows":[["Appui court","Tape le chiffre 0."],["F + 0 OU APPUI LONG","Allume ou éteint la radio FM : les stations de radio classiques, de 76 à 108 MHz."]]},
  "1": {"title":"Touche 1 · Bande","rows":[["Appui court","Tape le chiffre 1."],["F + 1 OU APPUI LONG","Passe à la bande de fréquences suivante. En mode canal : recopie le canal affiché en mode fréquence, pour pouvoir le modifier."]]},
  "2": {"title":"Touche 2 · A/B","rows":[["Appui court","Tape le chiffre 2."],["F + 2 OU APPUI LONG","L'écran montre deux lignes : A en haut, B en bas. Cette touche choisit la ligne sur laquelle on parle. C'est le raccourci « A ⇄ B »."]]},
  "3": {"title":"Touche 3 · Fréq/Can","rows":[["Appui court","Tape le chiffre 3."],["F + 3 OU APPUI LONG","Bascule entre le mode fréquence (on tape une fréquence) et le mode canal (on choisit un canal enregistré)."]]},
  "4": {"title":"Touche 4 · Copie","rows":[["Appui court","Tape le chiffre 4."],["F + 4 OU APPUI LONG","Faites émettre une autre radio tout près : la K1 trouve sa fréquence et son code. Appuyez ensuite sur MENU pour l'enregistrer."]]},
  "5": {"title":"Touche 5 · Spectre","rows":[["Appui court","Tape le chiffre 5."],["F + 5","Ouvre l'analyseur de spectre : un graphique qui montre l'activité sur les fréquences voisines."],["Appui long","En mode canal : choisit la liste de scan de ce canal. En mode fréquence : prépare un scan entre deux fréquences."]]},
  "6": {"title":"Touche 6 · Puissance","rows":[["Appui court","Tape le chiffre 6."],["F + 6 OU APPUI LONG","Puissance suivante : LOW 1 (la plus faible), LOW 2… LOW 5, MID, HIGH (la plus forte), puis on recommence."]]},
  "7": {"title":"Touche 7 · VOX","rows":[["Appui court","Tape le chiffre 7."],["F + 7","Lance un petit jeu de casse-briques, propre au firmware Fusion."],["Appui long","Active ou coupe le VOX : la radio émet toute seule dès que vous parlez, sans appuyer sur le PTT."]]},
  "8": {"title":"Touche 8 · Inv. relais","rows":[["Appui court","Tape le chiffre 8."],["F + 8","Allume ou éteint à la main l'éclairage de l'écran de la radio."],["Appui long","Sur un canal qui passe par un relais, la radio écoute directement votre correspondant au lieu du relais. Si vous l'entendez, vous pouvez vous parler sans le relais. Cela ne touche pas à l'affichage."]]},
  "9": {"title":"Touche 9 · Canal d’appel","rows":[["Appui court","Tape le chiffre 9."],["F + 9","Rend la main à l'éclairage automatique de l'écran."],["Appui long","Rappelle le canal choisi dans le réglage « 1 Call » sur la ligne active. Le poste reste en réception. Pour parler, maintenez le PTT."]]},
  "LCD": {"title":"Écran de la radio","rows":[["Ligne A","Cliquez sur la fréquence du haut pour la sélectionner."],["Ligne B","Cliquez sur la fréquence du bas pour la sélectionner."],["Ligne active","Le repère sur l’afficheur indique la sélection du poste. Sur le Tableau de bord, le crayon ouvre la saisie d’une fréquence."]]},
  "MENU": {"title":"MENU","rows":[["Appui court","Ouvre le menu des réglages de la radio. Pendant un scan : arrête le scan et reste sur le canal trouvé."],["Appui long","Lance l'action que vous avez choisie dans le menu de la radio, au réglage n°27 « M Long »."]]},
  "LEFT": {"title":"Flèche ◀","rows":[["Appui court","Descend d'un cran : fréquence ou canal précédent, ou ligne précédente dans le menu."],["F + FLÈCHE","Règle le squelch : le seuil à partir duquel la radio laisse passer le son. Plus il est haut, moins on entend de souffle, mais les signaux faibles sont coupés."]]},
  "RIGHT": {"title":"Flèche ▶","rows":[["Appui court","Monte d'un cran : fréquence ou canal suivant, ou ligne suivante dans le menu."],["F + FLÈCHE","Règle le squelch : le seuil à partir duquel la radio laisse passer le son."]]},
  "EXIT": {"title":"EXIT","rows":[["Appui court","Revient en arrière, ou efface le dernier chiffre tapé."],["Appui long","Efface tout ce qui a été tapé."]]},
  "F1": {"title":"F1 · touche latérale","rows":[["Appui court","Lance l'action choisie dans le menu de la radio, au réglage n°23 « F1Shrt »."],["Appui long","Lance l'action choisie au réglage n°24 « F1Long »."],["F + F1","Augmente le pas : l'écart entre deux fréquences quand on utilise les flèches."]]},
  "F2": {"title":"F2 · touche latérale","rows":[["Appui court","Lance l'action choisie dans le menu de la radio, au réglage n°25 « F2Shrt »."],["Appui long","Lance l'action choisie au réglage n°26 « F2Long »."],["F + F2","Diminue le pas : l'écart entre deux fréquences quand on utilise les flèches."]]},
  "*": {"title":"Touche ✱ · Scan","rows":[["Appui court","Permet de taper un code DTMF : les bips de numérotation utilisés par certains relais."],["F + ✱","Cherche le code de tonalité (CTCSS ou DCS) utilisé sur la fréquence affichée. Ces codes servent à n'entendre que son groupe."],["Appui long","Lance le scan : la radio parcourt les canaux ou les fréquences et s'arrête dès qu'elle entend quelqu'un."]]},
  "F": {"title":"Touche F · Verrou","rows":[["Appui court","Touche « fonction » : la touche suivante fera sa deuxième action, comme la touche Maj d'un clavier."],["Appui long","Verrouille ou déverrouille le clavier, pour éviter les appuis accidentels."]]}
};
const KEY_IDS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'MENU', 'LEFT', 'RIGHT', 'EXIT', '*', 'F', null, 'F2', 'F1'];
function radioKeyHelp(key) {
  A.keyHelp = false;
  let entry = KEY_HELP[key === 'LCD' ? key : KEY_IDS[key]];
  if (!entry) return;
  if (A.model === 0 && Number.isInteger(key) && key >= 0 && key <= 9) {
    const title = ['Touche ' + key, K10_LEGENDS[key], K10_LETTERS[key]].filter(Boolean).join(' · ');
    const short = ['Appui court', 'Saisit le chiffre ' + key + ' dans une saisie numérique.'];
    const keyMap = A.values[134];
    if (keyMap === 0) entry = { title, rows: [...entry.rows, ['Profil de touches', 'Le poste utilise le profil UV-K1.']] };
    else if (keyMap === 1) entry = { title, rows: [short, ['Appui long', K10_LONG_HELP[key]], ['# puis ' + key, K10_F_HELP[key]]] };
    else entry = { title, rows: [short, ['Appui long avec le profil UV-K10', K10_LONG_HELP[key]], ['Profil de touches', 'Le réglage KeyMap du poste détermine les actions.']] };
  }
  if (key === 15) entry = { ...entry, title: 'Touche # · Fonction' };
  if (key === 10) entry = { ...entry, rows: [entry.rows[0], ['Appui long', 'Lance l’action choisie au menu ' + numOf(byRadio('M Long')) + ' « M Long ».']] };
  const rows = entry.rows.map(([heading, detail]) => `<div><dt>${esc(heading)}</dt><dd>${esc(detail)}</dd></div>`).join('');
  const callSetting = key === 9 ? byRadio('1 Call') : null;
  const callLink = callSetting ? `<button class="btn" data-a="go:sec:${callSetting.sec}:${callSetting.p}">Choisir le canal d’appel · menu ${numOf(callSetting)}</button>` : '';
  const assigned = [17, 18].includes(key) && sideLabel(key, true) ? `<p>Appui court · ${esc(sideLabel(key, false))}<br>Appui long · ${esc(sideLabel(key, true))}</p>` : '';
  sheet(entry.title, `<div class="am">${assigned}<dl>${rows}</dl></div>${callLink}<button class="btn" data-a="go:help:radio">Guide de la radio</button>`);
}
const K10_LONG_HELP = [
  'Bascule la radio FM si elle est intégrée.', 'Augmente le seuil de squelch. Après 9, il revient à 0.',
  'MSG est l’inscription du poste. Ce firmware ne contient pas d’écran Messages à cet emplacement.',
  'Change de modulation.', 'Lance la capture de fréquence.', 'Recherche la tonalité CTCSS ou le code DCS.',
  'Accède aux canaux météo si le firmware prend en charge NOAA.', 'Passe au niveau de puissance suivant.',
  'Ouvre le spectre si cette application est installée.', 'Rappelle le canal choisi dans le réglage « 1 Call ».'
];
const K10_F_HELP = [
  'Bascule la radio FM si elle est intégrée.', 'Active ou coupe le moniteur.', 'Bascule le VOX si disponible.',
  'Inverse les fréquences d’émission et de réception du relais.', 'Lance la capture de fréquence.',
  'En mode canal, change la liste de balayage. En mode fréquence, prépare une plage de balayage.',
  'Accède aux canaux météo si disponibles.', 'Ouvre le sélecteur d’applications externes sur le firmware équipé.',
  'Commande manuellement le rétroéclairage.', 'Rétablit la gestion automatique du rétroéclairage.'
];
ACT.f3settings = () => {
  if (A.model !== 0) return;
  A.keyHelp = false;
  const rows = ['F3Shrt', 'F3Long'].map((name, i) => {
    const s = byRadio(name), v = A.values[s.p];
    return item(`go:sec:${s.sec}:${s.p}`, '', i ? 'Appui long' : 'Appui court',
      v == null ? name : labelOf(s, v, A.model), icon('next'));
  }).join('');
  sheet('F3 · Touche latérale du K10 Pro', '<p>Choisissez l’action déclenchée par le bouton bleu du poste.</p><div class="list">' + rows + '</div>');
};
function displayHelp(ctx) {
  if (ctx[2] === 1 && ctx.length >= 15 && ctx[3] === 1) {
    const name = String.fromCharCode(...ctx.slice(8, 15)).replace(/\0.*$/, '').trim();
    if (Object.hasOwn(AIDE_MENUS, name)) return ACT.aide(name);
  }
  const spectrum = ctx[2] === 0xF0;
  sheet(spectrum ? 'Spectre du poste' : 'Écran du poste', `<p>${spectrum ? 'Le poste analyse les fréquences. EXIT revient à l’écran précédent.' : 'Le poste affiche un autre écran. EXIT permet de revenir aux deux fréquences.'}</p><button class="btn" data-a="go:help:radio">Ouvrir le guide de la radio</button>`);
}
function opBand() { const s = A.snap; if (!s || A.waiting) return ['', A.waiting || 'Radio non connectée']; if (s.fn === 1) return ['tx', '●  ÉMISSION']; if (s.fn === 2) return ['rx', '●  RÉCEPTION' + (A.heard && A.heard.live ? '  ·  ' + A.heard.who : '')]; return ['', `Veille  ·  Ligne ${LAB[s.sel]}  ·  ${lineText(s.sel).power}`]; }
const homeNew = PAGES.home;
const showPtt = () => mem.get('showptt', true);
const homeLinks = () => '<nav class="links foot-nav" aria-label="Navigation radio">' +
  [['Canaux','channels','channels'], ['Équipe','team','team'], ['Journal','log','journal']].map(([label, page, glyph]) =>
    `<button type="button" class="foot-link" data-a="go:${page}" aria-label="${label}" title="${label}">${icon(glyph)}<span>${label}</span></button>`).join('') + '</nav>';
PAGES.home = () => {
  const ui = uiMode(), base = homeNew(), ptt = showPtt();
  if (ui === 2) {
    return ptt ? base : { ...base, view: base.view + '<button class="btn wide" style="width:100%;margin-top:8px" data-a="go:log">Journal</button>', foot: '' };
  }
  const shortcuts = cuts().slice(0, MAX_SHORTCUTS);
  const panel = ui === 1 || mem.get('showcuts', true) ? `<div class="panel shortcut-panel" role="group" aria-label="Raccourcis ${shortcuts.length}/${MAX_SHORTCUTS}"><div class="chips3">${shortcuts.map(chipOf).join('')}${shortcuts.length < MAX_SHORTCUTS ? '<button class="chip add" data-a="cutnew" aria-label="Nouveau raccourci">+</button>' : ''}</div></div>` : '';
  if (ui === 1) {
    const [state, label] = opBand();
    const keys = A.opKeys
      ? '<button class="btn sm wide" data-a="opkeys">Masquer le clavier ▴</button>' + topKeys() + padKeys()
      : `<button class="btn sm wide" data-a="opkeys">Clavier de la radio ▾</button>`;
    return { head: base.head, view: `<div class="old op${A.opKeys?' has-keypad':''}"><div class="op-display"><div class="band ${state}" role="status">${esc(label)}</div>${lcdBox()}${panel}</div><div class="op-controls">${keys}</div></div>`, foot: ptt ? '<div class="operation-foot'+(A.opKeys?' with-keypad':'')+'">'+pttButton()+'</div>' : '' };
  }

  return {
    head: base.head,
    view: `<div class="old home-complete"><div class="home-instruments">${lcdBox()}${panel}</div><div class="home-keypad">${topKeys()}${padKeys()}</div></div>`,
    foot: `<div class="complete-foot">${homeLinks()}${ptt ? pttButton() : ''}</div>`
  };
};
ENTER.home = () => { if (uiMode() < 2 && A.real && !lite()) ask([4], 800); };      // la radio renvoie alors tout son écran
Object.assign(ACT, {
  display(key) {
    const picker = document.querySelector('.screen-picker');
    if (picker) picker.open = false;
    if (A.ptt) return;
    if (key === 'map') {
      if (A.page !== 'map') openPageFromLink('map',0,'display:map');
    } else if (key === 'radio') {
      if (notHere('Écran et touches')) return;
      mem.set('openMirror', true);
      if (A.page !== 'screen') go('screen');
    } else {
      ACT.ui(key);
    }
    document.querySelector('.screen-picker summary')?.focus({preventScroll: true});
  },
  speclabels() { A.spectrumLabels = !A.spectrumLabels; render(); },
  lcdline(i) { if (A.keyHelp) return radioKeyHelp('LCD'); return pick(+i, true); },
  keyhelp() { A.keyHelp = !A.keyHelp; if (A.keyHelp) say('Touchez une touche ou l’afficheur pour lire son aide.'); else say(null); },
  ui(n) {
    if (A.ptt || !['0','1','2'].includes(String(n))) return;
    const same = A.page === 'home' && uiMode() === +n;
    mem.set('openMirror', false); mem.set('ui', +n);
    if (!same) { A.keyHelp = false; A.opKeys = false; go('home'); }
  }, opkeys() { A.opKeys = !A.opKeys; render(); },
  
  cutreset() { const old = cuts(); keepCuts(CUTS0.map(c => ({ ...c }))); A.dialog = null; say('Raccourcis de départ remis', local(() => { keepCuts(old); say('Vos raccourcis sont remis'); })); }
});

// ------------------------------------------------------------------ mode furtif : mêmes trois niveaux que l'appli Android
const STEALTH = ['Très sombre', 'Éteint', 'Profond'], stealthMem = () => savedLight('furtif');
/** Furtif en cours : noté ici (réglages à remettre), ou signalé par la radio. */
window.inStealth = () => stealthState()===true;
/** Entre : les réglages présents sont lus, gardés, puis assombris. Sort : ils sont remis tels qu'ils étaient. */
function toggleStealth() {
  return op(async operation => {
    const current=()=>operation.gen===A.gen && operation===A.op;
    const at=[39,36,37,38,60];
    const r=decodeSettings(await ask([0x0A,at.length,...at]),at);
    if (!current()) return;
    if (!r || at.some(p=>r[p]==null)) { for(const p of at) delete A.values[p]; return say('État du mode furtif non lu'); }
    Object.assign(A.values,r);
    const status=await freshStatus();
    if (!current()) return;
    if (!status) return say('État du mode furtif non confirmé');
    const previous=savedLight('furtif'), key=lightStoreKey('furtif');
    const restore=status.stealth || previous?.phase==='applying' || previous?.phase==='restoring' || stealthState()===true;
    const level=restore ? previous?.level ?? (status.stealth?2:mem.get('furtifniveau',2)) : mem.get('furtifniveau',2);
    const target=restore ? previous?.target || {} : stealthTarget(level,mem.get('furtifinverse',false));
    const before=restore ? previous?.before || previous || {} : Object.fromEntries(Object.keys(target).map(p=>[p,r[p]]));
    const record={before,target,level,phase:restore?'restoring':'applying'};
    mem.set(key,record);
    async function setDeep(enabled) {
      const why=refusal(await ask([7,Number(enabled)]));
      if (!current()) return 'liaison interrompue';
      const confirmed=await freshStatus();
      return confirmed?.stealth===enabled ? null : why || 'état non confirmé par le poste';
    }
    if (restore && status.stealth) {
      const why=await setDeep(false);
      if (!current()) return;
      if (why) return say('Furtif · '+why);
    }
    const wanted=restore?before:target;
    for (const p of at) {
      if (wanted[p]==null || wanted[p]===r[p]) continue;
      if (restore && target[p]!=null && r[p]!==target[p]) continue;
      const why=await write(byPos(p),wanted[p],null);
      if (!current()) return;
      if (why) return say('Furtif incomplet · '+why+'. Appuyez de nouveau pour rétablir les réglages.');
    }
    if (!restore && level===2) {
      const why=await setDeep(true);
      if (!current()) return;
      if (why) return say('Furtif · '+why);
    }
    mem.set(key,restore?null:{...record,phase:'active'});
    say(restore?'Furtif désactivé':level===2?'Furtif actif · écran et voyants coupés':level===1?'Furtif actif · extinction forcée':'Furtif actif · éclairage réduit');
  });
}

// ------------------------------------------------------------------ Paramètres : les mêmes rubriques que dans l'appli Android
const canBuzz = () => typeof navigator.vibrate === 'function';
function buzz() {
  if (!canBuzz() || !mem.get('vibre', true)) return false;
  try { return navigator.vibrate(30); } catch { return false; }
}
const VERSION = '0.97', CREDITS = [['D’jé', 'Idée, conception, essais sur le terrain'], ['Claude (Anthropic)', 'Développement de l’appli, du firmware Fusion PTT et du boîtier K1 Relais'], ['Armel F4HWN', 'Firmware F4HWN, sur lequel repose Fusion PTT'], ['ChatGPT (OpenAI)', 'Revues de code et propositions de design']];
const YN = [[true, 'Oui'], [false, 'Non']];
PAGES.prefs = () => {
  const sec = (t, body, note = '') => `<h2 class="ps">${t}</h2><div class="list">${body}</div>${note ? `<p class="s mu pn">${note}</p>` : ''}`, pick1 = (t, k, o, now, h = '') => fld(t, opts(`data-pref="${k}"`, o, now), h), to = (a, t, h, r = icon('next')) => item(a, '', t, h, r), t = mapTeam(), K10 = A.model === 0;
  return { head: headOf('UV-Kx OPS', 'Paramètres'), view:
    sec('Liaison avec la radio', to('link', 'Radio reliée', A.real ? A.port.label : 'Simulation', icon('next')) + (A.real && A.port.ctl ? to('go:box', 'Lumière et veille du boîtier', 'Commandes du boîtier K1 Relais') : ''), A.real && A.port.ctl ? '' : 'Lumière et veille apparaissent ici avec un boîtier K1 Relais relié.') +
    sec('Commandes de la radio', (K10 ? to('go:rgb', 'Couleur de l’écran du poste (RVB)', 'Rouge, vert, bleu · Menu 87, SetRGB') : '') + to('go:menu', 'Menu complet', 'Par thème ou par numéro') + to('go:sec:keys', 'Touches latérales et verrou', 'F1, F2' + (K10 ? ', F3' : '') + ', MENU long') + to('go:sec:screen', 'Écran et éclairage', 'Durée, luminosité, polices') + to('go:sec:rx', 'Son et réception', 'Squelch, volume, bip des touches'), 'Ces réglages sont écrits dans la radio. Le reste de cette page ne concerne que cet appareil.') +
    sec('Réglages usuels du poste', [39,36,38,40,60].map(pos=>{
      const setting=byPos(pos);
      return to('go:sec:'+setting.sec+':'+pos,setting.name,setting.radio+' · Menu '+numOf(setting));
    }).join('') + pick1('Réglages automatiques silencieux', 'silentSequences', YN, mem.get('silentSequences',true), 'Couper le bip pendant les suites de plus de 12 étapes, puis rétablir son état initial.') +
      (mem.get(lightStoreKey('bipSuite'),false) ? to('go:sec:rx:40','Vérifier le bip sur le poste concerné','Une suite interrompue a pu laisser le bip coupé.') + to('beepchecked','J’ai vérifié le bip','Effacer ce rappel sur cet appareil') : '')) +
    sec('Interface', pick1('Écran principal', 'ui', LABELS.map((n, i) => [i, n]), uiMode(), 'Le pictogramme d’écran à côté des paramètres permet aussi de changer de vue.') + pick1('Bouton PTT', 'showptt', [[true, 'Affiché'], [false, 'Masqué']], showPtt()) + pick1('Bandeau de raccourcis', 'showcuts', [[true, 'Affiché'], [false, 'Masqué']], mem.get('showcuts', true), 'Écran Complet') + pick1('Étiquettes des touches', 'labels', K10 ? [['f', 'Inscriptions et actions latérales'], ['r', 'Inscriptions du poste']] : [['f', 'Fonctions en français'], ['r', 'Inscriptions du poste']], mem.get('labels', 'f')) + pick1('Flèches', 'arrows', [['h', '◀ ▶'], ['v', '▲ ▼']], mem.get('arrows', 'h')) +
      pick1('Vibrer aux appuis longs', 'vibre', YN, mem.get('vibre', true),
        canBuzz() ? 'Sur appareil compatible. La touche change aussi de couleur.' : 'Ce navigateur ne permet pas de vibrer. La touche change de couleur.') + to('go:cuts', 'Mes raccourcis', cuts().length > MAX_SHORTCUTS ? `${MAX_SHORTCUTS} à l’écran · ${cuts().length} conservés` : `${cuts().length} sur ${MAX_SHORTCUTS}`) + to('cutreset', 'Rétablir les sept raccourcis de départ', 'Peut être annulé', '')) +
    sec('Couleurs', pick1('Thème', 'theme', THEMES, A.theme) + nightButton() + to('go:night', 'Jour et nuit', night0().on ? `Automatique, de ${night0().from} à ${night0().to}` : 'Changement automatique éteint')) +
    sec('Mode furtif', pick1('Écran de la radio', 'furtifniveau', STEALTH.map((n, i) => [i, n]), mem.get('furtifniveau', 2)) + pick1('Inverser l’écran', 'furtifinverse', YN, mem.get('furtifinverse', false), 'Fond noir, chiffres clairs'), ['Très sombre : la radio s’éclaire au minimum quand on la touche, plus aux appels.', 'Éteint : elle ne s’éclaire plus du tout, même en touchant ses touches.', 'Profond : écran entièrement noir et voyants éteints.'][mem.get('furtifniveau', 2)] + ' À la sortie, la page remet les réglages lus à l’entrée.') +
    sec('Identités', to('self:MyCall', 'Indicatif de la station', `Menu ${K10 ? 80 : 75}, MyCall. Pour les applis de la radio`) + to('mycode', 'Code d’appel', 'Tonalités envoyées au début de vos émissions', `<b>${esc(mem.get('mycode', '') || 'Aucun')}</b>`) + to('mapname', 'Nom sur la carte', 'Vu par votre équipe, par Internet seulement', `<b>${esc(mem.get('mapname', '') || 'À choisir')}</b>`) + to('go:callers', 'Noms des appelants', 'Qui se cache derrière chaque code reçu'), 'Trois identités distinctes : aucune ne remplace les autres.') +
    sec('Carte d’équipe', pick1('Envoi de ma position', 'mapevery', [5, 15, 30, 60].map(x => [x, x + ' s']), mem.get('mapevery', 15), 'Seulement pendant un partage') + to('go:map', 'Carte et équipe', t ? 'Équipe '+t.n : 'Consulter la carte sans équipe') +
      (t ? to('mapshare','Inviter dans mon équipe','Afficher le QR ou copier le lien') :
        to('mapnew','Créer une équipe','Choisir son nom') + to('mapjoin','Rejoindre une équipe','Coller un lien reçu'))) +
    sec('Journal et aide', to('go:log', 'Journal', 'Appels vus ici, et journal de la radio') + to('go:help:mode', 'Mode d’emploi de l’appli', 'Écrit pour Android, valable ici pour l’essentiel') + to('go:help:radio', 'Aide du firmware', 'Fonctions F4HWN Fusion, touche par touche') + (APK ? '' : to('bench', 'Banc d’essai', 'Radio simulée et trames échangées'))) +
    `<h2 class="ps">À propos</h2><div class="box about"><h3>UV-Kx OPS · page ${VERSION}</h3><p class="mu s">Télécommande pour Quansheng UV-K1, UV-K5 V3 et UV-K10 Pro sous firmware Fusion PTT, par câble USB, boîtier K1 Relais ou Bluetooth du K10.</p><p class="s mu"><b>CRÉDITS</b></p>${CREDITS.map(([w, x]) => `<p><b>${w}</b><br><span class="mu s">${x}</span></p>`).join('')}<p class="mu s">Internet ne sert qu’à la carte d’équipe (positions chiffrées) et aux fonds de carte. Sources publiques : github.com/jlflore/uv-k1-k5v3-firmware-custom</p></div>` };
};
// Sur mobile, le sélecteur natif peut déplacer la liste avant l’événement change.
const prefPositions = new WeakMap();
document.addEventListener('pointerdown', e => {
  const field = e.target.closest('label.fld')?.querySelector('select[data-pref]');
  if (field) prefPositions.set(field, $('view').scrollTop);
}, true);
document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.pref; if (!k) return;
  const view = $('view'), top = prefPositions.get(e.target) ?? view.scrollTop;
  prefPositions.delete(e.target);
  const v = e.target.value, w = v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? +v : v; e.target.blur(); if (k === 'theme') { const n = night0(); n.automatic = false; if (n.on) n.last = isNight(n); delete n.returnTheme; setNightPalette(n, v === n.night && n.day !== n.night, v); } else { mem.set(k, w); if (k === 'ui') mem.set('openMirror', false); if (k === 'vibre' && w && canBuzz() && !buzz()) say('Vibration refusée. La touche change de couleur.');
    delete painted.view; render();
  }
  view.scrollTop = top;
  const field = view.querySelector('select[data-pref="' + CSS.escape(k) + '"]');
  requestAnimationFrame(() => { if (field?.isConnected && A.page === 'prefs') view.scrollTop = top; });
});
