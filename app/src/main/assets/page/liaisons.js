// Liaisons avec une vraie radio : câble USB (Web Serial, ou WebUSB à défaut) et boîtier K1 Relais (Bluetooth).
// Même contrat que la radio simulée : send(octets), onData, onLost. Le « relâché » du PTT passe devant tout le reste.
const PING_MS = 250, KEEPALIVE = Uint8Array.from([0x55, 0xAA, 0, 0]);
class RealPort {
  constructor(label) { this.label = label; this.onData = null; this.onLost = () => {}; this.todo = []; this.busy = false; this.closed = false; }
  started() { this.beat = setInterval(() => { if (!this.todo.length && !this.busy) this.send(KEEPALIVE); }, PING_MS); }
  send(bytes) {
    if (this.closed) return;
    const ptt = b => b[2] === 6 && b[1] === 0x55;
    if (ptt(bytes)) {            // un « relâché » en attente n'est jamais effacé par l'appui suivant ; les « maintenus » périmés, si
      const up = !bytes[3], rest = this.todo.filter(b => !ptt(b)), off = up ? [] : this.todo.filter(b => ptt(b) && !b[3]).slice(0, 1); this.todo = [...off, bytes, ...rest];
    } else this.todo.push(bytes);
    this.drain();
  }
  async drain() {
    if (this.busy) return; this.busy = true;
    try { while (this.todo.length && !this.closed) { this.now = this.todo.shift(); await this.write(this.now); this.now = null; } } catch (e) { this.lost('La liaison avec la radio est coupée'); }
    this.busy = false;
  }
  /** Retire une commande expirée qui attend encore ; « bloqué » si c'est elle, ou une plus ancienne, que le port n'arrive pas à envoyer. */
  drop(bytes) { const i = this.todo.indexOf(bytes); if (i >= 0) { this.todo.splice(i, 1); return this.now ? 'bloqué' : 'retiré'; } return this.now === bytes ? 'bloqué' : 'parti'; }
  got(view) { if (this.onData && view.byteLength) this.onData(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)); }
  lost(why) { if (this.closed) return; this.close(); this.onLost(why); }
  /** [last] : dernier envoi avant de rendre le port. */
  close(last) { if (this.closed) return this.ended; this.closed = true; clearInterval(this.beat); if (last) this.write(last).catch(() => {}); return this.ended = this.end().catch(() => {}); }
}

class SerialCable extends RealPort {
  static get ok() { return 'serial' in navigator; }
  /** [all] : propose tous les ports, pas seulement ceux d'une radio Quansheng (36B7). */
  /** Choix de l'appareil seulement ; rien n'est encore ouvert. */
  static async pick(all) {
    const known = all ? [] : (await navigator.serial.getPorts()).filter(p => p.getInfo().usbVendorId === 0x36B7 && p.connected !== false);      // déjà autorisée et branchée : pas de question
    const port = known.length === 1 ? known[0] : await navigator.serial.requestPort(all ? {} : { filters: [{ usbVendorId: 0x36B7 }] }), i = port.getInfo();
    if (!i.usbVendorId) throw Object.assign(new Error('port interne de l’ordinateur'), { name: 'PasUneRadio', step: 'open', port: 'sans numéro USB' });      // sur Mac : Bluetooth-Incoming-Port, debug-console… s'ouvrent mais ne répondent jamais
    return port;
  }
  static async from(port) {
    const p = new SerialCable('Câble USB'), i = port.getInfo(), id = x => (x || 0).toString(16).toUpperCase().padStart(4, '0'); p.again = () => SerialCable.from(port);
    for (let k = 0; ; k++) {                      // un port tout juste branché ou refermé refuse parfois la première ouverture
      try { await port.open({ baudRate: 38400, bufferSize: 4096 }); break; }
      catch (e) { if (k < 3 && e.name !== 'SecurityError') { await new Promise(r => setTimeout(r, 500)); continue; } e.port = id(i.usbVendorId) + ':' + id(i.usbProductId); e.step = 'open'; throw e; }
    }
    try { await port.setSignals({ dataTerminalReady: true, requestToSend: true }); }      // sans DTR, la radio n'envoie rien
    catch (e) { await port.close().catch(() => {}); e.step = 'dtr'; throw e; }
    p.port = port; p.writer = port.writable.getWriter(); p.reading = p.loop(); p.started();
    port.addEventListener('disconnect', () => p.lost('Câble débranché'));
    return p;
  }
  async loop() {
    try { while (!this.closed && this.port.readable) { this.reader = this.port.readable.getReader(); try { for (;;) { const { value, done } = await this.reader.read(); if (done) break; if (value) this.got(value); } } finally { this.reader.releaseLock(); } } }
    catch (e) { this.lost('Câble débranché'); }
  }
  write(b) { return this.writer.write(b); }
  async end() { try { await this.writer.write(Proto.ptt(false)); } catch (e) {} try { this.writer.releaseLock(); } catch (e) {} try { await this.reader.cancel(); } catch (e) {} await this.reading; await this.port.close(); }
}

class UsbCable extends RealPort {
  static get ok() { return 'usb' in navigator; }
  static pick() { return navigator.usb.requestDevice({ filters: [{ classCode: 2 }, { classCode: 0xEF }, { classCode: 10 }] }); }
  static async from(d) {
    const p = new UsbCable('Câble USB'); p.again = () => UsbCable.from(d);
    await d.open();
    try {
    if (!d.configuration) await d.selectConfiguration(1);
    const all = d.configuration.interfaces, com = all.find(i => i.alternate.interfaceClass === 2), data = all.find(i => i.alternate.interfaceClass === 10);
    if (!data) throw new Error('Ce n’est pas une radio reconnue');
    if (com) await d.claimInterface(com.interfaceNumber); await d.claimInterface(data.interfaceNumber);
    p.d = d; p.inn = data.alternate.endpoints.find(e => e.direction === 'in' && e.type === 'bulk'); p.out = data.alternate.endpoints.find(e => e.direction === 'out' && e.type === 'bulk').endpointNumber;
    const ctl = (request, value, body) => d.controlTransferOut({ requestType: 'class', recipient: 'interface', request, value, index: com ? com.interfaceNumber : 0 }, body);
    await ctl(0x20, 0, Uint8Array.from([0, 0x96, 0, 0, 0, 0, 8])); await ctl(0x22, 3);
    } catch (e) { await d.close().catch(() => {}); throw e; }
    navigator.usb.addEventListener('disconnect', e => { if (e.device === d) p.lost('Câble débranché'); });
    p.loop(); p.started(); return p;
  }
  async loop() { try { while (!this.closed) { const r = await this.d.transferIn(this.inn.endpointNumber, this.inn.packetSize * 8); if (r.status === 'stall') await this.d.clearHalt('in', this.inn.endpointNumber); else if (r.data) this.got(r.data); } } catch (e) { this.lost('Câble débranché'); } }
  async write(b) { const r = await this.d.transferOut(this.out, b); if (r.status !== 'ok') throw new Error(r.status); }
  async end() { try { await this.d.transferOut(this.out, Proto.ptt(false)); } catch (e) {} await this.d.close(); }
}

class RelayBox extends RealPort {
  static get ok() { return 'bluetooth' in navigator; }
  static pick() { const s = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'; return navigator.bluetooth.requestDevice({ filters: [{ services: [s] }, { name: 'K1 Relais' }], optionalServices: [s] }); }
  static async from(dev) {
    const id = n => `6e40000${n}-b5a3-f393-e0a9-e50e24dcca9e`, p = new RelayBox('Boîtier Bluetooth'); p.again = () => RelayBox.from(dev);
    p.dev = dev; let tx, st, info, step;
    // Le boîtier demande le chiffrement dès la connexion et raccroche s'il ne connaît pas l'appareil. Pendant une association,
    // la première tentative échoue souvent le temps d'accepter la demande de l'ordinateur : on insiste un peu.
    for (let k = 0; ; k++) {
      try {
        step = 'connexion'; const g = await dev.gatt.connect(); step = 'recherche du service'; const s = await g.getPrimaryService(id(1));
        tx = await s.getCharacteristic(id(3)); st = await s.getCharacteristic(id(4)); p.rx = await s.getCharacteristic(id(2));
        step = 'lecture protégée (association)'; info = new Uint8Array((await st.readValue()).buffer);                   // lance l'association si besoin
        step = 'abonnement à l’état'; await st.startNotifications(); step = 'abonnement aux réponses'; await tx.startNotifications(); break;
      } catch (e) { if (k < 3) { await new Promise(r => setTimeout(r, 1500)); continue; } try { dev.gatt.disconnect(); } catch (_) {} throw Object.assign(new Error('étape « ' + step + ' » : ' + e.message), { name: e.name, step: 'bt' }); }
    }
    dev.addEventListener('gattserverdisconnected', () => p.lost('Boîtier Bluetooth perdu'));
    try { p.ctl = await (await dev.gatt.getPrimaryService(id(1))).getCharacteristic(id(5)); } catch (e) { p.ctl = null; }      // commandes du boîtier, absentes des premières versions
    p.version = String.fromCharCode(...info.slice(1)); p.radio = !!(info[0] & 1);
    st.addEventListener('characteristicvaluechanged', e => { const on = !!(e.target.value.getUint8(0) & 1); if (on !== p.radio) { p.radio = on; p.onRadio && p.onRadio(on); } });
    tx.addEventListener('characteristicvaluechanged', e => p.got(e.target.value));
    p.label = 'Boîtier ' + p.version; p.started(); return p;
  }
  write(b) { return this.rx.writeValueWithResponse(b); }
  async end() { if (this.dev.gatt.connected) { try { await this.rx.writeValueWithResponse(Proto.ptt(false)); } catch (e) {} this.dev.gatt.disconnect(); } }
}
const Cable = SerialCable.ok ? SerialCable : UsbCable;

/** Bluetooth de l'UV-K10 Pro lui-même (firmware 0.95.044, menu BlueTh). Ni code ni association : la radio n'y accepte que les
 *  réglages simples. Son module se fige si l'on parle en même temps que lui : une demande à la fois, jamais de trame d'entretien. */
class NativeRadio extends RealPort {
  static get ok() { return 'bluetooth' in navigator; }
  static pick(all) {
    return navigator.bluetooth.requestDevice(all ? { acceptAllDevices: true, optionalServices: [0xFF12] } : { filters: [{ services: [0xFF12] }, { namePrefix: 'UV-K' }, { namePrefix: 'UV_K' }, { namePrefix: 'K10' }, { namePrefix: 'Quansheng' }], optionalServices: [0xFF12] });
  }
  static async from(dev) {
    const p = new NativeRadio('Bluetooth de la radio'); p.again = () => NativeRadio.from(dev);
    p.lite = true; p.dev = dev;
    for (let k = 0; ; k++) {
      try { const s = await (await dev.gatt.connect()).getPrimaryService(0xFF12); p.rx = await s.getCharacteristic(0xFFF2); const tx = await s.getCharacteristic(0xFFF3); tx.addEventListener('characteristicvaluechanged', e => p.got(e.target.value)); await tx.startNotifications(); break; }
      catch (e) { if (k < 2) { await new Promise(r => setTimeout(r, 1200)); continue; } try { dev.gatt.disconnect(); } catch (_) {} throw Object.assign(new Error(e.message), { name: e.name, step: 'nat' }); }
    }
    dev.addEventListener('gattserverdisconnected', () => p.lost('Bluetooth de la radio perdu')); return p;
  }
  send(b) { if (b[0] === 0xAA && b[2] === 8) super.send(b); }                // ni PTT, ni touches, ni entretien
  write(b) { return this.rx.writeValueWithResponse(b); }
  async end() { if (this.dev.gatt.connected) this.dev.gatt.disconnect(); }
}
