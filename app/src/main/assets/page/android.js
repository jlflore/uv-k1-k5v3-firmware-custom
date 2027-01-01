// Page embarquée dans l'appli Android : la radio passe par la liaison que l'appli tient déjà (PageActivity.kt). Ailleurs, sans effet.
const APK = window.AndroidRadio || null;
class AppPort extends RealPort {
  static get ok() { return !!APK; }
  static async open() {
    const r = JSON.parse(APK.open(UVKX.key)); if (r.why) throw Object.assign(new Error(r.why), { name: 'Appli' });
    const p = new AppPort('Appli'); p.id = r.id; p.seq = 0; p.waits = new Map(); p.box = /bo[iî]tier|relais|bluetooth/i.test(r.label); UVKX.port = p;
    if (p.box) p.ctl = { writeValueWithResponse: b => p.sent(n => APK.box(UVKX.key, p.id, n, b[0], b[1]), 4000) };
    p.started(); return p;
  }
  /** L'appli répond à chaque demande par UVKX.sent(prêt, n, réussi). */
  sent(go, ms) { return new Promise((ok, ko) => { const n = ++this.seq, t = setTimeout(() => { this.waits.delete(n); ko(new Error('appli muette')); }, ms); this.waits.set(n, good => { clearTimeout(t); good ? ok() : ko(new Error('envoi refusé')); }); go(n); }); }
  /** Un « maintenu » refusé par la garde de l'appli n'est pas une panne : l'émission s'arrête, la liaison reste. */
  write(b) { return this.sent(n => APK.write(UVKX.key, this.id, n, b64.to(b)), 3000).catch(e => { if (b[2] === 6 && b[3] === 1 && e.message === 'envoi refusé' && !this.closed) return void (A.ptt && pttCut('Émission arrêtée par l’appli')); throw e; }); }
  async end() { APK.close(UVKX.key, this.id); }
}
/** Ce que l'appli appelle. Un numéro de prêt périmé est ignoré. */
const UVKX = window.UVKX = {
  port: null, key: '',
  /** Premier appel de l'appli, réservé au document principal : la clé du pont. */
  start(k) { if (this.key) return; this.key = k; appStart(); },
  data(id, s) { const p = this.port; if (p && p.id === id && !p.closed && p.onData) p.onData(b64.from(s)); },
  sent(id, n, ok) { const p = this.port, f = p && p.id === id && p.waits.get(n); if (f) { p.waits.delete(n); f(ok); } },
  radio(id, on) { const p = this.port; if (p && p.id === id && !p.closed && p.onRadio) p.onRadio(on); },
  lost(id, why) { const p = this.port; if (p && p.id === id) p.lost(why); },
  stop() { pttStop(); },
  hidden() { pttStop(); if (typeof M !== 'undefined' && M.on) mapStop(true); const p = this.port; if (p && !p.closed) { p.lost('Écran quitté : l’appli a repris la radio'); this.back2 = true; } },
  shown() { if (this.back2) { this.back2 = false; appPlug(); } },
  back() { if (A.dialog) { ACT.no(); return true; } if (A.page === 'home') return false; ACT.back(); return true; }
};
async function appPlug() {
  if (A.real) { const old = A.port; if (A.ptt) pttStop(); newGen(); A.snap = null; A.real = false; old.close(); render(); }
  try { connect(await AppPort.open(), true); say('Radio de l’appli reliée à cet écran'); }
  catch (e) { if (!A.link) connect(Sim, false); say(`${e.message}. Cet écran montre la radio simulée.`); }
}
function saveFile(name, blob) {
  if (APK) { blob.arrayBuffer().then(x => { const b = new Uint8Array(x); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); APK.save(UVKX.key, name, btoa(s)); }); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
/** Équipes, appelants et carte réglés dans l'appli. [all] : reprendre aussi les équipes modifiées depuis ; sinon rien de ce qui existe ici n'est remplacé. */
function appSeed(all) {
  const s = JSON.parse(APK.seed(UVKX.key)), l = (s.crews || []).map(crewFrom).filter(Boolean), have = crews(), kept = have.filter(c => !l.some(x => x.name === c.name));
  if (all ? l.length : !have.length && l.length) { const same = x => have.filter(c => c.name === x.name); keepCrews(all ? [...kept, ...l.map(x => same(x).length === 1 ? { ...x, id: same(x)[0].id } : x)] : l); }      // le profil garde son identifiant, donc ses raccourcis
  if (s.callers && (all || !callers())) mem.set('callers', s.callers);
  if (s.map && mapFrom(s.map) && (all || !mem.get('map', null))) mem.set('map', mapFrom(s.map)); if (!mem.get('mapname', '') && s.mapName && s.mapName !== 'Joueur') mem.set('mapname', s.mapName); return l.length;
}
function appStart() { if (!mem.get('seeded', false)) try { appSeed(false); mem.set('seeded', true); } catch (e) { /* appli plus ancienne : rien à reprendre */ } appPlug(); }
if (APK) {
  document.documentElement.classList.add('apk');
  const was = PAGES.team; PAGES.team = () => { const x = was(); x.view += '<button class="btn" style="width:100%;margin-top:10px" data-a="reseed">Reprendre les équipes et les appelants de l’appli</button>'; return x; };
  ACT.reseed = () => dialog('Reprendre depuis l’appli ?', 'Les équipes du même nom et la liste des appelants sont remplacées par celles de l’écran principal. Vos autres équipes restent.', 'Reprendre', () => { const n = appSeed(true); say(n ? `${many(n, 'équipe reprise', 'équipes reprises')} de l’appli` : 'Aucune équipe dans l’appli'); });
}
