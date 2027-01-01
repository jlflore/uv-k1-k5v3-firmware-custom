// Carte d'équipe : même lien, même chiffrement et même relais que l'appli Android. Rien ne part sans un appui sur « Partager ma position ».
const MAP_RELAYS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
const M = { on: false, demo: false, status: 'Partage arrêté', me: null, who: new Map(), at: null, z: 15, sock: null, watch: null, sent: 0, tiles: new Map(), photo: false, run: 0, team: null };
const mapTeam = () => mem.get('map', null);                  // { k : clé, n : nom de l'équipe }
const u64 = { to: b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), from: s => { try { const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); return b.length === 16 ? b : null; } catch (e) { return null; } } };
const mapLink = t => 'k1remote://carte?k=' + t.k + '&n=' + encodeURIComponent(t.n);
function mapFrom(text) { const m = /k1remote:\/\/carte\?\S+/.exec(text || ''); if (!m) return null; const q = new URLSearchParams(m[0].split('?')[1].replace(/\+/g, '%2B')), k = q.get('k'); return k && u64.from(k) ? { k, n: (q.get('n') || 'Équipe').slice(0, 20) } : null; }
const utf = s => new TextEncoder().encode(s), glue = (...a) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { r.set(x, p); p += x.length; } return r; };
async function mapTopic(k) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', glue(utf('k1remote-carte'), k))); return 'k1remote/v1/' + [...h.slice(0, 8)].map(x => x.toString(16).padStart(2, '0')).join('') + '/'; }
const mapKey = k => crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function seal(k, plain) { const iv = crypto.getRandomValues(new Uint8Array(12)); return glue(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await mapKey(k), plain))); }
async function unseal(k, box) { try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(0, 12) }, await mapKey(k), box.slice(12))); } catch (e) { return null; } }

// --- MQTT 3.1.1 réduit au nécessaire, comme Mqtt.kt
const mqStr = s => { const b = typeof s === 'string' ? utf(s) : s; return glue([b.length >> 8, b.length & 255], b); };
function mqPack(h, body) { const n = []; let l = body.length; do { let d = l % 128; l = l >> 7; if (l) d |= 128; n.push(d); } while (l); return glue([h], n, body); }
/** Le dernier message confié au relais est vide : si la page disparaît, ma position disparaît aussi. */
const mqConnect = (id, topic) => mqPack(0x10, glue(mqStr('MQTT'), [4, 0x26, 0, 60], mqStr(id), mqStr(topic), mqStr('')));
const mqPublish = (topic, data) => mqPack(0x31, glue(mqStr(topic), data));
function mqRead(buf, got) { let o = 0; for (;;) { let p = o + 1, l = 0, m = 1, d; do { if (p >= buf.length) return buf.slice(o); d = buf[p++]; l += (d & 127) * m; m *= 128; } while (d & 128); if (p + l > buf.length) return buf.slice(o); got(buf[o], buf.slice(p, p + l)); o = p + l; if (o >= buf.length) return new Uint8Array(0); } }

const myId = () => { let i = mem.get('mapid', ''); if (!i) { i = [...crypto.getRandomValues(new Uint8Array(4))].map(x => x.toString(16).padStart(2, '0')).join(''); mem.set('mapid', i); } return i; };
function mapSay(t) { M.status = t; mapPaint(); }
function shareStart() {
  const t = mapTeam(), me = mem.get('mapname', ''); if (!t || M.on) return; if (!mem.get('mapname', '')) return say('Donnez d’abord votre nom : vos coéquipiers le verront');
  if (!navigator.geolocation) return say('Ce navigateur ne donne pas de position');
  dialog('Partager ma position ?', `L’équipe « ${t.n} » verra « ${mem.get('mapname', '')} » sur sa carte, toutes les ${mem.get('mapevery', 15)} secondes, tant que cette page reste ouverte.\n\nLa position passe chiffrée par un relais public. Tous ceux qui ont le lien de l’équipe peuvent la lire.`, 'Partager', () => {
    const now = mapTeam(); if (!now || now.k !== t.k || now.n !== t.n) { mapShow(); return say('L’équipe a changé entre-temps : rien n’a été partagé. Vérifiez-la, puis recommencez.'); }
    mapStop(true); M.on = true; M.demo = false; M.team = t; const run = ++M.run; mapSay('Recherche de la position…');
    M.watch = navigator.geolocation.watchPosition(p => { if (run !== M.run) return; const c = p.coords; M.me = { n: me, la: c.latitude, lo: c.longitude, a: c.accuracy, t: Date.now(), ...(c.heading !== null && c.speed > .7 ? { b: c.heading } : {}) }; if (!M.at) M.at = [c.latitude, c.longitude]; shareMine(); mapPaint(); },
      e => { if (run !== M.run) return; if (e.code === 1) { mapStop(); say('Position refusée par le navigateur : rien n’a été partagé'); } else mapSay('Position introuvable pour l’instant'); }, { enableHighAccuracy: true, maximumAge: 5000 });
    mapNet(run, 0);
  });
}
async function mapNet(run, n) {
  const k = u64.from(M.team.k), root = await mapTopic(k); if (run !== M.run) return; let ws, rest = new Uint8Array(0), ping;
  const again = () => { clearInterval(ping); if (M.sock === ws) M.sock = null; if (run !== M.run) return; mapSay('Relais injoignable, nouvel essai…'); setTimeout(() => run === M.run && mapNet(run, n + 1), Math.min(30000, 3000 * (n + 1))); };
  try { ws = new WebSocket(MAP_RELAYS[n % 2], 'mqtt'); } catch (e) { return again(); }
  M.pend = ws; const mine = () => { if (run === M.run) return true; clearInterval(ping); try { ws.close(); } catch (e) { /* déjà fermée */ } return false; };      // un relais qui répond après l'arrêt est refermé
  ws.binaryType = 'arraybuffer'; ws.onopen = () => mine() && ws.send(mqConnect('k1r-' + myId() + '-' + Date.now() % 100000, root + myId())); ws.onclose = again;
  ws.onmessage = e => { if (!mine()) return; const b = glue(rest, new Uint8Array(e.data)); if (b.length > 65536) return ws.close(); rest = mqRead(b, (h, d) => {
    if (h >> 4 === 2) { if (d[1]) return ws.close(); n = 0; M.sock = ws; M.root = root; ws.send(mqPack(0x82, glue([0, 1], mqStr(root + '+'), [0]))); ping = setInterval(() => ws.readyState === 1 && ws.send(Uint8Array.of(0xC0, 0)), 30000); M.sent = 0; mapSay('Partage actif'); shareMine(); }
    else if (h >> 4 === 3) { const l = d[0] << 8 | d[1], id = new TextDecoder().decode(d.slice(2, 2 + l)).split('/').pop(), from = 2 + l + (h >> 1 & 3 ? 2 : 0); mapGot(run, k, id, d.slice(from)); } }); };
}
async function mapGot(run, k, id, box) {
  if (id === myId()) return; if (!box.length) { M.who.delete(id); return mapPaint(); } const raw = box.length >= 28 ? await unseal(k, box) : null; if (!raw || run !== M.run) return;
  try { const p = JSON.parse(new TextDecoder().decode(raw)); if (!(Math.abs(p.la) <= 90 && Math.abs(p.lo) <= 180) || Date.now() - p.t > 3600000) return; M.who.set(id, { n: String(p.n || '?').slice(0, 20), la: +p.la, lo: +p.lo, a: +p.a || 0, t: +p.t || Date.now() }); if (!M.at) M.at = [p.la, p.lo]; mapPaint(); } catch (e) { /* message illisible : ignoré */ }
}
async function shareMine() { const s = M.sock, t = M.team, run = M.run; if (!M.on || !M.me || !s || s.readyState !== 1 || Date.now() - M.sent < mem.get('mapevery', 15) * 1000 - 500) return; M.sent = Date.now(); const box = await seal(u64.from(t.k), utf(JSON.stringify(M.me))); if (run === M.run && M.on && s.readyState === 1) s.send(mqPublish(M.root + myId(), box)); }
setInterval(shareMine, 2000);
/** Arrêt : efface ma position chez les autres, coupe le GPS et oublie les positions reçues. */
function mapStop(quiet) { const s = M.sock; M.run++; if (M.watch !== null) navigator.geolocation.clearWatch(M.watch); if (s && s.readyState === 1) { s.send(mqPublish(M.root + myId(), new Uint8Array(0))); s.send(Uint8Array.of(0xE0, 0)); s.close(); } else if (M.pend && M.pend !== s) { try { M.pend.close(); } catch (e) { /* déjà fermée */ } } clearInterval(M.demoT); Object.assign(M, { on: false, demo: false, sock: null, pend: null, team: null, watch: null, me: null, at: null, view: null, status: 'Partage arrêté' }); M.who.clear(); M.tiles.clear(); if (!quiet) mapPaint(); }
addEventListener('pagehide', () => M.on && mapStop(true));
// Équipe changée ou quittée dans un autre onglet : le partage en cours s'arrête.
addEventListener('storage', e => { if (e.key !== 'uvkx.map' || !M.on) return; const t = mapTeam(); if (!t || t.k !== M.team.k) { mapStop(true); if (A.page === 'map') mapShow(); say('L’équipe a changé dans un autre onglet : partage arrêté'); } });
/** Équipe simulée : aucune position lue, rien n'est envoyé. */
function mapDemo() { mapStop(true); const c = [46.1712, 5.6265], t0 = Date.now(); Object.assign(M, { demo: true, at: c, z: 16, status: 'Équipe simulée : rien n’est partagé' }); const step = () => { const s = (Date.now() - t0) / 1000; M.me = { n: 'Moi', la: c[0], lo: c[1], a: 8, t: Date.now() }; [['Nina', .0016, .0018, 9], ['Paul', -.0012, .0022, 14], ['Léo', .0006, -.0024, 11]].forEach(([n, a, b, v], i) => M.who.set('d' + i, { n, la: c[0] + a + Math.sin(s / v) * .0004, lo: c[1] + b + Math.cos(s / v) * .0005, a: 10, t: i === 2 ? t0 - 180000 : Date.now() })); mapPaint(); }; step(); M.demoT = setInterval(step, 1000); render(); mapPaint(); }

// --- Dessin : photo ou plan IGN, comme l'appli
const tileUrl = (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${M.photo ? 'ORTHOIMAGERY.ORTHOPHOTOS' : 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'}&STYLE=normal&FORMAT=image/${M.photo ? 'jpeg' : 'png'}&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`;
const toXY = (la, lo, z) => { const n = 256 * 2 ** z, s = Math.sin(la * Math.PI / 180); return [(lo + 180) / 360 * n, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; }, toLL = (x, y, z) => { const n = 256 * 2 ** z; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI, x / n * 360 - 180]; };
function metres(a, b) { const r = Math.PI / 180, h = Math.sin((b.la - a.la) * r / 2) ** 2 + Math.cos(a.la * r) * Math.cos(b.la * r) * Math.sin((b.lo - a.lo) * r / 2) ** 2; return 12742000 * Math.asin(Math.sqrt(h)); }
const heading = (a, b) => { const r = Math.PI / 180, y = Math.sin((b.lo - a.lo) * r) * Math.cos(b.la * r), x = Math.cos(a.la * r) * Math.sin(b.la * r) - Math.sin(a.la * r) * Math.cos(b.la * r) * Math.cos((b.lo - a.lo) * r); return ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(((Math.atan2(y, x) / r + 360) % 360) / 45) % 8]; };
const dist = m => m < 1000 ? Math.round(m / 5) * 5 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km', old = p => Date.now() - p.t > 120000;
function mapPaint() {
  if (A.page !== 'map') return; for (const [i, p] of M.who) if (Date.now() - p.t > 3600000) M.who.delete(i);
  const st = $('mapst'), ls = $('mapls'); if (st) st.textContent = M.status + (M.on || M.demo ? ` · ${M.who.size} coéquipier${M.who.size > 1 ? 's' : ''}` + (M.on && M.me ? ` · précision ${Math.round(M.me.a)} m` : '') : '');
  if (ls) { const h = [...M.who.values()].sort((a, b) => M.me ? metres(M.me, a) - metres(M.me, b) : 0).map(p => `<div class="it"><span class="grow"><strong>${esc(p.n)}</strong><small>${old(p) ? 'Position ancienne, il y a ' + Math.round((Date.now() - p.t) / 60000) + ' min' : 'À jour'}</small></span><b>${M.me ? dist(metres(M.me, p)) + ' ' + heading(M.me, p) : ''}</b></div>`).join(''); if (ls.innerHTML !== h) ls.innerHTML = h; ls.hidden = !h; }
  const c = $('map'); if (!c) return; const d = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d)) c.width = Math.round(w * d); if (c.height !== Math.round(h * d)) c.height = Math.round(h * d); const g = c.getContext('2d'), css = getComputedStyle($('app')), col = v => css.getPropertyValue(v).trim(); g.setTransform(d, 0, 0, d, 0, 0); g.fillStyle = col('--cb'); g.fillRect(0, 0, w, h); if (!M.at) return;
  const z = M.z, [cx, cy] = toXY(...M.at, z), n = 2 ** z, up = M.up ? M.head || 0 : 0, turn = -up * Math.PI / 180, R = up ? Math.hypot(w, h) : 0, W = R || w, H = R || h, x0 = cx - w / 2, y0 = cy - h / 2, bx = cx - W / 2, by = cy - H / 2; M.view = [x0, y0]; g.strokeStyle = col('--bd');
  g.save(); g.translate(w / 2, h / 2); g.rotate(turn); g.translate(-w / 2, -h / 2);      // le fond tourne autour du centre ; noms et points restent droits
  for (let x = Math.floor(bx / 256); x * 256 < bx + W; x++) for (let y = Math.max(0, Math.floor(by / 256)); y < n && y * 256 < by + H; y++) { const key = [M.photo, z, x, y].join(), X = x * 256 - x0, Y = y * 256 - y0; let t = M.tiles.get(key); if (!t) { t = new Image(); t.onload = () => mapPaint(); t.onerror = () => { t.bad = true; }; t.src = tileUrl(z, (x % n + n) % n, y); M.tiles.set(key, t); if (M.tiles.size > 200) M.tiles.delete(M.tiles.keys().next().value); } if (t.complete && t.naturalWidth) g.drawImage(t, X, Y, 256.5, 256.5); else g.strokeRect(X, Y, 256, 256); }
  g.restore(); const dot = (p, me) => { const [x, y] = toXY(p.la, p.lo, z), dx = x - cx, dy = y - cy, X = w / 2 + dx * Math.cos(turn) - dy * Math.sin(turn), Y = h / 2 + dx * Math.sin(turn) + dy * Math.cos(turn), r = p.a / (156543 * Math.cos(p.la * Math.PI / 180) / 2 ** z); g.globalAlpha = .18; g.fillStyle = me ? '#1565C0' : '#1E9E63'; if (r > 9) { g.beginPath(); g.arc(X, Y, Math.min(r, 400), 0, 7); g.fill(); } g.globalAlpha = 1; g.fillStyle = old(p) && !me ? '#7A8793' : me ? '#1565C0' : '#1E9E63'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(X, Y, 8, 0, 7); g.stroke(); g.fill(); g.font = `700 14px ${css.fontFamily}`; g.textAlign = 'center'; g.textBaseline = 'bottom'; g.lineWidth = 4; g.strokeText(p.n, X, Y - 12); g.fillStyle = '#14263A'; g.fillText(p.n, X, Y - 12); };
  M.who.forEach(p => dot(p)); if (M.me) dot(M.me, true);
  // Flèche du nord, toujours visible
  g.save(); g.translate(w - 28, 28); g.rotate(turn); g.globalAlpha = .9; g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 18, 0, 7); g.fill(); g.globalAlpha = 1; g.fillStyle = '#C62828'; g.beginPath(); g.moveTo(0, -15); g.lineTo(5, -3); g.lineTo(-5, -3); g.fill(); g.fillStyle = '#14263A'; g.font = `700 12px ${css.fontFamily}`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText('N', 0, -2); g.restore();
}
// --- Orientation vers le regard : boussole de l'appareil, lue seulement tant que la carte est à l'écran
/** Cap de l'appareil, depuis le nord : le haut de l'écran s'il est à plat, son dos s'il est tenu droit. */
function compassOf(e) {
  if (typeof e.webkitCompassHeading === 'number') return e.webkitCompassHeading; if (e.alpha === null || e.alpha === undefined || !(e.absolute || e.type === 'deviceorientationabsolute')) return null;
  const r = Math.PI / 180, a = e.alpha * r, b = (e.beta || 0) * r, c = (e.gamma || 0) * r, flat = Math.abs(Math.cos(b)) > .5, x = flat ? -Math.cos(b) * Math.sin(a) : -Math.cos(a) * Math.sin(c) - Math.cos(c) * Math.sin(a) * Math.sin(b), y = flat ? Math.cos(b) * Math.cos(a) : -Math.sin(a) * Math.sin(c) + Math.cos(a) * Math.cos(c) * Math.sin(b);
  return ((Math.atan2(x, y) / r + (screen.orientation ? screen.orientation.angle : 0)) % 360 + 360) % 360;
}
function onCompass(e) { const h = compassOf(e); if (h === null) return; M.seen = true; if (A.page !== 'map') return compassOff(); if (M.head == null) M.head = h; else { let d = h - M.head; if (d > 180) d -= 360; if (d < -180) d += 360; M.head = (M.head + d * .2 + 360) % 360; } if (Math.abs(M.head - (M.drawn ?? -9)) > .8) { M.drawn = M.head; mapPaint(); } }
function compassOff() { for (const t of ['deviceorientationabsolute', 'deviceorientation']) removeEventListener(t, onCompass); }
const noCompass = () => { M.up = false; M.head = null; mem.set('mapup', false); compassOff(); if (A.page === 'map') mapShow(); say('Cet appareil n’a pas de boussole utilisable : la carte reste nord en haut'); };
async function compassOn() {
  try { if (typeof DeviceOrientationEvent === 'undefined') return noCompass(); if (DeviceOrientationEvent.requestPermission && await DeviceOrientationEvent.requestPermission() !== 'granted') return noCompass(); } catch (e) { return noCompass(); }
  compassOff(); M.up = true; M.head = null; M.seen = false; for (const t of ['deviceorientationabsolute', 'deviceorientation']) addEventListener(t, onCompass); clearTimeout(M.ct); M.ct = setTimeout(() => { if (M.up && !M.seen && A.page === 'map') noCompass(); }, 2500);
}
PAGES.map = () => {
  const t = mapTeam(), h = headOf('Équipe', 'Carte');
  if (!t && !M.demo) return { head: h, view: info('La carte montre vos coéquipiers par Internet, sans passer par la radio. Le partage reste éteint tant que vous ne l’allumez pas.') + '<button class="btn main" style="width:100%" data-a="mapnew">Créer une équipe</button><button class="btn" style="width:100%;margin-top:8px" data-a="mapjoin">Coller un lien reçu</button><button class="btn" style="width:100%;margin-top:8px" data-a="mapdemo">Voir une équipe simulée</button>' + `<div class="list">${item('mapname', '', 'Mon nom sur la carte', 'À choisir dès maintenant si vous voulez', `<b>${esc(mem.get('mapname', '') || 'À choisir')}</b>`)}</div>` };
  return { head: h, view: `<div class="box mapb"><canvas id="map" aria-label="Carte de l’équipe"></canvas><p class="s mu">Fond de carte © IGN – Géoplateforme</p><div class="g4" style="margin-bottom:0"><button class="btn" data-a="mapz:-1" aria-label="Élargir">−</button><button class="btn" data-a="mapz:1" aria-label="Agrandir">+</button><button class="btn" data-a="mapme">Moi</button><button class="btn" data-a="mapbg">${M.photo ? 'Plan' : 'Photo'}</button></div><button class="btn ${M.up ? 'main' : ''}" style="width:100%;margin-top:8px" data-a="mapup" aria-pressed="${!!M.up}">${M.up ? 'Remettre le nord en haut' : 'Orienter vers le regard'}</button></div><p id="mapst" role="status"></p><div class="list" id="mapls" hidden></div>` + (t && !M.demo ? `<div class="list">${item('mapname', '', 'Mon nom sur la carte', 'Visible par l’équipe', `<b>${esc(mem.get('mapname', '') || 'À choisir')}</b>`)}${item('mapshare', '', 'Inviter dans « ' + t.n + ' »', 'QR ou lien ; qui l’a voit toute l’équipe', icon('next'))}${M.on ? '' : item('mapleave', '', 'Quitter cette équipe', 'Supprime la clé de ce navigateur', icon('next'))}</div>` : ''),
    foot: `<button class="btn ${M.on ? 'bad' : 'main'}" style="width:100%;min-height:52px" data-a="${M.on ? 'mapoff' : M.demo ? 'mapquit' : 'mapon'}">${M.on ? 'Arrêter le partage' : M.demo ? 'Quitter la simulation' : 'Partager ma position'}</button>` };
};
ENTER.map = () => { if (mem.get('mapup', false) && !M.up) compassOn(); else if (M.up && !M.seen) compassOn(); else if (M.up) { compassOff(); for (const t of ['deviceorientationabsolute', 'deviceorientation']) addEventListener(t, onCompass); } const c = $('map'); mapPaint(); if (!c) return; c.style.touchAction = 'none'; };
let mapDrag = null;
document.addEventListener('pointerdown', e => { if (e.target.id === 'map' && M.at) mapDrag = [e.clientX, e.clientY, ...toXY(...M.at, M.z)]; });
document.addEventListener('pointermove', e => { if (!mapDrag) return; const t = (M.up ? M.head || 0 : 0) * Math.PI / 180, dx = e.clientX - mapDrag[0], dy = e.clientY - mapDrag[1]; M.at = toLL(mapDrag[2] - (dx * Math.cos(t) - dy * Math.sin(t)), mapDrag[3] - (dx * Math.sin(t) + dy * Math.cos(t)), M.z); mapPaint(); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { mapDrag = null; });
const mapShow = () => { delete painted.view; render(); ENTER.map(); };
Object.assign(ACT, {
  mapnew() { dialog('Créer une équipe', 'Son nom :', 'Créer', () => { mem.set('map', { k: u64.to(crypto.getRandomValues(new Uint8Array(16))), n: (A.input || '').trim().slice(0, 20) || 'Équipe' }); mapShow(); }, false, 'Scorpio'); },
  mapjoin() { dialog('Rejoindre une équipe', 'Le lien commence par k1remote://carte', 'Rejoindre', () => { const t = mapFrom(A.input); if (!t) return say('Ce lien n’est pas une équipe de carte'); mem.set('map', t); mapShow(); say(`Équipe « ${t.n} » rejointe. Votre position n’est pas partagée.`); }, false, 'k1remote://carte?…'); },
  mapname() { dialog('Mon nom sur la carte', 'Visible par toute l’équipe.', 'Enregistrer', () => { mem.set('mapname', (A.input || '').trim().slice(0, 20)); if (A.page === 'map') mapShow(); else { delete painted.view; render(); } }, false, mem.get('mapname', '') || 'Indicatif'); },
  mapshare() { const t = mapTeam(), l = mapLink(t); sheet('Inviter dans « ' + t.n + ' »', qrOf(l, 230) + '<p class="s mu">Ce code contient la clé de l’équipe : ne le donnez qu’à vos coéquipiers.</p><button class="btn main" data-a="mapcopy">Copier le lien</button>'); },
  async mapcopy() { const l = mapLink(mapTeam()); try { await navigator.clipboard.writeText(l); A.dialog = null; say('Lien copié'); } catch (e) { dialog('Copier ce lien', 'Sélectionnez-le puis copiez-le.', 'Fermer', () => {}, false, ''); $('ask').value = l; $('ask').select(); } },
  mapleave() { dialog('Quitter cette équipe ?', 'Il faudra le lien ou le QR pour revenir.', 'Quitter', () => { mapStop(true); mem.set('map', null); mapShow(); }, true); },
  mapon: shareStart, mapoff() { mapStop(true); mapShow(); say('Partage arrêté, demande d’effacement de votre position envoyée'); }, mapdemo: () => { mapDemo(); mapShow(); }, mapquit() { mapStop(true); M.at = null; mapShow(); },
  async mapup() { if (M.up) { M.up = false; M.head = null; compassOff(); mem.set('mapup', false); } else { await compassOn(); if (M.up) mem.set('mapup', true); } mapShow(); },
  mapz(d) { M.z = Math.max(4, Math.min(18, M.z + +d)); mapPaint(); }, mapme() { if (!M.me) return say('Position pas encore connue'); M.at = [M.me.la, M.me.lo]; mapPaint(); }, mapbg() { M.photo = !M.photo; mapShow(); }
});
