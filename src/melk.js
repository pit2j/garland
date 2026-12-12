// Построители BLE-кадров для контроллера MELK-OA10 (семейство ELK-BLEDOM / Lotus Lamp X).
//
// Формат взят из открытых источников, не придуман:
//   A  — Lotus Lamp X (разбор APK, github.com/l0lsec/LotusLampX) и Glowstrip
//        (github.com/imnakul/Glowstrip-Custom-Webapp-for-RGB-Lights, docs/PROTOCOL.md)
//   B  — Home Assistant elkbledom (github.com/dave-code-ruiz/elkbledom, models.json, "MELK-OA10")
//   btgadget — github.com/ilyakurdyukov/btgadget, melk.h
// Что из этого работает на моей гирлянде, записано в docs/protocol.md.

export const SERVICE = 0xfff0;
export const WRITE_CHAR = 0xfff3;
export const NOTIFY_CHAR = 0xfff4;
export const NAME_PREFIX = 'MELK';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const byte = (v) => clamp(v, 0, 255);

// 9 байт: 7E len cmd p0 p1 p2 p3 p4 EF. Пустые p0..p3 = FF, p4 = 00.
export function frame(len, cmd, params = []) {
  const f = [0x7e, len & 0xff, cmd & 0xff, 0xff, 0xff, 0xff, 0xff, 0x00, 0xef];
  params.slice(0, 5).forEach((b, i) => { f[3 + i] = byte(b); });
  return Uint8Array.from(f);
}

const raw = (arr) => Uint8Array.from(arr.map(byte));

export const power = {
  // Lotus Lamp X: [on?FF:00, lampType=1, on?1:0, appType=2, appVersion=1]
  A: (on) => frame(7, 0x04, on ? [0xff, 1, 1, 2, 1] : [0x00, 1, 0, 2, 1]),
  // elkbledom MELK-OA10
  B: (on) => raw(on ? [0x7e, 4, 4, 0xf0, 0, 1, 0xff, 0, 0xef] : [0x7e, 4, 4, 0, 0, 0, 0xff, 0, 0xef]),
};

export const color = {
  // Lotus Lamp X / Glowstrip: 03 R G B 10 (Glowstrip: красный проверен на MELK-OA10)
  A: (r, g, b) => frame(7, 0x05, [3, r, g, b, 0x10]),
  // elkbledom
  B: (r, g, b) => raw([0x7e, 0, 5, 3, r, g, b, 0, 0xef]),
};

export const brightness = {
  // Lotus Lamp X: len 04, значение 0–255
  A255: (v) => frame(4, 0x01, [clamp(v, 0, 255)]),
  // Glowstrip / btgadget: len 07, значение 0–100
  A100: (v) => frame(7, 0x01, [clamp(v, 0, 100)]),
  // elkbledom: 0–100, второй параметр 01
  B: (v) => raw([0x7e, 4, 1, clamp(v, 0, 100), 1, 0xff, 0xff, 0, 0xef]),
};

export const speed = {
  // Lotus Lamp X: len 07, 0–255
  A255: (v) => frame(7, 0x02, [clamp(v, 0, 255)]),
  // Glowstrip / elkbledom / btgadget: 0–100
  A100: (v) => frame(4, 0x02, [clamp(v, 0, 100)]),
};

export const effect = {
  // Lotus Lamp X: [id, 03]
  app: (id) => frame(7, 0x03, [id, 3]),
  // Glowstrip: [id]
  glow: (id) => frame(7, 0x03, [id]),
  // elkbledom / btgadget: [id, 06] (btgadget: режим 0x600 + id)
  elk: (id) => frame(5, 0x03, [id, 6]),
};

// Встроенный микрофон гирлянды (Lotus Lamp X: cmd 07 — вкл/выкл, cmd 06 — чувствительность 0–255).
export const mic = {
  on: (v) => frame(7, 0x07, [v ? 1 : 0]),
  sens: (v) => frame(7, 0x06, [clamp(v, 0, 255)]),
};

// elkbledom перед работой шлёт эти короткие пакеты. Второй может выключить ленту.
export const handshake = [raw([0x7e, 7, 0x83]), raw([0x7e, 4, 4])];
export const query = raw([0x7e, 0, 1, 0xfa, 0, 0, 0, 0, 0xef]);

export function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
}

// "7E 07 05 03 FF 00 00 10 EF", "7e0705..." или "0x7e,0x07,..." → Uint8Array
export function parseHex(text) {
  const clean = String(text).replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  if (!clean || clean.length % 2) throw new Error('нужно чётное число hex-цифр');
  if (clean.length > 40) throw new Error('не больше 20 байт');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

export function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
