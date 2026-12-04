/**
 * AEGIS-7 System Settings & Audio Alert Synthesizer
 * Phase 10: System Polish & Competition Presentation Mode
 *
 * Manages simulation parameters, Web Audio API tactical sound generator,
 * display theme customizations, system-wide health diagnostics, and master reset.
 */

import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { socketClient } from '../socketClient.js';

class SystemSettingsManager {
  constructor() {
    this.audioCtx = null;
    this.soundEnabled = true;
    this.hudTheme = 'cyan';
    this.simSpeed = 1.0;

    this.elements = {};
    this.loadPreferences();
  }

  loadPreferences() {
    try {
      const savedSound = localStorage.getItem('aegis7_sound_enabled');
      if (savedSound !== null) this.soundEnabled = savedSound === 'true';

      const savedTheme = localStorage.getItem('aegis7_hud_theme');
      if (savedTheme) this.hudTheme = savedTheme;

      const savedSpeed = localStorage.getItem('aegis7_sim_speed');
      if (savedSpeed) this.simSpeed = parseFloat(savedSpeed) || 1.0;
    } catch (e) {
      // LocalStorage unavailable, use defaults
    }
  }

  savePreferences() {
    try {
      localStorage.setItem('aegis7_sound_enabled', String(this.soundEnabled));
      localStorage.setItem('aegis7_hud_theme', this.hudTheme);
      localStorage.setItem('aegis7_sim_speed', String(this.simSpeed));
    } catch (e) {
      // Ignore storage errors
    }
  }

  init() {
    this.bindDomElements();
    this.setupListeners();
    this.applyTheme(this.hudTheme);
    this.fetchSystemStatus();

    // Listen for threat incidents to play audio alarms if enabled
    if (typeof window !== 'undefined') {
      window.addEventListener('aegis7:incident', (ev) => {
        if (ev.detail && ev.detail.severity) {
          this.playAlertSound(ev.detail.severity);
        }
      });
    }
  }

  bindDomElements() {
    this.elements = {
      chkSound: document.getElementById('setting-sound-toggle'),
      btnTestAudio: document.getElementById('btn-test-audio'),
      selTheme: document.getElementById('setting-hud-theme'),
      selSpeed: document.getElementById('setting-sim-speed'),
      btnMasterReset: document.getElementById('btn-master-system-reset'),
      btnExportDiag: document.getElementById('btn-export-diagnostics'),
      btnRefreshDiag: document.getElementById('btn-refresh-diagnostics'),
      diagUptime: document.getElementById('diag-uptime'),
      diagState: document.getElementById('diag-state'),
      diagBattery: document.getElementById('diag-battery'),
      diagRf: document.getElementById('diag-rf'),
      diagHealth: document.getElementById('diag-health'),
      diagThreats: document.getElementById('diag-threats'),
      diagExperiments: document.getElementById('diag-experiments')
    };

    if (this.elements.chkSound) {
      this.elements.chkSound.checked = this.soundEnabled;
    }
    if (this.elements.selTheme) {
      this.elements.selTheme.value = this.hudTheme;
    }
    if (this.elements.selSpeed) {
      this.elements.selSpeed.value = String(this.simSpeed);
    }
  }

  setupListeners() {
    // Sound Toggle
    if (this.elements.chkSound) {
      this.elements.chkSound.addEventListener('change', (e) => {
        this.soundEnabled = e.target.checked;
        this.savePreferences();
        notifications.show('Audio Alerts', this.soundEnabled ? 'Synthesizer enabled' : 'Synthesizer muted', 'info', 2000);
      });
    }

    // Audio Test
    if (this.elements.btnTestAudio) {
      this.elements.btnTestAudio.addEventListener('click', () => {
        this.playAlertSound('WARNING');
        notifications.show('Tactical Synthesizer', 'Synthesized 880Hz alert tone played.', 'info', 2000);
      });
    }

    // Theme Switch
    if (this.elements.selTheme) {
      this.elements.selTheme.addEventListener('change', (e) => {
        this.applyTheme(e.target.value);
      });
    }

    // Simulation Speed
    if (this.elements.selSpeed) {
      this.elements.selSpeed.addEventListener('change', (e) => {
        this.simSpeed = parseFloat(e.target.value) || 1.0;
        this.savePreferences();
        notifications.show('Simulation Rate', `Telemetry kinematics multiplier set to ${this.simSpeed}x`, 'info', 2500);
        eventLog.addEvent(`Simulation execution multiplier adjusted to ${this.simSpeed}x.`, 'INFO', 'SYSTEM');
      });
    }

    // Refresh Diagnostics
    if (this.elements.btnRefreshDiag) {
      this.elements.btnRefreshDiag.addEventListener('click', () => {
        this.fetchSystemStatus();
      });
    }

    // Master System Reset
    if (this.elements.btnMasterReset) {
      this.elements.btnMasterReset.addEventListener('click', () => {
        if (confirm('Execute AEGIS-7 Master Subsystem Reset?\n\nThis will reset state machine to IDLE, restore 6S battery to 100%, repair all airframe damage, set RF link to NORMAL, and clear threat incidents.')) {
          this.executeMasterReset();
        }
      });
    }

    // Export Diagnostics
    if (this.elements.btnExportDiag) {
      this.elements.btnExportDiag.addEventListener('click', () => {
        this.exportDiagnosticsLog();
      });
    }
  }

  /**
   * Tactical Sound Generator using Web Audio API
   */
  initAudio() {
    if (!this.audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  playAlertSound(severity = 'NOTICE') {
    if (!this.soundEnabled) return;
    try {
      this.initAudio();
      if (!this.audioCtx) return;

      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);

      if (severity === 'CRITICAL' || severity === 'EMERGENCY') {
        // Triple high-pitched urgency chirp (1046 Hz -> 1318 Hz)
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1046, now);
        osc.frequency.exponentialRampToValueAtTime(1318, now + 0.12);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
        osc.start(now);
        osc.stop(now + 0.35);
      } else if (severity === 'WARNING') {
        // Double alert tone (880 Hz)
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.start(now);
        osc.stop(now + 0.25);
      } else {
        // Soft tactical pip (587 Hz)
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.start(now);
        osc.stop(now + 0.15);
      }
    } catch (e) {
      // Audio playback blocked by browser user gesture policies
    }
  }

  applyTheme(themeKey) {
    this.hudTheme = themeKey;
    this.savePreferences();

    const root = document.documentElement;
    if (themeKey === 'amber') {
      root.style.setProperty('--color-cyan', '#F5A623');
      root.style.setProperty('--color-cyan-glow', 'rgba(245, 166, 35, 0.4)');
    } else if (themeKey === 'green') {
      root.style.setProperty('--color-cyan', '#10B981');
      root.style.setProperty('--color-cyan-glow', 'rgba(16, 185, 129, 0.4)');
    } else {
      // Default Cyan
      root.style.setProperty('--color-cyan', '#20C5E8');
      root.style.setProperty('--color-cyan-glow', 'rgba(32, 197, 232, 0.4)');
    }
  }

  async fetchSystemStatus() {
    try {
      const res = await fetch('/api/system/status');
      if (!res.ok) return;
      const data = await res.json();
      this.renderDiagnostics(data);
    } catch (err) {
      console.warn('Failed to fetch system diagnostics:', err.message);
    }
  }

  renderDiagnostics(data) {
    if (this.elements.diagUptime) {
      const mins = Math.floor((data.uptimeSec || 0) / 60);
      const secs = Math.floor((data.uptimeSec || 0) % 60);
      this.elements.diagUptime.textContent = `${mins}m ${secs}s`;
    }
    if (this.elements.diagState) {
      this.elements.diagState.textContent = data.state || 'IDLE';
    }
    if (this.elements.diagBattery) {
      this.elements.diagBattery.textContent = `${data.battery?.percent || 100}% (${data.battery?.voltageVolts || 25.2}V)`;
    }
    if (this.elements.diagRf) {
      this.elements.diagRf.textContent = `${data.rf?.state || 'CONNECTED'} (${data.rf?.signalPercent || 100}%)`;
    }
    if (this.elements.diagHealth) {
      this.elements.diagHealth.textContent = `${data.damage?.overallHealthPercent || 100}%`;
    }
    if (this.elements.diagThreats) {
      this.elements.diagThreats.textContent = `${data.threats?.total || 0} incidents`;
    }
    if (this.elements.diagExperiments) {
      this.elements.diagExperiments.textContent = `${data.experimentsCount || 0} trials (${data.scenariosCount || 5} scenarios)`;
    }
  }

  async executeMasterReset() {
    try {
      socketClient.resetAllSubsystems((res) => {
        // Socket callback handled
      });

      // Also call REST endpoint as fallback
      await fetch('/api/system/reset', { method: 'POST' });

      notifications.show('Master Reset Complete', 'All 8 aerospace subsystems restored to baseline.', 'success', 4000);
      eventLog.addEvent('Master Subsystem Reset executed by operator.', 'NOTICE', 'OPERATOR');

      setTimeout(() => this.fetchSystemStatus(), 600);
    } catch (err) {
      notifications.show('Reset Error', err.message, 'critical', 4000);
    }
  }

  async exportDiagnosticsLog() {
    try {
      const res = await fetch('/api/system/status');
      const data = await res.json();
      const payload = {
        exportedAt: new Date().toISOString(),
        system: data,
        clientPreferences: {
          soundEnabled: this.soundEnabled,
          hudTheme: this.hudTheme,
          simSpeed: this.simSpeed
        }
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AEGIS7_SystemDiagnostics_${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      notifications.show('Diagnostics Exported', 'Downloaded system diagnostics report JSON.', 'info', 3000);
    } catch (err) {
      notifications.show('Export Error', err.message, 'critical', 3000);
    }
  }
}

export const systemSettings = new SystemSettingsManager();
