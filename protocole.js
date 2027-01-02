// Protocole K1R entre le téléphone et la radio. Mêmes trames que l'appli Android ; sert à la radio simulée comme à la vraie.
const u16 = (b, i) => b[i] | b[i + 1] << 8, u32 = (b, i) => (u16(b, i) + u16(b, i + 2) * 65536);
const put16 = (b, i, v) => { b[i] = v & 255; b[i + 1] = v >> 8 & 255; };
const put32 = (b, i, v) => { put16(b, i, v % 65536); put16(b, i + 2, Math.floor(v / 65536)); };
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join(' ').toUpperCase();
const mhz = hz => (hz / 1e6).toFixed(5).replace('.', ',');

const Proto = {
  /** AA 55 08 longueur données contrôle */
  command(...d) { return Uint8Array.from([0xAA, 0x55, 8, d.length, ...d, d.reduce((a, x) => a ^ x, 8 ^ d.length)]); },
  key(code, long) { return Uint8Array.from([0xAA, 0x55, long ? 4 : 3, code]); },
  ptt(on) { const v = on ? 1 : 0; return Uint8Array.from([0xAA, 0x55, 6, v, v ^ 0xA5]); },
  reply(d) { return Uint8Array.from([0xAA, 0x55, 9, 0, d.length, ...d, 0x0A]); },
  KEYS: { EXIT: 13, STAR: 14, F: 15, F1: 18, UP: 11, DOWN: 12 },
  STATUS: [0x09],
  set(pos, v, t) { return [1, pos, v & 255, v >> 8, ...(t ? targetBytes(t) : [])]; },
  askProtected(pos, v, t) { return [0x0D, pos, v & 255, v >> 8, ...targetBytes(t)]; },
  confirm(pos, v, t, token) { return [0x0D, pos, v & 255, v >> 8, ...targetBytes(t), token, 0xA5]; },
  select(line, ch) { const n = ch == null ? 0xFFFF : ch; return [0x10, line, n & 255, n >> 8]; },
  freq(hz, line) { const b = [2, 0, 0, 0, 0, line]; put32(b, 1, Math.round(hz / 10)); return b; },
  readChannel(ch, bank) { return [0x0F, 0x81, ch & 255, ch >> 8, bank]; },
  OPS: { 4: 'Présence', 1: 'Réglage', 2: 'Fréquence', 5: 'Diagnostic', 7: 'Furtif', 9: 'État', 10: 'Lire réglages', 11: 'Spectre', 13: 'Réglage protégé', 14: 'Relire canaux', 15: 'Canal', 16: 'Ligne', 17: 'Journal' }
};
const targetBytes = t => [t.line | t.bank << 4, t.channel & 255, t.channel >> 8];

/** Découpe le flux reçu en réponses ; ignore tout le reste (écran, octets perdus). */
class Parser {
  /** Le firmware envoie 128 morceaux distincts pour une image complète, puis des différences. */
  constructor(onReply, onScreen) {
    this.onReply = onReply; this.onScreen = onScreen; this.b = []; this.chunks = new Uint8Array(1024); this.flags = 0;
    this.seenChunks = new Uint8Array(128); this.screenCount = 0;
  }
  feed(bytes) {
    this.b.push(...bytes);
    for (;;) {
      const i = this.b.findIndex((x, k) => x === 0xAA && (k + 1 >= this.b.length || this.b[k + 1] === 0x55));
      const before = (i < 0 ? this.b.at(-1) : i ? this.b[i - 1] : this.last) || 0; if ((before & 0xF0) === 0xF0 && i !== -1) this.flags = before & 15; this.last = i < 0 ? before : 0;      // l'octet des voyants peut arriver seul, avant la trame
      if (i < 0) { this.b = []; return; }
      if (i) this.b.splice(0, i);
      if (this.b.length < 5) return;
      if (this.b[2] === 2) {                        // écran : N x (n° de morceau, 8 octets), seulement ce qui a changé
        const n = this.b[3] << 8 | this.b[4]; if (!n || n > 1152 || n % 9) { this.b.shift(); continue; }
        if (this.b.length < n + 6) return; if (this.b[n + 5] !== 0x0A) { this.b.shift(); continue; }
        for (let p = 5; p < n + 5; p += 9) {
          const chunk = this.b[p];
          if (chunk >= 128) continue;
          this.chunks.set(this.b.slice(p + 1, p + 9), chunk * 8);
          if (!this.seenChunks[chunk]) { this.seenChunks[chunk] = 1; this.screenCount++; }
        }
        this.b.splice(0, n + 6); if (this.onScreen) this.onScreen(this.pixels(), this.flags, this.screenCount); continue;
      }
      if (this.b[2] !== 9 || this.b[3] !== 0) { this.b.shift(); continue; }
      const n = this.b[4];
      if (this.b.length < n + 6) return;
      if (this.b[n + 5] !== 0x0A) { this.b.shift(); continue; }
      const d = Uint8Array.from(this.b.slice(5, n + 5));
      this.b.splice(0, n + 6);
      this.onReply(d);
    }
  }
  /** Morceau = ligne x 16 + rangée x 2 + moitié ; octet j, bit k -> x = moitié x 64 + j x 8 + k. */
  pixels() { const px = new Uint8Array(8192); for (let c = 0; c < 128; c++) { const o = ((c >> 4) * 8 + (c >> 1 & 7)) * 128 + (c & 1) * 64; for (let x = 0; x < 64; x++) px[o + x] = this.chunks[c * 8 + (x >> 3)] >> (x & 7) & 1; } return px; }
}

/** Une seule commande à la fois, comme l'appli : la radio n'a qu'une place pour la commande reçue. */
class Link {
  constructor(port, trace) {
    this.port = port; this.trace = trace || (() => {}); this.queue = []; this.waiting = null; this.onPush = null; this.screen = null; this.onScreen = null;
    this.screenCount = 0;
    const p = new Parser(r => this.got(r), (px, flags, count) => { this.screen = px; this.screenCount = count; this.screenAt = performance.now(); this.flags = flags; if (this.onScreen) this.onScreen(); });
    port.onData = b => p.feed(b);
  }
  send(bytes) { if (this.dead) return; this.trace('>', bytes); this.port.send(bytes); }
  /** La radio a changé : rien de ce qui attend ne part, et ce qui attendait une réponse ne reprend jamais. */
  cancel() { this.dead = true; this.queue = []; const w = this.waiting; this.waiting = null; if (w) { clearTimeout(w.timer); if (this.port.drop) this.port.drop(w.bytes); } }
  request(data, timeout = 1500) { return new Promise(ok => { if (this.dead) return; this.queue.push({ data, timeout, ok }); this.next(); }); }
  next() {
    if (this.dead || this.waiting || !this.queue.length) return;
    const w = this.waiting = this.queue.shift();
    const bytes = w.bytes = Proto.command(...w.data);
    w.timer = setTimeout(() => {
      this.waiting = null;       // une commande expirée ne doit plus jamais partir : retirée de la file du port, ou liaison coupée si l'envoi est bloqué
      if (this.port.drop && this.port.drop(bytes) === 'bloqué') this.port.lost('La liaison avec la radio est bloquée : reconnectez-vous');
      w.ok(null); this.next();
    }, w.timeout);
    this.send(bytes);
  }
  got(r) {
    if (this.dead) return;
    this.trace('<', r);
    if (r[0] === 0x0B && r.length > 2) { if (this.onPush) this.onPush(r); return; }
    if (r[0] === 8 && r.length > 3 && this.onCode) return this.onCode(String.fromCharCode(...r.slice(3, 3 + Math.min(r[2], r.length - 3))));      // code d'appel reçu, envoyé sans qu'on le demande
    const w = this.waiting;
    if (!w || w.data[0] !== r[0]) return;
    clearTimeout(w.timer); this.waiting = null; w.ok(r); this.next();
  }
}

// ------------------------------------------------------------------ réglages (catalogue de l'appli)
const MODELS = ['UV-K10 Pro', 'UV-K1'];
const SETTINGS = CAT.sections.flatMap(s => s.set.map(x => Object.assign(x, { sec: s.id })));
const byPos = p => SETTINGS.find(x => x.p === p);
const byRadio = r => SETTINGS.find(x => x.radio === r);
const kindOf = (s, m) => s.k[m] == null ? null : CAT.kinds[s.k[m]];
const settingsOf = m => SETTINGS.filter(s => s.num[m] != null && (!s.rev || Rev.now >= s.rev)).sort((a, b) => a.num[m] - b.num[m]);
const isAction = s => s.p === 85;
function accepts(s, v, m) {
  const k = kindOf(s, m); if (!k) return false;
  return k.c ? k.c.some(o => o[0] === v) : k.s ? v === 0 || v === 1 : k.r ? v >= k.r[0] && v <= k.r[1] : (v >= 0 && v < 1024) || v === k.n;
}
function labelOf(s, v, m) {
  const k = kindOf(s, m);
  if (v == null || !k) return '—';
  if (k.c) { const o = k.c.find(o => o[0] === v); return o ? o[1] : 'Valeur ' + v; }
  if (k.s) return v === 0 ? 'Non' : v === 1 ? 'Oui' : 'Valeur ' + v;
  return k.r ? String(v) : v < 1024 ? 'Canal ' + (v + 1) : 'Aucun';
}
const powerLabel = (v, m) => v == null ? '—' : v === 0 ? 'SetPwr' : CAT.powers[m][v - 1] || '?';
const REFUSAL = { 2: 'la radio refuse cette valeur', 3: 'réglage que la radio garde pour son clavier', 4: 'spectre ou appli ouverte sur la radio : fermez-la, puis réessayez',
  5: 'la radio balaie ou une touche est appuyée : réessayez', 6: 'la radio émet : réessayez une fois l’émission terminée', 7: 'confirmation expirée : recommencez',
  8: 'la ligne ou le canal a changé sur la radio : rien n’a été modifié', 9: 'commande inconnue de ce firmware', 10: 'le contenu du canal est incertain : relisez-le' };
const refusal = r => !r ? 'pas de réponse de la radio' : r[1] === 0 ? null : REFUSAL[r[1]] || 'refus de la radio (code ' + r[1] + ')';

// ------------------------------------------------------------------ état 0x09
const TONE_CTCSS = CAT.kinds[byRadio('RxCTCS').k[0]].c, TONE_DCS = CAT.kinds[byRadio('RxDCS').k[0]].c;
function toneText(t) {
  if (!t) return '—';
  if (t.type === 0) return 'Aucun';
  return t.type === 1 ? Math.floor(t.v / 10) + ',' + t.v % 10 + ' Hz' : 'D' + t.v.toString(8).padStart(3, '0') + (t.type === 2 ? 'N' : 'I');
}
function decodeStatus(r) {
  if (!r || r.length < 56 || r[0] !== 9 || r[1] !== 0) return null;
  const line = (o, t) => r[o] === 0xFF ? null : { kind: r[o], number: u16(r, o + 1), hz: u32(r, o + 3) * 10, power: r[o + 7], mode: r[o + 8], width: r[o + 9],
    rxOnly: !!(r[o + 10] & 1), txLock: !!(r[o + 10] & 2), shift: !!(r[o + 10] & 4), reverse: !!(r[o + 10] & 8), list: r[o + 11],
    rx: { type: r[t], v: u16(r, t + 1) }, tx: { type: r[t + 3], v: u16(r, t + 4) } };
  const raw = u16(r, 48);
  return { sel: r[3], locked: !!(r[4] & 1), dual: !!(r[4] & 2), cross: !!(r[4] & 4), stealth: !!(r[4] & 16), fn: r[5], lines: [line(6, 33), line(18, 39)], src: r[30],
    spectrum: !!(r[32] & 2), dbm: raw === 0xFFFF ? null : raw / 2 - 160, sigLine: r[50], battery: r[51], bank: r[52] & 15 };
}
const targetOf = s => { const l = s && s.lines[s.sel]; return l ? { line: s.sel, bank: s.bank, channel: l.kind === 0 ? l.number - 1 : 0xFFFF } : null; };

/** Réponse 0x0A : { position: valeur } ; null si elle ne correspond pas à la demande. */
function decodeSettings(r, asked) {
  if (!r || r[1] !== 0 || r.length < 4 || r[3] !== asked.length) return null;
  const out = {}; let o = 4;
  for (const p of asked) {
    if (r[o] !== p) return null;
    const n = r[o + 2];
    if (r[o + 1] === 0 && n === 2) out[p] = u16(r, o + 3);
    o += 3 + n;
  }
  return o === r.length ? out : null;
}

// ------------------------------------------------------------------ fiche d'un canal : enregistrement 16, nom 10, attributs 2
const bandOf = hz => { const f = hz / 10; return [10.8e6, 13.7e6, 17.4e6, 35e6, 40e6, 47e6].findIndex(x => f < x) + 1 || 7; };
const radioName = s => s.normalize('NFD').replace(/\p{M}+/gu, '').replace(/’/g, "'").replace(/[^ -~]/g, '').slice(0, 10);
const Rec = {
  empty: r => (r[26] & 7) === 7,
  blank() { const r = new Uint8Array(28).fill(0xFF); r.fill(0, 16, 26); r[26] = 7; r[27] = 0; return r; },
  name: r => String.fromCharCode(...r.slice(16, 26)).replace(/\0.*$/s, '').trimEnd(),
  hz: r => u32(r, 0) * 10,
  /** sous-canal : 0 aucun, 1 à 50 CTCSS, 51 et plus DCS */
  tone(r, tx) { const t = tx ? r[10] >> 4 : r[10] & 15, c = tx ? r[9] : r[8]; return t === 0 ? 0 : t === 1 ? c + 1 : t === 2 ? 51 + c : 155 + c; },
  setTone(r, tx, v) {
    const t = v === 0 ? 0 : v <= 50 ? 1 : v <= 154 ? 2 : 3, c = v === 0 ? 0 : v <= 50 ? v - 1 : v <= 154 ? v - 51 : v - 155;
    r[tx ? 9 : 8] = c; r[10] = tx ? r[10] & 15 | t << 4 : r[10] & 0xF0 | t;
  },
  edit: r => ({ name: Rec.name(r), hz: Rec.hz(r), dir: r[11] & 15, shift: u32(r, 4) * 10, mode: r[11] >> 4, power: r[12] >> 2 & 7, narrow: !!(r[12] & 2), rxOnly: !!(r[12] & 0x80), rx: Rec.tone(r, 0), tx: Rec.tone(r, 1), list: r[27] }),
  /** Applique une modification en gardant les octets que l'éditeur ne montre pas. */
  apply(old, e) {
    const fresh = !old || Rec.empty(old), r = fresh ? new Uint8Array(28) : Uint8Array.from(old);
    if (fresh) { r[12] = 0x40; r[14] = 4; }
    put32(r, 0, Math.round(e.hz / 10)); if (fresh || (old[11] & 15) !== e.dir || u32(old, 4) * 10 !== e.shift) put32(r, 4, e.dir ? Math.round(e.shift / 10) : 0);
    if (fresh || Rec.tone(old, 0) !== e.rx) Rec.setTone(r, 0, e.rx);
    if (fresh || Rec.tone(old, 1) !== e.tx) Rec.setTone(r, 1, e.tx);
    r[11] = e.mode << 4 | e.dir;
    r[12] = r[12] & 0x61 | (e.rxOnly ? 0x80 : 0) | (e.power & 7) << 2 | (e.narrow ? 2 : 0);
    if (fresh || e.name !== Rec.name(old)) {
      r.fill(0, 16, 26); [...radioName(e.name)].forEach((c, i) => r[16 + i] = c.charCodeAt(0));
    }
    if (fresh || Rec.hz(old) !== e.hz) r[26] = r[26] & 0xF8 | bandOf(e.hz) - 1;
    r[27] = e.list;
    return r;
  },
  same: (a, b) => Rec.empty(a) || Rec.empty(b) ? Rec.empty(a) === Rec.empty(b) : a.every((x, i) => x === b[i] || (i === 12 && ((x ^ b[i]) & ~0x40) === 0) || (i === 26 && ((x ^ b[i]) & 0xF8) === 0)),
  /** Même mémoire, y compris la protection TXLock que la page ne modifie pas avec un canal. */
  lock: r => !!(r[12] & 0x40),
  deposits: r => [0, 7, 14, 21].map(o => [0x0F, o, ...r.slice(o, o + 7)]),
  commit(ch, r, bank) { const c = crc16(r); return [0x0F, 0x80, ch & 255, ch >> 8, c & 255, c >> 8, bank]; },
  parse: (r, ch) => r && r.length === 33 && r[1] === 0 && r[2] === 0x81 && u16(r, 3) === ch ? r.slice(5) : null
};
function crc16(b) { let c = 0; for (const x of b) { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xFFFF; } return c; }
const toneLabel = v => v === 0 ? 'Aucun' : v <= 50 ? TONE_CTCSS[v][1] : TONE_DCS[v - 50][1];

// ------------------------------------------------------------------ trame du spectre
function decodeSpectrum(r) {
  if (r.length < 34 || r[0] !== 0x0B || r[1] !== 0 || r[4] !== 0xF0) return null;
  const n = r[31], corr = r[30] << 24 >> 24, step = u16(r, 14) * 10, steps = u16(r, 16);
  if (n < 2 || n > 128 || r.length !== 32 + n || !step || steps < n) return null;
  // L'octet 26 (début vu par le balayage) saute d'un pas à chaque retour : on part de la fréquence réglée, comme l'écran du poste.
  const at = u32(r, 10) * 10, start = step < 2500 ? at - step * steps / 2 : at, pt = step * steps / n;
  return { pos: r[3], manual: !!r[6], listening: !!r[7], step, steps, peak: u32(r, 18) * 10, threshold: Math.trunc(u16(r, 24) / 2) - 160 + corr, start, span: step * steps, n, pt,
    levels: Array.from(r.slice(32), x => x === 255 ? null : x - 160 + corr), hz: i => start + Math.round(i * pt), index: hz => { const i = Math.round((hz - start) / pt); return i >= 0 && i < n ? i : null; } };
}
if (typeof module !== 'undefined') module.exports = { Proto, Parser, Link, Rec, decodeStatus, decodeSettings, decodeSpectrum, crc16, SETTINGS, byPos, byRadio, kindOf, settingsOf, accepts, labelOf, toneText, toneLabel, targetOf, refusal, hex, mhz, u16, u32, put16, put32, TONE_CTCSS, TONE_DCS, isAction, MODELS, bandOf, radioName };
