// Микрофон телефона → нормированные уровни для MusicEngine.
// Звук других приложений (Spotify) из браузера и обычного Android-приложения получить нельзя,
// поэтому «Светляк» слушает музыку через микрофон: она должна играть через динамик.
import { bandEnergies, Normalizer } from './music.js';

export class MicAnalyser {
  async start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
      throw new Error('микрофон недоступен в этом браузере');
    // Без обработки голоса: нам нужен «сырой» звук, а не подавление шума и выравнивание громкости.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    await this.ctx.resume();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.2;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -20;
    this.ctx.createMediaStreamSource(this.stream).connect(this.analyser);
    this.data = new Uint8Array(this.analyser.frequencyBinCount);
    this.norm = { bass: new Normalizer(), mid: new Normalizer(), treble: new Normalizer(), total: new Normalizer() };
    this.lastRead = null;
  }

  read(now) {
    const dt = this.lastRead === null ? 0.025 : Math.min(0.25, Math.max(0.001, (now - this.lastRead) / 1000));
    this.lastRead = now;
    this.analyser.getByteFrequencyData(this.data);
    const raw = bandEnergies(this.data, this.ctx.sampleRate);
    return {
      bass: this.norm.bass.step(raw.bass, dt), mid: this.norm.mid.step(raw.mid, dt),
      treble: this.norm.treble.step(raw.treble, dt), total: this.norm.total.step(raw.total, dt),
      centroid: raw.centroid,
    };
  }

  stop() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx) this.ctx.close().catch(() => {});
    this.stream = this.ctx = this.analyser = null;
  }
}
