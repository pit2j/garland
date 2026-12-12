// Светляк — пульт для гирлянды MELK-OA10.
// Команды выбраны по проверке на гирлянде (docs/protocol.md): питание A, цвет A, яркость A100.

import { MelkDevice } from './src/ble.js?v=14';
import * as M from './src/melk.js?v=14';
import { Transition, hexToRgb, rgbToHex } from './src/animate.js?v=14';
import { MicAnalyser } from './src/audio.js?v=14';
import { notesBetween, parseApkVersion } from './src/update.js?v=14';
import { MusicEngine, MUSIC_DEFAULTS, MUSIC_SCHEMA, MODES } from './src/music.js?v=14';
import { PreviewModel, specFrame, drawStrip, hexToRgb as pvHex, LEDS } from './src/preview.js?v=14';

const $ = (id) => document.getElementById(id);
const STATE_KEY = 'svetlyak.state.v1';
const PRESETS_KEY = 'svetlyak.presets.v1';

const SWATCHES = ['#ff0000', '#ff6a00', '#ffb000', '#ffffff', '#00ff40', '#00c8ff', '#0030ff', '#b000ff'];
const NIGHT_TONES = [
  { id: 'candle', name: 'Свеча', color: '#ff5a00' },
  { id: 'amber', name: 'Янтарь', color: '#ff8c14' },
  { id: 'ember', name: 'Угли', color: '#ff2800' },
  { id: 'moon', name: 'Луна', color: '#ffb46e' },
];

// ---- Состояние --------------------------------------------------------------
const defaults = {
  power: true,
  mode: 'color',                       // color | night | flow | fire | music
  color: '#ff6a00',
  brightness: 80,
  night: { tone: 'candle', brightness: 8 },
  flow: { colors: ['#ff0000', '#ff6a00', '#ffb000', '#ff6a00'], fade: 3, hold: 1 },
  flowWrite: 'withResponse',           // способ записи кадров переливов
  fire: { fx: 0, variant: 'elk', speed: 50, color: '#ff6a00', useColor: false },
  music: MUSIC_DEFAULTS,
  micStrip: { on: false, sens: 128 },   // встроенный микрофон гирлянды
};
const state = load(STATE_KEY, defaults);
let presets = load(PRESETS_KEY, []);

// Пресеты по умолчанию. Добавляются один раз; удалённые не возвращаются.
const SEEDED_KEY = 'svetlyak.seeded.v1';
const DEFAULT_PRESETS = [
  { id: 'd-nightlight', name: 'Ночник', mode: 'night', brightness: 80, night: { tone: 'candle', brightness: 6 } },
  { id: 'd-warm', name: 'Тёплый свет', mode: 'color', brightness: 70, color: '#ffb46e' },
  { id: 'd-newyear', name: 'Новый год', mode: 'flow', brightness: 85,
    flow: { colors: ['#ff0000', '#00c020', '#ffb000', '#0040ff', '#ffffff'], fade: 1.5, hold: 1.5 } },
  { id: 'd-halloween', name: 'Хеллоуин', mode: 'flow', brightness: 80,
    flow: { colors: ['#ff4a00', '#7a00ff', '#ff4a00', '#40ff00'], fade: 2, hold: 1 } },
  { id: 'd-fireplace', name: 'Камин', mode: 'flow', brightness: 60,
    flow: { colors: ['#ff2000', '#ff5a00', '#ff3200', '#ff7a10', '#ff2800'], fade: 0.8, hold: 0.2 } },
  { id: 'd-aurora', name: 'Северное сияние', mode: 'flow', brightness: 70,
    flow: { colors: ['#00ff80', '#00b0ff', '#8000ff', '#00ffc0'], fade: 6, hold: 1 } },
  { id: 'd-sunrise', name: 'Рассвет', mode: 'flow', brightness: 70,
    flow: { colors: ['#ff2000', '#ff7a20', '#ffd090', '#ff7a20'], fade: 20, hold: 10 } },
  { id: 'd-rainbow', name: 'Радуга', mode: 'flow', brightness: 80,
    flow: { colors: ['#ff0000', '#ff8000', '#ffff00', '#00ff00', '#00a0ff', '#8000ff'], fade: 3, hold: 0 } },
  { id: 'd-m-party', name: 'Вечеринка (музыка)', mode: 'music', brightness: 90,
    music: { mode: 'pulse', threshold: 1.3, decayMs: 300, palette: ['#ff0040', '#00d0ff', '#a000ff', '#ffe000'] } },
  { id: 'd-m-chill', name: 'Спокойная музыка', mode: 'music', brightness: 70,
    music: { mode: 'drift', hueSpeed: 0.05, smoothing: 0.7, minBrightness: 10, maxBrightness: 60 } },
  { id: 'd-m-spectrum', name: 'Цветомузыка', mode: 'music', brightness: 85,
    music: { mode: 'spectrum', smoothing: 0.35 } },
  { id: 'd-m-auto', name: 'Музыка: авто по настроению', mode: 'music', brightness: 85,
    music: { mode: 'auto' } },
  { id: 'd-m-runner', name: 'Бегущие огоньки в такт', mode: 'music', brightness: 80,
    music: { mode: 'effect', effectFx: 16, speedMin: 15, speedMax: 85 } },
  { id: 'd-romance', name: 'Романтика', mode: 'flow', brightness: 50,
    flow: { colors: ['#ff0040', '#ff60a0', '#c00060'], fade: 4, hold: 1 } },
];
{
  const seeded = new Set(load(SEEDED_KEY, []));
  const fresh = DEFAULT_PRESETS.filter((p) => !seeded.has(p.id));
  if (fresh.length) {
    presets = [...fresh.map((p) => structuredClone(p)), ...presets];
    localStorage.setItem(SEEDED_KEY, JSON.stringify([...seeded, ...fresh.map((p) => p.id)]));
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  }
}

function load(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (v === null || v === undefined) return structuredClone(fallback);
    return Array.isArray(fallback) ? v : deepMerge(structuredClone(fallback), v);
  } catch { return structuredClone(fallback); }
}
function deepMerge(base, extra) {
  for (const [k, v] of Object.entries(extra || {})) {
    base[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object'
      ? deepMerge(base[k], v) : v;
  }
  return base;
}
const saveState = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));
const savePresets = () => localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));

// ---- BLE ----------------------------------------------------------------------
const dev = new MelkDevice({ minIntervalMs: 60, writeMode: 'noResponse' });
const flow = new Transition((rgb) => { send(M.color.A(...rgb), 'color', state.flowWrite); setGlow(rgbToHex(rgb)); });

dev.addEventListener('log', (e) => log(e.detail.text, e.detail.kind));
dev.addEventListener('state', (e) => {
  const s = e.detail;
  const text = { connected: `Подключено: ${dev.device?.name?.replace(/\s+/g, ' ') || 'гирлянда'}`,
    connecting: 'Подключение…', disconnected: 'Нет связи' }[s] || s;
  $('statusLine').textContent = text;
  $('statusLine').className = 'status ' + s;
  document.body.dataset.link = s;
  $('btnConnect').textContent = s === 'connected' ? 'Отключить' : 'Подключить';
  $('btnConnect').classList.toggle('connected', s === 'connected');
});

let warnedOffline = false;
const preview = new PreviewModel();
function send(bytes, key, mode) {
  preview.apply(bytes);
  if (!dev.connected) {
    if (!warnedOffline) { toast('Нет связи с гирляндой: нажмите «Подключить»'); warnedOffline = true; }
    return;
  }
  warnedOffline = false;
  dev.send(bytes, key, mode);
}

// ---- Живые превью ----------------------------------------------------------------------
// Огоньки на экране: вверху вся гирлянда (то, что уходит в неё), на кнопках эффектов и пресетов маленькие образцы.
function presetSpec(p) {
  if (p.mode === 'flow') return { kind: 'flow', colors: p.flow.colors, fade: p.flow.fade, hold: p.flow.hold };
  if (p.mode === 'night') return { kind: 'color', rgb: pvHex((NIGHT_TONES.find((t) => t.id === p.night.tone) || NIGHT_TONES[0]).color) };
  if (p.mode === 'fire') return p.fire.useColor ? { kind: 'color', rgb: pvHex(p.fire.color) } : { kind: 'effect', id: p.fire.fx };
  if (p.mode === 'music') return { kind: 'music', mode: (p.music && p.music.mode) || 'auto', palette: p.music && p.music.palette };
  return { kind: 'color', rgb: pvHex(p.color) };
}
const minis = new Map();                       // canvas -> spec или функция, которая его возвращает
function registerMini(canvas, spec) { minis.set(canvas, spec); }

const strip = $('strip');
let lastNote = '', lastMiniDraw = 0;
const t0 = performance.now();
function previewTick(now) {
  const t = (now - t0) / 1000;
  if (strip.clientWidth) drawStrip(strip, preview.frame(t, LEDS), { rows: 5 });
  const note = dev.connected || !preview.power ? preview.note : `Нет связи с гирляндой: показ только на экране. ${preview.note}`;
  if (note !== lastNote) { lastNote = note; $('stripNote').textContent = note; }
  if (now - lastMiniDraw > 66) {               // образцы обновляем реже: 15 кадров в секунду хватает
    lastMiniDraw = now;
    for (const [c, spec] of minis) {
      if (!c.isConnected) { minis.delete(c); continue; }
      drawStrip(c, specFrame(typeof spec === 'function' ? spec() : spec, t, 12), { rows: 1 });
    }
  }
  requestAnimationFrame(previewTick);
}
requestAnimationFrame(previewTick);


// Пока идут переливы, экран не гаснет: при погасшем экране Chrome замедляет таймеры и цвета скачут.
let wakeLock = null;
async function holdScreen(on) {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release(); wakeLock = null;
    }
  } catch (e) { log(`Не удалось удержать экран: ${e.message}`, 'err'); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && flow.running) holdScreen(true);
});

if (!MelkDevice.supported()) $('unsupported').hidden = false;

$('btnConnect').onclick = async () => {
  if (dev.connected) { dev.disconnect(); return; }
  try {
    if (dev.device) await dev.connect(); else await dev.request();
  } catch (e) {
    if (e.name === 'NotFoundError') return;           // пользователь закрыл выбор устройства
    log(`Ошибка: ${e.message}`, 'err');
    toast(`Не удалось подключиться: ${e.message}`);
    // выбранное устройство могло пропасть — в следующий раз покажем выбор заново
    if (dev.device && !dev.connected) dev.device = null;
  }
};

// Подключение по адресу (только APK): запомненный адрес и ручной ввод
if (dev.native) {
  $('addrCard').hidden = false;
  $('addrInput').value = MelkDevice.lastAddress();
  $('addrGo').onclick = async () => {
    const v = $('addrInput').value.trim().toUpperCase();
    if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(v)) { toast('Адрес вида AA:BB:CC:DD:EE:FF'); return; }
    try { await dev.request({ address: v }); $('addrInput').value = v; }
    catch (e) { log(`Ошибка: ${e.message}`, 'err'); toast(`Не удалось подключиться: ${e.message}`); }
  };
  $('addrForget').onclick = () => { dev.forget(); dev.device = null; $('addrInput').value = ''; toast('Адрес забыт: при следующем подключении будет поиск'); };
  dev.addEventListener('state', (e) => { if (e.detail === 'connected') $('addrInput').value = MelkDevice.lastAddress(); });
}

// ---- Отправка состояния -----------------------------------------------------
function stopAnimations() {
  flow.stop();
  holdScreen(false);
  setPressed($('btnFlow'), false, 'Запустить');
  setPressed($('btnFire'), false, 'Запустить');
  stopMusic();
}

function applyColor() {
  send(M.color.A(...hexToRgb(state.color)), 'color');
  send(M.brightness.A100(state.brightness), 'brightness');
  setGlow(state.color);
}

function applyNight() {
  const tone = NIGHT_TONES.find((t) => t.id === state.night.tone) || NIGHT_TONES[0];
  send(M.color.A(...hexToRgb(tone.color)), 'color');
  send(M.brightness.A100(state.night.brightness), 'brightness');
  setGlow(tone.color);
}

function startFlow() {
  if (state.flow.colors.length < 2) { toast('Добавьте хотя бы два цвета'); return false; }
  send(M.brightness.A100(state.brightness), 'brightness');
  flow.start({ colors: state.flow.colors, fade: state.flow.fade, hold: state.flow.hold, fps: 15 });
  holdScreen(true);
  setPressed($('btnFlow'), true, 'Стоп');
  return true;
}

function startFire() {
  const f = state.fire;
  send(M.effect[f.variant](f.fx));
  send(M.speed.A100(f.speed), 'speed');
  if (f.useColor) send(M.color.A(...hexToRgb(f.color)), 'color');
  send(M.brightness.A100(state.brightness), 'brightness');
  setPressed($('btnFire'), true, 'Стоп');
  setGlow(f.useColor ? f.color : '#ffffff');
}

function setMode(mode) {
  stopAnimations();
  state.mode = mode;
  setPressed($('btnNight'), mode === 'night', mode === 'night' ? 'Вкл' : 'Выкл');
  if (state.power === false) setPower(true);
  if (mode === 'color') applyColor();
  if (mode === 'night') applyNight();
  if (mode === 'flow' && !startFlow()) { state.mode = 'color'; applyColor(); }
  if (mode === 'fire') startFire();
  if (mode === 'music') startMusic().catch(musicFailed);
  saveState();
}

function setPower(on) {
  state.power = on;
  if (!on) stopAnimations();
  send(M.power.A(on), 'power');
  dev.keepAlivePacket = M.power.A(on);
  setPressed($('btnPower'), on, on ? 'Вкл' : 'Выкл');
  $('glow').classList.toggle('off', !on);
  saveState();
}

// ---- Питание, цвет, яркость ---------------------------------------------------
$('btnPower').onclick = () => {
  const on = !state.power;
  setPower(on);
  if (on && state.mode === 'flow') startFlow();
  if (on && state.mode === 'fire') startFire();
  if (on && state.mode === 'music') startMusic().catch(musicFailed);
};

for (const hex of SWATCHES) {
  const b = document.createElement('button');
  b.className = 'swatch';
  b.style.background = hex;
  b.setAttribute('aria-label', hex);
  b.onclick = () => { state.color = hex; $('colorPick').value = hex; setMode('color'); };
  $('swatches').appendChild(b);
}
$('colorPick').oninput = (e) => {
  state.color = e.target.value;
  if (state.mode !== 'color') setMode('color');
  else { send(M.color.A(...hexToRgb(state.color)), 'color'); setGlow(state.color); saveState(); }
};
$('brRange').oninput = (e) => {
  state.brightness = +e.target.value;
  $('brVal').textContent = state.brightness;
  if (state.mode !== 'night') send(M.brightness.A100(state.brightness), 'brightness');
  saveState();
};

// ---- Ночной режим ---------------------------------------------------------------
for (const t of NIGHT_TONES) {
  const b = document.createElement('button');
  b.className = 'tone small';
  b.dataset.tone = t.id;
  b.innerHTML = `<span class="chip" style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${t.color};margin-right:6px"></span>${t.name}`;
  b.onclick = () => { state.night.tone = t.id; renderTones(); setMode('night'); };
  $('nightTones').appendChild(b);
}
function renderTones() {
  for (const b of $('nightTones').children) b.setAttribute('aria-pressed', String(b.dataset.tone === state.night.tone));
}
$('btnNight').onclick = () => setMode(state.mode === 'night' ? 'color' : 'night');
$('nightBr').oninput = (e) => {
  state.night.brightness = +e.target.value;
  $('nightBrVal').textContent = state.night.brightness;
  if (state.mode === 'night') send(M.brightness.A100(state.night.brightness), 'brightness');
  saveState();
};

// ---- Переливы ---------------------------------------------------------------------
function renderFlowColors() {
  const box = $('flowColors');
  box.innerHTML = '';
  state.flow.colors.forEach((hex, i) => {
    const item = document.createElement('div');
    item.className = 'flow-item';
    item.innerHTML = `<input type="color" value="${hex}" aria-label="Цвет ${i + 1}"><button class="del" aria-label="Убрать">×</button>`;
    item.querySelector('input').onchange = (e) => { state.flow.colors[i] = e.target.value; flowChanged(); };
    item.querySelector('.del').onclick = () => {
      if (state.flow.colors.length <= 2) { toast('Нужно хотя бы два цвета'); return; }
      state.flow.colors.splice(i, 1); renderFlowColors(); flowChanged();
    };
    box.appendChild(item);
  });
}
function flowChanged() {
  saveState();
  if (state.mode === 'flow' && flow.running) startFlow();
}
$('flowAdd').onclick = () => {
  if (state.flow.colors.length >= 12) { toast('Не больше 12 цветов'); return; }
  state.flow.colors.push(state.flow.colors.at(-1) || '#ffffff');
  renderFlowColors(); flowChanged();
};
$('fadeRange').oninput = (e) => { state.flow.fade = +e.target.value; $('fadeVal').textContent = state.flow.fade; };
$('fadeRange').onchange = flowChanged;
$('holdRange').oninput = (e) => { state.flow.hold = +e.target.value; $('holdVal').textContent = state.flow.hold; };
$('holdRange').onchange = flowChanged;
$('flowWrite').onchange = (e) => { state.flowWrite = e.target.value; saveState(); };
$('btnFlow').onclick = () => setMode(flow.running ? 'color' : 'flow');

// ---- Огонёк -------------------------------------------------------------------------
// Названия из elkbledom (definitions.json, EFFECTS_MELK_Ox); на этой гирлянде не проверены.
const KNOWN_FX = [
  [0, 'Автосмена'], [16, 'Радужный цикл'], [32, 'Цветная волна'], [48, 'Дыхание'],
  [64, 'Стробоскоп'], [128, 'Прыжки RGB'], [144, 'Переливы RGB'], [207, 'Синяя полоса'],
];
function setFx(n, start = true) {
  state.fire.fx = Math.max(0, Math.min(212, Math.round(+n || 0)));
  $('fireFx').value = state.fire.fx;
  saveState();
  if (start) setMode('fire');
}
for (const [n, name] of KNOWN_FX) {
  const b = document.createElement('button');
  b.className = 'small';
  const mini = document.createElement('canvas'); mini.className = 'mini';
  registerMini(mini, { kind: 'effect', id: n });
  const label = document.createElement('span'); label.textContent = `${n} · ${name}`;
  b.append(mini, label);
  b.onclick = () => setFx(n);
  $('fxKnown').appendChild(b);
}
registerMini($('fxPreview'), () => ({ kind: 'effect', id: state.fire.fx }));
$('fireFx').onchange = (e) => setFx(e.target.value, state.mode === 'fire');
$('fxPrev').onclick = () => setFx(state.fire.fx - 1);
$('fxNext').onclick = () => setFx(state.fire.fx + 1);
$('fireUseColor').onchange = (e) => {
  state.fire.useColor = e.target.checked; saveState();
  if (state.mode === 'fire') startFire();
};
$('fireVariant').onchange = (e) => { state.fire.variant = e.target.value; saveState(); if (state.mode === 'fire') startFire(); };
$('fireColor').oninput = (e) => {
  state.fire.color = e.target.value; saveState();
  if (state.mode === 'fire' && state.fire.useColor) { send(M.color.A(...hexToRgb(state.fire.color)), 'color'); setGlow(state.fire.color); }
};
$('fireSpeed').oninput = (e) => {
  state.fire.speed = +e.target.value; $('fireSpVal').textContent = state.fire.speed; saveState();
  if (state.mode === 'fire') send(M.speed.A100(state.fire.speed), 'speed');
};
$('btnFire').onclick = () => setMode(state.mode === 'fire' ? 'color' : 'fire');


// ---- Музыка -------------------------------------------------------------------------------
let mic = null, engine = null, musicTimer = null;
let musicLast = { rgb: null, t: 0, speed: null, speedT: 0, meterT: 0, beatUntil: 0, quietSince: 0 };

async function startMusic() {
  stopMusic();
  const m = state.music;
  const my = new MicAnalyser();
  mic = my;
  await my.start();
  if (mic !== my || state.mode !== 'music') { my.stop(); return; }   // пока ждали разрешение, режим сменили
  engine = new MusicEngine(m);
  dev.minIntervalMs = Math.max(20, Math.min(60, Math.round(1000 / m.fps)));
  send(M.brightness.A100(state.brightness), 'brightness');
  if (m.mode === 'effect') send(M.effect[m.effectVariant](m.effectFx));
  musicLast = { rgb: null, t: 0, speed: null, speedT: 0, meterT: 0, beatUntil: 0, quietSince: performance.now() };
  holdScreen(true);
  musicTimer = setInterval(musicTick, 25);
  setPressed($('btnMusic'), true, 'Стоп');
  $('musicInfo').textContent = 'Слушаю…';
}

function stopMusic() {
  clearInterval(musicTimer); musicTimer = null;
  if (mic) { mic.stop(); mic = null; }
  engine = null;
  dev.minIntervalMs = 60;
  setPressed($('btnMusic'), false, 'Запустить');
  $('musicInfo').textContent = 'Остановлено';
  for (const id of ['mBass', 'mMid', 'mTreble']) $(id).style.height = '0';
  $('mBeat').classList.remove('on');
}

function musicFailed(e) {
  const text = e && e.name === 'NotAllowedError' ? 'Разрешите доступ к микрофону'
    : e && e.name === 'NotFoundError' ? 'Микрофон не найден' : `Музыка: ${e && e.message || e}`;
  log(text, 'err');
  stopMusic(); holdScreen(false);
  toast(text);
  if (state.mode === 'music') { state.mode = 'color'; applyColor(); saveState(); }
}

function musicTick() {
  if (!mic || !engine) return;
  const now = performance.now(), m = state.music;
  let out;
  try { out = engine.update(mic.read(now), now); } catch (e) { musicFailed(e); return; }
  const L = musicLast;

  if (now - L.meterT > 80) {
    L.meterT = now;
    $('mBass').style.height = `${Math.round(out.levels.bass * 100)}%`;
    $('mMid').style.height = `${Math.round(out.levels.mid * 100)}%`;
    $('mTreble').style.height = `${Math.round(out.levels.treble * 100)}%`;
    $('mBeat').classList.toggle('on', now < L.beatUntil);
    const loud = Math.max(out.levels.bass, out.levels.mid, out.levels.treble);
    if (loud > 0.05) L.quietSince = now;
    $('musicInfo').textContent = now - L.quietSince > 4000
      ? 'Тишина: музыка должна играть через динамик, не в наушниках'
      : `Слышу: ${out.mood} музыка${out.bpm ? ` · ${out.bpm} уд/мин` : ''}`;
  }
  if (out.flash) L.beatUntil = now + 120;

  if (out.effectSpeed !== null) {
    if ((L.speed === null || Math.abs(out.effectSpeed - L.speed) >= 5) && now - L.speedT >= 500) {
      send(M.speed.A100(out.effectSpeed), 'speed', m.write);
      L.speed = out.effectSpeed; L.speedT = now;
    }
  } else if (out.rgb) {
    const prev = L.rgb;
    const changed = !prev || out.rgb.some((v, i) => Math.abs(v - prev[i]) >= 3);
    if (changed && (out.flash || now - L.t >= 1000 / m.fps)) {
      send(M.color.A(...out.rgb), 'color', m.write);
      L.rgb = out.rgb; L.t = now;
      setGlow(rgbToHex(out.rgb));
    }
  }
}

function renderMusicUi() {
  const m = state.music;
  const sel = $('musicMode');
  if (!sel.options.length) {
    for (const [id, name] of MODES) sel.add(new Option(name, id));
    sel.onchange = () => {
      m.mode = sel.value; saveState();
      if (state.mode === 'music' && engine) {
        musicLast.rgb = null; musicLast.speed = null;
        if (m.mode === 'effect') send(M.effect[m.effectVariant](m.effectFx));
      }
    };
  }
  sel.value = m.mode;

  for (const [boxId, basic] of [['musicBasic', true], ['musicAll', false]]) {
    const box = $(boxId);
    box.innerHTML = '';
    for (const it of MUSIC_SCHEMA.filter((x) => !!x.basic === basic)) {
      const label = document.createElement('label');
      label.className = 'slider';
      label.innerHTML = `${it.label} <b></b><input type="range" min="${it.min}" max="${it.max}" step="${it.step}">` +
        (it.hint ? `<span class="hint">${it.hint}</span>` : '');
      const [val, input] = [label.querySelector('b'), label.querySelector('input')];
      input.value = m[it.key]; val.textContent = m[it.key];
      input.oninput = () => { m[it.key] = +input.value; val.textContent = input.value; saveState(); };
      box.appendChild(label);
    }
  }

  const pal = $('musicPalette');
  pal.innerHTML = '';
  m.palette.forEach((hex, i) => {
    const item = document.createElement('div');
    item.className = 'flow-item';
    item.innerHTML = `<input type="color" value="${hex}" aria-label="Цвет ${i + 1}"><button class="del" aria-label="Убрать">×</button>`;
    item.querySelector('input').onchange = (e) => { m.palette[i] = e.target.value; saveState(); };
    item.querySelector('.del').onclick = () => {
      if (m.palette.length <= 1) { toast('Нужен хотя бы один цвет'); return; }
      m.palette.splice(i, 1); saveState(); renderMusicUi();
    };
    pal.appendChild(item);
  });

  for (const [id, key] of [['bandBass', 'bass'], ['bandMid', 'mid'], ['bandTreble', 'treble']]) {
    $(id).value = m.bandColors[key];
    $(id).onchange = (e) => { m.bandColors[key] = e.target.value; saveState(); };
  }
  $('musicFx').value = m.effectFx;
  $('musicFx').onchange = (e) => {
    m.effectFx = Math.max(0, Math.min(212, Math.round(+e.target.value || 0))); e.target.value = m.effectFx; saveState();
    if (state.mode === 'music' && m.mode === 'effect') send(M.effect[m.effectVariant](m.effectFx));
  };
  $('musicFxVariant').value = m.effectVariant;
  $('musicFxVariant').onchange = (e) => { m.effectVariant = e.target.value; saveState(); };
  $('musicWrite').value = m.write;
  $('musicWrite').onchange = (e) => { m.write = e.target.value; saveState(); };
  $('stripSens').value = state.micStrip.sens; $('stripSensVal').textContent = state.micStrip.sens;
  setPressed($('btnStripMic'), state.micStrip.on, state.micStrip.on ? 'Вкл' : 'Выкл');
}

$('btnMusic').onclick = () => setMode(state.mode === 'music' ? 'color' : 'music');
$('musicPalAdd').onclick = () => {
  const m = state.music;
  if (m.palette.length >= 12) { toast('Не больше 12 цветов'); return; }
  m.palette.push('#ffffff'); saveState(); renderMusicUi();
};

// Встроенный микрофон гирлянды (не проверен на устройстве)
$('btnStripMic').onclick = () => {
  state.micStrip.on = !state.micStrip.on;
  if (state.micStrip.on) { if (state.mode !== 'color') setMode('color'); send(M.mic.sens(state.micStrip.sens), 'micsens'); }
  send(M.mic.on(state.micStrip.on), 'micon');
  setPressed($('btnStripMic'), state.micStrip.on, state.micStrip.on ? 'Вкл' : 'Выкл');
  saveState();
};
$('stripSens').oninput = (e) => {
  state.micStrip.sens = +e.target.value; $('stripSensVal').textContent = e.target.value;
  if (state.micStrip.on) send(M.mic.sens(state.micStrip.sens), 'micsens');
  saveState();
};

// ---- Пресеты --------------------------------------------------------------------------
const MODE_NAMES = { color: 'Цвет', night: 'Ночь', flow: 'Переливы', fire: 'Эффект', music: 'Музыка' };

function snapshot() {
  const s = { mode: state.mode, brightness: state.brightness };
  if (state.mode === 'color') s.color = state.color;
  if (state.mode === 'night') s.night = { ...state.night };
  if (state.mode === 'flow') s.flow = structuredClone(state.flow);
  if (state.mode === 'fire') s.fire = { ...state.fire };
  if (state.mode === 'music') s.music = structuredClone(state.music);
  return s;
}

function presetChip(p) {
  if (p.mode === 'music') return `linear-gradient(135deg, ${(p.music.palette || MUSIC_DEFAULTS.palette).join(', ')})`;
  if (p.mode === 'flow') return `linear-gradient(135deg, ${p.flow.colors.join(', ')})`;
  if (p.mode === 'night') return (NIGHT_TONES.find((t) => t.id === p.night.tone) || NIGHT_TONES[0]).color;
  if (p.mode === 'fire') return p.fire.useColor ? p.fire.color : 'conic-gradient(#ff0000, #ffb000, #00ff40, #00c8ff, #b000ff, #ff0000)';
  return p.color;
}

function renderPresets() {
  const list = $('presetList');
  list.innerHTML = '';
  if (!presets.length) { list.innerHTML = '<li class="empty">Пока пусто. Настройте свет и нажмите «Сохранить текущее».</li>'; return; }
  presets.forEach((p, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<button class="name"><span class="chip"></span><span></span></button>
      <button class="small" data-act="rename" aria-label="Переименовать">✎</button>
      <button class="small" data-act="del" aria-label="Удалить">🗑</button>`;
    const mini = document.createElement('canvas'); mini.className = 'mini chip';
    registerMini(mini, presetSpec(p));
    li.querySelector('.chip').replaceWith(mini);
    li.querySelector('.name span:last-child').textContent = `${p.name} · ${MODE_NAMES[p.mode] || p.mode}`;
    li.querySelector('.name').onclick = () => applyPreset(p);
    li.querySelector('[data-act=rename]').onclick = () => {
      const name = prompt('Новое название', p.name);
      if (name && name.trim()) { presets[i].name = name.trim().slice(0, 40); savePresets(); renderPresets(); }
    };
    li.querySelector('[data-act=del]').onclick = () => {
      if (confirm(`Удалить «${p.name}»?`)) { presets.splice(i, 1); savePresets(); renderPresets(); }
    };
    list.appendChild(li);
  });
}

function applyPreset(p) {
  if (p.brightness) state.brightness = p.brightness;
  if (p.color) state.color = p.color;
  if (p.night) state.night = { ...state.night, ...p.night };
  if (p.flow) state.flow = structuredClone(p.flow);
  if (p.fire) state.fire = { ...state.fire, ...p.fire };
  if (p.music) { state.music = deepMerge(structuredClone(MUSIC_DEFAULTS), structuredClone(p.music)); renderMusicUi(); }
  syncUi();
  setMode(p.mode);
  toast(`Пресет «${p.name}»`);
}

$('presetSave').onclick = () => {
  const suggested = state.mode === 'fire' ? `Эффект ${state.fire.fx}` : `${MODE_NAMES[state.mode]} ${presets.length + 1}`;
  const name = prompt('Название пресета', suggested);
  if (!name || !name.trim()) return;
  presets.push({ id: Date.now(), name: name.trim().slice(0, 40), ...snapshot() });
  savePresets(); renderPresets();
};


// ---- Обновления -----------------------------------------------------------------------------
// APP_VERSION правит scripts/release.mjs. Новая версия приложения объявляется в version.json на сайте.
const APP_VERSION = 14;
const VERSION_URL = 'https://pit2j.github.io/garland/version.json';
const RELEASE_API = 'https://api.github.com/repos/pit2j/garland/releases/tags/apk-latest';
const IS_APK = !!(globalThis.Capacitor && globalThis.Capacitor.isNativePlatform && globalThis.Capacitor.isNativePlatform());
const SEEN_KEY = 'svetlyak.seen.v1', DISMISSED_KEY = 'svetlyak.dismissed.v1';
let versionInfo = null, lastUpdateCheck = 0, apkRetry = null;

async function fetchJson(url, ms = 8000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { cache: 'no-store', signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

function notesHtml(entries) {
  return entries.map((h) => `<h3>Версия ${h.v}</h3><ul>${h.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`).join('');
}
function esc(t) { return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

async function checkForUpdates() {
  lastUpdateCheck = Date.now();
  let info;
  try { info = await fetchJson(`${VERSION_URL}?t=${Date.now()}`); }
  catch { try { info = await fetchJson(`version.json?t=${Date.now()}`); } catch (e) { log(`Проверка обновлений: ${e.message}`); return; } }
  versionInfo = info;
  showWhatsNew(false);
  if (!(info.version > APP_VERSION)) { $('updateBar').hidden = true; return; }
  if (Number(localStorage.getItem(DISMISSED_KEY)) >= info.version) return;

  const bar = $('updateBar');
  $('updateTitle').textContent = `Вышла версия ${info.version}`;
  $('updateNotes').innerHTML = notesBetween(info.history, APP_VERSION, info.version)
    .flatMap((h) => h.notes).map((n) => `<li>${esc(n)}</li>`).join('');
  $('updateGo').hidden = IS_APK;
  $('updateApk').hidden = true;
  $('updateInstall').hidden = true;
  bar.hidden = false;

  if (IS_APK) {
    // APK собирается на GitHub несколько минут после выхода версии: пока релиз старый, ждём.
    let apkVersion = 0;
    try { apkVersion = parseApkVersion((await fetchJson(RELEASE_API)).name); } catch (e) { log(`Релиз APK: ${e.message}`); }
    if (apkVersion >= info.version) {
      $('updateApk').href = info.apk; $('updateApk').hidden = false;
      if (installer()) { $('updateInstall').hidden = false; $('updateApk').textContent = 'Скачать APK вручную'; }
    } else {
      $('updateTitle').textContent = `Вышла версия ${info.version}, APK ещё собирается`;
      clearTimeout(apkRetry); apkRetry = setTimeout(checkForUpdates, 120000);
    }
  }
}

// Установка обновления внутри APK: плагин ApkInstaller скачивает файл и открывает системное окно установки.
// Android не ставит приложения молча: после нажатия нужно один раз подтвердить установку.
function installer() {
  const c = globalThis.Capacitor;
  return IS_APK && c && typeof c.registerPlugin === 'function' ? (installer._p ||= c.registerPlugin('ApkInstaller')) : null;
}

async function installUpdate() {
  const plugin = installer();
  const btn = $('updateInstall');
  if (!plugin || !versionInfo) return;
  btn.disabled = true;
  try {
    if (!(await plugin.canInstall()).allowed) {
      toast('Разрешите Светляку устанавливать приложения и вернитесь назад, потом нажмите кнопку ещё раз', 6000);
      await plugin.openSettings();
      return;
    }
    btn.textContent = 'Скачиваю…';
    const sub = await plugin.addListener('progress', (e) => { btn.textContent = `Скачиваю ${e.percent}%`; });
    try { await plugin.install({ url: versionInfo.apk }); }
    finally { sub.remove(); }
    toast('Подтвердите установку в окне Android', 5000);
  } catch (e) {
    const msg = String((e && e.message) || e);
    log(`Установка обновления: ${msg}`);
    toast(msg === 'NEED_PERMISSION' ? 'Нет разрешения на установку' : msg, 5000);
  } finally {
    btn.disabled = false; btn.textContent = 'Установить обновление';
  }
}

// «Что нового»: после обновления один раз; по кнопке в подвале (force) — последние версии.
function showWhatsNew(force) {
  if (!versionInfo) return;
  let entries;
  if (force) entries = versionInfo.history.slice(0, 5);
  else {
    const seen = localStorage.getItem(SEEN_KEY);
    const from = seen === null ? APP_VERSION - 1 : Number(seen);   // первый запуск: заметки текущей версии
    if (from >= APP_VERSION) return;
    entries = notesBetween(versionInfo.history, from, APP_VERSION);
  }
  if (!entries.length) { if (force) toast('Список изменений пуст'); localStorage.setItem(SEEN_KEY, String(APP_VERSION)); return; }
  $('newsTitle').textContent = force ? 'Что нового' : `Светляк обновлён до версии ${APP_VERSION}`;
  $('newsBody').innerHTML = notesHtml(entries);
  if (!$('whatsNew').open) $('whatsNew').showModal();
  localStorage.setItem(SEEN_KEY, String(APP_VERSION));
}

$('newsClose').onclick = () => $('whatsNew').close();
$('showNews').onclick = (e) => { e.preventDefault(); if (versionInfo) showWhatsNew(true); else checkForUpdates().then(() => showWhatsNew(true)); };
$('updateLater').onclick = () => {
  localStorage.setItem(DISMISSED_KEY, String(versionInfo ? versionInfo.version : APP_VERSION));
  $('updateBar').hidden = true;
};
// Браузер: открыть страницу по новому адресу, чтобы обойти кэш GitHub Pages и подхватить свежие файлы.
$('updateInstall').onclick = installUpdate;
$('updateGo').onclick = () => { location.replace(`${location.pathname}?v=${versionInfo.version}&t=${Date.now()}`); };

setTimeout(checkForUpdates, 1500);
setInterval(() => { if (document.visibilityState === 'visible') checkForUpdates(); }, 30 * 60 * 1000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastUpdateCheck > 5 * 60 * 1000) checkForUpdates();
});

// ---- Интерфейс ------------------------------------------------------------------------
function setPressed(btn, on, label) { btn.setAttribute('aria-pressed', String(on)); if (label) btn.textContent = label; }

function setGlow(hex) { document.documentElement.style.setProperty('--glow', hex); }

function syncUi() {
  $('colorPick').value = state.color;
  $('brRange').value = state.brightness; $('brVal').textContent = state.brightness;
  $('nightBr').value = state.night.brightness; $('nightBrVal').textContent = state.night.brightness;
  $('fadeRange').value = state.flow.fade; $('fadeVal').textContent = state.flow.fade;
  $('flowWrite').value = state.flowWrite;
  $('holdRange').value = state.flow.hold; $('holdVal').textContent = state.flow.hold;
  $('fireFx').value = state.fire.fx; $('fireVariant').value = state.fire.variant;
  $('fireColor').value = state.fire.color;
  $('fireUseColor').checked = !!state.fire.useColor;
  $('fireSpeed').value = state.fire.speed; $('fireSpVal').textContent = state.fire.speed;
  setPressed($('btnPower'), state.power, state.power ? 'Вкл' : 'Выкл');
  setPressed($('btnNight'), state.mode === 'night', state.mode === 'night' ? 'Вкл' : 'Выкл');
  $('glow').classList.toggle('off', !state.power);
  renderTones(); renderFlowColors();
  setGlow(state.mode === 'night' ? (NIGHT_TONES.find((t) => t.id === state.night.tone) || NIGHT_TONES[0]).color
    : state.mode === 'fire' ? state.fire.color : state.color);
}

let toastTimer;
function toast(text, ms = 2500) {
  const t = $('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

const logLines = [];
function log(text, kind = 'info') {
  const line = `${new Date().toLocaleTimeString('ru-RU')} ${text}`;
  logLines.push(line);
  if (logLines.length > 300) { logLines.shift(); $('log').firstChild?.remove(); }
  const el = document.createElement('div');
  el.className = kind; el.textContent = line;
  $('log').appendChild(el);
  $('log').scrollTop = $('log').scrollHeight;
}

// После загрузки страницы анимации не идут: режим «переливы/огонёк» возобновляется кнопкой.
if (['flow', 'fire', 'music'].includes(state.mode)) state.mode = 'color';
state.micStrip.on = false;
renderMusicUi();
syncUi();
renderPresets();
