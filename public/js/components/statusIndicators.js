/**
 * AEGIS-7 Status Indicators & Telemetry Component
 * Manages metric cards, subsystem health pills, and modal dialogs.
 */

import { formatPercent, escapeHtml } from '../utils/formatters.js';

class StatusIndicators {
  constructor() {
    this.modalEl = document.getElementById('c2-modal');
    this.modalTitleEl = document.getElementById('c2-modal-title');
    this.modalBodyEl = document.getElementById('c2-modal-body');
    this.modalCloseBtn = document.getElementById('btn-close-modal');
    this.initModal();
  }

  initModal() {
    if (this.modalCloseBtn && this.modalEl) {
      this.modalCloseBtn.addEventListener('click', () => {
        this.closeModal();
      });

      this.modalEl.addEventListener('click', (e) => {
        if (e.target === this.modalEl) {
          this.closeModal();
        }
      });
    }
  }

  showModal(title, htmlContent) {
    if (!this.modalEl) return;
    if (this.modalTitleEl) this.modalTitleEl.textContent = title;
    if (this.modalBodyEl) this.modalBodyEl.innerHTML = htmlContent;
    this.modalEl.classList.add('active');
  }

  closeModal() {
    if (!this.modalEl) return;
    this.modalEl.classList.remove('active');
  }

  /**
   * Update Mission Status Card
   */
  updateMission(state, waypoint = 'WP-0 (Base)', progress = 0) {
    const stateEl = document.getElementById('card-mission-state');
    const wpEl = document.getElementById('card-waypoint-info');
    const barEl = document.getElementById('card-mission-progress');

    if (stateEl) stateEl.textContent = state;
    if (wpEl) wpEl.textContent = waypoint;
    if (barEl) barEl.style.width = `${progress}%`;
  }

  /**
   * Update AI Detection Status Card
   */
  updateAI(status, detections = 0, fps = 0, latencyMs = 0) {
    const statusEl = document.getElementById('card-ai-status');
    const infoEl = document.getElementById('card-ai-metrics');

    if (statusEl) statusEl.textContent = status;
    if (infoEl) {
      infoEl.textContent = `${detections} objs | ${fps.toFixed(1)} FPS | ${latencyMs.toFixed(0)} ms`;
    }
  }

  /**
   * Update RF Link Status Card
   */
  updateRF(state, signalPct = 100, packetLossPct = 0) {
    const stateEl = document.getElementById('card-rf-status');
    const qualityEl = document.getElementById('card-rf-quality');

    if (stateEl) stateEl.textContent = state;
    if (qualityEl) {
      qualityEl.textContent = `${signalPct}% Sig | ${packetLossPct}% Loss`;
    }
  }

  /**
   * Update Battery Indicator Card
   */
  updateBattery(percentage, status = 'Nominal') {
    const levelEl = document.getElementById('card-battery-level');
    const statusEl = document.getElementById('card-battery-status');
    const barEl = document.getElementById('card-battery-bar');

    if (levelEl) levelEl.textContent = formatPercent(percentage);
    if (statusEl) statusEl.textContent = status;
    if (barEl) {
      barEl.style.width = `${Math.max(0, Math.min(100, percentage))}%`;
      if (percentage <= 15) {
        barEl.style.backgroundColor = 'var(--color-red)';
      } else if (percentage <= 30) {
        barEl.style.backgroundColor = 'var(--color-amber)';
      } else {
        barEl.style.backgroundColor = 'var(--color-green)';
      }
    }
  }

  /**
   * Update Threat & Incident Summary Counters
   */
  updateThreat(stats = {}) {
    const elNotice = document.getElementById('threat-stat-notice');
    const elWarning = document.getElementById('threat-stat-warning');
    const elCritical = document.getElementById('threat-stat-critical');
    const elEmergency = document.getElementById('threat-stat-emergency');
    const elTotal = document.getElementById('threat-counter-total');
    const elUnack = document.getElementById('threat-counter-unack');

    if (elNotice) elNotice.textContent = stats.notice || 0;
    if (elWarning) elWarning.textContent = stats.warning || 0;
    if (elCritical) elCritical.textContent = stats.critical || 0;
    if (elEmergency) elEmergency.textContent = stats.emergency || 0;
    if (elTotal) elTotal.textContent = stats.total || 0;
    if (elUnack) elUnack.textContent = stats.unacknowledged || 0;

    // Overview summary pills
    const countNotice = document.getElementById('count-notice');
    const countWarning = document.getElementById('count-warning');
    const countCritical = document.getElementById('count-critical');
    const countInfo = document.getElementById('count-info');

    if (countNotice) countNotice.textContent = stats.notice || 0;
    if (countWarning) countWarning.textContent = stats.warning || 0;
    if (countCritical) countCritical.textContent = (stats.critical || 0) + (stats.emergency || 0);
    if (countInfo) countInfo.textContent = stats.total || 0;
  }
}

export const statusIndicators = new StatusIndicators();
