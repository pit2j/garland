// npm test: разбор исходящих пакетов и кадры предпросмотра.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/melk.js';
import { decode, PreviewModel, effectFrame, effectKind, specFrame, LEDS } from '../src/preview.js';

test('decode: все пакеты, которые шлёт приложение', () => {
  assert.deepEqual(decode(M.power.A(true)), { kind: 'power', on: true });
  assert.deepEqual(decode(M.power.A(false)), { kind: 'power', on: false });
  assert.deepEqual(decode(M.power.B(true)), { kind: 'power', on: true });
  assert.deepEqual(decode(M.power.B(false)), { kind: 'power', on: false });
  assert.deepEqual(decode(M.color.A(255, 80, 0)), { kind: 'color', rgb: [255, 80, 0] });
  assert.deepEqual(decode(M.color.B(1, 2, 3)), { kind: 'color', rgb: [1, 2, 3] });
  assert.deepEqual(decode(M.brightness.A100(42)), { kind: 'brightness', value: 42 });
  assert.deepEqual(decode(M.brightness.B(42)), { kind: 'brightness', value: 42 });
  assert.deepEqual(decode(M.brightness.A255(255)), { kind: 'brightness', value: 100 });
  assert.deepEqual(decode(M.speed.A100(70)), { kind: 'speed', value: 70 });
  assert.deepEqual(decode(M.effect.elk(16)), { kind: 'effect', id: 16 });
  assert.deepEqual(decode(M.effect.app(32)), { kind: 'effect', id: 32 });
});

test('decode: чужое, короткое и служебное возвращает null', () => {
  assert.equal(decode(null), null);
  assert.equal(decode(Uint8Array.from([0x7e, 4, 4])), null);
  assert.equal(decode(M.query), null);
  assert.equal(decode(M.mic.on(true)), null);
  assert.equal(decode(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9])), null);
});

test('PreviewModel: цвет, яркость, питание, эффект', () => {
  const m = new PreviewModel();
  m.apply(M.color.A(200, 100, 0)); m.apply(M.brightness.A100(50));
  assert.deepEqual(m.frame(0, 3), [[100, 50, 0], [100, 50, 0], [100, 50, 0]]);
  m.apply(M.power.A(false));
  assert.deepEqual(m.frame(0, 2), [[0, 0, 0], [0, 0, 0]]);
  assert.equal(m.note, 'Гирлянда выключена');
  m.apply(M.power.A(true)); m.apply(M.effect.elk(16));
  assert.equal(m.effect, 16);
  assert.match(m.note, /примерный вид/);
  m.apply(M.color.A(0, 255, 0));                       // цвет после эффекта возвращает ровный цвет
  assert.equal(m.effect, null);
});

test('PreviewModel: яркость 0 не гасит гирлянду, а оставляет тусклое свечение', () => {
  const m = new PreviewModel();
  m.apply(M.color.A(255, 255, 255)); m.apply(M.brightness.A100(0));
  const [r] = m.frame(0, 1)[0];
  assert.ok(r > 0 && r < 20, `ожидали тусклое свечение, получили ${r}`);
});

test('effectFrame: длина, диапазон и движение для всех видов эффектов', () => {
  for (const id of [0, 16, 32, 48, 64, 128, 144, 207, 99]) {
    const a = effectFrame(id, 60, 1.0, LEDS), b = effectFrame(id, 60, 2.3, LEDS);
    assert.equal(a.length, LEDS, `эффект ${id}`);
    for (const c of a) for (const v of c) assert.ok(v >= 0 && v <= 255.0001 && Number.isFinite(v), `эффект ${id}: ${v}`);
    assert.notDeepEqual(a, b, `эффект ${id} должен двигаться`);
  }
  assert.equal(effectKind(16), 'rainbow');
  assert.equal(effectKind(0), 'auto');
  assert.equal(effectKind(99), 'chase');
});

test('стробоскоп на экране мигает не чаще 2,5 раза в секунду', () => {
  const v = (t) => effectFrame(64, 100, t, 1)[0][0];
  let flips = 0, prev = v(0) > 100;
  for (let t = 0.01; t < 4; t += 0.01) { const cur = v(t) > 100; if (cur !== prev) flips++; prev = cur; }
  assert.ok(flips / 2 / 4 <= 2.6, `вспышек в секунду: ${flips / 2 / 4}`);
});

test('specFrame: цвет, переливы, музыка, эффект', () => {
  assert.deepEqual(specFrame({ kind: 'color', rgb: [10, 20, 30] }, 0, 2), [[10, 20, 30], [10, 20, 30]]);
  const flow = { kind: 'flow', colors: ['#ff0000', '#0000ff'], fade: 1, hold: 1 };
  assert.deepEqual(specFrame(flow, 0, 1)[0], [255, 0, 0]);
  assert.notDeepEqual(specFrame(flow, 1.9, 1)[0], specFrame(flow, 0, 1)[0]);
  for (const mode of ['pulse', 'auto', 'spectrum', 'drift', 'effect']) {
    const f = specFrame({ kind: 'music', mode }, 0.7, 12);
    assert.equal(f.length, 12, mode);
    for (const c of f) for (const v of c) assert.ok(v >= 0 && v <= 255 && Number.isInteger(v), `${mode}: ${v}`);
  }
  assert.equal(specFrame({ kind: 'effect', id: 16 }, 0.3, 12).length, 12);
});
