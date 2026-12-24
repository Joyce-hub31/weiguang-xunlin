/**
 * 治愈系 Web Audio 合成音效与五声音阶轻音乐引擎
 * 零外部音频文件依赖，包体极小，完美适配 233 乐园 H5 与移动端 WebView
 */

const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99];
const BGM_MELODY = [0, 2, 4, 5, 4, 2, 3, 2, 0, 4, 5, 7, 5, 4, 2, 1];
const BGM_BASS = [130.81, 164.81, 146.83, 196.0];

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.bgmEnabled = true;
    this.sfxEnabled = true;
    this.bgmTimer = null;
    this.bgmStep = 0;
    this.pickupCombo = 0;
    this.lastPickupTime = 0;
    this.suspendedByHide = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
  }

  setSettings({ bgm, sfx }) {
    if (typeof bgm === 'boolean') {
      this.bgmEnabled = bgm;
      if (!bgm) this.stopBgm();
      else if (this.ctx) this.startBgm();
    }
    if (typeof sfx === 'boolean') {
      this.sfxEnabled = sfx;
    }
  }

  onAppHide() {
    this.suspendedByHide = true;
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  onAppShow() {
    if (this.suspendedByHide && this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.suspendedByHide = false;
  }

  startBgm() {
    if (!this.bgmEnabled) return;
    this.init();
    if (!this.ctx || this.bgmTimer) return;
    this.bgmTimer = window.setInterval(() => {
      if (!this.bgmEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const noteIdx = BGM_MELODY[this.bgmStep % BGM_MELODY.length];
      const freq = PENTATONIC[noteIdx];

      // 柔和马林巴主音
      this._playTone(freq, now, 0.28, 'sine', 0.042, 0.008);
      this._playTone(freq * 2, now, 0.14, 'triangle', 0.012, 0.005);

      // 每 4 拍轻柔温暖低音
      if (this.bgmStep % 4 === 0) {
        const bass = BGM_BASS[Math.floor(this.bgmStep / 4) % BGM_BASS.length];
        this._playTone(bass, now, 0.72, 'sine', 0.032, 0.03);
      }
      this.bgmStep += 1;
    }, 460);
  }

  stopBgm() {
    if (this.bgmTimer) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  _playTone(freq, startTime, duration, type = 'sine', gainPeak = 0.08, attack = 0.01, slideTo = null) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  playShoot() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this._playTone(620 + Math.random() * 80, t, 0.075, 'triangle', 0.045, 0.004, 340);
  }

  playHit(crit = false) {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (crit) {
      this._playTone(880, t, 0.09, 'triangle', 0.065, 0.003, 1280);
    } else {
      this._playTone(230 + Math.random() * 45, t, 0.055, 'sine', 0.04, 0.003, 140);
    }
  }

  playPickup(isCoin = false) {
    if (!this.sfxEnabled || !this.ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastPickupTime < 420) {
      this.pickupCombo = Math.min(this.pickupCombo + 1, PENTATONIC.length - 1);
    } else {
      this.pickupCombo = 0;
    }
    this.lastPickupTime = nowMs;
    const t = this.ctx.currentTime;
    const baseFreq = isCoin ? 783.99 : PENTATONIC[this.pickupCombo];
    this._playTone(baseFreq, t, 0.13, 'sine', 0.058, 0.005, baseFreq * 1.12);
  }

  playDash() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this._playTone(340, t, 0.16, 'sine', 0.075, 0.01, 760);
    this._playTone(510, t + 0.03, 0.14, 'triangle', 0.04, 0.01, 920);
  }

  playThunder() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this._playTone(210, t, 0.24, 'sawtooth', 0.05, 0.005, 62);
    this._playTone(680, t, 0.11, 'triangle', 0.045, 0.003, 290);
  }

  playFrost() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this._playTone(980, t, 0.22, 'sine', 0.05, 0.01, 1480);
    this._playTone(1320, t + 0.04, 0.2, 'triangle', 0.035, 0.01, 880);
  }

  playHurt() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this._playTone(190, t, 0.18, 'sawtooth', 0.07, 0.005, 88);
  }

  playChest() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._playTone(f, t + i * 0.065, 0.24, 'triangle', 0.07, 0.006);
    });
  }

  playLevelUp() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    [392.0, 523.25, 659.25, 783.99].forEach((f, i) => {
      this._playTone(f, t + i * 0.07, 0.26, 'sine', 0.075, 0.008);
    });
  }

  playBossWarn() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    [220, 196, 174.6].forEach((f, i) => {
      this._playTone(f, t + i * 0.16, 0.28, 'triangle', 0.085, 0.015);
    });
  }

  playExtractSuccess() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this._playTone(f, t + i * 0.08, 0.34, 'sine', 0.08, 0.01);
    });
  }

  playClick() {
    if (!this.sfxEnabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this._playTone(540, t, 0.06, 'sine', 0.05, 0.004, 680);
  }
}

export const soundEngine = new SoundEngine();
