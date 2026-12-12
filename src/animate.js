// Переливы: телефон сам считает промежуточные цвета и шлёт их всей гирлянде.
// (Отдельные пиксели контроллер не умеет — см. docs/protocol.md.)

export function hexToRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function lerpRgb(a, b, t) {
  const k = Math.max(0, Math.min(1, t));
  return a.map((v, i) => Math.round(v + (b[i] - v) * k));
}

// Цвет в момент timeSec для списка цветов: каждый цвет держится hold секунд,
// затем за fade секунд плавно переходит в следующий; после последнего — снова первый.
export function colorAt(colors, fade, hold, timeSec) {
  const rgb = colors.map((c) => (Array.isArray(c) ? c : hexToRgb(c)));
  if (rgb.length === 0) return [0, 0, 0];
  if (rgb.length === 1) return rgb[0];
  const period = Math.max(0, hold) + Math.max(0.05, fade);
  const t = ((timeSec % (period * rgb.length)) + period * rgb.length) % (period * rgb.length);
  const i = Math.floor(t / period);
  const within = t - i * period;
  if (within < hold) return rgb[i];
  return lerpRgb(rgb[i], rgb[(i + 1) % rgb.length], (within - hold) / Math.max(0.05, fade));
}

export class Transition {
  constructor(onColor) {
    this.onColor = onColor;
    this.timer = null;
    this.last = null;
  }

  get running() { return this.timer !== null; }

  start({ colors, fade = 3, hold = 1, fps = 12 }) {
    this.stop();
    if (!colors || colors.length < 2) throw new Error('нужно хотя бы два цвета');
    const t0 = performance.now();
    const tick = () => {
      const c = colorAt(colors, fade, hold, (performance.now() - t0) / 1000);
      const key = c.join(',');
      if (key !== this.last) { this.last = key; this.onColor(c); }
    };
    tick();
    this.timer = setInterval(tick, Math.round(1000 / fps));
  }

  stop() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.last = null;
  }
}
