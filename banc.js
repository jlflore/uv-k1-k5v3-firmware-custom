// Banc d'essai : le poste simulé et tout ce qui peut lui arriver, plus les trames échangées (radio simulée ou vraie).
const Lcd = {
  // App/font.c, gFont3x5 de F4HWN (Apache-2.0), caractères ASCII 32 à 126.
  miniFont: '0000000017000300031f0a1f0a1f051904130f171c000300000e11110e00050205040e041008000404040010001804031e110f021f0019151211150a07041f1715091e151d1905031f151f17150f000a00100a00040a110a0a0a110a040115030e15161e051e1f150a0e11111f110e1f15151f05050e151d1f041f111f1108100f1f041b1f10101f061f1f0e1f0e110e1f05020e191e1f0d16121509011f010f101f0718071f0c1f1b041b031c031915131f111102040811111f0201021010100102001a161c1f120c0c12120c121f0c1a16041e050c2a1e1f021c001d0010201d1f0c12111f101e0e1e1e021c0c120c3e120c0c123e1c0202141e0a021f120e101e0e180e1e1c1e120c1206281e1a1e16041b11001b00111b04020301',
  mini(g, x, y, s) {
    for (const ch of s) {
      const code = ch.charCodeAt(0) - 32;
      if (code >= 0 && code <= 94) for (let i = 0; i < 3; i++) this.col(g, x + i, y, this.hx(this.miniFont, code * 3 + i));
      x += 4;
    }
  },
  col(g, x, y, bits) { for (let b = 0; b < 8; b++) if (bits >> b & 1) g.fillRect(x, y + b, 1, 1); },
  hx: (s, i) => parseInt(s.substr(i * 2, 2), 16), digits: v => v >= 12 ? 4 : v % 4, text: v => v >= 12 ? v - 12 : v >> 2,
  small(g, x, y, s, v) { for (const c of s) { const k = c.charCodeAt(0) - 33; if (k >= 0 && k < 94) for (let i = 0; i < 6; i++) this.col(g, x + i, y, this.hx(FONTS.small[this.text(v)], k * 6 + i)); x += 7; } },
  big(g, x, y, s, v) { const f = FONTS.big[this.digits(v)]; for (const c of s) { if (c === ',') { g.fillRect(x + 1, y + 12, 3, 3); x += 5; continue; } const k = +c * 26; for (let i = 0; i < 13; i++) { this.col(g, x + i, y, this.hx(f, k + i)); this.col(g, x + i, y + 8, this.hx(f, k + 13 + i)); } x += 13; } }
};
// Une sauvegarde par modèle : passer du K10 au K1 et revenir rend les canaux et réglages simulés d'avant.
const last = mem.get('radio', null); if (last && mem.get('radio' + last.model, null) === null) mem.set('radio' + last.model, last);
const Sim = new RadioSim(last); let saveT;
const keep = () => { clearTimeout(saveT); saveT = 0;      /* sans repousser l'échéance : la page interroge la radio toutes les 350 ms */ const s = Sim.save(); mem.set('radio', s); mem.set('radio' + Sim.model, s); };
Sim.onChange = () => { saveT = saveT || setTimeout(keep, 400); drawSet(); };
function useSim(m) { A.dialog = null; if (m !== Sim.model) { keep(); const s = mem.get('radio' + m, null); Sim.factory(m); if (s) Sim.restore(s); Sim.onChange(); } Sim.plug(true); connect(Sim, false); }
const lines = []; let paused = false;
function trace(d, b) { const op = d === '<' ? b[0] : b[2] === 8 ? b[4] : null, name = op !== null ? Proto.OPS[op] || 'Commande' : b[2] === 6 ? b[3] ? 'PTT tenu' : 'PTT relâché' : b[2] === 3 || b[2] === 4 ? 'Touche' : null; if (!name || paused) return; lines.push([d, name, hex(b.length > 40 ? b.slice(0, 40) : b) + (b.length > 40 ? ' …' : '')]); if (lines.length > 80) lines.shift(); if (!trace.t) trace.t = setTimeout(showTrace, 150); }
function showTrace() { trace.t = 0; const t = $('trace'); if (!t) return; t.innerHTML = lines.map(([d, n, h]) => `<div class="${d === '<' ? 'rx' : ''}"><span>${d === '>' ? '→' : '←'}</span><span>${n}</span><span>${h}</span></div>`).join(''); t.scrollTop = t.scrollHeight; }
/** Écran d'une vraie radio, tel qu'elle l'envoie. */
function drawReal(c) {
  const px = A.link && A.link.screen, g = c.getContext('2d'), m = g.createImageData(128, 64), on = [0x17, 0x24, 0x1B], off = px ? [0xB9, 0xD3, 0xA6] : [0x22, 0x30, 0x1F];
  for (let i = 0; i < 8192; i++) { m.data.set(px && px[i] ? on : off, i * 4); m.data[i * 4 + 3] = 255; } g.putImageData(m, 0, 0);
  const t = $('lcds'), s = !A.link ? 'Radio non connectée' : A.link.screenCount < 128 ? 'Lecture de l’écran · ' + A.link.screenCount + '/128' : A.link.flags & 2 ? 'Émission' : A.link.flags & 4 ? 'Réception' : A.link.flags & 1 ? 'Poste en veille' : 'Image en direct'; if (t && t.textContent !== s) t.textContent = s;
}
// Une demande de l’image entière est en lecture seule. La liaison et ses essais expirent ensemble.
function completeLcd(link) {
  if (!link || link.screenCount === 128 || lite() || A.locked || A.ptt || A.op || !A.snap || [1,5].includes(A.snap.fn) || document.hidden) return;
  const now = performance.now();
  if (!link.lcdRetryAt) { link.lcdRetryAt = now + 1800; link.lcdRetries = 0; return; }
  if (link.lcdRetries >= 2 || now < link.lcdRetryAt || link.waiting || link.queue.length) return;
  link.lcdRetries++; link.lcdRetryAt = now + 4000; ask([4], 800);
}
function drawSimLcd(g, radio, fields) {
  const ink = '#17241B', paper = '#B9D3A6';
  const unlit=!radio.on || (!fields && (radio.stealth || DARK_SETTINGS.every(p=>radio.settings[p]===0)));
  g.fillStyle = unlit ? '#22301F' : paper;
  g.fillRect(0, 0, 128, 64);
  if (unlit) return;
  g.fillStyle = ink;
  const font = radio.settings[74] || 0, heard = radio.hearing();
  function mark(x, y, label, w, h) {
    if (fields && !radio.app && label && x + w <= 128 && y + h <= 64)
      fields.push({x, y, w, h, label, inverse:g.fillStyle.toLowerCase() === paper.toLowerCase()});
  }
  function small(x, y, text) { Lcd.small(g, x, y, text, font); mark(x, y, text, text.length * 7, 7); }
  function mini(x, y, text) { Lcd.mini(g, x, y, text); mark(x, y, text, text.length * 4, 6); }
  const bar = [];
  bar.push(radio.bank ? 'B' + radio.bank : 'M');
  if (radio.scan) bar.push('SCAN');
  const rxMode = ['','DW','XB','DW','DW+','DW+'][radio.settings[53]];
  if (rxMode) bar.push(rxMode);
  if (radio.settings[51]) bar.push('VOX');
  if (radio.fKey && radio.now() - radio.fKey < 3000) bar.push('F');
  mini(1, 1, bar.join('  '));
  const battery = radio.settings[31] === 2 ? radio.batteryPercent + '%' : radio.settings[31] === 1 ? radio.batteryVolts.toFixed(2) + 'V' : '';
  mini(107 - battery.length * 4, 1, battery);
  g.fillRect(111, 1, 15, 1); g.fillRect(111, 6, 15, 1);
  g.fillRect(111, 2, 1, 4); g.fillRect(125, 2, 1, 4); g.fillRect(126, 3, 2, 2);
  for (let b = 0; b < Math.round(radio.batteryPercent / 25); b++) g.fillRect(113 + b * 3, 3, 2, 2);
  if (radio.app) {
    small(4, 10, radio.app === 'spectre' ? 'SPECTRUM' : 'APPLI OUVERTE');
    if (radio.app === 'spectre' && radio.sp.levels) {
      const levels = radio.sp.levels;
      for (let i = 0; i < levels.length; i++) {
        if (levels[i] === null) continue;
        const height = Math.max(1, Math.min(34, Math.round((levels[i] + 130) / 2)));
        g.fillRect(Math.floor(128 * i / levels.length), 55 - height, 128 / levels.length, height);
      }
      mini(2, 58, mhz(radio.sp.f) + ' MHz');
    } else small(4, 34, 'EXIT = fermer');
    return;
  }
  for (const i of [0, 1]) {
    const y = 8 + i * 32, rec = radio.line(i), e = Rec.edit(rec), slot = radio.at[i];
    const vfo = slot === null, num = vfo ? 'VFO' : 'M' + String(slot + 1).padStart(3, '0');
    const label = e.name || (vfo ? 'VFO' : 'CH-' + String(slot + 1).padStart(4, '0'));
    const tx = radio.tx && radio.sel === i;
    const freq = fields && !tx && A.snap?.lines[i] ? lineText(i).freq : mhz(tx ? radio.txHz(i) : e.hz);
    if (radio.sel === i) { g.fillRect(0, y, 9, 8); g.fillStyle = paper; }
    small(1, y, LAB[i]); g.fillStyle = ink;
    mini(11, y + 1, tx ? 'TX' : heard === i ? 'RX' : '');
    mini(1, y + 9, num);
    const mode = vfo ? 0 : radio.settings[34];
    if (mode === 0 && freq.length === 9) {
      Lcd.big(g, 29, y, freq.slice(0, -2), font);
      Lcd.small(g, 112, y + 8, freq.slice(-2), font);
      if (fields) fields.push({x:29, y, w:97, h:16, label:freq, digits:Lcd.digits(font), tailX:112, mainWidth:83});
    } else if (mode === 0) small(32, y + 4, freq);
    else if (mode === 1) small(32, y + 4, 'CH-' + String(slot + 1).padStart(4, '0'));
    else {
      small(32, y + (mode === 3 ? 0 : 4), label);
      if (mode === 3) small(32, y + 8, freq);
    }
    const power = e.power || radio.settings[55] + 1;
    const tone = tx ? e.tx : e.rx;
    const labelPower = ['','LOW1','LOW2','LOW3','LOW4','LOW5','MID','HIGH'][power];
    mini(3, y + 17, ['FM','AM','USB'][e.mode] || '?');
    mini(24, y + 17, labelPower || '');
    if (e.dir) mini(43, y + 17, e.dir === 1 ? '+' : '-');
    if (tone) {
      mini(58, y + 17, tone <= 50 ? 'CT' : 'DC');
      mini(68, y + 17, toneLabel(tone).replace(' Hz','').replace(',','.').replace(/^D/,''));
    } else {
      const hz = STEP_ENUM[rec[14]];
      if (hz) mini(58, y + 17, (hz / 1000).toFixed(2) + 'K');
    }
    mini(91, y + 17, e.narrow ? radio.settings[68] ? 'NAR+' : 'NAR' : 'WIDE');
    if (radio.sel === i) mini(110, y + 17, 'SQL' + radio.settings[54]);
    if (e.rxOnly) mini(20, y + 9, 'RXO');
    if (e.list) mini(e.rxOnly ? 19 : 18, y + (e.rxOnly ? 1 : 9), e.list === 25 ? 'ALL' : 'L' + e.list);
  }
  if (heard !== null) {
    const dbm = Math.round(radio.talk[heard]), level = Math.max(0, Math.min(82, dbm + 128));
    mini(1, 33, dbm + ' dBm');
    g.fillRect(35, 38, 89, 1);
    for (let x = 0; x < level; x += 4) g.fillRect(35 + x, 38 - (2 + Math.floor(x / 23)), 3, 2 + Math.floor(x / 23));
  } else mini(1, 33, radio.tx ? 'TX ' + mhz(radio.txHz(radio.sel)) : radio.scan ? 'SCAN' : '');
}
// Les deux interfaces F4HWN placent la puissance à des coordonnées différentes.
// Seule une inscription entièrement reconnue peut être remplacée sur le miroir du pilotage.
function powerPatterns() {
  const labels = ['LOW1','LOW2','LOW3','LOW4','LOW5','MID','HIGH'];
  const patterns = [];
  function add(text, label, font, first, columns, advance, height, x, y) {
    const bytes = [];
    for (const char of text) {
      const offset = (char.charCodeAt(0) - first) * columns;
      for (let col = 0; col < advance; col++) bytes.push(col < columns ? Lcd.hx(font, offset + col) : 0);
    }
    patterns.push({x, y, w:bytes.length, h:height, bytes, label});
  }
  for (const [i, label] of labels.entries()) {
    add(label, label, Lcd.miniFont, 32, 3, 4, 6, 24, 25);
    for (const font of FONTS.small) add(i < 5 ? 'L' + (i + 1) : i === 5 ? 'M' : 'H', i < 5 ? 'L' + (i + 1) : i === 5 ? 'M' : 'H', font, 33, 6, 7, 7, 43, 24);
  }
  return patterns;
}
const LCD_POWER_PATTERNS = powerPatterns();
function readPowerBadges(pixels) {
  if (!pixels) return [];
  const badges = [];
  for (const dy of [0,32]) {
    const found = LCD_POWER_PATTERNS.find(p => p.bytes.every((column, i) => {
      for (let j = 0; j < p.h; j++)
        if (pixels[(p.y + dy + j) * 128 + p.x + i] !== ((column >> j) & 1)) return false;
      return true;
    }));
    if (found) badges.push({x:found.x, y:found.y + dy, w:found.w, h:found.h, label:found.label});
  }
  return badges;
}
// Les coordonnées sont celles des deux dessins de UI_DisplayMain (F4HWN).
// Les glyphes absents de la table ou mêlés à une icône restent dans l’image du poste.
const MINI_LCD = {data:Lcd.miniFont, first:32, width:3, height:6};
const SMALL_LCD = FONTS.small.map(data => ({data, first:33, width:6, height:7}));
const lcdGlyphs = new WeakMap();
function lcdAlphabet(font, alphabet) {
  let alphabets = lcdGlyphs.get(font);
  if (!alphabets) { alphabets = new Map(); lcdGlyphs.set(font, alphabets); }
  if (alphabets.has(alphabet)) return alphabets.get(alphabet);
  const map = new Map();
  for (const char of alphabet) {
    let n = 0;
    for (let j = 0; j < font.width; j++)
      n = n * 128 + (Lcd.hx(font.data,(char.charCodeAt(0)-font.first)*font.width+j) & ((1<<font.height)-1));
    if (n && !map.has(n)) map.set(n, char);
  }
  alphabets.set(alphabet, map);
  return map;
}
function lcdColumns(pixels, y, h) {
  return Uint8Array.from({length:128}, (_,x) => {
    let column = 0;
    for (let j = 0; j < h; j++) column |= pixels[(y+j)*128+x] << j;
    return column;
  });
}
function readLcdFields(pixels, includeFrequencies = true) {
  const out = [], bands = new Map();
  function band(y,h) {
    const id = y*16+h;
    if (!bands.has(id)) bands.set(id,lcdColumns(pixels,y,h));
    return bands.get(id);
  }
  function word(x,y,end,fonts,alphabet,accept,inverse=false) {
    for (const font of fonts) {
      const row = band(y,font.height), map = lcdAlphabet(font,alphabet), invert = inverse ? (1 << font.height)-1 : 0;
      let label = '', at = x;
      while (at+font.width <= end) {
        let n = 0;
        for (let i=0;i<font.width;i++) n = n*128 + (row[at+i]^invert);
        const char = map.get(n);
        if (!char || (at+font.width < end && (row[at+font.width]^invert))) break;
        label += char;
        at += font.width+1;
      }
      if (/^SQL[OI]$/.test(label)) label = label.slice(0,3) + (label.endsWith('O') ? '0' : '1');
      if (!label || !accept.test(label)) continue;
      out.push({x,y,w:Math.min(end-x,at-x),h:font.height,label,inverse});
      return label;
    }
    return '';
  }
  const mini = [MINI_LCD], num = '0123456789', tones = num+'.NI';
  for (const dy of [0,32]) {
    const y = 25+dy, normal = 24+dy;
    word(3,y,23,mini,'FMASUBL',/^(FM|AM|USB|LSB)$/);
    word(43,y,51,mini,'+-D',/^[+D-]$/);
    word(51,y,58,mini,'R',/^R$/);
    const code = word(58,y,67,mini,'CTD',/^(CT|DC)$/);
    if (code) word(68,y,91,mini,tones,/^(?:\d{2,3}\.\d|[0-7]{3}[NI])$/);
    else word(58,y,91,mini,num+'.K',/^\d{1,3}\.\d{2}K$/);
    word(91,y,110,mini,'WNARIDE+',/^(NAR\+?|WIDE)$/);
    word(110,y,128,mini,'SQLMONI'+num,/^(SQL\d|MONI)$/);
    word(3,normal,24,SMALL_LCD,'FMASUBL',/^(FM|AM|USB|LSB)$/);
    word(23,normal,42,SMALL_LCD,'CTD',/^(CT|DC)$/);
    word(42,normal,51,SMALL_LCD,'+-',/^[+-]$/);
    word(61,normal,68,SMALL_LCD,'+-D',/^[+D-]$/);
    word(69,normal,80,SMALL_LCD,'R',/^R$/);
    word(81,normal,98,SMALL_LCD,'WN+',/^(N\+?|W)$/);
    word(99,normal,128,SMALL_LCD,'SQLMONI'+num,/^(SQL\d|MONI)$/);
    const fy = 8+dy;
    const line = A.snap?.lines[dy ? 1 : 0], name = line?.kind === 0 && A.names[line.number];
    if (name && /^[ -~]{1,10}$/.test(name) && !name.includes(' ')) {
      // Un nom reçu par le protocole n’est superposé que si ses pixels concordent aussi.
      const identical = new RegExp('^' + [...name].map(c=>'\\x' + c.charCodeAt(0).toString(16).padStart(2,'0')).join('') + '$');
      word(37,fy,128,SMALL_LCD,name,identical);
    }
    word(2,fy+8,30,SMALL_LCD,num,/^\d{4}$/,true);
    word(3,fy+8,24,SMALL_LCD,'F+'+num,/^F\d\+?$/,true);
    word(10,fy+1,32,mini,'RXAMUSBF',/^(RX|AM|USB|FM)$/);
    if (includeFrequencies) word(37,fy+8,128,SMALL_LCD,num+'.',/^\d{2,4}\.\d{5}$/);
    // Six grands chiffres et le point du pilote, suivis des deux petits.
    if (includeFrequencies) addFrequency(fy);
  }
  function addFrequency(y) {
    const number = readLargeFrequency(pixels,y);
    if (!number) return;
    const tail = word(114,y+8,128,SMALL_LCD,num,/^\d{2}$/);
    if (!tail) return;
    // Le suffixe a été identifié pixel pour pixel. Une seule boîte garde les huit chiffres ensemble.
    out.pop();
    out.push({x:32,y,w:96,h:16,label:number.text + tail,digits:number.digits,tailX:114,mainWidth:81});
  }
  if (includeFrequencies) addFrequency(32); // fréquence du VFO unique sous le nom de mémoire
  // Présentation sur un seul VFO : la tonalité et le pas occupent la dernière ligne.
  word(3,56,46,SMALL_LCD,tones,/^(?:\d{2,3}\.\d|[0-7]{3}[NI])$/);
  word(47,56,115,SMALL_LCD,num+'.K',/^\d{1,3}(?:\.\d{2})?K$/);
  for (const y of [33,49]) {
    word(2,y,42,mini,num+'-dBm',/^-?\d{2,3}(?:dBm)?$/);
  }
  // Le texte de batterie est aligné à droite du bandeau (longueur variable).
  for (let x=78; x<=98; x++) {
    if (word(x,0,115,SMALL_LCD,num+'.%',/^(?:\d{1,3}%|\d\.\d{2})$/)) break;
  }
  readStatusSymbols(band, word, out);
  return out;
}
function readLargeFrequency(pixels,y) {
  const top = lcdColumns(pixels,y,8), bottom = lcdColumns(pixels,y+8,8);
  if (![71,72,73].every(x=>top[x]===0 && bottom[x]===0x60)) return '';
  for (const font of FONTS.big) {
    let number = '';
    for (const x of [32,45,58,74,87,100]) {
      if (x<58 && !number.trim() && top.slice(x,x+13).every(v=>v===0) && bottom.slice(x,x+13).every(v=>v===0)) { number+=' '; continue; }
      let digit = 0;
      for (;digit<10;digit++) {
        let j=0;
        while (j<13 && top[x+j]===Lcd.hx(font,digit*26+j) && bottom[x+j]===Lcd.hx(font,digit*26+13+j)) j++;
        if (j===13) break;
      }
      if (digit===10) break;
      number += digit;
    }
    if (number.length===6) return {text:number.slice(0,3).trim()+','+number.slice(3), digits:FONTS.big.indexOf(font)};
  }
  return '';
}
// Tracés de App/bitmaps.c et App/ui/status.c. Un symbole doit concorder sur toute sa largeur.
const STATUS_GLYPHS = {
  C:'003e41414122', M:'007f021c027f', D:'007f4141413e', R:'007f09192946', W:'003f4038403f',
  F:'007f09090901', O:'003e4141413e', X:'006314081463', B:'007f49494936',
  P:'007f09090906', S:'002649494932', L:'007f40404040', V:'001f2040201f'
};
function readStatusSymbols(band, word, out) {
  function matches(x,y,pattern) {
    const row=band(y,7);
    for (let i=0;i<pattern.length;i+=2)
      if (row[x+(i>>1)] !== parseInt(pattern.slice(i,i+2),16)) return false;
    return true;
  }
  function mark(x,y,w,label,extra={}) { out.push({x,y,w,h:7,label,...extra}); }
  const header = [
    [0,0,['CM','PS']], [15,30,['DR','DW','FR','FW','MO','XB','RO']],
    [32,48,['VX']], [45,61,['CL','OP']]
  ];
  for (const [left,right,options] of header) {
    let found=false;
    for (let x=left;x<=right && !found;x++) for (const label of options) {
      const pattern=[...label].map(ch=>STATUS_GLYPHS[ch]).join('');
      if (!matches(x,0,pattern)) continue;
      mark(x,0,pattern.length/2,label);
      found=true; break;
    }
  }
  if (matches(0,0,STATUS_GLYPHS.C)) {
    const n=word(7,0,14,SMALL_LCD,'0123456789',/^\d$/);
    if (n) { out.pop(); mark(0,0,14,'C'+n,{title:'Banque '+n}); }
  }
  word(1,0,36,SMALL_LCD,'0123456789:',/^\d{2}:\d{2}$/);
  if (matches(60,0,'000e1b356f351b0e0000')) mark(60,0,10,'GPS · position acquise',{symbol:'fix'});
  else if (matches(60,0,'000e1b3161311b0e0000')) mark(60,0,10,'GPS · recherche de position',{symbol:'search'});
  for (const y of [8,40]) {
    const line=y===8?'A':'B';
    if (matches(0,y,'3e3e1c1c080800')) mark(0,y,7,'Ligne '+line+' · repère plein',{symbol:'arrow'});
    else if (matches(0,y,'22221414080800')) mark(0,y,7,'Ligne '+line+' · repère creux',{symbol:'outline-arrow'});
    if (matches(24,y,'3c26252525263c')) mark(24,y,7,'Émission verrouillée',{symbol:'lock'});
  }
  const battery=band(0,7).slice(111);
  for (const reverse of [false,true]) for (let bars=0;bars<=4;bars++) {
    const pattern=[0,62,34,...Array(13).fill(65),127];
    for (let i=0;i<bars;i++) {
      const x=reverse?3+i*3:13-i*3;
      pattern[x]=pattern[x+1]=93;
    }
    if (pattern.every((col,i)=>col===battery[i])) {
      mark(111,0,17,'Batterie · '+bars+' barre'+(bars>1?'s':''),{symbol:'battery',bars,reverse});
      return;
    }
  }
}
// Nettoyer exactement les glyphes reconnus dans la copie destinée au pilotage.
// L’espace au-dessus des deux petits chiffres peut contenir un pictogramme du poste.
function clearRecognizedInk(canvas, fields) {
  const g=canvas.getContext('2d');
  for (const p of fields) {
    g.fillStyle=p.inverse?'#17241b':'#b9d3a6';
    if (p.digits!=null) {
      g.fillRect(p.x,p.y,p.mainWidth,p.h);
      g.fillRect(p.tailX,p.y+8,p.x+p.w-p.tailX,8);
    } else g.fillRect(p.x,p.y,p.w,p.h);
  }
}
function paintPowerBadges(layer, badges, offset = 0, rows = 64) {
  const html = badges.filter(p => p.y >= offset && p.y + p.h <= offset + rows).map(p => {
    const {x,y,w,h,label,inverse} = p;
    const pos = `left:${100*x/128}%;top:${100*(y-offset)/rows}%;width:${100*w/128}%;height:${100*h/rows}%`;
    if (p.digits != null) {
      const head=label.slice(0,-2), tail=label.slice(-2);
      return `<span class="lcd-power-label lcd-number" style="${pos}"><b><span style="font-feature-settings:'ss0${p.digits+1}'">${esc(head)}</span><small>${esc(tail)}</small></b></span>`;
    }
    if (p.symbol) {
      const gauge = p.symbol==='battery' ? `<i class="lcd-battery-bars${p.reverse?' reverse':''}">${'<i></i>'.repeat(p.bars)}</i>` : '';
      return `<span class="lcd-power-label lcd-symbol" style="${pos}" role="img" aria-label="${esc(label)}" title="${esc(label)}"><i class="lcd-sign sign-${p.symbol}">${gauge}</i></span>`;
    }
    const name=label.replace(/^LOW([1-5])$/, 'Low $1').replace(/^HIGH$/,'High').replace(/^MID$/,'Mid');
    return `<span class="lcd-power-label${inverse?' inverse':''}" style="${pos}"${p.title?' title="'+esc(p.title)+'"':''}><b style="font-size:min(88cqh,${99/Math.max(1,name.length)}cqw)">${esc(name)}</b></span>`;
  }).join('');
  if (layer.dataset.badges !== html) { layer.innerHTML = html; layer.dataset.badges = html; }
}
function setLcdTypeface(root, badges) {
  const setting=A.real ? A.values[74] : Sim.settings[74];
  const known=Number.isInteger(setting) && setting>=0 && setting<=14;
  const text=known?Lcd.text(setting):0;
  const digits=badges.find(p=>p.digits!=null)?.digits ?? (known?Lcd.digits(setting):null);
  root.style.setProperty('--lcd-text-style',text===0?'normal':'"ss0'+(5+text)+'"');
  root.style.setProperty('--lcd-digit-style',digits==null?'normal':'"ss0'+(digits+1)+'"');
}
// 0x06 identifie l'écran. Les valeurs et la police viennent séparément de 0x09 et de SetFnt.
function radioHomeContext() {
  const link=A.link, now=performance.now();
  if (!link || A.ptt || A.op || document.hidden || !A.snap || A.waiting || lite()) return false;
  const state=link.lcdContext || (link.lcdContext={readAt:-Infinity, confirmedAt:-Infinity, busy:false, home:false});
  if (!A.dialog && !state.busy && !link.waiting && !link.queue.length && now-state.readAt>=950) {
    state.readAt=now; state.busy=true;
    ask([6],650).then(ctx=>{
      if (A.link!==link) return;
      state.home=!!ctx && ctx[0]===6 && ctx[1]===0 && ctx.length>=8 && ctx[2]===0;
      state.confirmedAt=performance.now();
    }).catch(()=>{state.home=false;}).finally(()=>{state.busy=false;});
  }
  return state.home && now-state.confirmedAt<1450 && now-A.seen<1500;
}
function radioFrequencyFields(pixels,status,settings) {
  const font=settings[74], channelMode=settings[34];
  if (!status || ![0,2,3,4].includes(status.fn) || status.spectrum ||
      !Number.isInteger(font) || font<0 || font>14) return [];
  const receiving=[2,3].includes(status.fn);
  if (receiving && status.src>1) return []; // La veille étendue peut écouter un troisième canal.
  const single=!status.dual && !status.cross, active=receiving ? status.src : status.sel;
  const fields=[];
  // La saisie au clavier partage la page principale. Le point et l'encombrement de la
  // dernière décimale distinguent la présentation achevée ; aucun chiffre n'est décodé.
  const ink=(row,x,w)=>row.subarray(x,x+w).some(n=>n!==0);
  for (const i of single ? [active] : [0,1]) {
    const line=status.lines[i];
    if (!line || ![0,1,2].includes(line.kind) || (line.reverse && line.shift) ||
        !Number.isInteger(line.hz) || line.hz<18e6 || line.hz>1.3e9) continue;
    const mode=line.kind===0 ? channelMode : 0;
    if (mode!==0 && mode!==3) continue;
    const top=single?8:8+i*32, y=mode===3 && single?32:top;
    const label=mhz(line.hz), digits=Lcd.digits(font);
    if (mode===3 && !single) {
      const row=lcdColumns(pixels,y+8,7), x=37, dot=x+7*(line.hz>=1e9?4:3);
      const smallFont=FONTS.small[Lcd.text(font)], period=('.'.charCodeAt(0)-33)*6;
      if (!Array.from({length:6},(_,j)=>row[dot+j]===Lcd.hx(smallFont,period+j)).every(Boolean) ||
          !ink(row,dot+5*7,6)) continue;
      fields.push({x,y:y+8,w:(line.hz>=1e9?10:9)*7,h:7,label});
      continue;
    }
    const upper=lcdColumns(pixels,y,8), lower=lcdColumns(pixels,y+8,8);
    if (line.hz>=1e9) {
      // Quatre chiffres de MHz : le firmware imprime le point dans une cellule normale de 8 px.
      const period=lower.slice(64,71);
      if (ink(upper,64,7) || !ink(period,0,7) || period.some(v=>v & 7) || !ink(lower,104,7)) continue;
      fields.push({x:32,y,w:80,h:16,label,digits,mainWidth:80,tailX:112});
    } else {
      if (![71,72,73].every(x=>upper[x]===0 && lower[x]===0x60) || !ink(lower,114,14)) continue;
      fields.push({x:32,y,w:96,h:16,label,digits,mainWidth:81,tailX:114});
    }
  }
  return fields;
}
function drawLandscape(source, badges, home) {
  const root = source.closest('.lcdf'), pane = root?.querySelector('.landscape-readout');
  if (!pane) { root?.classList.remove('wide-active'); return; }
  const input = A.snap;
  const ready = !A.real || A.link?.screenCount === 128;
  const display = input && !input.spectrum && input.fn !== 1 &&
    (A.real ? lite() || home : Sim.on && !Sim.app);
  pane.classList.toggle('no-bitmap', !ready);
  root.classList.toggle('wide-active', !!display);
  if (!display || !pane.getClientRects().length) return;
  for (const canvas of pane.querySelectorAll('canvas[data-lcd-band]')) {
    const y = Number(canvas.dataset.lcdBand);
    canvas.getContext('2d').drawImage(source, 0,y,128,8, 0,0,128,8);
    if (canvas.nextElementSibling?.classList.contains('wide-power'))
      paintPowerBadges(canvas.nextElementSibling, badges.filter(p => p.y >= y && p.y < y+8), y, 8);
  }
}
function drawSet() {
  if (A.real && $('lcd2')) completeLcd(A.link);
  for (const button of document.querySelectorAll('.lcd-line')) {
    const line = Number(button.dataset.a.split(':')[1]);
    button.setAttribute('aria-pressed', String(sel(line)));
    const label = A.snap ? `Ligne ${LAB[line]}, ${lineText(line).freq} mégahertz` : `Ligne ${LAB[line]}`;
    button.setAttribute('aria-label', label);
  }
  for (const id of ['lcd', 'lcd2']) {
    const c = $(id);
    if (!c) continue;
    const layer = id === 'lcd2' && c.parentElement.querySelector('.lcd-native-power');
    const badges = [];
    const home=!!layer && A.real && radioHomeContext();
    if (A.real) {
      drawReal(c);
      if (layer && A.link?.screenCount === 128 && A.snap && !A.snap.spectrum) {
        const power = readPowerBadges(A.link.screen);
        if (power.length) badges.push(...power, ...readLcdFields(A.link.screen,false));
        if (home) badges.push(...radioFrequencyFields(A.link.screen,A.snap,A.values));
      }
    } else drawSimLcd(c.getContext('2d'), Sim, layer ? badges : null);
    if (layer) {
      const info=$('lcds'), state=stealthState()===true?'Furtif actif':darkState()===true?'Extinction forcée':'';
      if (info && state) info.textContent=(A.real?'Poste':'Simulation')+' · '+state;
      else if (info && !A.real) info.textContent='Écran simulé';
      clearRecognizedInk(c,badges); setLcdTypeface(c.closest('.lcdf'), badges); paintPowerBadges(layer, badges); drawLandscape(c, badges, home); }
  }
  const l = $('led'); if (l) { const h = Sim.hearing(), t = Sim.tx ? 'Émet sur ' + mhz(Sim.txHz(Sim.sel)) + ' MHz' : h !== null ? 'Reçoit sur ' + LAB[h] : Sim.scan ? 'Balaie' : Sim.on ? 'Silence' : 'Débranchée', k = Sim.stealth ? '' : Sim.tx ? 'tx' : h !== null ? 'rx' : ''; const html = `<i class="${k}"></i>${t}${Sim.stealth ? ' · écran et voyants éteints' : ''}`; if (l.innerHTML !== html) l.innerHTML = html; }
}
const SIZES = [['390x844', 'Moyen'], ['360x640', 'Petit'], ['430x932', 'Grand'], ['768x1024', 'Tablette'], ['844x390', 'Couché']];
let size = mem.get('size', '390x844');
function resize() { const [w, h] = size.split('x'); $('phone').style.setProperty('--w', w + 'px'); $('phone').style.setProperty('--h', h + 'px'); }
function bench() {
  const b = (a, n, on, dis) => `<button data-b="${a}" class="${on ? 'on' : ''}" ${dis ? 'disabled' : ''}>${n}</button>`, r = A.real;
  $('bench').innerHTML = `<button class="close" data-b="close">Revenir à l’appli</button><header><h1>Le banc d’essai de l’appli</h1><p class="note" style="margin-top:8px">${r ? `Vraie radio connectée : ${esc(A.modelName)}, ${esc(A.fw || 'lecture…')}. Ce que vous touchez dans l’appli change vraiment le poste.` : 'L’appli pilote ici une radio simulée, qui répond comme le firmware 0.96.046, refus compris.'}</p></header>
<section><h2>La radio</h2><div class="btns">${b('sim:0', 'UV-K10 Pro simulé', !r && Sim.model === 0)}${b('sim:1', 'UV-K1 simulé', !r && Sim.model === 1)}${b('plug:usb', 'Vraie, câble USB', r && A.port.label.startsWith('Câble'))}${b('plug:bt', 'Vraie, boîtier Bluetooth', r && A.port.label.startsWith('Boîtier'))}${b('plug:nat', 'Vraie, son Bluetooth', lite())}</div><p class="note">La connexion d’une vraie radio demande Chrome ou Edge, et la page ouverte à son adresse internet, pas dans Claude.</p></section>
${r ? `<section><div id="set"><canvas id="lcd" width="128" height="64" aria-label="Écran de la radio"></canvas></div></section>` : `<section><div id="set"><canvas id="lcd" width="128" height="64" aria-label="Écran du poste simulé"></canvas><div id="led"></div></div>
<h2>Une station parle</h2><div class="btns">${b('talk:0', 'Sur A', Sim.talk[0] !== null)}${b('talk:1', 'Sur B', Sim.talk[1] !== null)}${b('code', 'Code A2 reçu')}</div><label>Signal <input type="range" id="dbm" min="-125" max="-50" value="${Sim.dbm || -85}"><b id="dbmv">−${Math.abs(Sim.dbm || -85)} dBm</b></label></section>
<section><h2>Quelqu’un touche le poste</h2><div class="btns">${b('side', 'Change de ligne')}${b('next', 'Canal suivant')}${b('app', Sim.app === 'autre' ? 'Ferme l’appli externe' : 'Ouvre une appli externe', Sim.app === 'autre')}</div></section>
<section><h2>La liaison</h2><div class="btns">${[[12, 'Câble'], [60, 'Bluetooth'], [400, 'Très lente']].map(([m, n]) => b('lat:' + m, n, Sim.latency === m)).join('')}${b('loss', 'Trames perdues 10 %', Sim.loss > 0)}${b('cut', Sim.on ? 'Débrancher' : 'Rebrancher', !Sim.on)}</div></section>
<section><h2>Remettre la radio simulée à neuf</h2><div class="btns">${b('reset', 'Canaux et réglages d’exemple')}</div></section>`}
<section class="desk"><h2>Taille du téléphone</h2><div class="btns">${SIZES.map(([k, n]) => b('size:' + k, n, size === k)).join('')}</div></section>
<section><details id="frames" ${mem.get('frames', false) ? 'open' : ''}><summary>Trames échangées</summary><div id="trace"></div><div class="btns">${b('pause', paused ? 'Reprendre' : 'Figer', paused)}${b('clear', 'Vider')}</div></details></section>
<p class="note">Firmware d’origine : <a href="https://github.com/armel/uv-k1-k5v3-firmware-custom">F4HWN, Armel</a>. Fusion PTT et UV-Kx OPS : <a href="https://github.com/jlflore/uv-k1-k5v3-firmware-custom">code sur GitHub</a>. Canaux et signaux de la radio simulée : exemples.</p>`;
  const d = $('frames'); d.ontoggle = () => { mem.set('frames', d.open); showTrace(); };
  showTrace(); drawSet();
}
const BEN = { code: () => Sim.out([8, 0, 2, 65, 50]), close: () => $('bench').classList.remove('open'), sim: m => useSim(+m), plug, talk: i => { Sim.talk[i] = Sim.talk[i] === null ? Sim.dbm || -85 : null; }, side: () => { if (!Sim.tx) Sim.sel = 1 - Sim.sel; }, next: () => { const k = Object.keys(Sim.chans).map(Number).sort((a, b) => a - b); if (k.length && !Sim.tx) Sim.at[Sim.sel] = k[(k.indexOf(Sim.at[Sim.sel]) + 1) % k.length]; }, app: () => { Sim.app = Sim.app === 'autre' ? null : 'autre'; },
  lat: m => { Sim.latency = +m; }, loss: () => { Sim.loss = Sim.loss ? 0 : 10; }, cut: () => Sim.plug(!Sim.on), reset: () => { Sim.factory(Sim.model); useSim(Sim.model); }, size: k => { size = k; mem.set('size', k); resize(); }, pause: () => { paused = !paused; }, clear: () => { lines.length = 0; } };
$('bench').addEventListener('click', e => { const b = e.target.closest('[data-b]'); if (!b) return; const [a, ...p] = b.dataset.b.split(':'); BEN[a](...p); if (['sim', 'reset', 'close', 'plug'].includes(a) && innerWidth < 900) $('bench').classList.remove('open'); Sim.onChange(); bench(); });
$('bench').addEventListener('input', e => { if (e.target.id !== 'dbm') return; Sim.dbm = +e.target.value; $('dbmv').textContent = '−' + Math.abs(Sim.dbm) + ' dBm'; Sim.talk = Sim.talk.map(t => t === null ? null : Sim.dbm); });
Sim.dbm = -85; Sim.talk[0] = -85; resize(); bench(); connect(Sim, false); setInterval(drawSet, 300);
const startOnMirror = document.querySelector('meta[name="uvkx-start-view"][content="radio"]') && mem.get('ui', null) === null;
if (new URLSearchParams(location.search).get('ecran') === 'radio' || mem.get('openMirror', !!startOnMirror)) go('screen');
