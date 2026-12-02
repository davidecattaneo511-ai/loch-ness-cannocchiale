// Sintetizzatore Web Audio per versi realistici di gabbiano + brezza notturna sul Loch Ness
// Zero file audio esterni richiesti, 100% compatibile con GitHub Pages

export class LochAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.reverbSend = null;
    this.ambienceGain = null;
    this.enabled = true;
    this.unlocked = false;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.85 : 0.0;
      this.masterGain.connect(this.ctx.destination);

      // Leggero eco notturno sull'acqua del lago
      const delay = this.ctx.createDelay(0.6);
      delay.delayTime.value = 0.21;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.24;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1350;

      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.35;
      this.reverbSend.connect(delay);
      delay.connect(lp);
      lp.connect(fb);
      fb.connect(delay);
      lp.connect(this.masterGain);

      this._startNightAmbience();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return true;
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.enabled ? 0.85 : 0.0, now, 0.08);
  }

  _startNightAmbience() {
    // Sottile brezza notturna / sciabordio tenue sul lago
    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.015) * 0.25;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.7;

    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.gain.value = 0.09;

    src.connect(filter);
    filter.connect(this.ambienceGain);
    this.ambienceGain.connect(this.masterGain);
    src.start();
  }

  // Emette una sequenza di 1-3 versi da gabbiano con panning stereo legato alla direzione
  playSeagullSequence(pan = 0, distanceNorm = 0.5) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;

    const count = Math.random() < 0.55 ? 2 : (Math.random() < 0.7 ? 3 : 1);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const dur = 0.28 + Math.random() * 0.16;
      const pitchScale = 0.92 + Math.random() * 0.20 - i * 0.04;
      const vol = (0.24 - distanceNorm * 0.12) * (1.0 - i * 0.16);
      this._triggerSingleCry(this.ctx.currentTime + offset, dur, pitchScale, Math.max(0.05, vol), pan);
      offset += dur + 0.11 + Math.random() * 0.09;
    }
  }

  _triggerSingleCry(t0, dur, pitchScale, volume, panVal) {
    const ctx = this.ctx;

    // Oscillatore principale (timbro nasale da gabbiano) + modulazione rauca
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';

    // Modulatore FM leggero per la tipica vibrazione stridula del gabbiano
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 26 + Math.random() * 10;
    lfoGain.gain.value = 32 * pitchScale;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);

    const fPeak = (1420 + Math.random() * 260) * pitchScale;
    const fStart = fPeak * 0.64;
    const fEnd = fPeak * 0.48;

    osc1.frequency.setValueAtTime(fStart, t0);
    osc1.frequency.exponentialRampToValueAtTime(fPeak, t0 + 0.055);
    osc1.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);

    osc2.frequency.setValueAtTime(fStart * 2.01, t0);
    osc2.frequency.exponentialRampToValueAtTime(fPeak * 2.01, t0 + 0.055);
    osc2.frequency.exponentialRampToValueAtTime(fEnd * 1.98, t0 + dur);

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = 0.32;

    // Formante nasale risonante
    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.Q.value = 4.2;
    formant.frequency.setValueAtTime(1650 * pitchScale, t0);
    formant.frequency.exponentialRampToValueAtTime(1050 * pitchScale, t0 + dur);

    // Leggera componente d'aria / soffio
    const noiseLen = Math.floor(ctx.sampleRate * dur);
    const nBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nData = nBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) nData[i] = Math.random() * 2 - 1;
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = nBuf;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.14;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(volume, t0 + 0.035);
    env.gain.setValueAtTime(volume * 0.88, t0 + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    let outNode = env;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.9, Math.min(0.9, panVal));
      env.connect(panner);
      outNode = panner;
    }

    osc1.connect(formant);
    osc2.connect(osc2Gain);
    osc2Gain.connect(formant);
    noiseSrc.connect(noiseGain);
    noiseGain.connect(formant);
    formant.connect(env);

    outNode.connect(this.masterGain);
    outNode.connect(this.reverbSend);

    osc1.start(t0);
    osc2.start(t0);
    lfo.start(t0);
    noiseSrc.start(t0);

    const stopAt = t0 + dur + 0.03;
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    lfo.stop(stopAt);
    noiseSrc.stop(stopAt);
  }
}
