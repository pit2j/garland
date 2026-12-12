// Web Bluetooth-подключение к MELK-контроллеру.
// Без спаривания (bond): Web Bluetooth подключается к GATT напрямую, системное спаривание
// не нужно и делать его нельзя (после него связь рвалась).

import { SERVICE, WRITE_CHAR, NOTIFY_CHAR, NAME_PREFIX, toHex } from './melk.js?v=6';

const PROPS = ['broadcast', 'read', 'writeWithoutResponse', 'write', 'notify', 'indicate',
  'authenticatedSignedWrites', 'reliableWrite', 'writableAuxiliaries'];

export class MelkDevice extends EventTarget {
  constructor({ minIntervalMs = 50, writeMode = 'auto' } = {}) {
    super();
    this.device = null;
    this.writeChar = null;
    this.notifyChar = null;
    this.minIntervalMs = minIntervalMs;
    this.writeMode = writeMode;        // 'auto' | 'noResponse' | 'withResponse'
    this.autoReconnect = true;
    this.queue = [];                   // [{key, bytes}], key — для «последний побеждает»
    this.busy = false;
    this.lastWrite = 0;
    this._manualDisconnect = false;
    this._onDisconnected = this._onDisconnected.bind(this);
    this.keepAliveMs = 15000;          // после стольких мс тишины читаем FFF3, чтобы связь не рвалась
    this._keepAliveTimer = null;
  }

  _startKeepAlive() {
    clearInterval(this._keepAliveTimer);
    this._keepAliveTimer = setInterval(async () => {
      if (!this.connected || this.busy || this.queue.length) return;
      if (performance.now() - this.lastWrite < this.keepAliveMs) return;
      this.lastWrite = performance.now();
      try { await this.writeChar.readValue(); } catch { /* обрыв обработает gattserverdisconnected */ }
    }, 3000);
  }

  static supported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }

  log(text, kind = 'info') { this.dispatchEvent(new CustomEvent('log', { detail: { text, kind } })); }
  _state(state) { this.state = state; this.dispatchEvent(new CustomEvent('state', { detail: state })); }

  get connected() { return !!(this.device && this.device.gatt.connected && this.writeChar); }

  async request() {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: NAME_PREFIX }],
      optionalServices: [SERVICE],
    });
    if (this.device) this.device.removeEventListener('gattserverdisconnected', this._onDisconnected);
    this.device = device;
    device.addEventListener('gattserverdisconnected', this._onDisconnected);
    this.log(`Выбрано устройство: ${device.name || '(без имени)'}`);
    await this.connect();
  }

  async connect() {
    if (!this.device) throw new Error('устройство не выбрано');
    this._manualDisconnect = false;
    this._state('connecting');
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE);
    const chars = await service.getCharacteristics();
    this.characteristics = chars.map((c) => ({
      uuid: c.uuid,
      short: c.uuid.slice(4, 8).toUpperCase(),
      props: PROPS.filter((p) => c.properties[p]),
    }));
    for (const c of this.characteristics) this.log(`Характеристика ${c.short}: ${c.props.join(', ') || '—'}`);

    this.writeChar = chars.find((c) => c.uuid === uuid16(WRITE_CHAR)) || null;
    this.notifyChar = chars.find((c) => c.uuid === uuid16(NOTIFY_CHAR)) || null;
    if (!this.writeChar) throw new Error('нет характеристики FFF3');

    if (this.notifyChar && (this.notifyChar.properties.notify || this.notifyChar.properties.indicate)) {
      this.notifyChar.addEventListener('characteristicvaluechanged', (e) => {
        const bytes = new Uint8Array(e.target.value.buffer);
        this.log(`← FFF4: ${toHex(bytes)}`, 'rx');
        this.dispatchEvent(new CustomEvent('notify', { detail: bytes }));
      });
      try { await this.notifyChar.startNotifications(); this.log('Подписка на FFF4 включена'); }
      catch (e) { this.log(`Подписка на FFF4 не удалась: ${e.message}`, 'err'); }
    }
    this._state('connected');
    this.lastWrite = performance.now();
    this._startKeepAlive();
    this._pump();
  }

  disconnect() {
    this._manualDisconnect = true;
    this.queue = [];
    if (this.device && this.device.gatt.connected) this.device.gatt.disconnect();
  }

  async _onDisconnected() {
    clearInterval(this._keepAliveTimer);
    this.writeChar = null;
    this.notifyChar = null;
    this._state('disconnected');
    this.log('Связь потеряна', this._manualDisconnect ? 'info' : 'err');
    if (this._manualDisconnect || !this.autoReconnect) return;
    for (let attempt = 1; attempt <= 5; attempt++) {
      await sleep(Math.min(1000 * 2 ** (attempt - 1), 8000));
      if (this._manualDisconnect || this.connected) return;
      this.log(`Переподключение, попытка ${attempt}…`);
      try { await this.connect(); this.log('Переподключено'); return; }
      catch (e) { this.log(`Не вышло: ${e.message}`, 'err'); }
    }
    this.log('Переподключиться не удалось. Нажмите «Подключить» ещё раз.', 'err');
  }

  // Поставить пакет в очередь. Если key задан и такой пакет ещё не ушёл, он заменяется
  // (для ползунков и переливов: уходит только последнее значение).
  // mode — способ записи для этого пакета ('noResponse' | 'withResponse'), по умолчанию this.writeMode.
  send(bytes, key = null, mode = null) {
    if (key) {
      const pending = this.queue.find((q) => q.key === key);
      if (pending) { pending.bytes = bytes; pending.mode = mode; return; }
    }
    this.queue.push({ key, bytes, mode });
    this._pump();
  }

  async _pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && this.connected) {
        const wait = this.lastWrite + this.minIntervalMs - performance.now();
        if (wait > 0) await sleep(wait);
        const { bytes, mode } = this.queue.shift();
        await this.writeNow(bytes, mode || this.writeMode);
        this.lastWrite = performance.now();
      }
    } finally { this.busy = false; }
  }

  async writeNow(bytes, mode = this.writeMode) {
    if (!this.connected) throw new Error('нет подключения');
    const c = this.writeChar;
    const useNoResp = mode === 'noResponse' || (mode === 'auto' && c.properties.writeWithoutResponse);
    const label = useNoResp ? 'без ответа' : 'с ответом';
    try {
      if (useNoResp) await c.writeValueWithoutResponse(bytes);
      else await c.writeValueWithResponse(bytes);
      this.log(`→ ${toHex(bytes)} (${label})`, 'tx');
      return true;
    } catch (e) {
      this.log(`✗ ${toHex(bytes)} (${label}): ${e.message}`, 'err');
      return false;
    }
  }

  async readWriteChar() {
    if (!this.connected) throw new Error('нет подключения');
    const v = await this.writeChar.readValue();
    const bytes = new Uint8Array(v.buffer);
    this.log(`Чтение FFF3: ${toHex(bytes) || '(пусто)'}`, 'rx');
    return bytes;
  }
}

function uuid16(n) { return `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
