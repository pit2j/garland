// Подключение к MELK-контроллеру: Web Bluetooth в браузере, плагин Capacitor внутри APK.
// Без спаривания (bond): подключение идёт к GATT напрямую, системное спаривание
// не нужно и делать его нельзя (после него связь рвалась).

import { SERVICE, WRITE_CHAR, NOTIFY_CHAR, NAME_PREFIX, toHex } from './melk.js?v=16';

const isNative = () => !!(globalThis.Capacitor && globalThis.Capacitor.isNativePlatform && globalThis.Capacitor.isNativePlatform());
const LAST_KEY = 'svetlyak.lastDevice.v1';        // адрес гирлянды, чтобы подключаться без поиска
const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY)); } catch { return null; } };
const SVC = uuid16(SERVICE), WCH = uuid16(WRITE_CHAR), NCH = uuid16(NOTIFY_CHAR);

const PROPS = ['broadcast', 'read', 'writeWithoutResponse', 'write', 'notify', 'indicate',
  'authenticatedSignedWrites', 'reliableWrite', 'writableAuxiliaries'];

// Понятное сообщение, если Bluetooth в APK не удалось включить.
export function nativeInitMessage(e) {
  const text = String((e && e.message) || e);
  if (/permission|denied|not granted/i.test(text))
    return 'Нет разрешения «Устройства поблизости». Откройте Настройки → Приложения → Светляк → Разрешения и разрешите, затем нажмите «Подключить»';
  if (/disabled|turned off|not enabled|enable/i.test(text)) return 'Bluetooth выключен: включите его и нажмите «Подключить»';
  return `Не удалось включить Bluetooth: ${text}`;
}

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
    this.keepAliveMs = 10000;          // после стольких мс тишины шлём безвредный пакет, чтобы связь не рвалась
    this.keepAlivePacket = null;       // повтор последней команды питания (её повтор ничего не меняет)
    this._keepAliveTimer = null;
    this.native = isNative();
    this._nativeUp = false;            // APK: есть ли связь
    this._ble = null;                  // APK: BleClient из плагина
  }

  _startKeepAlive() {
    clearInterval(this._keepAliveTimer);
    this._keepAliveTimer = setInterval(async () => {
      if (!this.connected || this.busy || this.queue.length) return;
      if (performance.now() - this.lastWrite < this.keepAliveMs) return;
      this.lastWrite = performance.now();
      // Чтение FFF3 контроллер не считает признаком жизни: связь рвалась через ~30–40 с тишины.
      // Поэтому по возможности пишем: повтор последней команды питания состояние не меняет.
      // Пишем «с ответом»: так видно, что гирлянда жива. Если контроллер перезагрузился (например, из-за плохого
      // питания), а телефон об этом не узнал, запись не получит ответа. После двух неудач подряд переподключаемся.
      try {
        const ok = this.keepAlivePacket ? await this.writeNow(this.keepAlivePacket, 'withResponse') : (await this._read(), true);
        this._kaFails = ok ? 0 : (this._kaFails || 0) + 1;
      } catch { this._kaFails = (this._kaFails || 0) + 1; }
      if (this._kaFails) this.lastWrite = performance.now() - this.keepAliveMs + 3000;   // повторить проверку через 3 с
      if (this._kaFails >= 2) {
        this._kaFails = 0;
        this.log('Гирлянда не отвечает (возможно, перезагрузилась из-за питания): переподключаюсь', 'err');
        this._dropLink();
      }
    }, 3000);
  }

  // Принудительно рвём связь, которую считаем мёртвой, и запускаем обычное переподключение.
  _dropLink() {
    if (this.native) {
      if (this._ble && this.device) this._ble.disconnect(this.device.id).catch(() => {});
      this._onDisconnected();
    } else if (this.device && this.device.gatt.connected) {
      this.device.gatt.disconnect();
    }
  }

  static supported() { return isNative() || !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }

  log(text, kind = 'info') { this.dispatchEvent(new CustomEvent('log', { detail: { text, kind } })); }
  _state(state) { this.state = state; this.dispatchEvent(new CustomEvent('state', { detail: state })); }

  get connected() {
    if (this.native) return !!(this.device && this._nativeUp);
    return !!(this.device && this.device.gatt.connected && this.writeChar);
  }

  async _loadNative() {
    if (this._ble) return this._ble;
    const ble = (await import('./native-ble.js')).BleClient;
    // Запоминаем объект только после успешной настройки: иначе после одного сбоя (например, не дали
    // разрешение) настройка пропускалась бы, и все следующие попытки падали с «not initialized».
    try {
      // androidNeverForLocation: разрешение на поиск без доступа к геолокации (Android 12+)
      await ble.initialize({ androidNeverForLocation: true });
    } catch (e) {
      throw new Error(nativeInitMessage(e));
    }
    this._ble = ble;
    return ble;
  }

  async _read() {
    if (this.native) return new Uint8Array((await this._ble.read(this.device.id, SVC, WCH)).buffer);
    return new Uint8Array((await this.writeChar.readValue()).buffer);
  }

  // APK: адрес запоминается после первого подключения, дальше подключаемся напрямую, без поиска
  // (поиск на Android 11 и старше требует разрешения и включённой геолокации; подключение по адресу — нет).
  static lastAddress() { const l = readLast(); return l ? l.id : ''; }
  forget() { localStorage.removeItem(LAST_KEY); }

  async request({ address } = {}) {
    if (this.native) {
      const ble = await this._loadNative();
      const last = address ? { id: address.trim().toUpperCase(), name: 'MELK' } : readLast();
      if (last && last.id) {
        this.device = { id: last.id, name: last.name };
        this.log(`Подключаюсь по адресу ${last.id}…`);
        try { await this.connect(); return; }
        catch (e) {
          this.log(`По адресу не вышло: ${e.message}`, 'err');
          this.device = null;
          if (address) throw e;                       // адрес ввели вручную — не подменяем поиском
        }
      }
      const d = await ble.requestDevice({ namePrefix: NAME_PREFIX, optionalServices: [SVC] });
      this.device = { id: d.deviceId, name: d.name };
      this.log(`Выбрано устройство: ${d.name || '(без имени)'}`);
      await this.connect();
      return;
    }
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
    if (this.native) return this._connectNative();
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

  async _connectNative() {
    const ble = await this._loadNative();
    const id = this.device.id;
    try { await ble.connect(id, () => this._onDisconnected(), { timeout: 10000 }); }
    catch (e) { this._state('disconnected'); throw e; }
    const services = await ble.getServices(id);
    const svc = services.find((x) => x.uuid.toLowerCase() === SVC);
    if (!svc) throw new Error('нет сервиса FFF0');
    this.characteristics = svc.characteristics.map((c) => ({
      uuid: c.uuid,
      short: c.uuid.slice(4, 8).toUpperCase(),
      props: PROPS.filter((p) => c.properties && c.properties[p]),
    }));
    for (const c of this.characteristics) this.log(`Характеристика ${c.short}: ${c.props.join(', ') || '—'}`);
    const w = svc.characteristics.find((c) => c.uuid.toLowerCase() === WCH);
    if (!w) throw new Error('нет характеристики FFF3');
    this._nativeWriteProps = w.properties || {};
    this._nativeUp = true;
    try { localStorage.setItem(LAST_KEY, JSON.stringify({ id, name: this.device.name || 'MELK' })); } catch { /* не критично */ }
    if (svc.characteristics.some((c) => c.uuid.toLowerCase() === NCH)) {
      try {
        await ble.startNotifications(id, SVC, NCH, (value) => {
          const bytes = new Uint8Array(value.buffer);
          this.log(`← FFF4: ${toHex(bytes)}`, 'rx');
          this.dispatchEvent(new CustomEvent('notify', { detail: bytes }));
        });
        this.log('Подписка на FFF4 включена');
      } catch (e) { this.log(`Подписка на FFF4 не удалась: ${e.message}`, 'err'); }
    }
    this._state('connected');
    this.lastWrite = performance.now();
    this._startKeepAlive();
    this._pump();
  }

  disconnect() {
    this._manualDisconnect = true;
    this.queue = [];
    if (this.native) {
      if (this._ble && this.device) this._ble.disconnect(this.device.id).catch(() => {});
      this._onDisconnected();
      return;
    }
    if (this.device && this.device.gatt.connected) this.device.gatt.disconnect();
  }

  async _onDisconnected() {
    clearInterval(this._keepAliveTimer);
    this.writeChar = null;
    this.notifyChar = null;
    if (this.native) {
      if (!this._nativeUp && this.state === 'disconnected') return;   // повторное событие
      this._nativeUp = false;
    }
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
    const props = this.native ? this._nativeWriteProps : this.writeChar.properties;
    const useNoResp = mode === 'noResponse' || (mode === 'auto' && props.writeWithoutResponse);
    const label = useNoResp ? 'без ответа' : 'с ответом';
    try {
      if (this.native) {
        const view = new DataView(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        if (useNoResp) await this._ble.writeWithoutResponse(this.device.id, SVC, WCH, view);
        else await this._ble.write(this.device.id, SVC, WCH, view);
      } else if (useNoResp) await this.writeChar.writeValueWithoutResponse(bytes);
      else await this.writeChar.writeValueWithResponse(bytes);
      this.log(`→ ${toHex(bytes)} (${label})`, 'tx');
      return true;
    } catch (e) {
      this.log(`✗ ${toHex(bytes)} (${label}): ${e.message}`, 'err');
      return false;
    }
  }

  async readWriteChar() {
    if (!this.connected) throw new Error('нет подключения');
    const bytes = await this._read();
    this.log(`Чтение FFF3: ${toHex(bytes) || '(пусто)'}`, 'rx');
    return bytes;
  }
}

function uuid16(n) { return `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
