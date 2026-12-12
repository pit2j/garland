import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorAt, lerpRgb, hexToRgb, rgbToHex } from '../src/animate.js';

test('hex ↔ rgb', () => {
  assert.deepEqual(hexToRgb('#ff6a00'), [255, 106, 0]);
  assert.equal(rgbToHex([255, 106, 0]), '#ff6a00');
});

test('lerp', () => {
  assert.deepEqual(lerpRgb([0, 0, 0], [255, 100, 10], 0.5), [128, 50, 5]);
  assert.deepEqual(lerpRgb([0, 0, 0], [255, 0, 0], 2), [255, 0, 0]);
});

test('colorAt: удержание, переход, зацикливание', () => {
  const c = ['#ff0000', '#0000ff'];
  // период на цвет = hold 1 + fade 2 = 3 с, полный круг 6 с
  assert.deepEqual(colorAt(c, 2, 1, 0.5), [255, 0, 0]);   // держим красный
  assert.deepEqual(colorAt(c, 2, 1, 2), [128, 0, 128]);   // середина перехода к синему
  assert.deepEqual(colorAt(c, 2, 1, 3.5), [0, 0, 255]);   // держим синий
  assert.deepEqual(colorAt(c, 2, 1, 5), [128, 0, 128]);   // обратно к красному
  assert.deepEqual(colorAt(c, 2, 1, 6.5), [255, 0, 0]);   // новый круг
});

test('colorAt: один цвет и без удержания', () => {
  assert.deepEqual(colorAt(['#00ff00'], 1, 1, 10), [0, 255, 0]);
  assert.deepEqual(colorAt(['#000000', '#ffffff'], 1, 0, 0.5), [128, 128, 128]);
});
