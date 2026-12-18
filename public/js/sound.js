class WorldSoundFx {
  constructor() {
    this.muted = false;
    this.ctx = null;
  }

  ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, dur = 0.12, type = 'sine', gainVal = 0.14, slideTo = null, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(25, slideTo), now + dur);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  noiseBurst(dur = 0.14, gainVal = 0.22, lowpassHz = 1200) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bufSize = Math.max(256, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i += 1) {
      ch[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = lowpassHz;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainVal, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  playPunch() {
    this.noiseBurst(0.09, 0.2, 700);
    this.tone(180, 0.09, 'triangle', 0.14, 70);
  }

  playGlock() {
    this.noiseBurst(0.11, 0.26, 2800);
    this.tone(440, 0.07, 'square', 0.11, 110);
  }

  playAk47() {
    this.noiseBurst(0.09, 0.24, 2100);
    this.tone(260, 0.06, 'sawtooth', 0.12, 85);
  }

  playTankCannon() {
    this.noiseBurst(0.45, 0.38, 420);
    this.tone(125, 0.38, 'sawtooth', 0.24, 32);
  }

  playExplosion() {
    this.noiseBurst(0.55, 0.42, 650);
    this.tone(95, 0.45, 'triangle', 0.25, 28);
  }

  playJump() {
    this.tone(260, 0.14, 'sine', 0.12, 520);
  }

  playCarEnter() {
    this.tone(180, 0.15, 'sawtooth', 0.1, 310);
  }

  playHorn() {
    this.tone(392, 0.18, 'sawtooth', 0.13);
    this.tone(494, 0.18, 'sawtooth', 0.11);
  }

  playPickup() {
    this.tone(740, 0.09, 'triangle', 0.14, 1180);
  }

  playMissionWin() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.16, null, i * 0.1));
  }
}

export const soundFx = new WorldSoundFx();
