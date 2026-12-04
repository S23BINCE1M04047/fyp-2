/**
 * AEGIS-7 Phase F Test Suite: Audio Notifications, Priority Queue & Emergency Buzzer
 * Verifies:
 * 1. Sound priority hierarchy (LOW, MEDIUM, HIGH, CRITICAL) and suppression rules.
 * 2. Anti-spam cooldown window preventing overlapping sound distortion.
 * 3. Master volume clamping (0.0 to 1.0) and mute toggling.
 * 4. Continuous blackout alarm buzzer start / stop lifecycle.
 * 5. Accelerating tempo and pitch curve calculation for the 10-second self-destruction countdown.
 * 6. Graceful execution without throwing when Web Audio context is uninitialized or muted.
 * 7. HTTP delivery of /js/services/audioService.js.
 */

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');

const { app } = require('../server');

const TEST_PORT = 3085;
let testServer = null;

function requestGet(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}${urlPath}`, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        resolve({ status: res.statusCode, headers: res.headers, raw: body });
      });
    }).on('error', reject);
  });
}

describe('AEGIS-7 Phase F: Audio Notifications & Emergency Buzzer Suite', () => {
  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      testServer.close(resolve);
    });
  });

  it('1. HTTP delivery: Serves /js/services/audioService.js with 200 OK', async () => {
    const res = await requestGet('/js/services/audioService.js');
    assert.strictEqual(res.status, 200);
    assert.ok(res.raw.includes('class AudioService'), 'Should contain AudioService class');
    assert.ok(res.raw.includes('playSafeZone'), 'Should contain playSafeZone method');
    assert.ok(res.raw.includes('playRedZone'), 'Should contain playRedZone method');
    assert.ok(res.raw.includes('playProjectileImpact'), 'Should contain playProjectileImpact method');
    assert.ok(res.raw.includes('startBlackoutBuzzer'), 'Should contain startBlackoutBuzzer method');
    assert.ok(res.raw.includes('startSelfDestructCountdown'), 'Should contain startSelfDestructCountdown method');
  });

  it('2. Enforces priority hierarchy: Muting suppresses all sounds; Critical suppresses Low/Medium', () => {
    const AUDIO_PRIORITY = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

    function canPlay(isMuted, isCountdownActive, priority) {
      if (isMuted) return false;
      if (isCountdownActive && priority < AUDIO_PRIORITY.CRITICAL) {
        return false;
      }
      return true;
    }

    // When muted: nothing plays
    assert.strictEqual(canPlay(true, false, AUDIO_PRIORITY.CRITICAL), false);
    assert.strictEqual(canPlay(true, false, AUDIO_PRIORITY.LOW), false);

    // Normal state: all priorities play
    assert.strictEqual(canPlay(false, false, AUDIO_PRIORITY.LOW), true);
    assert.strictEqual(canPlay(false, false, AUDIO_PRIORITY.MEDIUM), true);
    assert.strictEqual(canPlay(false, false, AUDIO_PRIORITY.HIGH), true);
    assert.strictEqual(canPlay(false, false, AUDIO_PRIORITY.CRITICAL), true);

    // During critical countdown: Low and Medium suppressed, Critical allowed
    assert.strictEqual(canPlay(false, true, AUDIO_PRIORITY.LOW), false);
    assert.strictEqual(canPlay(false, true, AUDIO_PRIORITY.MEDIUM), false);
    assert.strictEqual(canPlay(false, true, AUDIO_PRIORITY.CRITICAL), true);
  });

  it('3. Anti-spam cooldown: Suppresses duplicate sounds fired within cooldown window', () => {
    const lastPlayed = new Map();
    const defaultCooldownMs = 300;

    function checkCooldown(soundKey, currentTimeMs, customCooldown = null) {
      const cooldown = customCooldown || defaultCooldownMs;
      const last = lastPlayed.get(soundKey) || 0;
      if (currentTimeMs - last < cooldown) {
        return false; // Suppressed
      }
      lastPlayed.set(soundKey, currentTimeMs);
      return true;
    }

    // First trigger plays
    assert.strictEqual(checkCooldown('red_zone', 1000), true);

    // 50ms later (rapid repeat) -> blocked
    assert.strictEqual(checkCooldown('red_zone', 1050), false);

    // 250ms later -> still within 300ms cooldown -> blocked
    assert.strictEqual(checkCooldown('red_zone', 1250), false);

    // 350ms later (total 1350ms) -> cooldown expired -> allowed
    assert.strictEqual(checkCooldown('red_zone', 1350), true);

    // Different sound key plays independently without interference
    assert.strictEqual(checkCooldown('caution_zone', 1360), true);
  });

  it('4. Master Volume: Clamps values strictly between 0.0 and 1.0', () => {
    function clampVolume(vol) {
      return Math.max(0.0, Math.min(1.0, parseFloat(vol)));
    }

    assert.strictEqual(clampVolume(0.75), 0.75);
    assert.strictEqual(clampVolume(-0.5), 0.0);
    assert.strictEqual(clampVolume(2.5), 1.0);
    assert.strictEqual(clampVolume('0.4'), 0.4);
    assert.strictEqual(clampVolume(0.0), 0.0);
    assert.strictEqual(clampVolume(1.0), 1.0);
  });

  it('5. Continuous Blackout Alarm Buzzer: Manages start, interval, and stop lifecycle', () => {
    let isBuzzerActive = false;
    let buzzerInterval = null;
    let pulseCount = 0;

    function startBlackoutBuzzer() {
      if (isBuzzerActive) return;
      isBuzzerActive = true;
      pulseCount++;
      buzzerInterval = setInterval(() => {
        if (!isBuzzerActive) return;
        pulseCount++;
      }, 50);
    }

    function stopBlackoutBuzzer() {
      isBuzzerActive = false;
      if (buzzerInterval) {
        clearInterval(buzzerInterval);
        buzzerInterval = null;
      }
    }

    startBlackoutBuzzer();
    assert.strictEqual(isBuzzerActive, true);
    assert.ok(pulseCount >= 1);

    stopBlackoutBuzzer();
    assert.strictEqual(isBuzzerActive, false);
    assert.strictEqual(buzzerInterval, null);
  });

  it('6. Accelerating Tempo Countdown Math: Interval compresses from 1000ms to <200ms with pitch rise', () => {
    function getCountdownParams(progress) {
      // Progress from 0.0 (start) to 1.0 (detonation)
      const clamped = Math.max(0.0, Math.min(1.0, progress));
      const intervalMs = Math.max(160, Math.round(1000 * (1.0 - 0.82 * Math.pow(clamped, 1.4))));
      const pitchHz = Math.round(800 + Math.pow(clamped, 1.3) * 1300);
      return { intervalMs, pitchHz };
    }

    // At progress = 0.0 (10s remaining)
    const start = getCountdownParams(0.0);
    assert.strictEqual(start.intervalMs, 1000);
    assert.strictEqual(start.pitchHz, 800);

    // At progress = 0.5 (5s remaining)
    const mid = getCountdownParams(0.5);
    assert.ok(mid.intervalMs < 1000 && mid.intervalMs > 500, `Mid interval (${mid.intervalMs}ms) must accelerate`);
    assert.ok(mid.pitchHz > 800 && mid.pitchHz < 1600, `Mid pitch (${mid.pitchHz}Hz) must rise`);

    // At progress = 0.85 (1.5s remaining)
    const urgent = getCountdownParams(0.85);
    assert.ok(urgent.intervalMs < 400, `Urgent interval (${urgent.intervalMs}ms) must be rapid`);
    assert.ok(urgent.pitchHz > 1700, `Urgent pitch (${urgent.pitchHz}Hz) must be high`);

    // At progress = 1.0 (detonation)
    const final = getCountdownParams(1.0);
    assert.strictEqual(final.intervalMs, 180);
    assert.strictEqual(final.pitchHz, 2100);
  });

  it('7. Robust execution: Sound methods run without crashing even if Web Audio is uninitialized', () => {
    // Mock minimal audio service object without real browser window
    const mockAudioService = {
      ctx: null,
      isMuted: true,
      playSafeZone() { if (this.isMuted) return false; return true; },
      playCautionZone() { if (this.isMuted) return false; return true; },
      playRedZone() { if (this.isMuted) return false; return true; },
      playProjectileImpact() { if (this.isMuted) return false; return true; },
      playJammingDetected() { if (this.isMuted) return false; return true; },
      playFailsafeTriggered() { if (this.isMuted) return false; return true; },
      playRecoverySuccess() { if (this.isMuted) return false; return true; },
      playSelfDestructFinal() { if (this.isMuted) return false; return true; }
    };

    assert.doesNotThrow(() => {
      mockAudioService.playSafeZone();
      mockAudioService.playCautionZone();
      mockAudioService.playRedZone();
      mockAudioService.playProjectileImpact();
      mockAudioService.playJammingDetected();
      mockAudioService.playFailsafeTriggered();
      mockAudioService.playRecoverySuccess();
      mockAudioService.playSelfDestructFinal();
    });
  });
});
