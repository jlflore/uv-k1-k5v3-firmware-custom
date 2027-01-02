// Radio simulée : répond aux mêmes trames que le firmware Fusion PTT 0.96.046, refus compris. Elle ne connaît rien de la page.
const SAMPLE = [ // canal, nom, Hz, puissance, large 0 / étroite 1, mode, CTCSS reçu, émis, liste, écoute seule, sens, décalage
  [1, 'SCORPIO', 446006250, 4, 1, 0, 13, 13, 1, 0], [2, 'PMR 2', 446018750, 4, 1, 0, 0, 0, 1, 0], [3, 'PMR 3', 446031250, 4, 1, 0, 0, 0, 1, 0], [4, 'PMR 4', 446043750, 4, 1, 0, 0, 0, 25, 0],
  [5, 'PMR 5', 446056250, 4, 1, 0, 0, 0, 1, 0], [6, 'PMR 6', 446068750, 4, 1, 0, 0, 0, 1, 0], [7, 'PMR 7', 446081250, 4, 1, 0, 0, 0, 1, 0], [8, 'PMR 8', 446093750, 4, 1, 0, 0, 0, 1, 0],
  [12, 'EQUIPE B', 446106250, 4, 1, 0, 1, 1, 2, 0], [20, 'SECOURS', 161300000, 7, 1, 0, 0, 0, 3, 0], [31, 'MARINE 16', 156800000, 1, 0, 0, 0, 0, 3, 1],
  [40, 'AVIA 1', 130000000, 1, 0, 1, 0, 0, 4, 1], [41, 'AVIA 2', 123450000, 1, 0, 1, 0, 0, 4, 1], [60, 'RELAIS', 145600000, 1, 0, 0, 0, 0, 5, 1, 2, 600000]];
const DEFAULTS = { 55: 3, 29: 11, 57: 1, 58: 0, 32: 4, 33: 1, 132: 15, 137: 0, 42: 1, 54: 2, 53: 1, 64: 1, 65: 1, 69: 56, 40: 0, 36: 6, 38: 8, 37: 0, 39: 3, 59: 10, 74: 0, 34: 3, 31: 2, 35: 2, 18: 25, 22: 9, 20: 1024, 21: 1024, 44: 0, 49: 30, 50: 1,
  23: 2, 24: 0, 25: 3, 26: 0, 27: 8, 30: 4, 67: 0, 66: 1, 79: 1, 80: 0, 81: 1, 82: 2000, 129: 0, 130: 0, 131: 1, 84: 0, 83: 3 };
/** Pas : le menu les range par valeur, la mémoire d'un canal dans l'ordre d'origine du firmware (frequencies.h). */
const SP_STEP_HZ = [10, 100, 500, 1000, 2500, 5000, 6250, 8330, 10000, 12500, 15000, 20000, 25000, 50000, 100000];
const STEP_HZ = [10, 50, 100, 250, 500, 1000, 1250, 2500, 5000, 6250, 8330, 9000, 10000, 12500, 15000, 20000, 25000, 30000, 50000, 100000, 125000, 200000, 250000, 500000];
const STEP_ENUM = [2500, 5000, 6250, 10000, 12500, 25000, 8330, 10, 50, 100, 250, 500, 1000, 1250, 9000, 15000, 20000, 30000, 50000, 100000, 125000, 200000, 250000, 500000];
const LINE_POS = { 1: 1, 9: 1, 12: 1, 4: 1, 6: 1, 3: 1, 5: 1, 7: 1, 14: 1, 10: 1, 11: 1, 2: 1, 47: 1, 13: 1 };
const BANDS = [[[137, 174], [400, 470]], [[144, 148], [420, 450]], [[144, 148], [430, 450]], [[144, 146], [430, 440]], [[144, 148], [430, 440]], [[137, 174], [400, 430]], [[137, 174], [400, 438]], [[446, 446.2]], [[462, 468], [151, 155]], [], [[18, 1300]]];

class RadioSim {
  constructor(saved) {
    this.now = () => (typeof performance !== 'undefined' ? performance : Date).now();
    this.latency = 12; this.loss = 0; this.on = true; this.onData = null; this.onChange = () => {};
    this.factory(saved && saved.model || 0); if (saved) this.restore(saved);
    this.timer = setInterval(() => this.tick(), 50);
  }
  factory(model) {
    this.model = model; this.bank = 0; this.sel = 0; this.chans = {};
    this.batteryPercent = 76; this.batteryVolts = model ? 7.98 : 8.00;
    for (const [n, name, hz, power, narrow, mode, rx, tx, list, ro, dir = 0, shift = 0] of SAMPLE)
      this.chans[n - 1] = Rec.apply(null, { name, hz, power, narrow: !!narrow, mode, rx, tx, list, rxOnly: !!ro, dir, shift });
    this.vfo = [0, 1].map(() => Rec.apply(null, { name: '', hz: 446006250, power: 4, narrow: true, mode: 0, rx: 0, tx: 0, list: 0, rxOnly: false, dir: 0, shift: 0 }));
    this.up = '12345'; this.rgb = [255, 255, 0]; this.rgbNow = null; this.at = [0, 3]; this.extra = {};            // extra : réglages de ligne absents de la fiche (envoi du code)
    this.settings = {}; for (const s of settingsOf(model)) if (!LINE_POS[s.p] && !isAction(s)) this.settings[s.p] = this.initial(s);
    this.stealth = false; this.app = null; this.scan = 0; this.pttAt = 0; this.txSince = 0; this.expired = false; this.talk = [null, null]; this.token = null; this.rebootUntil = 0; this.log = [{ flags: 8, hz: 0, ch: 0xFFFF, name: '', s: 0, m: 255 }]; this.heard = null; this.rec = new Uint8Array(28);
    this.sp = { step: 9, points: 1, f: 0, move: 0, man: false, view: 0, text: '', until: 0, seq: 0, pos: 0, dir: 1, thr: -108, skip: {}, at: 0, hold: 0, busy: 0 };
  }
  initial(s) { const d = DEFAULTS[s.p]; if (d != null && accepts(s, d, this.model)) return d; const k = kindOf(s, this.model); return k.c ? k.c[0][0] : k.r ? k.r[0] : k.s ? 0 : k.n == null ? 0 : k.n; }
  save() { return { up: this.up, rgb: this.rgb, model: this.model, sel: this.sel, at: this.at, settings: this.settings, vfo: this.vfo.map(r => [...r]), chans: Object.entries(this.chans).map(([k, r]) => [+k, [...r]]) }; }
  restore(s) { try { this.sel = s.sel; if (s.up) this.up = s.up; if (s.rgb) this.rgb = s.rgb; this.chans = Object.fromEntries(s.chans.map(([k, r]) => [k, Uint8Array.from(r)])); this.vfo = s.vfo.map(r => Uint8Array.from(r)); this.at = s.at.map(c => c !== null && this.chans[c] ? c : null);
    for (const k in this.settings) if (s.settings[k] != null && accepts(byPos(+k), s.settings[k], this.model)) this.settings[k] = s.settings[k]; } catch (e) { this.factory(this.model); } }

  line(i) { return this.at[i] === null ? this.vfo[i] : this.chans[this.at[i]]; }
  hz(i) { return Rec.hz(this.line(i)); }
  txHz(i) { const e = Rec.edit(this.line(i)); return e.hz + (e.dir === 1 ? e.shift : e.dir === 2 ? -e.shift : 0); }
  get tx() { return this.txSince > 0; }
  dual() { return this.settings[53] === 1 || this.settings[53] >= 3; }
  /** Ligne entendue : celle qui parle, si la radio l'écoute et si le signal passe le squelch. */
  hearing() { if (this.tx || this.app) return null; const floor = -128 + this.settings[54] * 5; for (const i of [this.sel, 1 - this.sel]) if (this.talk[i] !== null && this.talk[i] >= floor && (i === this.sel || this.dual())) return i; return null; }
  canTx() {
    const r = this.line(this.sel), e = Rec.edit(r), f = this.txHz(this.sel) / 1e6;
    if (e.rxOnly || e.mode !== 0) return 'canal en écoute seule';
    if (r[12] & 0x40 && !BANDS[this.settings[80] || 0].some(([a, b]) => f >= a && f < b)) return 'hors des bandes choisies par F Lock';
    return null;
  }
  tick() {
    const t = this.now();
    if (!this.on) return;
    const h = this.hearing(), now = this.tx ? 'tx' + this.sel : h === null ? null : 'rx' + h;
    if (now !== this.heard) { if (this.cur && this.settings[79]) { this.cur.s = Math.max(1, Math.round((t - this.cur.t) / 1000)); this.log.push(this.cur); this.log = this.log.slice(-200); }
      const i = now && +now[2]; this.cur = now && { t, flags: now[0] === 't' ? 1 : 0, hz: now[0] === 't' ? this.txHz(i) : this.hz(i), ch: this.at[i] === null ? 0xFFFF : this.at[i], name: Rec.name(this.line(i)), m: now[0] === 't' ? 255 : Math.max(0, Math.min(9, Math.trunc((this.talk[i] + 93) / 6) + 9)) }; this.heard = now; }
    if (this.pttAt && t - this.pttAt > 900) { this.pttAt = 0; this.txSince = 0; this.expired = true; this.onChange(); }          // plus de nouvelles du téléphone
    if (this.txSince && t - this.txSince > 30000) { this.txSince = 0; this.pttAt = 0; this.expired = true; this.onChange(); }
    if (this.scan && this.hearing() === null && t - this.scan > 350) {
      this.scan = t; const ids = Object.keys(this.chans).map(Number).sort((a, b) => a - b); if (ids.length) { this.at[this.sel] = ids[(ids.indexOf(this.at[this.sel]) + 1) % ids.length]; this.onChange(); }
    }
    if (this.app === 'spectre') this.sweep(t);
  }
  sweep(t) {
    const s = this.sp; if (s.until < t || s.view) { s.until = 0; return; }
    if (t - s.at < 45) return; s.at = t;
    const STEP = SP_STEP_HZ[s.step];
    const n = 128 >> s.points, start = STEP < 2500 ? s.f - n / 2 * STEP : s.f, lv = []; if (!s.man) s.thr = -108;
    const src = [[446043750, -96 + 5 * Math.sin(t / 900)], [446081250, -112 + 6 * Math.sin(t / 500)], [161300000, -100], [145600000, -98]];
    this.talk.forEach((d, i) => { if (d !== null) src.push([this.hz(i), d]); });
    for (let i = 0; i < n; i++) { const f = start + i * STEP; let d = -121 + Math.random() * 5; for (const [hz, p] of src) d = Math.max(d, p - Math.abs(f - hz) / 9000 * 14); lv.push(s.skip[Math.round(f / STEP)] ? null : d); }
    const ok = lv.map((d, i) => [d === null ? -999 : d, i]).sort((a, b) => b[0] - a[0])[0];
    s.levels = lv;
    if (s.hold < t && ok[0] >= s.thr && s.hold !== -1) { s.listen = true; } if (ok[0] < s.thr || s.hold > t) s.listen = false;
    if (!s.listen) { s.pos += 7 * s.dir; if (s.pos >= n - 1) { s.pos = n - 1; s.dir = -1; } if (s.pos <= 0) { s.pos = 0; s.dir = 1; } }
    s.peak = ok[1]; s.start = start; s.stepHz = STEP; const turn = this.jump && s.dir < 0 ? STEP : 0;      // jump : défaut des firmwares d'avant la r45, le début sautait d'un pas au retour
    const r = new Uint8Array(32 + n); r[0] = 0x0B; r[2] = s.seq = s.seq + 1 & 255; r[3] = s.pos; r[4] = 0xF0; r[6] = s.man ? 1 : 0; r[7] = s.listen ? 1 : 0;
    put32(r, 10, Math.round(s.f / 10)); put16(r, 14, STEP / 10); put16(r, 16, n); put32(r, 18, Math.round((start + ok[1] * STEP) / 10)); put16(r, 24, (s.thr + 160) * 2); put32(r, 26, Math.round((start + turn) / 10)); r[31] = n;
    lv.forEach((d, i) => r[32 + i] = d === null ? 255 : Math.max(0, Math.min(254, Math.round(d + 160))));
    this.out(r);
  }

  // ---------------------------------------------------------------- liaison
  send(bytes) {
    if (!this.on || this.now() < this.rebootUntil || Math.random() * 100 < this.loss) return;
    setTimeout(() => this.on && this.receive(Uint8Array.from(bytes)), this.latency / 2);
  }
  out(d) { if (this.on && this.onData && Math.random() * 100 >= this.loss) { const f = Proto.reply(d); setTimeout(() => this.on && this.onData && this.onData(f), this.latency / 2); } }
  plug(on) { const was = this.on; this.on = on; if (was !== on && this.onRadio) setTimeout(() => this.on === on && this.onRadio(on), 0); if (!on) { this.pttAt = this.txSince = 0; if (this.app === 'spectre') this.app = null; } this.onChange(); }

  receive(b) {
    if (b[2] === 6) { this.ptt(b[3] === 1 && b[4] === (1 ^ 0xA5)); return; }
    if (b[2] === 3 || b[2] === 4) { this.key(b[3], b[2] === 4); return; }
    if (b[2] !== 8 || b.slice(2, b.length - 1).reduce((a, x) => a ^ x, 0) !== b[b.length - 1]) return;
    const c = b.slice(4, b.length - 1), r = this.run(c);
    if (r) this.out(r);
    this.onChange();
  }
  ptt(hold) {
    const t = this.now();
    if (!hold) { this.pttAt = this.txSince = 0; this.expired = false; this.onChange(); return; }
    if (this.expired || this.app) return;
    if (!this.pttAt) { if (this.canTx()) { this.expired = true; return; } this.scan = 0; this.txSince = t; this.onChange(); }
    this.pttAt = t;
  }
  key(k, long) {
    if (this.app === 'spectre') return this.spectrumKey(k);
    if (this.app) { if (k === 13) { this.app = null; this.onChange(); } return; }
    const f = this.fKey; this.fKey = k === 15 && !long ? this.now() : 0;
    if (k === 5 && f && this.now() - f < 3000) { this.openSpectrum(); return; }        // F + 5 : appli Spectrum
    if (k === 9 && long && !this.tx && !this.scan) {
      const slot = this.settings[44];
      if (Number.isInteger(slot) && this.chans[slot] && !Rec.empty(this.chans[slot])) { this.at[this.sel] = slot; this.onChange(); }
      return;
    }
    if (k === 14 && long) { this.scan = this.scan ? 0 : this.now(); this.onChange(); }
  }
  run(c) {
    const op = c[0], st = s => [op, s];
    if (op === 9) return this.status();
    if (op === 4) return this.app ? st(4) : [4, 0, 75, 49, 82, 7, this.model ? 0 : 2, ...[...(this.model ? 'v8.0.0 r45' : 'v8.0.1 r46')].map(x => x.charCodeAt(0))];
    if (op === 7) { if (c.length < 2) return st(1); this.stealth = !!c[1]; return st(0); }
    if (op === 0x0B) return this.spectrumOp(c);
    if (op === 3 && !this.app && !this.tx) { const t = String.fromCharCode(...c.slice(1, 9)); if (!t || /[^0-9A-D*#]/.test(t)) return st(t ? 5 : 1); this.up = t; this.onChange(); return st(0); }
    if (op === 0x0C && this.model === 0 && !this.app) { if (c.length < 3) return [0x0C, 0, ...(c.length === 2 ? this.rgb : this.rgbNow || this.rgb)]; if (c.length !== 5) return st(1); if (c[4] > 1 || !(c[1] | c[2] | c[3])) return st(2); this.rgbNow = [...c.slice(1, 4)]; if (c[4]) this.rgb = this.rgbNow; this.onChange(); return st(0); }
    if (op === 6 && this.app === 'spectre') { const s = this.sp, r = new Uint8Array(24); r[0] = 6; r[2] = 0xF0; r[3] = s.view; r[4] = s.man ? 1 : 0; put32(r, 8, Math.round(s.f / 10)); return r; }
    if (this.app) return st(4);
    if (this.tx && op !== 5 && op !== 0x0A) return st(6);
    switch (op) {
      case 1: return st(this.setting(c));
      case 2: {
        if (c.length === 6 && c[5] !== this.sel) return st(8);
        if (this.at[this.sel] !== null) return st(3);
        const hz = u32(c, 1) * 10; if (hz < 18e6 || hz > 1.3e9) return st(4);
        const r = this.vfo[this.sel]; put32(r, 0, hz / 10); return st(0);
      }
      case 6: return [6, 0, 0, 0xFF, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      case 5: { const r = new Uint8Array(32); r[0] = 5; r[8] = this.tx ? 1 : 0; put32(r, 10, Math.round(this.txHz(this.sel) / 10)); r[31] = this.tx ? 0xFE : 0xF1; return r; }
      case 0x0A: return this.read(c);
      case 0x0D: return this.guarded(c);
      case 0x0E: return st(0);
      case 0x0F: return this.channel(c);
      case 0x10: {
        const ch = u16(c, 2); if (c.length !== 4) return st(1); if (c[1] > 1 || (ch < 0xFFFE && !this.chans[ch])) return st(2); if (this.scan) return st(5);
        this.sel = c[1]; if (ch === 0xFFFE) this.at[this.sel] = null; else if (ch !== 0xFFFF) this.at[this.sel] = ch; return st(0);
      }
      case 0x11: {                                  // journal : 11 case -> la ligne plus ancienne que « case », FFFF = la plus récente
        const a = u16(c, 1), i = a === 0xFFFF ? this.log.length - 1 : a - 1, x = this.log[i], on = this.settings[79] ? 1 : 0;
        if (!x) return [0x11, 0, on, 0xFF, 0xFF];
        const r = new Uint8Array(33); r.set([0x11, 0, on, i & 255, i >> 8]); put32(r, 5, x.hz / 10); put16(r, 9, x.s); put16(r, 11, x.ch); r[13] = x.flags; r[14] = x.m; r[15] = x.flags & 1 ? 190 : 255; [...x.name].forEach((k, n) => r[19 + n] = k.charCodeAt(0)); return r;
      }
      default: return st(9);
    }
  }
  target(c, o) { return c[o] === (this.sel | this.bank << 4) && u16(c, o + 1) === (this.at[this.sel] === null ? 0xFFFF : this.at[this.sel]); }
  setting(c) {
    if (c.length !== 4 && c.length !== 7) return 1;
    if (this.scan) return 5;
    if (c.length === 7 && !this.target(c, 4)) return 8;
    const s = byPos(c[1]), v = u16(c, 2);
    if (!s || s.num[this.model] == null) return 2;
    if (s.warn) return 3;
    if (!accepts(s, v, this.model)) return 2;
    this.put(s.p, v); return 0;
  }
  get(p) {
    if (!LINE_POS[p]) return this.settings[p];
    const r = this.line(this.sel), tone = tx => Rec.tone(r, tx);
    switch (p) { case 1: return STEP_HZ.indexOf(STEP_ENUM[r[14]]); case 2: return r[12] >> 2 & 7; case 9: return r[12] >> 1 & 1; case 12: return r[11] >> 4; case 7: return r[11] & 15; case 14: return r[27]; case 10: return r[12] >> 5 & 1;
      case 11: return r[26] >> 3 & 3; case 13: return r[12] >> 6 & 1; case 47: return r[13] >> 1 & 7;
      case 4: case 6: { const t = tone(p === 6); return t <= 50 ? t : 0; } case 3: case 5: { const t = tone(p === 5); return t > 50 ? t - 50 : 0; } }
  }
  put(p, v) {
    if (!LINE_POS[p]) { this.settings[p] = v; return; }
    const r = this.line(this.sel), bits = (i, mask, x) => r[i] = r[i] & ~mask | x;
    switch (p) { case 1: r[14] = STEP_ENUM.indexOf(STEP_HZ[v]); break; case 2: bits(12, 28, v << 2); break; case 9: bits(12, 2, v << 1); break; case 12: bits(11, 0xF0, v << 4); break; case 7: bits(11, 15, v); break; case 14: r[27] = v; break; case 10: bits(12, 32, v << 5); break;
      case 11: bits(26, 24, v << 3); break; case 13: bits(12, 64, v << 6); break; case 47: bits(13, 14, v << 1); break;
      case 4: case 6: Rec.setTone(r, p === 6, v); break; case 3: case 5: Rec.setTone(r, p === 5, v ? v + 50 : 0); }
  }
  read(c) {
    if (c.length !== c[1] + 2 || c[1] < 1 || c[1] > 7) return [0x0A, 1];
    const r = [0x0A, 0, this.sel, c[1]];
    for (const p of c.slice(2)) { if (p === 45) { r.push(45, 0, this.up.length, ...[...this.up].map(x => x.charCodeAt(0))); continue; } const s = byPos(p), v = s && s.num[this.model] != null && !isAction(s) ? this.get(p) : null; if (v == null) r.push(p, 2, 0); else r.push(p, 0, 2, v & 255, v >> 8); }
    return r;
  }
  guarded(c) {
    const p = c[1], v = u16(c, 2), s = byPos(p);
    if (c.length !== 7 && c.length !== 9) return [0x0D, 1];
    if (!(s && s.warn) && p !== 16) return [0x0D, 3];
    if (this.scan) return [0x0D, 5];
    if (!this.target(c, 4)) return [0x0D, 8];
    if (p === 16 ? !this.chans[v] : !accepts(s, v, this.model)) return [0x0D, 2];
    const want = [...c.slice(1, 7)].join();
    if (c.length === 7) { this.token = { want, n: 1 + Math.floor(Math.random() * 255), t: this.now() }; return [0x0D, 0, ...c.slice(1, 7), this.token.n]; }
    const k = this.token; this.token = null;
    if (!k || k.want !== want || k.n !== c[7] || c[8] !== 0xA5 || this.now() - k.t > 20000) return [0x0D, 7];
    if (p === 16) { if (this.at.includes(v)) this.at = this.at.map((x, i) => { if (x !== v) return x; this.vfo[i] = Uint8Array.from(this.chans[v]); return null; }); delete this.chans[v]; }
    else if (p === 85) { const keep = this.settings, m = this.model; this.factory(m); this.chans = {}; this.at = [null, null]; if (v === 0) this.settings = keep; this.rebootUntil = this.now() + 1800; }
    else this.put(p, v);
    return [0x0D, 0];
  }
  channel(c) {
    const o = c[1], st = s => [0x0F, s, o];
    if (o < 28) { if (o + c.length - 2 > 28) return st(1); this.rec.set(c.slice(2), o); return st(0); }
    const ch = u16(c, 2); if (ch > 1023) return st(2);
    if (o === 0x81) { if (c.length === 5 && c[4] !== this.bank) return st(8); return [0x0F, 0, 0x81, c[2], c[3], ...(this.chans[ch] || Rec.blank())]; }
    if (o !== 0x80 || c.length !== 7) return st(1);
    if (this.scan) return st(5); if (c[6] !== this.bank) return st(8);
    if (crc16(this.rec) !== u16(c, 4)) return st(3);
    const hz = Rec.hz(this.rec); if (hz < 18e6 || hz > 1.3e9 || this.rec[27] > 25) return st(2);
    const r = Uint8Array.from(this.rec), old = this.chans[ch]; if (old) r[12] = r[12] & ~0x40 | old[12] & 0x40; r[26] = r[26] & 0xF8 | bandOf(hz) - 1;
    this.chans[ch] = r; return st(0);
  }
  spectrumOp(c) {
    const s = this.sp;
    if (c[1] === 2 && this.app === 'spectre') { this.spectrumKey(c[2]); return [0x0B, 0]; }
    if (this.app !== 'spectre') return [0x0B, this.app ? 4 : 9];
    s.until = c[1] ? this.now() + 5000 : 0; return [0x0B, 0];
  }
  openSpectrum() { const s = this.sp; this.app = 'spectre'; Object.assign(s, { view: 0, text: '', skip: {}, listen: false, hold: 0, pos: 0, busy: 0, f: this.hz(this.sel) - (64 >> s.points) * SP_STEP_HZ[s.step] }); this.spectrumMove(); this.onChange(); }
  spectrumMove() { const s = this.sp; s.move = (128 >> s.points) * SP_STEP_HZ[s.step] / 2; s.skip = {}; s.listen = false; s.busy = this.now() + 120; }
  /** Touches de App/apps/spectrum : tout tourne en rond, et une touche arrivée pendant le premier balayage attend sa fin. */
  spectrumKey(k) {
    const s = this.sp;
    if (s.view) {
      if (k === 13) { if (s.text) s.text = s.text.slice(0, -1); else s.view = 0; } else if (k === 10) { const hz = Math.round(parseFloat(s.text) * 1e5) * 10; if (hz >= 18e6 && hz <= 1.3e9) { s.f = hz; s.view = 0; this.spectrumMove(); } } else if (k === 14) { if (s.text && !s.text.includes('.')) s.text += '.'; } else if (k < 10 && s.text.length < 10) s.text += k;
      this.onChange(); return;
    }
    if (this.now() < s.busy) { clearTimeout(this.later); this.later = setTimeout(() => this.app === 'spectre' && this.spectrumKey(k), s.busy - this.now() + 10); return; }      // une seule place : la suivante remplace celle qui attend
    if (k === 13) this.app = null; else if (k === 15) s.thr = Math.max(-130, s.thr - 1); else if (k === 14) s.thr = Math.min(-60, s.thr + 1); else if (k === 10) s.man = !s.man;
    else if (k === 1 || k === 7) { s.step = (s.step + (k === 1 ? 1 : 14)) % 15; this.spectrumMove(); } else if (k === 4) { s.points = (s.points + 3) % 4; this.spectrumMove(); } else if (k === 5) { s.view = 1; s.text = ''; }
    else if (k === 12 || k === 11) { const up = (k === 12) === (this.model === 0 || this.settings[84] === 0); if (s.listen) { s.listen = false; s.hold = this.now() + 1500; } else { const m = s.move; s.f += up ? m : -m; this.spectrumMove(); } }
    else if (k === 18) { s.skip[Math.round((s.start + s.peak * s.stepHz) / s.stepHz)] = 1; s.listen = false; }
    this.onChange();
  }

  status() {
    const r = new Uint8Array(56), h = this.hearing(); r[0] = 9; r[2] = 3; r[3] = this.sel;
    r[4] = (this.dual() ? 2 : 0) | (this.settings[53] === 2 ? 4 : 0) | (this.settings[68] ? 8 : 0) | (this.stealth ? 16 : 0);
    r[5] = this.app === 'spectre' || (this.scan && h === null) ? 5 : this.tx ? 1 : h !== null ? 2 : 0;
    [0, 1].forEach(i => {
      const o = 6 + i * 12, l = this.line(i), e = Rec.edit(l);
      r[o] = this.at[i] === null ? 1 : 0; put16(r, o + 1, this.at[i] === null ? bandOf(e.hz) : this.at[i] + 1); put32(r, o + 3, Math.round(e.hz / 10));
      r[o + 7] = e.power; r[o + 8] = e.mode; r[o + 9] = e.narrow ? this.settings[68] ? 2 : 1 : 0; r[o + 10] = (e.rxOnly ? 1 : 0) | (l[12] & 0x40 ? 2 : 0) | (e.dir ? 4 : 0); r[o + 11] = e.list;
      [e.rx, e.tx].forEach((v, k) => { const q = 33 + i * 6 + k * 3; if (!v) return; const t = toneLabel(v); r[q] = v <= 50 ? 1 : v <= 154 ? 2 : 3; put16(r, q + 1, v <= 50 ? Math.round(parseFloat(t.replace(',', '.')) * 10) : parseInt(t.slice(1, 4), 8)); });
    });
    r[30] = h === null ? 255 : h; r[32] = this.app === 'spectre' ? 2 : 0;
    const d = h !== null ? this.talk[h] + Math.random() * 3 - 1.5 : -124 + Math.random() * 4, line = h !== null ? h : this.sel;
    if (this.tx || this.app || this.scan) { put16(r, 48, 0xFFFF); r[50] = 255; } else { put16(r, 48, Math.round((d + 160) * 2)); r[50] = line; }
    r[51] = this.batteryPercent; r[52] = this.bank;
    return r;
  }
}
if (typeof module !== 'undefined') module.exports = { RadioSim };
