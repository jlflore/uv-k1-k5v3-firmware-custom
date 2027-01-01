// Banc d'essai : le poste simulé et tout ce qui peut lui arriver, plus les trames échangées (radio simulée ou vraie).
const Lcd = {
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
  const t = $('lcds'), s = !A.link ? 'Radio non connectée' : !px ? 'En attente de l’image…' : A.link.flags & 2 ? 'Émission' : A.link.flags & 4 ? 'Réception' : A.link.flags & 1 ? 'Poste en veille' : 'Image en direct'; if (t && t.textContent !== s) t.textContent = s;
}
function drawSet() {
  for (const id of ['lcd', 'lcd2']) {
    const c = $(id); if (!c) continue; if (A.real) { drawReal(c); continue; } const g = c.getContext('2d'), v = Sim.settings[74] || 0; g.fillStyle = Sim.stealth || !Sim.on ? '#22301F' : '#B9D3A6'; g.fillRect(0, 0, 128, 64); if (Sim.stealth || !Sim.on) continue; g.fillStyle = '#17241B';
    if (Sim.app) { Lcd.small(g, 8, 20, Sim.app === 'spectre' ? 'SPECTRUM' : 'APPLI OUVERTE', v); Lcd.small(g, 8, 34, 'EXIT = fermer', v); continue; }
    [0, 1].forEach(i => { const y = 2 + i * 32, h = Sim.hearing(); if (Sim.sel === i) { g.fillRect(0, y - 1, 10, 9); g.fillStyle = '#B9D3A6'; } Lcd.small(g, 2, y, LAB[i], 0); g.fillStyle = '#17241B'; Lcd.small(g, 13, y, Sim.at[i] === null ? 'VFO' : Rec.name(Sim.chans[Sim.at[i]]) || 'CH-' + (Sim.at[i] + 1), v); if (Sim.tx && Sim.sel === i) Lcd.small(g, 112, y, 'TX', 0); else if (h === i) Lcd.small(g, 112, y, 'RX', 0); Lcd.big(g, 10, y + 11, mhz(Sim.hz(i)), v); });
  }
  const l = $('led'); if (l) { const h = Sim.hearing(), t = Sim.tx ? 'Émet sur ' + mhz(Sim.txHz(Sim.sel)) + ' MHz' : h !== null ? 'Reçoit sur ' + LAB[h] : Sim.scan ? 'Balaie' : Sim.on ? 'Silence' : 'Débranchée', k = Sim.stealth ? '' : Sim.tx ? 'tx' : h !== null ? 'rx' : ''; const html = `<i class="${k}"></i>${t}${Sim.stealth ? ' · écran et voyants éteints' : ''}`; if (l.innerHTML !== html) l.innerHTML = html; }
}
const SIZES = [['390x844', 'Moyen'], ['360x640', 'Petit'], ['430x932', 'Grand'], ['768x1024', 'Tablette'], ['844x390', 'Couché']];
let size = mem.get('size', '390x844');
function resize() { const [w, h] = size.split('x'); $('phone').style.setProperty('--w', w + 'px'); $('phone').style.setProperty('--h', h + 'px'); }
function bench() {
  const b = (a, n, on, dis) => `<button data-b="${a}" class="${on ? 'on' : ''}" ${dis ? 'disabled' : ''}>${n}</button>`, r = A.real;
  $('bench').innerHTML = `<button class="close" data-b="close">Revenir à l’appli</button><header><h1>Le banc d’essai de l’appli</h1><p class="note" style="margin-top:8px">${r ? `Vraie radio connectée : ${esc(A.modelName)}, ${esc(A.fw || 'lecture…')}. Ce que vous touchez dans l’appli change vraiment le poste.` : 'L’appli pilote ici une radio simulée, qui répond comme le firmware 0.96.045, refus compris.'}</p></header>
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
