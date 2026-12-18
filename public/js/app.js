/**
 * AEGIS-7 C2 Platform - Master Frontend Controller
 * Phase 3: Telemetry ingestion, deterministic mission state machine controls, and RF profile switching.
 */

import { SYSTEM_INFO, VIEWS, MISSION_STATES } from './utils/constants.js';
import { formatTime, formatPreciseTime } from './utils/formatters.js';
import { notifications } from './components/notifications.js';
import { eventLog } from './components/eventLog.js';
import { statusIndicators } from './components/statusIndicators.js';
import { socketClient } from './socketClient.js';
import { missionControl } from './modules/missionControl.js';
import { aiVision } from './modules/aiVision.js';
import { rfSimulator } from './modules/rfSimulator.js';
import { threatManager } from './modules/threatManager.js';
import { powerDamageManager } from './modules/powerDamageManager.js';
import { experimentManager } from './modules/experimentManager.js';
import { analyticsReports } from './modules/analyticsReports.js';
import { systemSettings } from './modules/systemSettings.js';
import { showcaseWalkthrough } from './modules/showcaseWalkthrough.js';
import { faceSurveillance } from './modules/faceSurveillance.js';
import { evidenceGallery } from './modules/evidenceGallery.js';
import { audioService } from './services/audioService.js';
import { flightSim3D } from './modules/flightSim3D.js';

// Application State
const state = {
  activeView: VIEWS.OVERVIEW,
  systemHealth: null,
  isPresentationMode: false
};

// DOM References
const elements = {
  clockDisplay: document.getElementById('topbar-clock'),
  navItems: document.querySelectorAll('.nav-item'),
  viewSections: document.querySelectorAll('.view-section'),
  btnPresentation: document.getElementById('btn-presentation-mode'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  themeToggleIcon: document.getElementById('theme-toggle-icon'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),
  btnOpenDiag: document.getElementById('btn-open-diagnostics'),
  btnTestFsm: document.getElementById('btn-test-fsm'),
  btnRefreshHealth: document.getElementById('btn-refresh-health'),
  btnModalCloseAction: document.getElementById('btn-modal-action-close'),
  healthServerSub: document.getElementById('health-server-sub'),
  badgeHealthServer: document.getElementById('badge-health-server'),
  
  // Quick Action Buttons
  btnCmdStart: document.getElementById('btn-cmd-start'),
  btnCmdPause: document.getElementById('btn-cmd-pause'),
  btnCmdRth: document.getElementById('btn-cmd-rth'),
  btnCmdReset: document.getElementById('btn-cmd-reset'),
  selectRfProfile: document.getElementById('select-rf-profile'),
  btnCopyTelemetry: document.getElementById('btn-copy-telemetry')
};

/**
 * Switch active navigation view
 * @param {string} viewId - ID of view section to activate
 */
function switchView(viewId) {
  elements.navItems.forEach(item => {
    if (item.dataset.view === viewId) {
      item.classList.add('active');
    } else {
      item.classList.remove('active');
    }
  });

  elements.viewSections.forEach(section => {
    if (section.id === viewId) {
      section.classList.add('active');
    } else {
      section.classList.remove('active');
    }
  });

  state.activeView = viewId;
  const viewName = viewId.replace('view-', '').toUpperCase();
  eventLog.addEvent(`Operator navigated to ${viewName} module.`, 'INFO', 'OPERATOR');

  // Ensure canvas dimensions match container on view activation
  if (viewId === VIEWS.MISSION && missionControl.canvas) {
    setTimeout(() => missionControl.resizeCanvas(missionControl.canvas), 50);
  } else if (viewId === VIEWS.OVERVIEW && missionControl.miniCanvas) {
    setTimeout(() => missionControl.resizeCanvas(missionControl.miniCanvas), 50);
  } else if (viewId === VIEWS.VISION && aiVision.canvas && aiVision.video) {
    setTimeout(() => {
      const w = aiVision.video.clientWidth || 640;
      const h = aiVision.video.clientHeight || 480;
      aiVision.canvas.width = w;
      aiVision.canvas.height = h;
    }, 50);
  } else if (viewId === VIEWS.RF && rfSimulator.canvas) {
    setTimeout(() => rfSimulator.resizeCanvas(), 50);
  } else if (viewId === VIEWS.REPORTS) {
    setTimeout(() => analyticsReports.initCharts(), 50);
  } else if (viewId === VIEWS.EVIDENCE) {
    evidenceGallery.fetchEvidence();
  } else if (viewId === 'view-3d') {
    flightSim3D.init();
    setTimeout(() => flightSim3D.handleResize(), 60);
  } else if (viewId === 'view-settings') {
    setTimeout(() => systemSettings.fetchSystemStatus(), 50);
  }
}

/**
 * Update the Topbar Clock every second
 */
function updateClock() {
  if (elements.clockDisplay) {
    elements.clockDisplay.textContent = formatTime();
  }
}

/**
 * Fetch System Health from Express Server
 */
async function fetchSystemHealth() {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    const data = await res.json();
    state.systemHealth = data;

    if (elements.healthServerSub) {
      elements.healthServerSub.textContent = `Online | Node ${data.nodeVersion} | Heap: ${data.memoryUsageMb} MB | Up: ${data.uptimeSeconds}s`;
    }
    if (elements.badgeHealthServer) {
      elements.badgeHealthServer.className = 'check-badge passed';
      elements.badgeHealthServer.textContent = '✓';
    }

    eventLog.addEvent(`System Health Check: ${data.system} v${data.version} [State: ${data.simulationState}]`, 'INFO', 'SYSTEM');
  } catch (err) {
    if (elements.healthServerSub) {
      elements.healthServerSub.textContent = `Backend Offline: ${err.message}`;
    }
    if (elements.badgeHealthServer) {
      elements.badgeHealthServer.className = 'check-badge pending';
      elements.badgeHealthServer.textContent = '!';
    }
    notifications.show('Health Check Failed', err.message, 'critical');
    eventLog.addEvent(`Health check failed: ${err.message}`, 'CRITICAL', 'SYSTEM');
  }
}

/**
 * Display System Diagnostic Details Modal
 */
function showDiagnosticsModal() {
  const h = state.systemHealth;
  const content = `
    <div style="display: flex; flex-direction: column; gap: 12px;">
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-family: var(--font-mono); font-size: 12px;">
        <div style="background: var(--bg-secondary); padding: 10px; border-radius: 6px;">
          <span style="color: var(--text-dim); display: block;">SYSTEM IDENTIFIER</span>
          <strong>${SYSTEM_INFO.name}</strong>
        </div>
        <div style="background: var(--bg-secondary); padding: 10px; border-radius: 6px;">
          <span style="color: var(--text-dim); display: block;">VERSION &amp; BUILD</span>
          <strong>v${SYSTEM_INFO.version} (Node ${h?.nodeVersion || 'N/A'})</strong>
        </div>
        <div style="background: var(--bg-secondary); padding: 10px; border-radius: 6px;">
          <span style="color: var(--text-dim); display: block;">C2 SOCKET STATUS</span>
          <strong style="color: ${socketClient.connected ? 'var(--color-green)' : 'var(--color-red)'};">
            ${socketClient.connected ? 'CONNECTED (ONLINE)' : 'DISCONNECTED'}
          </strong>
        </div>
        <div style="background: var(--bg-secondary); padding: 10px; border-radius: 6px;">
          <span style="color: var(--text-dim); display: block;">ROUND-TRIP LATENCY</span>
          <strong>${socketClient.latencyMs !== null ? socketClient.latencyMs + ' ms' : '-- ms'}</strong>
        </div>
      </div>

      <div style="background: var(--bg-secondary); padding: 10px; border-radius: 6px; font-size: 12px;">
        <span style="color: var(--text-dim); display: block; margin-bottom: 4px;">TARGET EVENT SPECIFICATION</span>
        <strong>${SYSTEM_INFO.eventTag}</strong>
      </div>

      <div class="callout-box" style="margin-top: 4px;">
        <strong>Validation Note:</strong> The platform operates entirely on local compute resources without external API dependencies or physical telemetry requirements.
      </div>
    </div>
  `;

  statusIndicators.showModal('AEGIS-7 System Diagnostics Matrix', content);
}

/**
 * Display Interactive State Transition Test Modal
 */
function showFsmTransitionModal() {
  const currentState = socketClient.latestTelemetry?.state || 'IDLE';
  const statesOptions = Object.values(MISSION_STATES).map(st => `
    <option value="${st}" ${st === currentState ? 'selected' : ''}>${st}</option>
  `).join('');

  const content = `
    <div style="display: flex; flex-direction: column; gap: 14px;">
      <p style="font-size: 12px; color: var(--text-muted);">
        The state machine enforces strict, deterministic transition rules. Test any transition to observe lawful state changes or rejection of prohibited transitions.
      </p>

      <div style="display: flex; flex-direction: column; gap: 6px;">
        <label style="font-size: 11px; text-transform: uppercase; color: var(--text-dim); font-weight: 700;">
          Target State Selection:
        </label>
        <select id="modal-select-fsm-state" class="stream-search-input" style="width: 100%; padding: 8px; font-size: 13px;">
          ${statesOptions}
        </select>
      </div>

      <div style="display: flex; flex-direction: column; gap: 6px;">
        <label style="font-size: 11px; text-transform: uppercase; color: var(--text-dim); font-weight: 700;">
          Transition Reason / Note:
        </label>
        <input type="text" id="modal-input-fsm-reason" class="stream-search-input" style="width: 100%; padding: 8px;" value="Demonstration verification transition" />
      </div>

      <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 10px;">
        <button id="modal-btn-execute-transition" class="btn btn-primary">
          <span>Attempt Transition</span>
        </button>
      </div>
    </div>
  `;

  statusIndicators.showModal(`Finite State Machine Transition (Current: ${currentState})`, content);

  const execBtn = document.getElementById('modal-btn-execute-transition');
  if (execBtn) {
    execBtn.addEventListener('click', () => {
      const selectEl = document.getElementById('modal-select-fsm-state');
      const reasonEl = document.getElementById('modal-input-fsm-reason');
      const targetState = selectEl.value;
      const reason = reasonEl.value.trim() || 'Manual test transition';

      socketClient.setState(targetState, reason);
      statusIndicators.closeModal();
    });
  }
}

/**
 * Setup All UI Listeners
 */
function setupEventListeners() {
  // Navigation items in sidebar
  elements.navItems.forEach(item => {
    item.addEventListener('click', () => {
      const viewId = item.dataset.view;
      if (viewId) switchView(viewId);
    });
  });

  // In-page navigation buttons
  document.querySelectorAll('[data-nav-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.navTarget;
      if (target) switchView(target);
    });
  });

  // Command Button: Launch Mission
  if (elements.btnCmdStart) {
    elements.btnCmdStart.addEventListener('click', () => {
      socketClient.startMission();
    });
  }

  // Command Button: Pause Mission
  if (elements.btnCmdPause) {
    elements.btnCmdPause.addEventListener('click', () => {
      socketClient.pauseMission();
    });
  }

  // Command Button: Return To Home
  if (elements.btnCmdRth) {
    elements.btnCmdRth.addEventListener('click', () => {
      socketClient.returnToHome();
    });
  }

  // Command Button: Reset Simulation
  if (elements.btnCmdReset) {
    elements.btnCmdReset.addEventListener('click', () => {
      socketClient.resetSimulation();
      const overlay = document.getElementById('self-destruct-overlay');
      if (overlay) overlay.style.display = 'none';
      if (missionControl) {
        missionControl.isDestroyed = false;
        missionControl.particles = [];
        missionControl.screenFlashAlpha = 0.0;
      }
      notifications.show('Simulation Reset', 'Telemetry baseline restored to home origin.', 'info', 2500);
    });
  }

  // RF Link Profile Dropdown
  if (elements.selectRfProfile) {
    elements.selectRfProfile.addEventListener('change', (e) => {
      socketClient.setRFProfile(e.target.value);
    });
  }

  // FSM Transition Modal Trigger
  if (elements.btnTestFsm) {
    elements.btnTestFsm.addEventListener('click', () => {
      showFsmTransitionModal();
    });
  }

  // Copy Raw Telemetry JSON Button
  if (elements.btnCopyTelemetry) {
    elements.btnCopyTelemetry.addEventListener('click', () => {
      const dump = document.getElementById('raw-telemetry-dump');
      if (dump && dump.textContent) {
        navigator.clipboard.writeText(dump.textContent).then(() => {
          notifications.show('Copied to Clipboard', 'Raw telemetry JSON payload copied.', 'success', 2000);
        }).catch(() => {
          notifications.show('Copy Failed', 'Clipboard access denied.', 'warning', 2000);
        });
      }
    });
  }

  // Diagnostics Modal Trigger
  if (elements.btnOpenDiag) {
    elements.btnOpenDiag.addEventListener('click', () => {
      showDiagnosticsModal();
    });
  }

  // Close Diagnostics Modal footer button
  if (elements.btnModalCloseAction) {
    elements.btnModalCloseAction.addEventListener('click', () => {
      statusIndicators.closeModal();
    });
  }

  // Refresh Health
  if (elements.btnRefreshHealth) {
    elements.btnRefreshHealth.addEventListener('click', () => {
      fetchSystemHealth();
      notifications.show('Diagnostics Refreshed', 'Subsystem health checked against backend API.', 'info', 2000);
    });
  }

  // Presentation Mode Toggle
  if (elements.btnPresentation) {
    elements.btnPresentation.addEventListener('click', () => {
      state.isPresentationMode = !state.isPresentationMode;
      document.body.classList.toggle('presentation-mode', state.isPresentationMode);

      if (state.isPresentationMode) {
        notifications.show('Presentation Mode', 'Sidebar collapsed for competition presentation.', 'info', 3000);
        eventLog.addEvent('Presentation Mode activated by operator.', 'INFO', 'OPERATOR');
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        }
      } else {
        notifications.show('Standard C2 Mode', 'Full operator controls restored.', 'info', 2000);
        eventLog.addEvent('Standard C2 Mode restored.', 'INFO', 'OPERATOR');
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
    });
  }
}

/**
 * Bootstrap Application
 */
document.addEventListener('DOMContentLoaded', () => {
  eventLog.addEvent('AEGIS-7 C2 Interface bootstrapping...', 'INFO', 'SYSTEM');
  // Initialize Dark / Light Theme Toggle
  const applyTheme = (theme) => {
    const isLight = theme === 'light';
    if (isLight) {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    if (elements.themeToggleIcon) elements.themeToggleIcon.textContent = isLight ? '🌙' : '☀️';
    if (elements.themeToggleLabel) elements.themeToggleLabel.textContent = isLight ? 'Dark' : 'Light';
    if (elements.btnThemeToggle) elements.btnThemeToggle.setAttribute('aria-pressed', String(isLight));
  };

  applyTheme(localStorage.getItem('aegis-theme') === 'light' ? 'light' : 'dark');

  if (elements.btnThemeToggle) {
    elements.btnThemeToggle.addEventListener('click', () => {
      const nextTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      localStorage.setItem('aegis-theme', nextTheme);
      applyTheme(nextTheme);
    });
  }

  setupEventListeners();
  updateClock();
  setInterval(updateClock, 1000);
  
  // Initialize Socket.IO real-time telemetry link
  socketClient.init();

  // Initialize Tactical Mission Control Map
  missionControl.init();

  // Initialize AI Surveillance & Computer Vision Pipeline
  aiVision.init();

  // Initialize RF Resilience & Spectrum Simulator
  rfSimulator.init();

  // Initialize Threat & Incident Management Engine
  threatManager.init();

  // Initialize LiPo Battery & Subsystem Damage Engine
  powerDamageManager.init();

  // Initialize Research Experiment Framework & Analytics Reports
  experimentManager.init();
  analyticsReports.init();

  // Initialize System Settings & Competition Showcase Walkthrough
  systemSettings.init();
  showcaseWalkthrough.init();

  // Initialize AI Face Surveillance & Evidence Gallery
  faceSurveillance.init();
  evidenceGallery.init();

  // Initialize Synchronized 3D Flight Simulator
  flightSim3D.init();

  // Initialize Centralized Audio Service & Procedural Synthesizers
  audioService.init();
  
  // Query backend health
  fetchSystemHealth();
});
