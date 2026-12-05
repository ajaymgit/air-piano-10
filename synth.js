// Studio Polyphonic Gesture Synthesizer Engine (Web Audio API)
// Supports 6 patches, true ADSR sustain/release, live hand-height filter modulation,
// algorithmic stereo reverb, ping-pong echo delay, compressor, and live waveform analyser.

export class GestureSynth {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.filter = null;
    this.dryGain = null;
    this.reverbGain = null;
    this.delayGain = null;
    this.analyser = null;
    this.activeVoices = new Map(); // slotKey -> { stop() }

    this.patch = "piano";
    this.airFilterEnabled = true;
    this.baseCutoff = 4200;
    this.reverbMix = 0.28;
    this.delayMix = 0.16;
    this.releaseTime = 0.65;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return this.ctx;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ac = new AudioCtx();
    this.ctx = ac;

    // Live resonant low-pass filter (modulated by hand height!)
    this.filter = ac.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = this.baseCutoff;
    this.filter.Q.value = 1.4;

    // Master dynamics & analyser
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;

    this.master = ac.createGain();
    this.master.gain.value = 0.85;

    this.analyser = ac.createAnalyser();
    this.analyser.fftSize = 512;

    // Dry path
    this.dryGain = ac.createGain();
    this.dryGain.gain.value = 0.88;
    this.filter.connect(this.dryGain).connect(comp);

    // Algorithmic Stereo Reverb
    const convolver = ac.createConvolver();
    convolver.buffer = this._createImpulse(ac, 2.1, 2.6);
    this.reverbGain = ac.createGain();
    this.reverbGain.gain.value = this.reverbMix;
    this.filter.connect(convolver).connect(this.reverbGain).connect(comp);

    // Warm Feedback Delay
    const delay = ac.createDelay(1.0);
    delay.delayTime.value = 0.28;
    const feedback = ac.createGain();
    feedback.gain.value = 0.32;
    const delayTone = ac.createBiquadFilter();
    delayTone.type = "lowpass";
    delayTone.frequency.value = 2100;

    this.delayGain = ac.createGain();
    this.delayGain.gain.value = this.delayMix;

    this.filter.connect(delay);
    delay.connect(delayTone).connect(feedback).connect(delay);
    delayTone.connect(this.delayGain).connect(comp);

    comp.connect(this.master).connect(this.analyser).connect(ac.destination);
    return ac;
  }

  _createImpulse(ac, duration, decay) {
    const rate = ac.sampleRate;
    const length = Math.floor(rate * duration);
    const impulse = ac.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  setPatch(name) {
    this.patch = name;
  }

  setReverb(val) {
    this.reverbMix = val;
    if (this.reverbGain && this.ctx) {
      this.reverbGain.gain.setTargetAtTime(val, this.ctx.currentTime, 0.03);
    }
  }

  setDelay(val) {
    this.delayMix = val;
    if (this.delayGain && this.ctx) {
      this.delayGain.gain.setTargetAtTime(val, this.ctx.currentTime, 0.03);
    }
  }

  setRelease(val) {
    this.releaseTime = val;
  }

  setBaseCutoff(hz) {
    this.baseCutoff = hz;
    if (!this.airFilterEnabled && this.filter && this.ctx) {
      this.filter.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.04);
    }
  }

  // normHeight: 0 (bottom of frame, dark/warm) -> 1 (top of frame, bright/open)
  modulateFilterByHeight(normHeight) {
    if (!this.airFilterEnabled || !this.filter || !this.ctx) return;
    const clamped = Math.max(0, Math.min(1, normHeight));
    const targetHz = 380 * Math.pow(24, clamped); // ~380 Hz -> ~9120 Hz
    this.filter.frequency.setTargetAtTime(targetHz, this.ctx.currentTime, 0.06);
  }

  noteOn(slotKey, midi, sustain = true) {
    const ac = this.ensure();
    this.noteOff(slotKey);

    const now = ac.currentTime;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const voiceGain = ac.createGain();
    voiceGain.connect(this.filter);

    const nodes = [];
    let attack = 0.012;
    let decay = 0.35;
    let peak = 0.28;
    let sustainLevel = sustain ? 0.14 : 0.001;

    if (this.patch === "piano") {
      // Warm Grand: triangle fundamental + 2nd harmonic + gentle 3rd shimmer
      const o1 = ac.createOscillator();
      const o2 = ac.createOscillator();
      const o3 = ac.createOscillator();
      o1.type = "triangle"; o1.frequency.value = freq;
      o2.type = "sine"; o2.frequency.value = freq * 2;
      o3.type = "sine"; o3.frequency.value = freq * 3;

      const g2 = ac.createGain(); g2.gain.value = 0.25;
      const g3 = ac.createGain(); g3.gain.value = 0.07;
      o1.connect(voiceGain);
      o2.connect(g2).connect(voiceGain);
      o3.connect(g3).connect(voiceGain);
      nodes.push(o1, o2, o3);
      attack = 0.008; decay = 0.45; peak = 0.30; sustainLevel = sustain ? 0.11 : 0.001;
    } else if (this.patch === "ep") {
      // Lo-Fi Rhodes FM tine + subtle chorus detune
      const carrier = ac.createOscillator();
      const carrier2 = ac.createOscillator();
      const mod = ac.createOscillator();
      const modGain = ac.createGain();

      carrier.type = "sine"; carrier.frequency.value = freq;
      carrier2.type = "sine"; carrier2.frequency.value = freq * 1.0025;
      mod.type = "sine"; mod.frequency.value = freq * 4;
      modGain.gain.setValueAtTime(freq * 0.38, now);
      modGain.gain.exponentialRampToValueAtTime(1.5, now + 0.35);

      mod.connect(modGain).connect(carrier.frequency);
      const g2 = ac.createGain(); g2.gain.value = 0.4;
      carrier.connect(voiceGain);
      carrier2.connect(g2).connect(voiceGain);
      nodes.push(carrier, carrier2, mod);
      attack = 0.01; decay = 0.5; peak = 0.25; sustainLevel = sustain ? 0.12 : 0.001;
    } else if (this.patch === "pad") {
      // Lush 3-oscillator detuned analog pad
      [-7, 0, 7].forEach((cents) => {
        const osc = ac.createOscillator();
        osc.type = cents === 0 ? "triangle" : "sawtooth";
        osc.frequency.value = freq;
        osc.detune.value = cents;
        const g = ac.createGain();
        g.gain.value = cents === 0 ? 0.55 : 0.22;
        osc.connect(g).connect(voiceGain);
        nodes.push(osc);
      });
      attack = 0.14; decay = 0.4; peak = 0.22; sustainLevel = sustain ? 0.18 : 0.001;
    } else if (this.patch === "pluck") {
      // Snappy Cyber Pluck with per-voice resonant filter sweep
      const vf = ac.createBiquadFilter();
      vf.type = "lowpass";
      vf.Q.value = 4.2;
      vf.frequency.setValueAtTime(Math.min(freq * 9, 6800), now);
      vf.frequency.exponentialRampToValueAtTime(Math.max(freq * 1.2, 240), now + 0.26);
      vf.connect(voiceGain);

      const o1 = ac.createOscillator();
      const o2 = ac.createOscillator();
      o1.type = "sawtooth"; o1.frequency.value = freq;
      o2.type = "square"; o2.frequency.value = freq * 0.997;
      const g2 = ac.createGain(); g2.gain.value = 0.35;
      o1.connect(vf);
      o2.connect(g2).connect(vf);
      nodes.push(o1, o2);
      attack = 0.005; decay = 0.28; peak = 0.24; sustainLevel = sustain ? 0.05 : 0.001;
    } else if (this.patch === "bell") {
      // Dreamy Celesta / Music Box
      [1, 2.756, 5.404].forEach((ratio, idx) => {
        const osc = ac.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq * ratio;
        const g = ac.createGain();
        g.gain.value = idx === 0 ? 0.8 : idx === 1 ? 0.18 : 0.06;
        osc.connect(g).connect(voiceGain);
        nodes.push(osc);
      });
      attack = 0.004; decay = 0.7; peak = 0.26; sustainLevel = 0.001;
    } else {
      // Punchy 808 Sub Bass
      const o1 = ac.createOscillator();
      const o2 = ac.createOscillator();
      o1.type = "sine";
      o1.frequency.setValueAtTime(freq * 1.35, now);
      o1.frequency.exponentialRampToValueAtTime(freq * 0.5, now + 0.045);
      o2.type = "triangle";
      o2.frequency.value = freq * 0.5;
      const g2 = ac.createGain(); g2.gain.value = 0.35;
      o1.connect(voiceGain);
      o2.connect(g2).connect(voiceGain);
      nodes.push(o1, o2);
      attack = 0.006; decay = 0.45; peak = 0.34; sustainLevel = sustain ? 0.16 : 0.001;
    }

    voiceGain.gain.setValueAtTime(0.0008, now);
    voiceGain.gain.linearRampToValueAtTime(peak, now + attack);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.001, sustainLevel), now + attack + decay);

    nodes.forEach((n) => n.start(now));

    let released = false;
    const stop = () => {
      if (released) return;
      released = true;
      const t = ac.currentTime;
      const rel = Math.max(0.08, this.releaseTime);
      voiceGain.gain.cancelScheduledValues(t);
      voiceGain.gain.setValueAtTime(Math.max(0.001, voiceGain.gain.value), t);
      voiceGain.gain.exponentialRampToValueAtTime(0.0006, t + rel);
      nodes.forEach((n) => {
        try { n.stop(t + rel + 0.04); } catch {}
      });
    };

    if (!sustain) {
      setTimeout(stop, Math.max(220, (attack + decay) * 1000));
    } else {
      this.activeVoices.set(slotKey, { stop });
    }
  }

  noteOff(slotKey) {
    const v = this.activeVoices.get(slotKey);
    if (v) {
      v.stop();
      this.activeVoices.delete(slotKey);
    }
  }

  releaseAll() {
    for (const [k, v] of this.activeVoices.entries()) {
      v.stop();
      this.activeVoices.delete(k);
    }
  }

  drawWaveform(canvasEl) {
    if (!canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (canvasEl.width !== Math.round(rect.width * dpr) || canvasEl.height !== Math.round(rect.height * dpr)) {
      canvasEl.width = Math.round(rect.width * dpr);
      canvasEl.height = Math.round(rect.height * dpr);
    }
    const c = canvasEl.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = rect.width, H = rect.height;
    c.clearRect(0, 0, W, H);

    c.strokeStyle = "#dfd8cc";
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, H / 2);
    c.lineTo(W, H / 2);
    c.stroke();

    if (!this.analyser) return;
    const buf = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(buf);

    c.strokeStyle = "#5ea88a";
    c.lineWidth = 2;
    c.beginPath();
    const step = W / buf.length;
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128;
      const x = i * step;
      const y = H / 2 + v * (H * 0.44);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }
}
