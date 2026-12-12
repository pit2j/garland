import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BeatTracker, Normalizer, MusicEngine, MUSIC_DEFAULTS, bandEnergies, hsvToRgb } from '../src/music.js';
import * as M from '../src/melk.js';

const settings = (o = {}) => ({ ...structuredClone(MUSIC_DEFAULTS), ...o });
const DT = 25; // 40 кадров анализа в секунду

// бас-импульс раз в periodMs: мгновенный подъём и спад за ~120 мс
const kick = (tMs, periodMs) => Math.exp(-(tMs % periodMs) / 120);

test('bandEnergies: бас, середина и верха разделяются', () => {
  const n = 512, sr = 44100, binHz = sr / 2 / n;
  const spec = (hz) => { const a = new Uint8Array(n); a[Math.round(hz / binHz)] = 255; return a; };
  const bass = bandEnergies(spec(80), sr), treble = bandEnergies(spec(6000), sr);
  assert.ok(bass.bass > 0 && bass.mid === 0 && bass.treble === 0);
  assert.ok(treble.treble > 0 && treble.bass === 0);
  assert.ok(treble.centroid > bass.centroid);
  assert.equal(bandEnergies(new Uint8Array(n), sr).total, 0);
});

test('Normalizer: тихий и громкий сигнал приводятся к одному масштабу', () => {
  for (const scale of [0.2, 1]) {
    const nz = new Normalizer(); let peak = 0;
    for (let i = 0; i < 400; i++) peak = Math.max(peak, nz.step(0.1 + scale * 0.5 * (i % 20 < 3 ? 1 : 0), 0.025));
    assert.ok(peak > 0.9, `scale ${scale}: ${peak}`);
  }
  const nz = new Normalizer(); let v = 0;
  for (let i = 0; i < 400; i++) v = nz.step(0.3, 0.025);   // ровный шум комнаты → 0
  assert.ok(v < 0.1);
});

test('BeatTracker: 120 BPM находит удары и темп', () => {
  const bt = new BeatTracker(); let beats = 0, bpm = 0; const times = [];
  for (let t = 0; t < 10000; t += DT) {
    const r = bt.update(kick(t, 500), t, 1.4);
    if (r.beat) { beats++; times.push(t); }
    bpm = r.bpm;
  }
  assert.ok(beats >= 17 && beats <= 20, `ударов ${beats}`);
  assert.ok(Math.abs(bpm - 120) <= 3, `bpm ${bpm}`);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 250);
});

test('BeatTracker: ровный сигнал не даёт ударов', () => {
  const bt = new BeatTracker(); let beats = 0;
  for (let t = 0; t < 5000; t += DT) if (bt.update(0.5, t, 1.4).beat) beats++;
  assert.equal(beats, 0);
});

test('BeatTracker: высокий порог пропускает слабые удары', () => {
  const run = (thr) => { const bt = new BeatTracker(); let n = 0;
    for (let t = 0; t < 8000; t += DT) if (bt.update(0.35 + 0.3 * kick(t, 500), t, thr).beat) n++; return n; };
  assert.ok(run(0.9) > run(2.5));
});

test('pulse: вспышка на удар, затем спад; палитра идёт по кругу', () => {
  const e = new MusicEngine(settings({ mode: 'pulse', minBrightness: 5, maxBrightness: 100 }));
  const lum = (r) => Math.max(...r.rgb);
  let peaks = [], colors = new Set(), prev = null;
  for (let t = 0; t < 6000; t += DT) {
    const b = kick(t, 500);
    const o = e.update({ bass: b, mid: 0.1, treble: 0.1, total: 0.3, centroid: 0.3 }, t);
    if (o.flash) { peaks.push(lum(o)); colors.add(o.rgb.join()); }
    prev = o;
  }
  assert.ok(peaks.length >= 8);
  assert.ok(peaks.every((p) => p > 180), `пик ${Math.min(...peaks)}`);
  assert.ok(colors.size >= 3);
  // после паузы без ударов яркость падает к минимуму
  let o;
  for (let t = 6000; t < 8000; t += DT) o = e.update({ bass: 0, mid: 0, treble: 0, total: 0, centroid: 0.3 }, t);
  assert.ok(lum(o) <= 20, `яркость ${lum(o)}`);
});

test('ограничитель вспышек: не чаще maxFlashHz', () => {
  const e = new MusicEngine(settings({ mode: 'pulse', maxFlashHz: 2 }));
  const flashes = [];
  for (let t = 0; t < 10000; t += DT) {
    // удары каждые 300 мс — быстрее разрешённого
    if (e.update({ bass: kick(t, 300), mid: 0, treble: 0, total: 0.3, centroid: 0.3 }, t).flash) flashes.push(t);
  }
  assert.ok(flashes.length > 5);
  for (let i = 1; i < flashes.length; i++) assert.ok(flashes[i] - flashes[i - 1] >= 500 - 1);
});

test('spectrum: бас даёт красный, верха синий', () => {
  const e = new MusicEngine(settings({ mode: 'spectrum', smoothing: 0, minBrightness: 0 }));
  let o;
  for (let t = 0; t < 500; t += DT) o = e.update({ bass: 1, mid: 0, treble: 0, total: 0.5, centroid: 0.2 }, t);
  assert.ok(o.rgb[0] > 200 && o.rgb[2] < 60, o.rgb.join());
  for (let t = 500; t < 1000; t += DT) o = e.update({ bass: 0, mid: 0, treble: 1, total: 0.5, centroid: 0.9 }, t);
  assert.ok(o.rgb[2] > 150 && o.rgb[0] < 60, o.rgb.join());
});

test('auto: тихая музыка мягче громкой, настроение определяется', () => {
  const run = (energy, bpmMs) => {
    const e = new MusicEngine(settings({ mode: 'auto' })); let o, sum = 0, n = 0;
    for (let t = 0; t < 15000; t += DT) {
      const b = bpmMs ? kick(t, bpmMs) * energy : 0;
      o = e.update({ bass: b, mid: energy * 0.6, treble: energy * 0.4, total: energy, centroid: 0.4 }, t);
      if (t > 8000) { sum += Math.max(...o.rgb); n++; }
    }
    return { o, avg: sum / n };
  };
  const calm = run(0.12, 0), hard = run(0.9, 400);
  assert.equal(calm.o.mood, 'спокойная');
  assert.equal(hard.o.mood, 'мощная');
  assert.ok(hard.avg > calm.avg * 1.5, `${hard.avg} vs ${calm.avg}`);
});

test('effect: скорость растёт с громкостью, в пределах диапазона и шагом 5', () => {
  const run = (energy, period) => {
    const e = new MusicEngine(settings({ mode: 'effect', speedMin: 20, speedMax: 80 })); let o;
    for (let t = 0; t < 12000; t += DT)
      o = e.update({ bass: period ? kick(t, period) : 0, mid: energy, treble: energy, total: energy, centroid: 0.4 }, t);
    return o.effectSpeed;
  };
  const quiet = run(0.05, 0), loud = run(1, 350);
  assert.ok(quiet >= 20 && loud <= 80 && loud > quiet, `${quiet} ${loud}`);
  assert.equal(quiet % 5, 0); assert.equal(loud % 5, 0);
  assert.equal(new MusicEngine(settings({ mode: 'effect' })).update({ bass: 0, mid: 0, treble: 0, total: 0, centroid: 0 }, 0).rgb, null);
});

test('hsv и команды микрофона гирлянды', () => {
  assert.deepEqual(hsvToRgb(0, 1, 1), [255, 0, 0]);
  assert.deepEqual(hsvToRgb(1 / 3, 1, 1), [0, 255, 0]);
  assert.equal(M.toHex(M.mic.on(true)), '7E 07 07 01 FF FF FF 00 EF');
  assert.equal(M.toHex(M.mic.on(false)), '7E 07 07 00 FF FF FF 00 EF');
  assert.equal(M.toHex(M.mic.sens(127)), '7E 07 06 7F FF FF FF 00 EF');
});

import { notesBetween, parseApkVersion } from '../src/update.js';
test('обновления: заметки между версиями и номер версии релиза', () => {
  const h = [{ v: 9, notes: ['a'] }, { v: 8, notes: ['b'] }, { v: 7, notes: ['c'] }];
  assert.deepEqual(notesBetween(h, 7, 9).map((x) => x.v), [9, 8]);
  assert.deepEqual(notesBetween(h, 9, 9), []);
  assert.deepEqual(notesBetween(undefined, 0, 9), []);
  assert.equal(parseApkVersion('Светляк v12'), 12);
  assert.equal(parseApkVersion('Светляк (APK)'), 0);
});
