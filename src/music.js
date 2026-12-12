// Музыка → свет. Чистая логика без браузерных API (проверяется тестами на синтетическом сигнале).
//
// Конвейер: спектр с микрофона → уровни басов/середины/верхов (bandEnergies) → автонормировка
// под громкость и шум комнаты (Normalizer) → поиск удара (BeatTracker) и «духа» музыки (MoodTracker)
// → цвет всей гирлянды (MusicEngine). Контроллер не умеет управлять отдельными светодиодами,
// поэтому телефон считает один цвет на всю гирлянду; узоры «бегущих огней» даёт встроенный эффект,
// а телефон только меняет его скорость в такт музыке.

import { hexToRgb } from './animate.js';

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

export const MODES = [
  ['auto', 'Авто: по духу музыки'],
  ['pulse', 'Пульс: вспышка на каждый удар'],
  ['spectrum', 'Цветомузыка: басы, середина, верха'],
  ['drift', 'Дрейф: плавный цвет по громкости'],
  ['effect', 'Эффект гирлянды: скорость в такт'],
];

export const MUSIC_DEFAULTS = {
  mode: 'auto',
  threshold: 1.4,        // порог удара: во сколько раз бас должен превысить своё среднее
  gain: 1,               // усиление уровней
  smoothing: 0.5,        // сглаживание середины и верхов (0 — мгновенно)
  minBrightness: 6,      // %, свечение между ударами
  maxBrightness: 100,    // %, пик вспышки
  decayMs: 450,          // за сколько вспышка гаснет
  colorEveryBeats: 1,    // менять цвет палитры каждые N ударов
  hueSpeed: 0.12,        // оборотов цветового круга в секунду (режим «дрейф»)
  saturation: 100,       // %
  fps: 20,               // максимум кадров в секунду в гирлянду
  maxFlashHz: 3,         // максимум вспышек в секунду (безопасность для светочувствительных людей)
  palette: ['#ff0040', '#ff9000', '#00d0ff', '#a000ff'],
  bandColors: { bass: '#ff1000', mid: '#20ff40', treble: '#0060ff' },
  effectFx: 16,          // номер встроенного эффекта для режима «эффект»
  effectVariant: 'elk',
  speedMin: 10,          // диапазон скорости эффекта, %
  speedMax: 90,
  write: 'withResponse', // способ записи кадров: withResponse — ровнее, noResponse — быстрее
};

// Описание ползунков: интерфейс строится из этого списка. basic — показывать сразу.
export const MUSIC_SCHEMA = [
  { key: 'threshold', label: 'Порог удара', min: 0.8, max: 3, step: 0.1, basic: true,
    hint: 'меньше — реагирует на каждый удар, больше — только на сильные' },
  { key: 'decayMs', label: 'Длина вспышки, мс', min: 100, max: 1500, step: 25, basic: true },
  { key: 'minBrightness', label: 'Свечение между ударами, %', min: 0, max: 60, step: 1, basic: true },
  { key: 'maxBrightness', label: 'Яркость вспышки, %', min: 20, max: 100, step: 1, basic: true },
  { key: 'gain', label: 'Усиление', min: 0.5, max: 2.5, step: 0.05 },
  { key: 'smoothing', label: 'Сглаживание', min: 0, max: 0.9, step: 0.05 },
  { key: 'colorEveryBeats', label: 'Менять цвет каждые N ударов', min: 1, max: 8, step: 1 },
  { key: 'hueSpeed', label: 'Скорость смены оттенка', min: 0.02, max: 0.6, step: 0.01 },
  { key: 'saturation', label: 'Насыщенность, %', min: 20, max: 100, step: 1 },
  { key: 'fps', label: 'Кадров в секунду в гирлянду', min: 5, max: 30, step: 1 },
  { key: 'maxFlashHz', label: 'Максимум вспышек в секунду', min: 1, max: 8, step: 0.5,
    hint: 'до 3 безопасно для большинства; чаще — риск для светочувствительных людей' },
  { key: 'speedMin', label: 'Скорость эффекта: минимум, %', min: 0, max: 100, step: 1 },
  { key: 'speedMax', label: 'Скорость эффекта: максимум, %', min: 0, max: 100, step: 1 },
];

export function hsvToRgb(h, s, v) {
  h = ((h % 1) + 1) % 1;
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [r, g, b].map((x) => Math.round(clamp(x) * 255));
}

// freq — величины спектра 0..255 (AnalyserNode.getByteFrequencyData), bin 0 = 0 Гц.
export function bandEnergies(freq, sampleRate) {
  const n = freq.length;
  const binHz = sampleRate / 2 / n;
  const avg = (lo, hi) => {
    const a = Math.max(0, Math.floor(lo / binHz)), b = Math.min(n - 1, Math.ceil(hi / binHz));
    let sum = 0, cnt = 0;
    for (let i = a; i <= b; i++) { sum += freq[i]; cnt++; }
    return cnt ? sum / cnt / 255 : 0;
  };
  let wSum = 0, mSum = 0;
  for (let i = Math.max(1, Math.floor(60 / binHz)); i < Math.min(n, Math.ceil(10000 / binHz)); i++) {
    wSum += freq[i]; mSum += freq[i] * (i * binHz);
  }
  const centroidHz = wSum > 0 ? mSum / wSum : 0;
  // 0 при ~150 Гц и ниже, 1 при ~5 кГц и выше (логарифмическая шкала)
  const centroid = centroidHz > 0 ? clamp(Math.log2(centroidHz / 150) / Math.log2(5000 / 150)) : 0;
  const bass = avg(30, 160), mid = avg(160, 2000), treble = avg(2000, 10000);
  return { bass, mid, treble, total: (bass * 2 + mid + treble) / 4, centroid };
}

// Подгоняет уровень под громкость и шум комнаты: пол (самое тихое) и пик (самое громкое) отслеживаются сами.
export class Normalizer {
  constructor() { this.floor = null; this.peak = null; }
  step(v, dt) {
    if (this.floor === null) { this.floor = v; this.peak = v + 0.08; }
    this.floor = Math.min(v, this.floor + 0.02 * dt);                   // пол медленно поднимается
    this.peak = Math.max(v, this.floor + 0.08, this.peak - (this.peak - this.floor) * 0.15 * dt);
    return clamp((v - this.floor) / (this.peak - this.floor));
  }
}

export class BeatTracker {
  constructor() { this.reset(); }
  reset() {
    this.fast = 0; this.slow = 0; this.t0 = null; this.lastBeat = -1e9;
    this.times = []; this.intervals = [];
  }
  // level — нормированный бас 0..1. Возвращает { beat, bpm }.
  update(level, now, threshold = 1.4) {
    if (this.t0 === null) { this.t0 = now; this.fast = this.slow = level; }
    const prevFast = this.fast;
    this.fast += (level - this.fast) * 0.6;
    this.slow += (level - this.slow) * 0.04;
    let beat = false;
    const warm = now - this.t0 > 500;                                   // сначала накапливаем среднее
    if (warm && this.fast > this.slow * threshold + 0.05 && this.fast > prevFast + 0.02
        && now - this.lastBeat > 250) {
      beat = true;
      if (this.lastBeat > 0) {
        const iv = now - this.lastBeat;
        if (iv < 1500) { this.intervals.push(iv); if (this.intervals.length > 10) this.intervals.shift(); }
      }
      this.lastBeat = now;
      this.times.push(now);
    }
    while (this.times.length && now - this.times[0] > 4000) this.times.shift();
    return { beat, bpm: this.bpm() };
  }
  bpm() {
    if (this.intervals.length < 4) return 0;
    const s = [...this.intervals].sort((a, b) => a - b);
    let bpm = 60000 / s[Math.floor(s.length / 2)];
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    return Math.round(bpm);
  }
  rate() { return this.times.length / 4; }                              // ударов в секунду за 4 с
}

export class MoodTracker {
  constructor() { this.energy = 0; this.centroid = 0.3; }
  update(total, centroid, beatRate) {
    this.energy += (total - this.energy) * 0.03;
    this.centroid += (centroid - this.centroid) * 0.03;
    this.beatRate = beatRate;
    return this.label();
  }
  label() {
    if (this.energy < 0.22) return 'спокойная';
    if (this.energy >= 0.55 && this.beatRate >= 1.8) return 'мощная';
    if (this.centroid > 0.6) return 'яркая';
    return 'ритмичная';
  }
}

const tint = (rgb, k) => rgb.map((c) => c * k);
const addRgb = (...list) => [0, 1, 2].map((i) => list.reduce((s, c) => s + c[i], 0));
const mixRgb = (parts) => {
  const w = parts.reduce((s, [, k]) => s + k, 0) || 1;
  return [0, 1, 2].map((i) => parts.reduce((s, [c, k]) => s + c[i] * k, 0) / w);
};
const finish = (rgb) => rgb.map((c) => Math.round(clamp(c, 0, 255)));

export class MusicEngine {
  // settings — объект настроек; хранится по ссылке, поэтому изменения подхватываются на лету.
  constructor(settings) { this.s = settings; this.reset(); }
  reset() {
    this.beats = new BeatTracker(); this.mood = new MoodTracker();
    this.last = null; this.env = 0; this.palIdx = 0; this.beatCount = 0; this.lastFlash = -1e9;
    this.hue = 0; this.phase = 0;
    this.sm = { bass: 0, mid: 0, treble: 0, total: 0, centroid: 0.3 };
    this.speed = null;
  }

  // f — нормированные уровни { bass, mid, treble, total, centroid } (0..1). Возвращает кадр.
  update(f, now) {
    const s = this.s;
    const dt = this.last === null ? 0.025 : clamp((now - this.last) / 1000, 0.001, 0.25);
    this.last = now;
    const g = s.gain, a = clamp(s.smoothing, 0, 0.95);
    const bass = clamp(f.bass * g);
    this.sm.bass = this.sm.bass * a * 0.5 + bass * (1 - a * 0.5);
    for (const k of ['mid', 'treble', 'total']) this.sm[k] = this.sm[k] * a + clamp(f[k] * g) * (1 - a);
    this.sm.centroid += (f.centroid - this.sm.centroid) * 0.05;

    const bt = this.beats.update(bass, now, s.threshold);
    let flash = false;
    if (bt.beat && now - this.lastFlash >= 1000 / Math.max(0.5, s.maxFlashHz)) {
      flash = true; this.lastFlash = now; this.beatCount++;
      if (this.beatCount % Math.max(1, Math.round(s.colorEveryBeats)) === 0) this.palIdx++;
      this.env = 1; this.hue += 0.03;
    }
    this.env *= Math.pow(0.05, dt / Math.max(0.05, s.decayMs / 1000));
    this.phase += dt * 0.3;
    const mood = this.mood.update(this.sm.total, this.sm.centroid, this.beats.rate());

    const out = { flash, beat: bt.beat, bpm: bt.bpm, mood, rgb: null, effectSpeed: null,
      levels: { bass: this.sm.bass, mid: this.sm.mid, treble: this.sm.treble } };
    const frames = { pulse: () => this.pulse(), spectrum: () => this.spectrum(), drift: () => this.drift(dt, false) };
    if (s.mode === 'effect') out.effectSpeed = this.effectSpeed();
    else if (s.mode === 'auto') out.rgb = this.auto(dt);
    else out.rgb = (frames[s.mode] || frames.pulse)();
    return out;
  }

  palette() {
    const p = (this.s.palette || []).map(hexToRgb);
    return p.length ? p : [[255, 255, 255]];
  }

  pulse() {
    const p = this.palette();
    const v = lerp(this.s.minBrightness, this.s.maxBrightness, clamp(this.env * 0.85 + this.sm.total * 0.15)) / 100;
    return finish(tint(p[this.palIdx % p.length], v));
  }

  spectrum() {
    const s = this.s, bc = s.bandColors;
    const sp = addRgb(tint(hexToRgb(bc.bass), Math.pow(this.sm.bass, 1.5)),
      tint(hexToRgb(bc.mid), Math.pow(this.sm.mid, 1.5)), tint(hexToRgb(bc.treble), Math.pow(this.sm.treble, 1.5)));
    const glow = tint(this.palette()[0], s.minBrightness / 100);
    return finish(addRgb(glow, tint(sp, (s.maxBrightness - s.minBrightness) / 100)));
  }

  drift(dt, auto) {
    const s = this.s;
    let h;
    if (auto) {
      // дух музыки → цвет: басовая тёплая музыка красно-оранжевая, яркая звонкая — холодная сине-фиолетовая
      h = lerp(0.02, 0.68, clamp(this.sm.centroid)) + 0.06 * Math.sin(this.phase * Math.PI * 2);
    } else {
      this.hue += s.hueSpeed * (0.15 + 0.85 * this.sm.total) * dt;
      h = this.hue;
    }
    const sat = s.saturation / 100 * (auto ? 0.8 + 0.2 * this.mood.energy : 1);
    const v = lerp(s.minBrightness, s.maxBrightness, clamp(0.25 + 0.5 * this.sm.total + 0.25 * this.env)) / 100;
    return hsvToRgb(h, sat, auto ? v * (0.55 + 0.45 * clamp(this.mood.energy * 1.6)) : v);
  }

  auto(dt) {
    const e = this.mood.energy;
    const wCalm = clamp((0.35 - e) / 0.2), wHard = clamp((e - 0.5) / 0.2);
    const wBeat = clamp(1 - wCalm - wHard);
    const parts = [[this.drift(dt, true), wCalm], [this.pulse(), wBeat],
      [mixRgb([[this.spectrum(), 1], [this.pulse(), 1]]), wHard]];
    return finish(mixRgb(parts.filter(([, w]) => w > 0)));
  }

  // Скорость встроенного эффекта: растёт с громкостью и частотой ударов.
  effectSpeed() {
    const s = this.s;
    const t = clamp(0.6 * this.sm.total * 1.4 + 0.4 * clamp(this.beats.rate() / 3.5));
    const target = lerp(s.speedMin, s.speedMax, t);
    this.speed = this.speed === null ? target : this.speed + (target - this.speed) * 0.15;
    return Math.round(clamp(this.speed, 0, 100) / 5) * 5;
  }
}
