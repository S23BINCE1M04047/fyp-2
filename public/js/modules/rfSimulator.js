/**
 * AEGIS-7 RF Resilience & Spectrum Simulator Module
 * Real-time Canvas-based RF spectrum analyzer, waterfall heatmap, interference injector, and recovery coordinator.
 */

import { formatTime, formatPreciseTime, escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { statusIndicators } from '../components/statusIndicators.js';
import { socketClient } from '../socketClient.js';

class RFSimulatorModule {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.animFrameId = null;

    // Waterfall Heatmap Buffer
    this.waterfallRows = [];
    this.maxWaterfallRows = 60;

    // Current RF State
    this.rfMetrics = {
      state: 'CONNECTED',
      signalPercent: 100,
      signalDbm: -45,
      packetLossPercent: 0,
      latencyMs: 12,
      snrDb: 28,
      noiseFloorDbm: -95,
      carrierFreqMhz: 5800,
      carrierBand: '5.8 GHz',
      activeProfile: 'NORMAL',
      failsafePolicy: 'RTH',
      failsafeDelaySec: 3.0,
      blackoutDurationMs: 0,
      recoveryDurationMs: 0,
      blacklistedFrequencies: []
    };

    // Frequency Blacklist & Incident State
    this.blacklistedBands = new Set();
    this.activeCarrierBand = '5.8 GHz';
    this.incidents = [];

    // Benchmark Countdown State
    this.benchmarkActive = false;
    this.benchmarkCountdown = 0;
    this.benchmarkTimer = null;
  }

  init() {
    this.canvas = document.getElementById('rf-spectrum-canvas');
    if (this.canvas) {
      this.ctx = this.canvas.getContext('2d');
      this.resizeCanvas();
      window.addEventListener('resize', () => this.resizeCanvas());
    }

    this.setupUIControls();
    this.fetchIncidents();
    this.startRenderLoop();
  }

  resizeCanvas() {
    if (!this.canvas) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.scale(dpr, dpr);
  }

  /**
   * Ingest live RF metrics from socket
   */
  handleMetrics(metrics) {
    this.rfMetrics = { ...this.rfMetrics, ...metrics };
    this.updateDashboardCards();
  }

  updateDashboardCards() {
    const m = this.rfMetrics;

    // 1. Status Pill & Profile Badge
    const stateBadge = document.getElementById('rf-link-state-badge');
    if (stateBadge) {
      stateBadge.textContent = m.state;
      stateBadge.className = `status-pill ${
        m.state === 'CONNECTED' ? 'online' :
        m.state === 'RECOVERING' || m.state === 'RESTORED' ? 'sim' :
        m.state === 'DEGRADED' || m.state === 'UNSTABLE' ? 'pending' : 'offline'
      }`;
    }

    // 2. Metrics Ribbons & Gauges
    const elSignal = document.getElementById('rf-metric-signal');
    if (elSignal) elSignal.textContent = `${m.signalPercent}% (${m.signalDbm} dBm)`;

    const elLoss = document.getElementById('rf-metric-loss');
    if (elLoss) elLoss.textContent = `${m.packetLossPercent}%`;

    const elLatency = document.getElementById('rf-metric-latency');
    if (elLatency) elLatency.textContent = `${m.latencyMs} ms`;

    const elSnr = document.getElementById('rf-metric-snr');
    if (elSnr) elSnr.textContent = `${m.snrDb >= 0 ? '+' : ''}${m.snrDb} dB`;

    const elNoise = document.getElementById('rf-metric-noise');
    if (elNoise) elNoise.textContent = `${m.noiseFloorDbm} dBm`;

    const elBlackout = document.getElementById('rf-metric-blackout');
    if (elBlackout) {
      const sec = (m.blackoutDurationMs / 1000).toFixed(1);
      elBlackout.textContent = m.state === 'DISCONNECTED' ? `${sec}s (ACTIVE)` : '0.0s';
    }

    // Update Failsafe Policy dropdown to reflect server state
    const selectFailsafe = document.getElementById('select-failsafe-policy');
    if (selectFailsafe && m.failsafePolicy && selectFailsafe.value !== m.failsafePolicy) {
      selectFailsafe.value = m.failsafePolicy;
    }

    // 3. Multi-Band Status Badges
    if (m.carrierBand) {
      this.activeCarrierBand = m.carrierBand;
    }
    if (Array.isArray(m.blacklistedFrequencies)) {
      this.blacklistedBands = new Set(m.blacklistedFrequencies);
    }
    this.updateBandCards();
  }

  updateBandCards() {
    const bands = [
      { id: '58', name: '5.8 GHz', desc: 'Primary telemetry & HD payload link locked.' },
      { id: '24', name: '2.4 GHz', desc: 'Standby channel. Penetrates light obstacles.' },
      { id: '900', name: '900 MHz', desc: 'Failsafe beacon. Maximum terrain penetration.' }
    ];

    bands.forEach(b => {
      const card = document.getElementById(`card-band-${b.id}`);
      const badge = document.getElementById(`badge-band-${b.id}`);
      const desc = document.getElementById(`status-desc-${b.id}`);
      if (!card || !badge) return;

      const isBlacklisted = this.blacklistedBands.has(b.name);
      const isActive = this.activeCarrierBand === b.name && !isBlacklisted;

      card.className = `rf-band-card ${isActive ? 'active-band' : (isBlacklisted ? 'blacklisted-band' : '')}`;

      if (isBlacklisted) {
        badge.className = 'rf-band-badge blacklisted';
        badge.textContent = 'BLACKLISTED';
        if (desc) {
          desc.textContent = 'LOCKED OUT: Hostile jamming detected on band.';
          desc.style.color = '#EF4444';
        }
      } else if (isActive) {
        badge.className = 'rf-band-badge active';
        badge.textContent = 'ACTIVE CARRIER';
        if (desc) {
          desc.textContent = b.desc;
          desc.style.color = 'var(--color-cyan)';
        }
      } else {
        badge.className = 'rf-band-badge available';
        badge.textContent = 'AVAILABLE';
        if (desc) {
          desc.textContent = 'Channel idle & ready for fallback hopping.';
          desc.style.color = '#22C55E';
        }
      }
    });
  }

  handleJammingDetected(data) {
    if (data.frequency) {
      this.blacklistedBands.add(data.frequency);
    }
    this.updateBandCards();
  }

  handleFrequencyBlacklisted(data) {
    if (data.blacklisted) {
      this.blacklistedBands.add(data.blacklisted);
    }
    if (data.selectedAlternative) {
      this.activeCarrierBand = data.selectedAlternative;
    }
    this.updateBandCards();
  }

  handleBlacklistUpdate(data) {
    if (Array.isArray(data.blacklisted)) {
      this.blacklistedBands = new Set(data.blacklisted);
    }
    this.updateBandCards();
  }

  handleRecoveryCompleted(data) {
    if (data.newFrequency) {
      this.activeCarrierBand = data.newFrequency;
    }
    this.updateBandCards();
    this.fetchIncidents();
  }

  handleIncidentLogged(incident) {
    if (incident) {
      this.incidents.unshift(incident);
      if (this.incidents.length > 50) this.incidents.pop();
      this.renderIncidentsTable(this.incidents);
    }
  }

  async fetchIncidents() {
    try {
      const res = await fetch('/api/rf/incidents?limit=50');
      if (res.ok) {
        const data = await res.json();
        this.incidents = data || [];
        this.renderIncidentsTable(this.incidents);
      }
    } catch (e) {
      console.warn('Could not fetch RF incidents:', e.message);
    }
  }

  renderIncidentsTable(list) {
    const tbody = document.getElementById('rf-incidents-table-body');
    if (!tbody) return;

    if (!list || list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; color: var(--text-dim); padding: 14px;">No RF incidents logged. System operating in nominal spectrum.</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(inc => {
      const isSuccess = inc.recovery_result === 'SUCCESS';
      const statusColor = isSuccess ? '#22C55E' : '#EF4444';
      const timeStr = inc.timestamp ? new Date(inc.timestamp).toLocaleTimeString() : '--:--:--';
      const mttrStr = inc.mttr_sec !== undefined ? `${inc.mttr_sec}s` : '--';

      return `
        <tr style="border-bottom: 1px solid var(--border-subtle);">
          <td style="padding: 6px 12px; font-family: var(--font-mono); font-size: 10px; color: var(--color-cyan);">${escapeHtml(inc.id || '')}</td>
          <td style="padding: 6px 8px; font-family: var(--font-mono); font-size: 10px;">${timeStr}</td>
          <td style="padding: 6px 8px; font-weight: 700;">${escapeHtml(inc.zone_id || 'RED-01')}</td>
          <td style="padding: 6px 8px; color: #EF4444; font-weight: 700;">${escapeHtml(inc.detected_freq || '5.8 GHz')}</td>
          <td style="padding: 6px 8px; font-family: var(--font-mono); font-size: 10px;">${inc.rssi} dBm / ${inc.snr} dB</td>
          <td style="padding: 6px 8px; color: #EF4444;">${escapeHtml(inc.blacklisted_freq || '--')}</td>
          <td style="padding: 6px 8px; color: #22C55E; font-weight: 700;">${escapeHtml(inc.alt_freq_selected || '--')}</td>
          <td style="padding: 6px 8px; font-family: var(--font-mono); color: var(--color-cyan);">${mttrStr}</td>
          <td style="padding: 6px 12px; font-weight: 700; color: ${statusColor}; font-family: var(--font-mono); font-size: 10px;">${escapeHtml(inc.recovery_result || 'RECOVERED')}</td>
        </tr>
      `;
    }).join('');
  }

  setupUIControls() {
    // 1. Profile Buttons
    document.querySelectorAll('[data-rf-profile]').forEach(btn => {
      btn.addEventListener('click', () => {
        const profile = btn.dataset.rfProfile;
        if (socketClient.socket) {
          socketClient.socket.emit('rf:set_profile', profile);
          notifications.show('RF Profile Injected', `Interference scenario switched to ${profile}.`, 'info', 2500);
          eventLog.addEvent(`Operator injected RF profile [${profile}].`, 'NOTICE', 'RF_LINK');
        }
      });
    });

    // 2. Failsafe Policy Selector
    const selectFailsafe = document.getElementById('select-failsafe-policy');
    const sliderFailsafeDelay = document.getElementById('slider-failsafe-delay');
    const valFailsafeDelay = document.getElementById('val-failsafe-delay');

    if (sliderFailsafeDelay && valFailsafeDelay) {
      sliderFailsafeDelay.addEventListener('input', (e) => {
        const delay = parseFloat(e.target.value);
        valFailsafeDelay.textContent = `${delay.toFixed(1)}s`;
        this.emitFailsafeConfig();
      });
    }

    if (selectFailsafe) {
      selectFailsafe.addEventListener('change', () => {
        this.emitFailsafeConfig();
      });
    }

    // 3. Timed Jamming & Auto-Recovery Benchmark Button
    const btnBenchmark = document.getElementById('btn-rf-run-benchmark');
    if (btnBenchmark) {
      btnBenchmark.addEventListener('click', () => {
        this.runTimedBenchmark(8);
      });
    }

    // 4. Manual Step Recovery Button
    const btnManualRecovery = document.getElementById('btn-rf-manual-recovery');
    if (btnManualRecovery) {
      btnManualRecovery.addEventListener('click', () => {
        if (socketClient.socket) {
          socketClient.socket.emit('rf:trigger_recovery', (res) => {
            notifications.show('Recovery Triggered', 'Autonomous multi-step handshake initiated.', 'info', 2000);
          });
        }
      });
    }

    // 5. Clear Blacklist Button
    const btnClearBlacklist = document.getElementById('btn-clear-rf-blacklist');
    if (btnClearBlacklist) {
      btnClearBlacklist.addEventListener('click', () => {
        socketClient.clearRFBlacklist((res) => {
          this.blacklistedBands.clear();
          this.activeCarrierBand = '5.8 GHz';
          this.updateBandCards();
          notifications.show('RF Blacklist Cleared', 'All frequency bands restored to available pool.', 'success', 3000);
          eventLog.addEvent('Frequency Blacklist cleared by operator. Reset to 5.8 GHz primary link.', 'NOTICE', 'RF_LINK');
        });
      });
    }

    // 6. Refresh Incidents Dataset Button
    const btnRefreshIncidents = document.getElementById('btn-refresh-rf-incidents');
    if (btnRefreshIncidents) {
      btnRefreshIncidents.addEventListener('click', () => {
        this.fetchIncidents();
        notifications.show('Dataset Refreshed', 'Loaded latest RF incident telemetry.', 'info', 1500);
      });
    }
  }

  emitFailsafeConfig() {
    const policy = document.getElementById('select-failsafe-policy')?.value || 'RTH';
    const delay = parseFloat(document.getElementById('slider-failsafe-delay')?.value || '3.0');

    if (socketClient.socket) {
      socketClient.socket.emit('rf:set_failsafe_policy', { policy, delaySec: delay }, (res) => {
        notifications.show('Failsafe Configured', `Autonomous policy: ${policy} (${delay}s delay).`, 'info', 2000);
      });
    }
  }

  /**
   * Run 8-second Jamming & Auto-Recovery Test Sequence
   */
  runTimedBenchmark(durationSec = 8) {
    if (this.benchmarkActive) return;
    this.benchmarkActive = true;
    this.benchmarkCountdown = durationSec;

    const btn = document.getElementById('btn-rf-run-benchmark');
    if (btn) btn.disabled = true;

    if (socketClient.socket) {
      socketClient.socket.emit('rf:trigger_jamming', { durationSec, profile: 'COMPLETE_LOSS' });
    }

    notifications.show('Jamming Scenario Active', `Simulating complete RF loss for ${durationSec}s. Observing failsafe...`, 'warning', 4000);
    eventLog.addEvent(`Jamming Benchmark Started: ${durationSec}s blackout countdown active.`, 'CRITICAL', 'RF_LINK');

    this.benchmarkTimer = setInterval(() => {
      this.benchmarkCountdown--;
      if (btn) btn.textContent = `⏳ Blackout: ${this.benchmarkCountdown}s...`;

      if (this.benchmarkCountdown <= 0) {
        clearInterval(this.benchmarkTimer);
        this.benchmarkTimer = null;
        this.benchmarkActive = false;
        if (btn) {
          btn.disabled = false;
          btn.textContent = '⚡ Run 8s Jamming & Auto-Recovery Benchmark';
        }
      }
    }, 1000);
  }

  /**
   * Main Canvas Spectrum & Waterfall Render Loop
   */
  startRenderLoop() {
    const loop = () => {
      this.render();
      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  render() {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const rect = this.canvas.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;

    ctx.clearRect(0, 0, w, h);

    // Split Canvas: Top 60% = Real-time Spectrum Sweep | Bottom 40% = Waterfall Heatmap
    const spectrumHeight = h * 0.62;
    const waterfallHeight = h - spectrumHeight;

    this.drawSpectrumSweep(ctx, w, spectrumHeight);
    this.drawWaterfall(ctx, w, spectrumHeight, waterfallHeight);
  }

  /**
   * Draw Top Spectrum Sweep Trace
   */
  drawSpectrumSweep(ctx, width, height) {
    // 1. Dark Grid Background
    ctx.fillStyle = '#04070c';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(32, 197, 232, 0.08)';
    ctx.lineWidth = 1;

    // Horizontal dBm Grids (-120 dBm to -20 dBm)
    const dbmLines = [-120, -100, -80, -60, -40, -20];
    dbmLines.forEach(dbm => {
      const y = height - ((dbm - (-120)) / 100) * height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(138, 155, 178, 0.4)';
      ctx.font = '8px "JetBrains Mono", monospace';
      ctx.fillText(`${dbm} dBm`, 8, y - 3);
    });

    // Vertical Frequency Channels (2400 MHz to 2480 MHz)
    const channels = [
      { name: 'Ch 1 (2412)', frac: 0.15 },
      { name: 'Ch 6 (2437)', frac: 0.50 },
      { name: 'Ch 11 (2462)', frac: 0.85 }
    ];

    channels.forEach(ch => {
      const x = width * ch.frac;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();

      ctx.fillStyle = 'rgba(138, 155, 178, 0.4)';
      ctx.font = '8px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(ch.name, x, height - 6);
    });

    // 2. Generate Simulated Spectrum Trace
    const m = this.rfMetrics;
    const now = performance.now() / 150;

    ctx.beginPath();
    ctx.moveTo(0, height);

    const points = 120;
    const sampleRow = [];

    for (let i = 0; i <= points; i++) {
      const frac = i / points;
      const x = frac * width;

      // Base Noise Floor
      let powerDbm = m.noiseFloorDbm + (Math.sin(i * 0.4 + now) * 2.5);

      // Carrier Signal Peak (Around Ch 1: frac ~ 0.15)
      const carrierDist = Math.abs(frac - 0.15);
      if (carrierDist < 0.08 && m.signalPercent > 0) {
        const peakPower = m.signalDbm;
        const carrierCurve = Math.cos((carrierDist / 0.08) * (Math.PI / 2));
        powerDbm = Math.max(powerDbm, m.noiseFloorDbm + (peakPower - m.noiseFloorDbm) * carrierCurve);
      }

      // Interference Spikes / Barrage Noise
      if (m.state === 'UNSTABLE' || m.state === 'DISCONNECTED') {
        // Wideband Barrage noise spikes across entire band
        const jammerNoise = (Math.sin(i * 1.2 + now * 2) * Math.cos(i * 0.7 - now)) * 22;
        powerDbm += Math.abs(jammerNoise);
      } else if (m.state === 'DEGRADED') {
        // Narrowband noise spike around center
        const spikeDist = Math.abs(frac - 0.45);
        if (spikeDist < 0.12) {
          powerDbm += (1.0 - (spikeDist / 0.12)) * 18;
        }
      }

      // Map dBm to pixel Y: -120 dBm = height, -20 dBm = 0
      const clampedDbm = Math.max(-120, Math.min(-20, powerDbm));
      const y = height - ((clampedDbm - (-120)) / 100) * height;

      ctx.lineTo(x, y);
      sampleRow.push(clampedDbm);
    }

    ctx.lineTo(width, height);
    ctx.closePath();

    // Color gradient fill based on RF state
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    if (m.state === 'DISCONNECTED') {
      grad.addColorStop(0, 'rgba(239, 68, 68, 0.45)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0.05)');
      ctx.strokeStyle = '#EF4444';
    } else if (m.state === 'DEGRADED' || m.state === 'UNSTABLE') {
      grad.addColorStop(0, 'rgba(245, 166, 35, 0.4)');
      grad.addColorStop(1, 'rgba(245, 166, 35, 0.05)');
      ctx.strokeStyle = '#F5A623';
    } else {
      grad.addColorStop(0, 'rgba(32, 197, 232, 0.35)');
      grad.addColorStop(1, 'rgba(32, 197, 232, 0.02)');
      ctx.strokeStyle = '#20C5E8';
    }

    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Push row to waterfall buffer
    if (Math.floor(now * 10) % 2 === 0) {
      this.waterfallRows.unshift(sampleRow);
      if (this.waterfallRows.length > this.maxWaterfallRows) {
        this.waterfallRows.pop();
      }
    }
  }

  /**
   * Draw Bottom Waterfall Heatmap
   */
  drawWaterfall(ctx, width, startY, height) {
    ctx.fillStyle = '#020408';
    ctx.fillRect(0, startY, width, height);

    ctx.strokeStyle = 'rgba(38, 54, 75, 0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, startY);
    ctx.lineTo(width, startY);
    ctx.stroke();

    ctx.fillStyle = 'rgba(138, 155, 178, 0.5)';
    ctx.font = '8px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('WATERFALL HEATMAP (TIME ➔)', 8, startY + 12);

    if (this.waterfallRows.length === 0) return;

    const rowHeight = height / this.maxWaterfallRows;
    const colCount = this.waterfallRows[0].length;
    const colWidth = width / colCount;

    for (let r = 0; r < this.waterfallRows.length; r++) {
      const row = this.waterfallRows[r];
      const y = startY + r * rowHeight;

      for (let c = 0; c < row.length; c++) {
        const valDbm = row[c];
        // Normalized power: 0 (cold -110dBm) to 1.0 (hot -40dBm)
        const norm = Math.max(0, Math.min(1.0, (valDbm - (-110)) / 70));

        let rCol = 0, gCol = 0, bCol = 0;
        if (norm < 0.35) {
          // Deep Blue / Navy
          bCol = Math.round(norm * 255 * 2.8);
        } else if (norm < 0.70) {
          // Cyan / Green
          const t = (norm - 0.35) / 0.35;
          gCol = Math.round(t * 220);
          bCol = Math.round((1 - t) * 220);
        } else {
          // Amber / Bright Red
          const t = (norm - 0.70) / 0.30;
          rCol = 255;
          gCol = Math.round((1 - t) * 180);
        }

        ctx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
        ctx.fillRect(c * colWidth, y, colWidth + 1, rowHeight + 1);
      }
    }
  }
}

export const rfSimulator = new RFSimulatorModule();
