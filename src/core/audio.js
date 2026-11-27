/**
 * 音频引擎
 * ------------------------------------------------------------------
 * 双通道设计，保证「有资源用资源，没资源也能响」：
 *   1) 优先加载 assets/audio/*.wav（15 个音效 + 4 段 BGM，由 tools/gen_audio.py 程序合成）；
 *   2) 加载失败（file:// 直开、资源缺失）→ 自动退回 WebAudio 实时合成，功能不缺失。
 *
 * 摩托车特有部分：
 *   - engine_loop 是**持续音**：startEngine() 起循环，setEngine(rpm, load) 用播放速率表转速，
 *     没有 wav 时用「锯齿 + 低通噪声」实时合成同款引擎声，保证任何环境都有引擎 roar。
 *   - 所有播放都必须经过 unlock()（浏览器要求首次用户手势后才能出声）。
 */

const SFX_KEYS = [
  "engine_loop", "nitro", "crash", "wipeout", "scrape", "nearmiss",
  "coin", "pickup_nitro", "repair", "horn", "checkpoint",
  "countdown", "ui_click", "ui_buy", "boss_slam"
];

const BGM_KEYS = ["bgm_menu", "bgm_race", "bgm_boss", "bgm_victory"];

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor(opts) {
    this.basePath = (opts && opts.basePath) || "assets/audio/";
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.buffers = new Map();
    this.muted = false;
    this.musicName = null;
    this._musicSrc = null;
    this._musicTimer = null;
    this._procedural = null;
    this._lastPlay = Object.create(null);
    this.loadedCount = 0;
    this.totalCount = SFX_KEYS.length + BGM_KEYS.length;

    /* 引擎循环状态 */
    this._eng = null; // { src, gain, filter, osc? }
    this._engRpm = 0;
    this._engLoad = 0;
    this._engTarget = 0;
  }

  /* ------------------------------ 基础 ------------------------------ */
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.9;
      this.sfxBus.connect(this.master);

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.3;
      this.musicBus.connect(this.master);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  unlock() {
    this.ensure();
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
    }
    if (this._eng) {
      this._eng.gain.gain.setTargetAtTime(m ? 0 : this._engLevel(), this.ctx.currentTime, 0.08);
    }
  }

  /** 预加载 WAV；失败的静默跳过（后续走合成兜底） */
  async preload(onProgress) {
    this.ensure();
    const keys = SFX_KEYS.concat(BGM_KEYS);
    let done = 0;
    await Promise.all(
      keys.map(async (key) => {
        try {
          const res = await fetch(this.basePath + key + ".wav", { cache: "force-cache" });
          if (!res.ok) throw new Error("http " + res.status);
          const buf = await res.arrayBuffer();
          const audio = await this.ctx.decodeAudioData(buf);
          this.buffers.set(key, audio);
          this.loadedCount++;
        } catch (e) {
          /* 走合成兜底 */
        } finally {
          done++;
          if (onProgress) onProgress(done, keys.length);
        }
      })
    );
    return this.loadedCount;
  }

  /* ------------------------------ 一次性播放 ------------------------------ */
  play(name, opts) {
    const o = opts || {};
    if (!this.ctx) return;
    if (this.muted && !o.force) return;
    // 同名音效 30ms 内不叠加（连击刷屏时避免爆音）
    const now = performance.now();
    const minGap = o.minGap != null ? o.minGap : 28;
    if (this._lastPlay[name] && now - this._lastPlay[name] < minGap) return;
    this._lastPlay[name] = now;

    const buf = this.buffers.get(name);
    if (buf) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = o.rate || 1;
      const g = this.ctx.createGain();
      g.gain.value = o.vol == null ? 1 : o.vol;
      src.connect(g);
      g.connect(this.sfxBus);
      src.start();
      return;
    }
    this._synth(name, o);
  }

  /* ------------------------------ 引擎循环 ------------------------------ */
  _engLevel() {
    return this.muted ? 0 : 0.26;
  }

  startEngine() {
    if (!this.ctx || this._eng) return;
    const buf = this.buffers.get("engine_loop");
    if (buf) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = this._engLevel();
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 2600;
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      src.start();
      this._eng = { src, gain: g, filter: f, mode: "sample" };
    } else {
      // 合成兜底：两路振荡器（基频 + 失谐）+ 噪声环
      const g = this.ctx.createGain();
      g.gain.value = this._engLevel() * 0.7;
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 1800;
      f.Q.value = 3;
      const o1 = this.ctx.createOscillator();
      o1.type = "sawtooth";
      o1.frequency.value = 60;
      const o2 = this.ctx.createOscillator();
      o2.type = "square";
      o2.frequency.value = 61.5;
      o2.detune.value = -14;
      const og = this.ctx.createGain();
      og.gain.value = 0.5;
      o1.connect(og);
      o2.connect(og);
      og.connect(f);
      f.connect(g);
      g.connect(this.sfxBus);
      o1.start();
      o2.start();
      this._eng = { osc: [o1, o2], gain: g, filter: f, oscGain: og, mode: "synth" };
    }
    this.setEngine(this._engRpm, this._engLoad);
  }

  stopEngine() {
    if (!this._eng) return;
    const e = this._eng;
    this._eng = null;
    try {
      e.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      setTimeout(() => {
        try {
          if (e.src) e.src.stop();
          if (e.osc) e.osc.forEach((o) => o.stop());
        } catch (err) { /* ignore */ }
      }, 220);
    } catch (err) { /* ignore */ }
  }

  /**
   * rpm 0..1（转速比例），load 0..1（油门开度）
   * 采样模式 → playbackRate；合成模式 → 振荡器频率 + 低通
   */
  setEngine(rpm, load) {
    this._engRpm = Math.max(0, Math.min(1.4, rpm || 0));
    this._engLoad = Math.max(0, Math.min(1, load || 0));
    if (!this._eng || !this.ctx) return;
    const t = this.ctx.currentTime;
    const r = this._engRpm;
    const base = 0.55 + r * 1.25 + this._engLoad * 0.12;
    if (this._eng.mode === "sample") {
      try {
        this._eng.src.playbackRate.setTargetAtTime(base, t, 0.06);
      } catch (e) { /* ignore */ }
      this._eng.filter.frequency.setTargetAtTime(1500 + r * 3400 + this._engLoad * 600, t, 0.08);
      const level = this._engLevel() * (0.5 + 0.5 * Math.min(1, r + 0.12));
      this._eng.gain.gain.setTargetAtTime(this.muted ? 0 : level, t, 0.08);
    } else {
      const f0 = 42 + r * 118 + this._engLoad * 12;
      this._eng.osc[0].frequency.setTargetAtTime(f0, t, 0.05);
      this._eng.osc[1].frequency.setTargetAtTime(f0 * 1.51, t, 0.05);
      this._eng.filter.frequency.setTargetAtTime(700 + r * 2600, t, 0.08);
      const level = this._engLevel() * (0.42 + 0.5 * Math.min(1, r + 0.1));
      this._eng.gain.gain.setTargetAtTime(this.muted ? 0 : level, t, 0.08);
    }
  }

  /* ------------------------------ BGM ------------------------------ */
  playMusic(name, opts) {
    if (!this.ctx) return;
    if (this.musicName === name && (this._musicSrc || this._musicTimer)) return;
    this.stopMusic(true);
    this.musicName = name;

    const buf = this.buffers.get(name);
    if (buf) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(1, this.ctx.currentTime, 0.35);
      src.connect(g);
      g.connect(this.musicBus);
      src.start();
      this._musicSrc = src;
      this._musicGain = g;
      return;
    }
    this._startProcedural(name);
  }

  stopMusic(immediate) {
    if (this._musicSrc) {
      try {
        if (this._musicGain) {
          this._musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
        }
        const src = this._musicSrc;
        setTimeout(() => {
          try { src.stop(); } catch (e) { /* ignore */ }
        }, immediate ? 0 : 400);
      } catch (e) { /* ignore */ }
      this._musicSrc = null;
      this._musicGain = null;
    }
    if (this._musicTimer) {
      clearInterval(this._musicTimer);
      this._musicTimer = null;
    }
    this._procedural = null;
    this.musicName = null;
  }

  /* -------------------- 合成兜底：一次性音效 -------------------- */
  _env(gainNode, t, peak, dur, attack) {
    const g = gainNode.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + (attack || 0.008));
    g.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  _tone(freqA, freqB, dur, type, vol, when) {
    const ctx = this.ctx;
    const t = when || ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freqA, t);
    if (freqB && freqB !== freqA) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqB), t + dur);
    this._env(g, t, vol == null ? 0.2 : vol, dur);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    return { osc, g, t, dur };
  }

  _noise(dur, vol, hp, when, lp) {
    const ctx = this.ctx;
    const t = when || ctx.currentTime;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    this._env(g, t, vol == null ? 0.2 : vol, dur, 0.004);
    let node = src;
    if (hp) {
      const f = ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = hp;
      src.connect(f);
      node = f;
    }
    if (lp) {
      const f2 = ctx.createBiquadFilter();
      f2.type = "lowpass";
      f2.frequency.value = lp;
      node.connect(f2);
      node = f2;
    }
    node.connect(g);
    g.connect(this.sfxBus);
    src.start(t);
    return src;
  }

  _synth(name, opts) {
    const v = (opts && opts.vol) || 1;
    const r = (opts && opts.rate) || 1;
    switch (name) {
      case "engine_loop":
        // 循环音不走这里（startEngine 有专门分支）
        this._tone(70 * r, 90, 0.2, "sawtooth", 0.12 * v);
        break;
      case "nitro":
        this._noise(0.55, 0.2 * v, 900, null, 9000);
        this._tone(240 * r, 1500, 0.42, "sawtooth", 0.13 * v);
        break;
      case "crash":
        this._tone(150, 48, 0.3, "sine", 0.3 * v);
        this._noise(0.26, 0.26 * v, 400, null, 5200);
        this._noise(0.12, 0.18 * v, 2600);
        break;
      case "wipeout":
        this._tone(210, 40, 0.6, "sawtooth", 0.26 * v);
        this._noise(0.8, 0.2 * v, 300, null, 4200);
        setTimeout(() => this.ctx && this._noise(0.5, 0.14 * v, 1800), 180);
        break;
      case "scrape":
        this._noise(0.3, 0.18 * v, 1500, null, 8000);
        this._tone(1300 * r, 900, 0.28, "sawtooth", 0.06 * v);
        break;
      case "nearmiss":
        this._tone(880 * r, 1500, 0.14, "triangle", 0.12 * v);
        this._noise(0.16, 0.1 * v, 2200);
        break;
      case "coin":
        this._tone(1180, 1180, 0.06, "square", 0.1 * v);
        setTimeout(() => this.ctx && this._tone(1760, 1760, 0.09, "square", 0.09 * v), 55);
        break;
      case "pickup_nitro":
        this._tone(520 * r, 1040, 0.18, "sine", 0.14 * v);
        setTimeout(() => this.ctx && this._noise(0.22, 0.12 * v, 1200), 60);
        break;
      case "repair":
        [0, 90, 180].forEach((d, i) => {
          setTimeout(() => this.ctx && this._tone([440, 554, 659][i], 0, 0.18, "triangle", 0.12 * v), d);
        });
        break;
      case "horn":
        this._tone(370, 370, 0.36, "square", 0.11 * v);
        this._tone(466, 466, 0.36, "square", 0.09 * v);
        break;
      case "checkpoint":
        this._tone(660 * r, 990, 0.22, "triangle", 0.16 * v);
        setTimeout(() => this.ctx && this._tone(990, 1320, 0.2, "triangle", 0.12 * v), 110);
        break;
      case "countdown":
        this._tone(520, 520, 0.16, "square", 0.14 * v);
        break;
      case "boss_slam":
        this._tone(90, 34, 0.7, "sine", 0.34 * v);
        this._noise(0.5, 0.24 * v, 120, null, 2600);
        break;
      case "ui_click":
        this._tone(760, 980, 0.05, "square", 0.08 * v);
        break;
      case "ui_buy":
        [0, 80, 160].forEach((d, i) => {
          setTimeout(() => this.ctx && this._tone([700, 900, 1200][i], 0, 0.12, "square", 0.1 * v), d);
        });
        break;
      default:
        this._tone(440, 440, 0.06, "triangle", 0.08 * v);
    }
  }

  /* -------------------- 合成兜底：BGM 小片段 -------------------- */
  _startProcedural(name) {
    const ctx = this.ctx;
    const patterns = {
      bgm_menu: {
        bpm: 96, bass: [45, 45, 48, 43], arp: [69, 72, 76, 72], type: "triangle",
        drums: [1, 0, 0, 0, 0, 0, 1, 0]
      },
      bgm_race: {
        bpm: 152, bass: [40, 40, 43, 45], arp: [64, 67, 71, 74], type: "sawtooth",
        drums: [1, 0, 1, 1, 1, 0, 1, 1]
      },
      bgm_boss: {
        bpm: 168, bass: [38, 38, 41, 36], arp: [62, 65, 69, 74], type: "square",
        drums: [1, 1, 0, 1, 1, 1, 1, 0]
      },
      bgm_victory: {
        bpm: 108, bass: [48, 48, 52, 55], arp: [72, 76, 79, 84], type: "triangle",
        drums: [1, 0, 0, 1, 0, 0, 1, 0]
      }
    };
    const p = patterns[name] || patterns.bgm_menu;
    const stepDur = 60 / p.bpm / 2;
    let nextTime = ctx.currentTime + 0.12;
    let step = 0;
    const schedule = () => {
      while (nextTime < ctx.currentTime + 0.3) {
        const bar = Math.floor(step / 8) % 4;
        const beat = step % 8;
        const bassNote = p.bass[bar];
        if (beat === 0 || beat === 4) {
          this._musicTone(midi(bassNote - 12), stepDur * 1.8, "sine", 0.18, nextTime);
        }
        const arpNote = p.arp[step % p.arp.length];
        this._musicTone(midi(arpNote), stepDur * 0.9, p.type, 0.05, nextTime);
        if (p.drums[beat]) {
          if (beat === 0 || beat === 4) this._musicKick(nextTime);
          else this._musicHat(nextTime);
        }
        nextTime += stepDur;
        step++;
      }
    };
    schedule();
    this._musicTimer = setInterval(schedule, 60);
  }

  _musicTone(freq, dur, type, vol, when) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(when);
    osc.stop(when + dur + 0.02);
  }

  _musicKick(when) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(150, when);
    osc.frequency.exponentialRampToValueAtTime(48, when + 0.12);
    g.gain.setValueAtTime(0.18, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(when);
    osc.stop(when + 0.18);
  }

  _musicHat(when) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.03);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    src.connect(f);
    f.connect(g);
    g.connect(this.musicBus);
    src.start(when);
  }
}

export { SFX_KEYS, BGM_KEYS };
export default AudioEngine;
