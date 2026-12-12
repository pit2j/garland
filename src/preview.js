// Предпросмотр гирлянды на экране.
// Модель разбирает пакеты, которые уходят в гирлянду, и считает, что она должна показывать.
// Цвет и яркость показываются точно: это ровно то, что мы отправили.
// Как выглядят встроенные эффекты гирлянды, мы не знаем (проверено только, что они бегают и мигают),
// поэтому они рисуются «примерно», по названию эффекта.

export const LEDS = 100;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;

export function hexToRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hsv(h, s, v) {
  h = (((h % 1) + 1) % 1) * 6;
  const i = Math.floor(h), f = h - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [r * 255, g * 255, b * 255];
}

const scale = (rgb, k) => [rgb[0] * k, rgb[1] * k, rgb[2] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const round = (rgb) => rgb.map((v) => Math.round(clamp(v, 0, 255)));

// ---- Разбор пакетов ------------------------------------------------------------
// Формат: 7E len cmd p0 p1 p2 p3 p4 EF (docs/protocol.md). Незнакомое и короткое возвращает null.
export function decode(b) {
  if (!b || b.length < 9 || b[0] !== 0x7e || b[b.length - 1] !== 0xef) return null;
  const len = b[1], cmd = b[2], p0 = b[3], p1 = b[4], p2 = b[5], p3 = b[6];
  if (cmd === 0x04) return { kind: 'power', on: p0 !== 0 };
  if (cmd === 0x05 && p0 === 3) return { kind: 'color', rgb: [p1, p2, p3] };
  if (cmd === 0x01) {
    if (len === 7) return { kind: 'brightness', value: clamp(p0, 0, 100) };
    if (len === 4) return { kind: 'brightness', value: p1 === 1 ? clamp(p0, 0, 100) : Math.round(p0 / 2.55) };
  }
  if (cmd === 0x02) return { kind: 'speed', value: len === 4 ? clamp(p0, 0, 100) : Math.round(p0 / 2.55) };
  if (cmd === 0x03 && len !== 0) return { kind: 'effect', id: p0 };
  return null;
}

// ---- Встроенные эффекты (примерный вид) --------------------------------------------
const FX_KIND = { 16: 'rainbow', 32: 'wave', 48: 'breath', 64: 'strobe', 128: 'jump', 144: 'fade', 207: 'bar' };
const AUTO_KINDS = ['rainbow', 'wave', 'breath', 'jump', 'fade', 'bar', 'chase'];
const JUMP_COLORS = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 220, 0], [0, 220, 255], [255, 0, 220], [255, 255, 255]];

export function effectKind(id) { return id === 0 ? 'auto' : FX_KIND[id] || 'chase'; }

// speed 0–100, t в секундах. Возвращает n цветов [r,g,b] с полной яркостью.
export function effectFrame(id, speed, t, n = LEDS) {
  let kind = effectKind(id);
  const rate = 0.25 + (clamp(speed, 0, 100) / 100) * 1.75;      // циклов в секунду
  const ph = t * rate;
  const hue0 = ((id * 37) % 360) / 360;
  if (kind === 'auto') kind = AUTO_KINDS[Math.floor(ph / 6) % AUTO_KINDS.length];
  const out = new Array(n);
  const all = (rgb) => out.fill(rgb);
  switch (kind) {
    case 'rainbow': for (let i = 0; i < n; i++) out[i] = hsv(i / n + ph * 0.4, 1, 1); break;
    case 'wave':
      for (let i = 0; i < n; i++) out[i] = hsv(hue0 + ph * 0.1, 1, 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(TAU * (i / n * 2 - ph))));
      break;
    case 'breath': all(hsv(hue0 + ph * 0.05, 1, 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(TAU * ph * 0.5)))); break;
    case 'strobe': {
      // На экране мигаем мягко и не чаще 2,5 раза в секунду: частые вспышки вредны при фоточувствительности.
      const v = 0.5 + 0.5 * Math.sin(TAU * Math.min(rate * 1.2, 2.5) * t);
      all(hsv(0, 0, v * v)); break;
    }
    case 'jump': all(JUMP_COLORS[Math.floor(ph * 2) % JUMP_COLORS.length]); break;
    case 'fade': all(hsv(ph * 0.2, 1, 1)); break;
    case 'bar': {
      const pos = ((ph * 0.6) % 1) * n;
      for (let i = 0; i < n; i++) {
        const d = (((i - pos) % n) + n) % n;
        out[i] = d < 12 ? scale([0, 80, 255], 1 - d / 12) : [0, 6, 20];
      }
      break;
    }
    default: {                                                   // бегущие огоньки
      const pos = ((ph * 0.5) % 1) * n, gap = n / 3;
      const core = hsv(hue0, 0.9, 1);
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let k = 0; k < 3; k++) {
          const d = (((i - pos - k * gap) % n) + n) % n;
          v = Math.max(v, d < 8 ? 1 - d / 8 : 0);
        }
        out[i] = mix([4, 4, 6], core, v);
      }
    }
  }
  return out;
}

// ---- Модель: что сейчас показывает гирлянда ------------------------------------------
export class PreviewModel {
  constructor() {
    this.power = true;
    this.rgb = [255, 106, 0];
    this.brightness = 100;
    this.effect = null;        // номер встроенного эффекта или null (ровный цвет)
    this.speed = 50;
  }

  apply(bytes) {
    const d = decode(bytes);
    if (!d) return null;
    if (d.kind === 'power') this.power = d.on;
    else if (d.kind === 'color') { this.rgb = d.rgb; this.effect = null; }
    else if (d.kind === 'brightness') this.brightness = d.value;
    else if (d.kind === 'effect') this.effect = d.id;
    else if (d.kind === 'speed') this.speed = d.value;
    return d;
  }

  // n цветов для рисования. Яркость 0 на гирлянде не гасит её, а оставляет тусклое свечение (проверено).
  frame(t, n = LEDS) {
    if (!this.power) return new Array(n).fill([0, 0, 0]);
    const k = Math.max(this.brightness, 3) / 100;
    const base = this.effect === null ? new Array(n).fill(this.rgb) : effectFrame(this.effect, this.speed, t, n);
    return base.map((c) => round(scale(c, k)));
  }

  get note() {
    if (!this.power) return 'Гирлянда выключена';
    if (this.effect !== null) return `Встроенный эффект №${this.effect}: на экране примерный вид, на гирлянде он может отличаться`;
    return 'Так сейчас светится гирлянда';
  }
}

// ---- Мини-превью пресетов и эффектов -------------------------------------------------
// spec: { kind: 'color', rgb } | { kind: 'flow', colors:[hex], fade, hold } | { kind: 'effect', id, speed? }
//     | { kind: 'music', mode, palette:[hex] }. Время сжато: полный круг примерно за 5 секунд.
export function specFrame(spec, t, n = 12) {
  switch (spec.kind) {
    case 'color': return new Array(n).fill(round(spec.rgb));
    case 'effect': return effectFrame(spec.id, spec.speed ?? 55, t, n).map(round);
    case 'flow': {
      const list = spec.colors.map(hexToRgb), m = list.length;
      const pos = (t / 5) * m, i = Math.floor(pos) % m, f = pos - Math.floor(pos);
      const holdFrac = (spec.hold || 0) / ((spec.hold || 0) + (spec.fade || 1));
      const k = f < holdFrac ? 0 : (f - holdFrac) / (1 - holdFrac);
      return new Array(n).fill(round(mix(list[i], list[(i + 1) % m], k)));
    }
    case 'music': {
      const pal = (spec.palette || ['#ff0040', '#00d0ff', '#a000ff', '#ffe000']).map(hexToRgb);
      if (spec.mode === 'effect') return effectFrame(16, 55, t, n).map(round);
      if (spec.mode === 'drift') return new Array(n).fill(round(hsv(t * 0.06, 1, 0.55 + 0.4 * Math.sin(t * 1.3))));
      if (spec.mode === 'spectrum') {
        return Array.from({ length: n }, (_, i) => {
          const band = Math.floor((i / n) * 3), lvl = 0.35 + 0.65 * Math.abs(Math.sin(t * (2.1 + band * 1.3)));
          return round(scale(pal[band % pal.length], lvl));
        });
      }
      // pulse и auto: вспышка в такт, цвет меняется с каждым ударом
      const beat = t * 2, idx = Math.floor(beat), dec = Math.exp(-(beat - idx) * 3.5);
      return new Array(n).fill(round(scale(pal[idx % pal.length], 0.12 + 0.88 * dec)));
    }
    default: return new Array(n).fill([0, 0, 0]);
  }
}

// ---- Рисование (только в браузере) ----------------------------------------------------
// Огоньки идут «змейкой» по rows строкам. off: гирлянда выключена, рисуем только тёмные точки.
export function drawStrip(canvas, leds, { rows = 1 } = {}) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const n = leds.length, cols = Math.ceil(n / rows), px = w / cols, py = h / rows;
  const r = Math.max(1.5, Math.min(px, py) * (rows > 1 ? 0.28 : 0.3));
  const at = (i) => {
    const row = Math.floor(i / cols), c = i % cols;
    return [((row % 2 ? cols - 1 - c : c) + 0.5) * px, (row + 0.5) * py];
  };
  if (rows > 1) {                                  // тонкий «провод» между огоньками
    g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i < n; i++) { const [x, y] = at(i); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
    g.stroke();
  }
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < n; i++) { const [x, y] = at(i); g.beginPath(); g.arc(x, y, r * 0.8, 0, TAU); g.fill(); }
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const [R, G, B] = leds[i];
    if (R + G + B < 12) continue;
    const [x, y] = at(i);
    g.fillStyle = `rgba(${R},${G},${B},0.2)`;
    g.beginPath(); g.arc(x, y, r * 2.4, 0, TAU); g.fill();
    g.fillStyle = `rgb(${R},${G},${B})`;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}
