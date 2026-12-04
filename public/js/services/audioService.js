/**
 * AEGIS-7 Centralized Sound & Audio Notification Service
 * Phase F: Procedural Web Audio API sound synthesizer, priority queue, emergency buzzer, and self-destruct sequence.
 * 
 * Features:
 * - 100% procedural synthesis via Web Audio API (zero external audio file dependencies).
 * - Clean handling of browser autoplay restrictions with user-gesture activation.
 * - Master mute toggle and volume control with localStorage persistence.
 * - Priority queue & cooldown anti-spam protection (prevents overlapping distortion).
 * - Full sound catalog: Safe/Caution/Red zone entries, projectile launch/impact, jamming,
 *   failsafe, comm restoration, recovery success, blackout buzzer, and self-destruction countdown.
 */

const AUDIO_PRIORITY = {
  LOW: 1,      // Info pips, safe zone entry
  MEDIUM: 2,   // Caution zone, failsafe, recovery
  HIGH: 3,     // Red zone, hostile threat, jamming detected
  CRITICAL: 4  // Projectile impact, blackout buzzer, self-destruction
};

class AudioService {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.isMuted = false;
    this.volume = 0.70;
    this.isUnlocked = false;

    // Anti-spam cooldown tracker: soundName -> timestamp
    this.lastPlayed = new Map();
    this.defaultCooldownMs = 300;

    // Active continuous alarm handles
    this.buzzerOsc1 = null;
    this.buzzerOsc2 = null;
    this.buzzerGain = null;
    this.buzzerInterval = null;
    this.isBuzzerActive = false;

    // Self-destruct countdown timer handle
    this.countdownTimer = null;
    this.isCountdownActive = false;

    // Load persisted settings
    try {
      const savedMute = localStorage.getItem('aegis7_audio_muted');
      if (savedMute !== null) this.isMuted = savedMute === 'true';

      const savedVol = localStorage.getItem('aegis7_audio_volume');
      if (savedVol !== null) this.volume = parseFloat(savedVol);
    } catch (e) {
      // LocalStorage access fallback
    }
  }

  /**
   * Initialize and setup user-gesture unlock bindings
   */
  init() {
    this.setupGestureUnlock();
    this.setupUIControls();
    this.updateUI();
  }

  /**
   * Lazily create or resume AudioContext on first user interaction
   */
  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        console.warn('Web Audio API is not supported in this browser.');
        return null;
      }
      this.ctx = new AudioCtx();

      // Master Gain Node for volume control & muting
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.isMuted ? 0.0 : this.volume, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(() => {
        this.isUnlocked = true;
        this.updateUI();
      }).catch(() => {});
    } else if (this.ctx.state === 'running') {
      this.isUnlocked = true;
      this.updateUI();
    }

    return this.ctx;
  }

  setupGestureUnlock() {
    const unlockHandler = () => {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('click', unlockHandler);
        window.removeEventListener('keydown', unlockHandler);
        window.removeEventListener('touchstart', unlockHandler);
      }
    };

    window.addEventListener('click', unlockHandler, { passive: true });
    window.addEventListener('keydown', unlockHandler, { passive: true });
    window.addEventListener('touchstart', unlockHandler, { passive: true });
  }

  /**
   * Check if sound is allowed under priority and cooldown rules
   */
  canPlaySound(soundKey, priority = AUDIO_PRIORITY.MEDIUM, customCooldown = null) {
    if (this.isMuted) return false;

    // If critical countdown is firing, suppress low & medium notifications
    if (this.isCountdownActive && priority < AUDIO_PRIORITY.CRITICAL) {
      return false;
    }

    const now = performance.now();
    const cooldown = customCooldown || this.defaultCooldownMs;
    const last = this.lastPlayed.get(soundKey) || 0;

    if (now - last < cooldown) {
      return false; // Suppress rapid spam
    }

    this.lastPlayed.set(soundKey, now);
    return true;
  }

  // =========================================================================
  // SOUND SYNTHESIZERS
  // =========================================================================

  /**
   * 1. Safe Zone Entry (Soft, melodic rising interval: 523Hz -> 659Hz)
   */
  playSafeZone() {
    if (!this.canPlaySound('safe_zone', AUDIO_PRIORITY.LOW, 500)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, t); // C5
    osc.frequency.setValueAtTime(659.25, t + 0.12); // E5

    gain.gain.setValueAtTime(0.0, t);
    gain.gain.linearRampToValueAtTime(0.25, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.36);
  }

  /**
   * 2. Caution Zone Entry (Double pip alert: 784Hz)
   */
  playCautionZone() {
    if (!this.canPlaySound('caution_zone', AUDIO_PRIORITY.MEDIUM, 600)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;

    // Pip 1
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(784.0, t);
    gain1.gain.setValueAtTime(0.0, t);
    gain1.gain.linearRampToValueAtTime(0.35, t + 0.015);
    gain1.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc1.connect(gain1);
    gain1.connect(this.masterGain);
    osc1.start(t);
    osc1.stop(t + 0.10);

    // Pip 2
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(784.0, t + 0.12);
    gain2.gain.setValueAtTime(0.0, t + 0.12);
    gain2.gain.linearRampToValueAtTime(0.35, t + 0.135);
    gain2.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc2.connect(gain2);
    gain2.connect(this.masterGain);
    osc2.start(t + 0.12);
    osc2.stop(t + 0.23);
  }

  /**
   * 3. Red Zone Entry (Urgent aerospace klaxon sweep: 440Hz -> 880Hz -> 440Hz)
   */
  playRedZone() {
    if (!this.canPlaySound('red_zone', AUDIO_PRIORITY.HIGH, 800)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(440.0, t);
    osc.frequency.exponentialRampToValueAtTime(880.0, t + 0.18);
    osc.frequency.exponentialRampToValueAtTime(440.0, t + 0.36);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, t);

    gain.gain.setValueAtTime(0.0, t);
    gain.gain.linearRampToValueAtTime(0.40, t + 0.02);
    gain.gain.setValueAtTime(0.40, t + 0.30);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.43);
  }

  /**
   * 4. Hostile Projectile Threat Detected (Descending radar lock sweep: 1300Hz -> 650Hz)
   */
  playProjectileThreat() {
    if (!this.canPlaySound('projectile_threat', AUDIO_PRIORITY.HIGH, 600)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(1350.0, t);
    osc.frequency.exponentialRampToValueAtTime(620.0, t + 0.35);

    gain.gain.setValueAtTime(0.0, t);
    gain.gain.linearRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.39);
  }

  /**
   * 5. Projectile Impact (Explosive detonation + deep sub-bass shockwave rumble)
   */
  playProjectileImpact() {
    if (!this.canPlaySound('projectile_impact', AUDIO_PRIORITY.CRITICAL, 400)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;

    // Layer A: Low-pass filtered noise blast
    const bufferSize = ctx.sampleRate * 0.8;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }

    const whiteNoise = ctx.createBufferSource();
    whiteNoise.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(60, t + 0.7);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.70, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.75);

    whiteNoise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.masterGain);

    whiteNoise.start(t);
    whiteNoise.stop(t + 0.8);

    // Layer B: Sub-bass punch (85Hz -> 35Hz sine)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();

    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(85.0, t);
    subOsc.frequency.exponentialRampToValueAtTime(32.0, t + 0.6);

    subGain.gain.setValueAtTime(0.80, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.65);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);

    subOsc.start(t);
    subOsc.stop(t + 0.7);
  }

  /**
   * 6. Jamming Detected (Harsh frequency-modulated interference sweep)
   */
  playJammingDetected() {
    if (!this.canPlaySound('jamming_detected', AUDIO_PRIORITY.HIGH, 700)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;

    // FM Carrier
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const mainGain = ctx.createGain();

    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(1100, t);
    carrier.frequency.linearRampToValueAtTime(600, t + 0.38);

    mod.type = 'square';
    mod.frequency.setValueAtTime(180, t); // 180Hz FM modulation

    modGain.gain.setValueAtTime(350, t);
    mod.connect(carrier.frequency);

    mainGain.gain.setValueAtTime(0.0, t);
    mainGain.gain.linearRampToValueAtTime(0.40, t + 0.02);
    mainGain.gain.exponentialRampToValueAtTime(0.001, t + 0.40);

    carrier.connect(mainGain);
    mainGain.connect(this.masterGain);

    mod.start(t);
    carrier.start(t);
    mod.stop(t + 0.42);
    carrier.stop(t + 0.42);
  }

  /**
   * 7. Failsafe Triggered (Descending minor chord: 620Hz -> 392Hz)
   */
  playFailsafeTriggered() {
    if (!this.canPlaySound('failsafe', AUDIO_PRIORITY.MEDIUM, 800)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620.0, t);
    osc.frequency.linearRampToValueAtTime(493.0, t + 0.15);
    osc.frequency.linearRampToValueAtTime(392.0, t + 0.35);

    gain.gain.setValueAtTime(0.0, t);
    gain.gain.linearRampToValueAtTime(0.40, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.46);
  }

  /**
   * 8. Communication Restored (Dual-tone uplifting chime: 440Hz -> 880Hz)
   */
  playCommRestored() {
    if (!this.canPlaySound('comm_restored', AUDIO_PRIORITY.MEDIUM, 600)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(440.0, t);
    osc.frequency.setValueAtTime(880.0, t + 0.12);

    gain.gain.setValueAtTime(0.0, t);
    gain.gain.linearRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(t);
    osc.stop(t + 0.46);
  }

  /**
   * 9. Autonomous Recovery Successful (Major triad arpeggio: C5 -> E5 -> G5 -> C6)
   */
  playRecoverySuccess() {
    if (!this.canPlaySound('recovery_success', AUDIO_PRIORITY.MEDIUM, 800)) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.50];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const noteTime = t + idx * 0.08;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, noteTime);

      gain.gain.setValueAtTime(0.0, noteTime);
      gain.gain.linearRampToValueAtTime(0.30, noteTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.45);

      osc.connect(gain);
      gain.connect(this.masterGain);

      osc.start(noteTime);
      osc.stop(noteTime + 0.46);
    });
  }

  /**
   * 10. Emergency Buzzer for Communication Blackout (Continuous pulsing dissonance)
   */
  startBlackoutBuzzer() {
    if (this.isBuzzerActive || this.isMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    this.isBuzzerActive = true;

    // Pulse buzzer on/off at 2.5Hz
    const pulseBeep = () => {
      if (!this.isBuzzerActive) return;
      const t = ctx.currentTime;

      // Two detuned square waves create aggressive beating alert
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const g = ctx.createGain();

      o1.type = 'square';
      o2.type = 'square';
      o1.frequency.setValueAtTime(480, t);
      o2.frequency.setValueAtTime(520, t);

      g.gain.setValueAtTime(0.0, t);
      g.gain.linearRampToValueAtTime(0.35, t + 0.015);
      g.gain.setValueAtTime(0.35, t + 0.20);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);

      o1.connect(g);
      o2.connect(g);
      g.connect(this.masterGain);

      o1.start(t);
      o2.start(t);
      o1.stop(t + 0.28);
      o2.stop(t + 0.28);
    };

    pulseBeep();
    this.buzzerInterval = setInterval(pulseBeep, 450);
  }

  stopBlackoutBuzzer() {
    this.isBuzzerActive = false;
    if (this.buzzerInterval) {
      clearInterval(this.buzzerInterval);
      this.buzzerInterval = null;
    }
  }

  /**
   * 11. Self-Destruction Countdown Beeps (10 seconds, accelerating tempo & rising pitch)
   * Starts at 1.0 beep/s and accelerates to 5.0 beeps/s
   */
  startSelfDestructCountdown(totalDurationSec = 10, onTick = null, onComplete = null) {
    this.stopSelfDestructCountdown();
    this.stopBlackoutBuzzer(); // Pre-empt buzzer
    this.isCountdownActive = true;

    const ctx = this.ensureContext();
    const startTime = performance.now();
    const totalMs = totalDurationSec * 1000;

    const scheduleNextBeep = () => {
      if (!this.isCountdownActive) return;

      const elapsedMs = performance.now() - startTime;
      const progress = Math.min(1.0, elapsedMs / totalMs); // 0.0 to 1.0
      const remainingSec = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));

      if (typeof onTick === 'function') {
        onTick(remainingSec, progress);
      }

      if (progress >= 1.0) {
        this.stopSelfDestructCountdown();
        this.playSelfDestructFinal();
        if (typeof onComplete === 'function') {
          onComplete();
        }
        return;
      }

      // Accelerating tempo: interval drops from 1000ms down to 180ms
      // Interval = 1000 * (1 - 0.82 * progress^1.5)
      const nextIntervalMs = Math.max(160, Math.round(1000 * (1.0 - 0.82 * Math.pow(progress, 1.4))));

      // Pitch rises from 800Hz to 2100Hz
      const pitch = 800 + Math.pow(progress, 1.3) * 1300;

      // Play beep
      if (ctx && ctx.state === 'running' && !this.isMuted) {
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = progress > 0.65 ? 'square' : 'triangle';
        osc.frequency.setValueAtTime(pitch, t);

        const duration = Math.min(0.08, (nextIntervalMs * 0.4) / 1000);
        gain.gain.setValueAtTime(0.0, t);
        gain.gain.linearRampToValueAtTime(0.50, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

        osc.connect(gain);
        gain.connect(this.masterGain);

        osc.start(t);
        osc.stop(t + duration + 0.01);
      }

      this.countdownTimer = setTimeout(scheduleNextBeep, nextIntervalMs);
    };

    scheduleNextBeep();
  }

  stopSelfDestructCountdown() {
    this.isCountdownActive = false;
    if (this.countdownTimer) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  /**
   * 12. Final Self-Destruction Blast (Massive multi-layer detonation)
   */
  playSelfDestructFinal() {
    this.stopSelfDestructCountdown();
    this.stopBlackoutBuzzer();

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running' || this.isMuted) return;

    const t = ctx.currentTime;

    // Layer 1: Massive explosive noise burst (2.5 seconds decay)
    const bufferSize = ctx.sampleRate * 2.5;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.7));
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2500, t);
    filter.frequency.exponentialRampToValueAtTime(35, t + 2.2);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.95, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 2.4);

    noiseSrc.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.masterGain);

    noiseSrc.start(t);
    noiseSrc.stop(t + 2.5);

    // Layer 2: Deep sub-bass floor rumble (110Hz -> 20Hz)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();

    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(110.0, t);
    subOsc.frequency.exponentialRampToValueAtTime(20.0, t + 1.8);

    subGain.gain.setValueAtTime(1.0, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 2.2);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);

    subOsc.start(t);
    subOsc.stop(t + 2.3);
  }

  // =========================================================================
  // VOLUME & MUTE CONTROLS
  // =========================================================================

  setVolume(vol) {
    this.volume = Math.max(0.0, Math.min(1.0, parseFloat(vol)));
    try {
      localStorage.setItem('aegis7_audio_volume', this.volume.toString());
    } catch (e) {}

    if (this.masterGain && this.ctx && !this.isMuted) {
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    }
    this.updateUI();
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    try {
      localStorage.setItem('aegis7_audio_muted', this.isMuted.toString());
    } catch (e) {}

    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.isMuted ? 0.0 : this.volume, this.ctx.currentTime);
    }

    if (this.isMuted) {
      this.stopBlackoutBuzzer();
    }

    this.updateUI();
    return this.isMuted;
  }

  stopAllSounds() {
    this.stopBlackoutBuzzer();
    this.stopSelfDestructCountdown();
  }

  /**
   * UI Binding and Synchronization
   */
  setupUIControls() {
    const btnToggle = document.getElementById('btn-toggle-audio');
    if (btnToggle) {
      btnToggle.addEventListener('click', () => {
        this.ensureContext();
        this.toggleMute();
      });
    }

    const sliderVol = document.getElementById('slider-master-volume');
    if (sliderVol) {
      sliderVol.value = this.volume;
      sliderVol.addEventListener('input', (e) => {
        this.ensureContext();
        if (this.isMuted) this.toggleMute();
        this.setVolume(e.target.value);
      });
    }
  }

  updateUI() {
    const btnIcon = document.getElementById('audio-btn-icon');
    const btnLabel = document.getElementById('audio-btn-label');
    const badge = document.getElementById('topbar-audio-status');
    const sliderVol = document.getElementById('slider-master-volume');

    const pct = Math.round(this.volume * 100);

    if (sliderVol && Math.abs(parseFloat(sliderVol.value) - this.volume) > 0.01) {
      sliderVol.value = this.volume;
    }

    if (this.isMuted) {
      if (btnIcon) btnIcon.textContent = '🔇';
      if (btnLabel) btnLabel.textContent = 'Audio: Muted';
      if (badge) {
        badge.textContent = 'MUTED';
        badge.className = 'status-pill offline';
      }
    } else if (!this.isUnlocked) {
      if (btnIcon) btnIcon.textContent = '🔈';
      if (btnLabel) btnLabel.textContent = 'Enable Audio';
      if (badge) {
        badge.textContent = 'CLICK TO UNMUTE';
        badge.className = 'status-pill pending';
      }
    } else {
      if (btnIcon) btnIcon.textContent = this.volume > 0.5 ? '🔊' : '🔉';
      if (btnLabel) btnLabel.textContent = `Vol: ${pct}%`;
      if (badge) {
        badge.textContent = `AUDIO ${pct}%`;
        badge.className = 'status-pill online';
      }
    }
  }
}

export const audioService = new AudioService();
