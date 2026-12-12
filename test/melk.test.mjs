// npm test (node --test) — сверка построителей кадров с hex-пакетами из открытых источников.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/melk.js';

const eq = (bytes, hex) => assert.equal(M.toHex(bytes), hex);

test('цвет', () => {
  eq(M.color.A(255, 0, 0), '7E 07 05 03 FF 00 00 10 EF'); // Glowstrip, проверено ими на MELK-OA10
  eq(M.color.B(255, 0, 0), '7E 00 05 03 FF 00 00 00 EF'); // elkbledom
});
test('питание', () => {
  eq(M.power.A(true), '7E 07 04 FF 01 01 02 01 EF');
  eq(M.power.A(false), '7E 07 04 00 01 00 02 01 EF');
  eq(M.power.B(true), '7E 04 04 F0 00 01 FF 00 EF');
  eq(M.power.B(false), '7E 04 04 00 00 00 FF 00 EF');
});
test('яркость и скорость', () => {
  eq(M.brightness.A255(128), '7E 04 01 80 FF FF FF 00 EF');
  eq(M.brightness.A100(80), '7E 07 01 50 FF FF FF 00 EF');
  eq(M.brightness.A100(300), '7E 07 01 64 FF FF FF 00 EF');
  eq(M.brightness.B(50), '7E 04 01 32 01 FF FF 00 EF');
  eq(M.speed.A100(60), '7E 04 02 3C FF FF FF 00 EF');
});
test('эффекты', () => {
  eq(M.effect.glow(0x6b), '7E 07 03 6B FF FF FF 00 EF');
  eq(M.effect.app(5), '7E 07 03 05 03 FF FF 00 EF');
  eq(M.effect.elk(5), '7E 05 03 05 06 FF FF 00 EF');
});
test('разбор hex', () => {
  eq(M.parseHex('7e0705 03 ff,0x00 00 10 ef'), '7E 07 05 03 FF 00 00 10 EF');
  assert.throws(() => M.parseHex('7E 0'));
});
