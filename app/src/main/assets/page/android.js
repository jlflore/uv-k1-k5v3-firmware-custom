// Page embarquée dans l'appli Android : la radio passe par la liaison que l'appli tient déjà (PageActivity.kt). Ailleurs, sans effet.
const APK = window.AndroidRadio || null;
class AppPort extends RealPort {
  static get ok() { return !!APK; }
  static async open() {
    const r = JSON.parse(APK.open()); if (r.why) throw Object.assign(new Error(r.why), { name: 'Appli' });
    const p = new AppPort('Appli'); p.id = r.id; p.seq = 0; p.waits = new Map(); p.box = /bo[iî]tier|relais|bluetooth/i.test(r.label); UVKX.port = p;
    if (p.box) p.ctl = { writeValueWithResponse: async b => { if (!APK.box(b[0], b[1])) throw new Error('boîtier'); } };
    p.started(); return p;
  }
  write(b) { return new Promise((ok, ko) => { const n = ++this.seq, t = setTimeout(() => { this.waits.delete(n); ko(new Error('appli muette')); }, 3000); this.waits.set(n, good => { clearTimeout(t); good ? ok() : ko(new Error('envoi refusé')); }); APK.write(this.id, n, b64.to(b)); }); }
  async end() { APK.close(this.id); }
}
/** Ce que l'appli appelle. Un numéro de prêt périmé est ignoré. */
const UVKX = window.UVKX = {
  port: null,
  data(id, s) { const p = this.port; if (p && p.id === id && !p.closed && p.onData) p.onData(b64.from(s)); },
  sent(id, n, ok) { const p = this.port, f = p && p.id === id && p.waits.get(n); if (f) { p.waits.delete(n); f(ok); } },
  radio(id, on) { const p = this.port; if (p && p.id === id && p.onRadio) p.onRadio(on); },
  lost(id, why) { const p = this.port; if (p && p.id === id) p.lost(why); },
  stop() { pttStop(); },
  hidden() { pttStop(); if (typeof M !== 'undefined' && M.on) mapStop(true); const p = this.port; if (p && !p.closed) { p.lost('Écran quitté : l’appli a repris la radio'); this.back2 = true; } },
  shown() { if (this.back2) { this.back2 = false; appPlug(); } },
  back() { if (A.dialog) { ACT.no(); return true; } if (A.page === 'home') return false; ACT.back(); return true; }
};
async function appPlug() {
  if (A.real) { const old = A.port; if (A.ptt) pttStop(); A.gen++; A.link = null; A.snap = null; A.real = false; old.close(); render(); }
  try { connect(await AppPort.open(), true); say('Radio de l’appli reliée à cet écran'); }
  catch (e) { if (!A.link) connect(Sim, false); say(`${e.message}. Cet écran montre la radio simulée.`); }
}
function saveFile(name, blob) {
  if (APK) { blob.arrayBuffer().then(x => { const b = new Uint8Array(x); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); APK.save(name, btoa(s)); }); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
if (APK) {
  document.documentElement.classList.add('apk');
  // Une seule fois : équipes, appelants et carte déjà réglés dans l'appli. Rien de ce qui existe ici n'est remplacé.
  if (!mem.get('seeded', false)) try {
    const s = JSON.parse(APK.seed()), l = (s.crews || []).map(crewFrom).filter(Boolean); if (!crews().length && l.length) keepCrews(l); if (!callers() && s.callers) mem.set('callers', s.callers);
    if (!mem.get('map', null) && s.map && mapFrom(s.map)) mem.set('map', mapFrom(s.map)); if (!mem.get('mapname', '') && s.mapName && s.mapName !== 'Joueur') mem.set('mapname', s.mapName); mem.set('seeded', true);
  } catch (e) { /* appli plus ancienne : rien à reprendre */ }
  appPlug();
}
