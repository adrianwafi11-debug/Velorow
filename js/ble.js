// Bluetooth: FTMS bikes & rowers (Wattbike Atom, smart trainers, many rowers), Cycling Power, Concept2 PM5, heart-rate straps.
const C2 = n => `ce06${n}-43e5-11e4-916c-0800200c9a66`;
const C2_ROW = C2('0030');

export class Devices {
  constructor() {
    this.data = { power: 0, cadence: 0, hr: 0, speed: 0, rowDist: null, t: 0 };
    this.trainer = null; this.rower = null; this.hrDev = null; this.ctrl = null; this.ctrlReady = false;
    this.listeners = new Set(); this.lastGrade = null; this.lastErg = null; this.writing = Promise.resolve();
    this.crank = null;
  }
  get supported() { return !!navigator.bluetooth; }
  on(f) { this.listeners.add(f); }
  emit(e) { for (const f of this.listeners) f(e); }
  status() { return { trainer: this.trainer?.name, rower: this.rower?.name, hr: this.hrDev?.name, controllable: this.ctrlReady }; }

  async request(kind) {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on a computer or Android phone.');
    const optional = [0x1826, 0x1818, 0x180d, 0x180a, C2_ROW, C2('0010')];
    const filters = kind === 'hr' ? [{ services: [0x180d] }]
      : kind === 'row' ? [{ services: [0x1826] }, { namePrefix: 'PM5' }, { namePrefix: 'PM' }]
      : [{ services: [0x1826] }, { services: [0x1818] }, { namePrefix: 'Wattbike' }, { namePrefix: 'Atom' }];
    let dev;
    try { dev = await navigator.bluetooth.requestDevice({ filters, optionalServices: optional }); }
    catch (e) {
      if (e.name === 'SecurityError') throw new Error('Bluetooth is blocked while VeloRow runs inside Claude. Go to Settings › Phone app & Bluetooth and download VeloRow as its own app – it connects there.');
      if (e.name === 'NotFoundError') throw new Error('No device chosen.');
      throw e;
    }
    const server = await dev.gatt.connect();
    dev.addEventListener('gattserverdisconnected', () => { if (this.trainer?.dev === dev) this.trainer = null; if (this.rower?.dev === dev) this.rower = null; if (this.hrDev?.dev === dev) this.hrDev = null; this.ctrlReady = false; this.emit({ type: 'status' }); });
    const services = await server.getPrimaryServices();
    const has = u => services.find(s => s.uuid === (typeof u === 'number' ? BluetoothUUID.getService(u) : u));
    const info = { dev, name: dev.name || 'Device' };
    if (kind === 'hr') { await this.sub(has(0x180d), 0x2a37, v => this.onHR(v)); this.hrDev = info; }
    else if (has(C2_ROW)) {
      const s = has(C2_ROW);
      await this.sub(s, C2('0032'), v => { const sp = v.getUint16(3, true) / 1000, sr = v.getUint8(5), hr = v.getUint8(6); this.data.speed = sp; this.data.cadence = sr; if (hr && hr !== 255 && !this.hrDev) this.data.hr = hr; this.tick(); });
      await this.sub(s, C2('0036'), v => { this.data.power = v.getUint16(3, true); this.tick(); }).catch(() => { });
      await this.sub(s, C2('0031'), v => { this.data.rowDist = (v.getUint8(3) | v.getUint8(4) << 8 | v.getUint8(5) << 16) / 10; }).catch(() => { });
      this.rower = info; this.machine = 'row';
    } else if (has(0x1826)) {
      const s = has(0x1826);
      const chars = await s.getCharacteristics(); const uu = n => BluetoothUUID.getCharacteristic(n);
      if (chars.some(c => c.uuid === uu(0x2ad1))) { await this.sub(s, 0x2ad1, v => this.onRower(v)); this.rower = info; this.machine = 'row'; }
      else { await this.sub(s, 0x2ad2, v => this.onBike(v)); this.trainer = info; this.machine = 'bike'; }
      const cp = chars.find(c => c.uuid === uu(0x2ad9));
      if (cp && this.trainer) { try { await cp.startNotifications(); this.ctrl = cp; await this.write([0x00]); await this.write([0x07]); this.ctrlReady = true; } catch (e) { this.ctrlReady = false; } }
    } else if (has(0x1818)) { await this.sub(has(0x1818), 0x2a63, v => this.onCPS(v)); this.trainer = info; this.machine = 'bike'; }
    else throw new Error('That device has no power data this app understands.');
    if (kind !== 'hr' && has(0x180d) && !this.hrDev) await this.sub(has(0x180d), 0x2a37, v => this.onHR(v)).catch(() => { });
    this.emit({ type: 'status' });
    return info.name;
  }
  async sub(service, uuid, fn) { const c = await service.getCharacteristic(uuid); c.addEventListener('characteristicvaluechanged', e => fn(e.target.value)); await c.startNotifications(); return c; }
  tick() { this.data.t = performance.now(); this.emit({ type: 'data' }); }
  onHR(v) { const f = v.getUint8(0); this.data.hr = f & 1 ? v.getUint16(1, true) : v.getUint8(1); this.tick(); }
  onBike(v) {
    const f = v.getUint16(0, true); let o = 2;
    if (!(f & 1)) { this.data.speed = v.getUint16(o, true) / 360; o += 2; }
    if (f & 2) o += 2;
    if (f & 4) { this.data.cadence = v.getUint16(o, true) / 2; o += 2; }
    if (f & 8) o += 2; if (f & 16) o += 3; if (f & 32) o += 2;
    if (f & 64) { this.data.power = v.getInt16(o, true); o += 2; }
    if (f & 128) o += 2; if (f & 256) o += 5;
    if (f & 512 && !this.hrDev) { const h = v.getUint8(o); if (h) this.data.hr = h; }
    this.tick();
  }
  onRower(v) {
    const f = v.getUint16(0, true); let o = 2;
    if (!(f & 1)) { this.data.cadence = v.getUint8(o) / 2; o += 3; }
    if (f & 2) o += 1;
    if (f & 4) { this.data.rowDist = v.getUint8(o) | v.getUint8(o + 1) << 8 | v.getUint8(o + 2) << 16; o += 3; }
    if (f & 8) o += 2; if (f & 16) o += 2;
    if (f & 32) { this.data.power = v.getInt16(o, true); o += 2; }
    if (f & 64) o += 2; if (f & 128) o += 2; if (f & 256) o += 5;
    if (f & 512 && !this.hrDev) { const h = v.getUint8(o); if (h) this.data.hr = h; }
    this.tick();
  }
  onCPS(v) {
    const f = v.getUint16(0, true); this.data.power = v.getInt16(2, true); let o = 4;
    if (f & 1) o += 1; if (f & 4) o += 2; if (f & 16) o += 6;
    if (f & 32) {
      const revs = v.getUint16(o, true), time = v.getUint16(o + 2, true);
      if (this.crank) { const dr = (revs - this.crank.revs + 65536) % 65536, dt = ((time - this.crank.time + 65536) % 65536) / 1024; if (dt > 0 && dr < 10) this.data.cadence = Math.round(dr / dt * 60); else if (dt === 0 && performance.now() - this.crank.at > 3000) this.data.cadence = 0; }
      if (!this.crank || revs !== this.crank.revs) this.crank = { revs, time, at: performance.now() };
    }
    this.tick();
  }
  write(bytes) {
    if (!this.ctrl) return Promise.resolve();
    this.writing = this.writing.then(() => this.ctrl.writeValueWithResponse ? this.ctrl.writeValueWithResponse(new Uint8Array(bytes)) : this.ctrl.writeValue(new Uint8Array(bytes))).catch(() => { });
    return this.writing;
  }
  // grade in fraction (0.05 = 5%)
  setGrade(g) {
    if (!this.ctrlReady) return; const v = Math.round(Math.max(-0.2, Math.min(0.2, g)) * 10000);
    if (this.lastGrade !== null && Math.abs(v - this.lastGrade) < 20) return; this.lastGrade = v; this.lastErg = null;
    this.write([0x11, 0, 0, v & 255, (v >> 8) & 255, 40, 51]);
  }
  setErg(w) {
    if (!this.ctrlReady) return; w = Math.round(w); if (this.lastErg === w) return; this.lastErg = w; this.lastGrade = null;
    this.write([0x05, w & 255, (w >> 8) & 255]);
  }
  disconnectAll() { for (const d of [this.trainer, this.rower, this.hrDev]) try { d?.dev.gatt.disconnect(); } catch { } }
}
