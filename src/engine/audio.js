/**
 * Spatial Pastoral BGM Engine (lazy-loaded MP3s in ./assets/bgm/) +
 * Zero-Latency Web Audio Procedural SFX for Tilling, Harvesting, Mining, Building & Selling.
 */
const TRACK_DEFS = {
  meadow: {
    src: './assets/bgm/Where_the_Mist_Meets_Earth.mp3',
    title: 'Where the Mist Meets Earth',
    fadeSpeed: 0.42,
  },
  pond: {
    src: './assets/bgm/By_the_Shallow_Pond.mp3',
    title: 'By the Shallow Pond',
    fadeSpeed: 0.42,
  },
  cliffs: {
    src: './assets/bgm/Before_the_Great_Silence.mp3',
    title: 'Before the Great Silence',
    fadeSpeed: 0.4,
  },
  roots: {
    src: './assets/bgm/Where_the_Roots_Sleep.mp3',
    title: 'Where the Roots Sleep',
    fadeSpeed: 0.42,
  },
  canyon: {
    src: './assets/bgm/Copper_Canyon_Path.mp3',
    title: 'Copper Canyon Path',
    fadeSpeed: 0.42,
  },
};

export class AudioManager {
  constructor() {
    this.tracks = {};
    this.targetTrack = 'meadow';
    this.masterVolume = 0.42;
    this.sfxVolume = 0.8;
    this.muted = false;
    this.unlocked = false;

    this.ctx = null;
    this.noiseBuffer = null;

    for (const [key, def] of Object.entries(TRACK_DEFS)) {
      this.tracks[key] = {
        src: def.src,
        title: def.title,
        fadeSpeed: def.fadeSpeed,
        audio: null,
        currentGain: 0,
      };
    }
  }

  _ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const len = this.ctx.sampleRate * 1.0;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let s = 2463534242;
      for (let i = 0; i < len; i++) {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        data[i] = ((s >>> 0) / 4294967296) * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  _playTone(freqStart, freqEnd, duration, type = 'sine', gainPeak = 0.22, delay = 0) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(
      Math.min(0.85, gainPeak * this.sfxVolume),
      t0 + Math.min(0.014, duration * 0.22)
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _playNoise(duration, filterType, freqStart, freqEnd, gainPeak = 0.22, q = 1.4, delay = 0) {
    const ctx = this._ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, t0);
    filter.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(
      Math.min(0.85, gainPeak * this.sfxVolume),
      t0 + Math.min(0.012, duration * 0.25)
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  playTill() {
    this._playNoise(0.14, 'lowpass', 680, 210, 0.36, 1.1);
    this._playTone(165, 95, 0.11, 'triangle', 0.24);
  }

  playPlant() {
    this._playTone(380, 560, 0.09, 'sine', 0.18);
    this._playNoise(0.07, 'bandpass', 1100, 620, 0.15, 1.6, 0.02);
  }

  playHarvest() {
    this._playNoise(0.12, 'bandpass', 1800, 680, 0.28, 2.0);
    this._playTone(523.25, 783.99, 0.14, 'triangle', 0.22);
    this._playTone(783.99, 1046.5, 0.16, 'sine', 0.18, 0.05);
  }

  playMine(broken = false) {
    this._playTone(broken ? 320 : 480, broken ? 110 : 220, broken ? 0.18 : 0.1, 'triangle', 0.34);
    this._playNoise(0.09, 'highpass', 1700, 900, 0.26, 1.2);
    if (broken) this._playTone(659.25, 987.77, 0.18, 'sine', 0.2, 0.05);
  }

  playChop(felled = false) {
    this._playTone(felled ? 180 : 240, felled ? 72 : 118, felled ? 0.22 : 0.1, 'triangle', 0.36);
    this._playNoise(felled ? 0.22 : 0.08, 'bandpass', felled ? 620 : 940, felled ? 180 : 380, felled ? 0.34 : 0.24, 1.2);
    if (felled) {
      this._playTone(135, 62, 0.28, 'sine', 0.26, 0.08);
      this._playTone(523.25, 659.25, 0.14, 'sine', 0.15, 0.12);
    }
  }

  playBuild() {
    this._playTone(230, 140, 0.09, 'triangle', 0.28);
    this._playTone(440, 520, 0.08, 'sine', 0.14, 0.04);
  }

  playDemolish() {
    this._playNoise(0.13, 'bandpass', 820, 300, 0.28, 1.2);
    this._playTone(220, 120, 0.12, 'triangle', 0.2);
  }

  playCoin() {
    this._playTone(987.77, 1318.51, 0.14, 'sine', 0.22);
    this._playTone(1318.51, 1567.98, 0.2, 'triangle', 0.2, 0.06);
  }

  playSleep() {
    [392.0, 440.0, 523.25, 659.25].forEach((f, i) => {
      this._playTone(f, f, 0.52, 'sine', 0.18, i * 0.11);
    });
  }

  playJump() {
    this._playTone(200, 360, 0.1, 'sine', 0.13);
  }

  playError() {
    this._playTone(180, 135, 0.11, 'sawtooth', 0.12);
  }

  playUiClick() {
    this._playTone(660, 520, 0.045, 'triangle', 0.12);
  }

  playCast() {
    this._playNoise(0.18, 'bandpass', 950, 260, 0.22, 1.5);
    this._playTone(280, 520, 0.12, 'sine', 0.14);
    this._playTone(420, 180, 0.16, 'sine', 0.16, 0.12);
  }

  playBite() {
    this._playNoise(0.11, 'bandpass', 1500, 620, 0.25, 1.3);
    this._playTone(740, 980, 0.11, 'triangle', 0.22);
    this._playTone(980, 1180, 0.12, 'sine', 0.18, 0.08);
  }

  playPerfectCatch() {
    this._playTone(659.25, 880.0, 0.13, 'triangle', 0.24);
    this._playTone(880.0, 1174.66, 0.16, 'sine', 0.22, 0.06);
    this._playTone(1318.51, 1567.98, 0.24, 'triangle', 0.2, 0.12);
  }

  playPickup(comboIdx = 0) {
    // Gentle ascending marimba-like pop when 3D harvest drops magnet into player
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const f = pentatonic[Math.max(0, comboIdx) % pentatonic.length];
    this._playTone(f * 0.96, f * 1.06, 0.085, 'sine', 0.14);
    this._playTone(f * 1.5, f * 1.52, 0.055, 'triangle', 0.07, 0.015);
  }

  // ===== Lazy-Loaded MP3 BGM Crossfade =====
  _ensureAudio(key) {
    const entry = this.tracks[key];
    if (!entry) return null;
    if (!entry.audio) {
      const audio = new Audio(entry.src);
      audio.loop = true;
      audio.preload = 'none';
      audio.volume = 0;
      entry.audio = audio;
    }
    return entry;
  }

  unlockAndStart() {
    this._ensureContext();
    if (this.unlocked) return;
    this.unlocked = true;
    if (!this.muted) {
      const active = this._ensureAudio(this.targetTrack);
      if (active?.audio) {
        const p = active.audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            this.unlocked = false;
          });
        }
      }
    }
  }

  setTargetTrack(trackKey) {
    const valid = TRACK_DEFS[trackKey] ? trackKey : 'meadow';
    if (this.targetTrack === valid) return;
    this.targetTrack = valid;
    if (this.unlocked && !this.muted) {
      const t = this._ensureAudio(valid);
      if (t?.audio && t.audio.paused) {
        t.audio.play().catch(() => {});
      }
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (!this.muted) {
      this.unlocked = true;
      this._ensureContext();
      const t = this._ensureAudio(this.targetTrack);
      if (t?.audio && t.audio.paused) {
        t.audio.play().catch(() => {});
      }
    }
    return this.muted;
  }

  getCurrentTrackLabel() {
    if (this.muted) return 'BGM 음소거';
    if (!this.unlocked) return 'BGM 대기 (클릭 시작)';
    return TRACK_DEFS[this.targetTrack]?.title || '';
  }

  update(dt) {
    if (!this.unlocked) return;
    const speed = TRACK_DEFS[this.targetTrack]?.fadeSpeed || 0.42;

    for (const [key, entry] of Object.entries(this.tracks)) {
      if (!entry.audio && key !== this.targetTrack) continue;
      if (key === this.targetTrack && !this.muted) this._ensureAudio(key);
      if (!entry.audio) continue;

      const goal = !this.muted && key === this.targetTrack ? 1 : 0;
      if (entry.currentGain < goal) {
        entry.currentGain = Math.min(goal, entry.currentGain + speed * dt);
      } else if (entry.currentGain > goal) {
        entry.currentGain = Math.max(goal, entry.currentGain - speed * dt);
      }

      entry.audio.volume = Math.max(0, Math.min(1, entry.currentGain * this.masterVolume));
      if (entry.currentGain <= 0.001 && !entry.audio.paused) {
        entry.audio.pause();
      } else if (entry.currentGain > 0.001 && entry.audio.paused && !this.muted) {
        entry.audio.play().catch(() => {});
      }
    }
  }
}
