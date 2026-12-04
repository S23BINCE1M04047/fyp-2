/**
 * AEGIS-7 Research Experiment Manager Module
 * Coordinates automated benchmark execution, trial progress monitoring,
 * and historical experiment archive management.
 */

import { formatTime, escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { statusIndicators } from '../components/statusIndicators.js';
import { socketClient } from '../socketClient.js';

class ExperimentManager {
  constructor() {
    this.scenarios = [];
    this.activeTrial = null;
    this.trialHistory = [];
    this.selectedScenarioId = 'SCENARIO_A';

    // DOM references
    this.containerScenarios = null;
    this.containerHistory = null;
    this.elProgressBar = null;
    this.elProgressPct = null;
    this.elElapsedTimer = null;
    this.elActiveStatus = null;
  }

  async init() {
    this.containerScenarios = document.getElementById('experiment-scenarios-grid');
    this.containerHistory = document.getElementById('experiment-history-tbody');
    this.elProgressBar = document.getElementById('trial-progress-bar');
    this.elProgressPct = document.getElementById('trial-progress-pct');
    this.elElapsedTimer = document.getElementById('trial-elapsed-timer');
    this.elActiveStatus = document.getElementById('trial-active-status');

    this.setupUIControls();
    await this.fetchScenarios();
    await this.fetchHistory();
    this.renderScenarios();
    this.renderHistory();
  }

  async fetchScenarios() {
    try {
      const res = await fetch('/api/scenarios');
      if (res.ok) {
        this.scenarios = await res.json();
      }
    } catch (err) {
      console.warn('Using offline scenario definitions:', err.message);
      this.scenarios = [
        { id: 'SCENARIO_A', code: 'EXP-A', name: 'Nominal Perimeter Patrol', durationSec: 30, category: 'BASELINE' },
        { id: 'SCENARIO_B', code: 'EXP-B', name: 'Electronic Warfare RF Jamming', durationSec: 35, category: 'COMMUNICATION' },
        { id: 'SCENARIO_C', code: 'EXP-C', name: 'Critical Battery Depletion', durationSec: 25, category: 'POWER' },
        { id: 'SCENARIO_D', code: 'EXP-D', name: 'Motor Degradation & Bird Strike', durationSec: 30, category: 'DAMAGE' },
        { id: 'SCENARIO_E', code: 'EXP-E', name: 'Compound Multi-Hazard Benchmark', durationSec: 40, category: 'RESILIENCE' }
      ];
    }
  }

  async fetchHistory() {
    try {
      const res = await fetch('/api/experiments');
      if (res.ok) {
        this.trialHistory = await res.json();
      }
    } catch (err) {
      console.warn('Failed to load trial history:', err.message);
    }
  }

  setupUIControls() {
    // Run Trial Button
    const btnRun = document.getElementById('btn-run-scenario');
    if (btnRun) {
      btnRun.addEventListener('click', () => {
        this.startSelectedScenario();
      });
    }

    // Stop Trial Button
    const btnStop = document.getElementById('btn-stop-scenario');
    if (btnStop) {
      btnStop.addEventListener('click', () => {
        this.stopActiveScenario();
      });
    }

    // Refresh History Button
    const btnRefresh = document.getElementById('btn-refresh-experiments');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', async () => {
        await this.fetchHistory();
        this.renderHistory();
        notifications.show('History Refreshed', 'Experiment archive synchronized.', 'info', 2000);
      });
    }
  }

  renderScenarios() {
    if (!this.containerScenarios) return;

    this.containerScenarios.innerHTML = this.scenarios.map(sc => {
      const isSelected = sc.id === this.selectedScenarioId;
      return `
        <div class="metric-card scenario-card ${isSelected ? 'selected' : ''}" data-scenario-select="${escapeHtml(sc.id)}" style="cursor: pointer; border-left: 3px solid ${isSelected ? 'var(--color-cyan)' : 'var(--border-color)'}; transition: all 0.2s ease;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
            <span class="badge ${sc.category === 'BASELINE' ? 'ok' : 'warn'}" style="font-size: 9px; padding: 2px 6px; border-radius: 3px; font-family: var(--font-mono);">${escapeHtml(sc.category || 'TEST')}</span>
            <span style="font-family: var(--font-mono); font-size: 11px; color: var(--color-cyan); font-weight: 700;">⏱ ${sc.durationSec}s</span>
          </div>
          <div style="font-size: 13px; font-weight: 700; color: var(--text-primary); margin-bottom: 4px;">${escapeHtml(sc.name)}</div>
          <div style="font-size: 11px; color: var(--text-muted); line-height: 1.4; margin-bottom: 8px;">${escapeHtml(sc.description || '')}</div>
          <div style="display: flex; justify-content: space-between; font-size: 10px; color: var(--text-dim); font-family: var(--font-mono);">
            <span>CODE: ${escapeHtml(sc.code || sc.id)}</span>
            <span>EVENTS: ${(sc.plannedEvents || []).length} steps</span>
          </div>
        </div>
      `;
    }).join('');

    // Bind click selection
    this.containerScenarios.querySelectorAll('[data-scenario-select]').forEach(card => {
      card.addEventListener('click', () => {
        this.selectedScenarioId = card.dataset.scenarioSelect;
        this.renderScenarios();
        const sc = this.scenarios.find(s => s.id === this.selectedScenarioId);
        const nameEl = document.getElementById('trial-selected-name');
        if (nameEl && sc) nameEl.textContent = `${sc.code}: ${sc.name} (${sc.durationSec}s)`;
      });
    });

    const activeSc = this.scenarios.find(s => s.id === this.selectedScenarioId);
    const nameEl = document.getElementById('trial-selected-name');
    if (nameEl && activeSc) nameEl.textContent = `${activeSc.code}: ${activeSc.name} (${activeSc.durationSec}s)`;
  }

  renderHistory() {
    if (!this.containerHistory) return;

    if (this.trialHistory.length === 0) {
      this.containerHistory.innerHTML = `
        <tr>
          <td colspan="7" style="text-align: center; color: var(--text-dim); padding: 24px;">
            No experiment trials recorded yet. Launch a benchmark scenario to collect research data.
          </td>
        </tr>`;
      return;
    }

    this.containerHistory.innerHTML = this.trialHistory.map(t => {
      const m = t.summaryMetrics || {};
      const dateStr = t.timestamp ? new Date(t.timestamp).toLocaleTimeString() : 'N/A';
      return `
        <tr>
          <td style="font-family: var(--font-mono); font-weight: 700; color: var(--color-cyan);">${escapeHtml(t.id)}</td>
          <td>${escapeHtml(t.scenarioName || t.scenarioId)}</td>
          <td style="font-family: var(--font-mono); font-size: 11px;">${dateStr}</td>
          <td><span class="badge ${t.status === 'COMPLETED' ? 'ok' : 'warn'}">${escapeHtml(t.status)}</span></td>
          <td style="font-family: var(--font-mono);">${m.completionRatePct !== undefined ? m.completionRatePct + '%' : '100%'}</td>
          <td style="font-family: var(--font-mono);">${m.energyConsumedWh !== undefined ? m.energyConsumedWh.toFixed(1) + ' Wh' : 'N/A'}</td>
          <td>
            <div style="display: flex; gap: 6px;">
              <a href="/api/experiments/${escapeHtml(t.id)}/export/report" target="_blank" class="btn" style="padding: 2px 8px; font-size: 10px; text-decoration: none;">📄 Report</a>
              <a href="/api/experiments/${escapeHtml(t.id)}/export/csv" download class="btn" style="padding: 2px 8px; font-size: 10px; text-decoration: none;">⬇ CSV</a>
            </div>
          </td>
        </tr>`;
    }).join('');
  }

  startSelectedScenario() {
    if (this.activeTrial && this.activeTrial.status === 'RUNNING') {
      notifications.show('Trial in Progress', 'Please wait for current trial to finish or stop it.', 'warning', 3000);
      return;
    }

    if (socketClient.socket) {
      socketClient.socket.emit('experiment:start', { scenarioId: this.selectedScenarioId }, (res) => {
        if (!res || !res.success) {
          notifications.show('Execution Error', res?.error || 'Failed to start scenario.', 'critical', 4000);
        }
      });
    }
  }

  stopActiveScenario() {
    if (socketClient.socket) {
      socketClient.socket.emit('experiment:stop', (res) => {
        notifications.show('Trial Stopped', 'Experiment manually aborted.', 'warning', 2500);
      });
    }
  }

  handleTrialStart(data) {
    this.activeTrial = {
      id: data.trialId,
      scenario: data.scenario,
      durationSec: data.durationSec,
      elapsedSec: 0,
      status: 'RUNNING'
    };

    if (this.elActiveStatus) {
      this.elActiveStatus.textContent = 'RUNNING';
      this.elActiveStatus.className = 'status-pill online';
    }

    notifications.show('Experiment Started', `Benchmark trial [${data.scenario.code}] running (${data.durationSec}s).`, 'info', 3500);
    eventLog.addEvent(`Experiment Started: [${data.trialId}] running scenario ${data.scenario.name}`, 'NOTICE', 'RESEARCH');
  }

  handleTrialProgress(data) {
    if (!this.activeTrial) return;
    this.activeTrial.elapsedSec = data.elapsedSec;

    if (this.elProgressBar) {
      this.elProgressBar.style.width = `${data.progressPct}%`;
    }
    if (this.elProgressPct) {
      this.elProgressPct.textContent = `${data.progressPct}%`;
    }
    if (this.elElapsedTimer) {
      this.elElapsedTimer.textContent = `${data.elapsedSec.toFixed(1)}s / ${data.durationSec}s`;
    }

    // Update live monitor badges
    const sample = data.latestSample || {};
    const elLiveState = document.getElementById('trial-live-state');
    const elLiveBat = document.getElementById('trial-live-battery');
    const elLiveRf = document.getElementById('trial-live-rf');

    if (elLiveState) elLiveState.textContent = sample.state || 'IDLE';
    if (elLiveBat) elLiveBat.textContent = `${sample.batterySoC !== undefined ? sample.batterySoC.toFixed(1) : 100}%`;
    if (elLiveRf) elLiveRf.textContent = `${sample.rfSignal !== undefined ? sample.rfSignal : 100}% (${sample.rfState || 'CONNECTED'})`;
  }

  handleTrialComplete(data) {
    this.activeTrial = null;

    if (this.elActiveStatus) {
      this.elActiveStatus.textContent = data.status || 'COMPLETED';
      this.elActiveStatus.className = 'status-pill sim';
    }
    if (this.elProgressBar) {
      this.elProgressBar.style.width = '100%';
    }
    if (this.elProgressPct) {
      this.elProgressPct.textContent = '100%';
    }

    notifications.show(
      'Trial Completed',
      `Benchmark trial [${data.id}] completed (${data.summaryMetrics.completionRatePct}% completion rate).`,
      'success', 5000
    );
    eventLog.addEvent(
      `Trial Completed: [${data.id}] finished. Artifacts saved in data/exports/.`,
      'NOTICE', 'RESEARCH'
    );

    // Refresh history
    this.fetchHistory().then(() => this.renderHistory());
  }
}

export const experimentManager = new ExperimentManager();
