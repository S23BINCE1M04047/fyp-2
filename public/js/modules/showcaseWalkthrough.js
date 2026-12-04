/**
 * AEGIS-7 Competition Showcase & Demonstration Controller
 * Phase J: Competition Presentation & Verification Mode
 *
 * Automated, guided 10-stage demonstration pipeline for AeroFusion / NICAT AeroHack 2026 judges.
 * Automatically coordinates view transitions, subsystem state changes, live fault injections,
 * and provides structured presentation talking points covering all 10 architectural phases.
 */

import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { socketClient } from '../socketClient.js';

const DEMO_STAGES = [
  {
    index: 1,
    title: 'System Diagnostics & Mathematical Invariant Lock',
    viewId: 'view-overview',
    subsystem: 'AVIONICS & C2 INTEGRITY',
    actionNote: 'Resetting all subsystems and verifying mathematical complementarity (Damage% + Health% === 100%)...',
    talkingPoints: [
      'AEGIS-7 is an autonomous aerospace Command & Control (C2) and communication resilience platform engineered for contested edge environments.',
      'Enforces strict mathematical complementarity: Damage% + Health% === 100% strictly preserved across all subsystem states.',
      'Operates completely self-contained on local edge hardware with zero cloud dependencies or paid APIs.'
    ],
    execute: (self) => {
      if (typeof socketClient.resetAllSubsystems === 'function') socketClient.resetAllSubsystems();
      if (typeof socketClient.repairAllDamage === 'function') socketClient.repairAllDamage();
      if (typeof socketClient.clearRFBlacklist === 'function') socketClient.clearRFBlacklist();
    }
  },
  {
    index: 2,
    title: 'Full-Screen Zone & Mission Control: Option A — Autonomous Patrol',
    viewId: 'view-mission',
    subsystem: 'AUTONOMOUS PATROL & GEOFENCING',
    actionNote: 'Arming drone to AUTO_PATROL and advancing sequential perimeter waypoints...',
    talkingPoints: [
      'Dedicated full-screen tactical operating theater with high-contrast aerospace map rendering.',
      'Option A executes autonomous waypoint sequence around Islamabad perimeter with real-time heading vectors and cross-track distance.',
      'Dynamic geofencing continuously checks boundaries for Safe, Caution, and Red/Jamming exclusion zones.'
    ],
    execute: (self) => {
      if (typeof socketClient.setFlightMode === 'function') socketClient.setFlightMode('AUTO_PATROL');
      if (typeof socketClient.setState === 'function') {
        socketClient.setState('READY');
        setTimeout(() => {
          socketClient.setState('AUTO_PATROL');
        }, 600);
      }
    }
  },
  {
    index: 3,
    title: 'Interactive Manual Control & Dynamic Speed Governor (Option B)',
    viewId: 'view-mission',
    subsystem: 'MANUAL KINEMATICS & VELOCITY SCALING',
    actionNote: 'Engaging MANUAL_CONTROL with click-to-move kinematic pathing and 1.5x speed scaling...',
    talkingPoints: [
      'Option B allows the operator to click anywhere on the tactical map to establish an immediate flight destination.',
      'Deterministic kinematics calculate real acceleration, climb, and turn rates with strictly zero coordinate teleportation.',
      'Working on-page speed governor (0.5x, 1x, 1.5x, 2x, 3x, and slider) dynamically scales simulated velocity within the 18 m/s structural envelope.'
    ],
    execute: (self) => {
      if (typeof socketClient.setFlightMode === 'function') socketClient.setFlightMode('MANUAL_CONTROL');
      if (typeof socketClient.setSpeedMultiplier === 'function') socketClient.setSpeedMultiplier(1.5);
      if (typeof socketClient.setManualDestination === 'function') {
        socketClient.setManualDestination(33.6870, 73.0510, 40.0);
      }
    }
  },
  {
    index: 4,
    title: 'Synchronized 3D Flight Simulator (Three.js Digital Twin)',
    viewId: 'view-3d',
    subsystem: '3D WEBGL DIGITAL TWIN',
    actionNote: 'Engaging real-time 3D flight simulator twin with dynamic aerodynamic banking...',
    talkingPoints: [
      'Three.js WebGL digital twin operates in real-time lockstep with 2D kinematic telemetry stream.',
      'Aerodynamic flight dynamics: forward speed induces nose-down pitch (up to -16°); heading change induces coordinated banking roll (up to ±24°).',
      'Procedural carbon-fiber octagonal airframe, spinning dual-blade rotors, C2 tower, and 3 camera perspectives (Chase, Orbit, Tower).'
    ],
    execute: (self) => {
      window.dispatchEvent(new Event('resize'));
    }
  },
  {
    index: 5,
    title: 'Red Zone Incursion & Hostile Projectile Simulation',
    viewId: 'view-mission',
    subsystem: 'HOSTILE THREAT & DAMAGE MODEL',
    actionNote: 'Simulating Red Zone incursion, incoming projectile entity, and visual impact blast...',
    talkingPoints: [
      'Simulated entry into hostile RED ZONE triggers an active incoming hostile threat event.',
      'Virtual projectile animates toward the drone with canvas shockwaves, particle blast effects, and procedural acoustic detonation.',
      '5-second cooldown window prevents frame spam; airframe health drops while maximum allowable airspeed is automatically capped.'
    ],
    execute: (self) => {
      if (typeof socketClient.setFlightMode === 'function') socketClient.setFlightMode('AUTO_PATROL');
      if (typeof socketClient.triggerProjectileImpact === 'function') {
        socketClient.triggerProjectileImpact('ZONE-RED-01', 20.0);
      }
    }
  },
  {
    index: 6,
    title: 'Electronic Warfare Jamming, Selective Blacklist & Channel Hopping',
    viewId: 'view-rf',
    subsystem: 'RF SPECTRUM RESILIENCE',
    actionNote: 'Injecting severe barrage jamming on 5.8 GHz and executing 5-step autonomous recovery...',
    talkingPoints: [
      'Adversary EW barrage collapses 5.8 GHz carrier: RSSI drops to -115 dBm and SNR falls to -6 dB.',
      'Selective frequency blacklisting blacklists ONLY the compromised 5.8 GHz carrier, keeping 2.4 GHz and 900 MHz open.',
      'Autonomous 5-step recovery re-establishes link on 2.4 GHz, computes safe evasion waypoint (>=100m clearance), and diverts flight route around hazard.'
    ],
    execute: (self) => {
      if (typeof socketClient.setRFProfile === 'function') {
        socketClient.setRFProfile('SEVERE_INTERFERENCE');
        setTimeout(() => {
          if (typeof socketClient.triggerRFRecovery === 'function') socketClient.triggerRFRecovery();
        }, 1200);
      }
    }
  },
  {
    index: 7,
    title: 'Edge AI Facial Surveillance & Biometric Matching',
    viewId: 'view-vision',
    subsystem: 'AI BIOMETRICS & PRIVACY',
    actionNote: 'Ingesting aerial camera stream for local face detection and cosine similarity matching...',
    talkingPoints: [
      'Client-side face detection via BlazeFace executes directly in browser using WebGL hardware acceleration.',
      'Operators enroll reference identity photos to create 32-dimensional normalized embedding vectors.',
      'Cosine similarity classification: >= 0.70 MATCHED, 0.55-0.69 UNCERTAIN, < 0.55 UNKNOWN. Enforces consent-based local processing.'
    ],
    execute: (self) => {
      window.dispatchEvent(new Event('resize'));
    }
  },
  {
    index: 8,
    title: 'Local Evidence Gallery & Secure Relational Storage',
    viewId: 'view-evidence',
    subsystem: 'EVIDENCE ACQUISITION & SQLITE',
    actionNote: 'Querying captured surveillance frames in data/evidence/faces/ and SQLite database...',
    talkingPoints: [
      'Captured face frames and bounding boxes are saved to dedicated local directory data/evidence/faces/.',
      'Relational SQLite database (node:sqlite WAL mode) indexes evidence with confidence, similarity scores, and timestamps.',
      'Evidence Gallery provides single-click inspection, RFC-4180 CSV / JSON exports, and permanent physical disk unlinking.'
    ],
    execute: (self) => {
      window.dispatchEvent(new Event('resize'));
    }
  },
  {
    index: 9,
    title: 'Emergency Defensive Self-Destruction Protocol',
    viewId: 'view-mission',
    subsystem: 'EMERGENCY PROTOCOL & FSM',
    actionNote: 'Demonstrating dual-failure safety gate, 10s countdown, and abort authority...',
    talkingPoints: [
      'Dual-failure safety lockout: Platform initiates self-destruction ONLY when Damage >= 100% AND Comms === DISCONNECTED.',
      'Single failure safety: 100% damage with link intact engages emergency landing; blackout with healthy drone engages RTH.',
      'Features full-screen red pulsing strobe, accelerating acoustic beeps, 10-second timer, operator abort authority, and virtual blast animation.'
    ],
    execute: (self) => {
      notifications.show(
        'Self-Destruct Protocol Armed (Drill Ready)',
        'Dual-failure gate (100% Damage + Blackout) or manual operator drill trigger ready.',
        'warning',
        4000
      );
    }
  },
  {
    index: 10,
    title: 'Research Benchmark Analytics & Printable Dossier Generation',
    viewId: 'view-reports',
    subsystem: 'RESEARCH & EVALUATION',
    actionNote: 'Rendering 6 research charts (including MTTR Comparison & Confidence Distribution)...',
    talkingPoints: [
      'Research dashboard renders 6 real-time Chart.js visualizations including MTTR Benchmarks and Cosine Similarity distribution.',
      'Persistent SQLite database logs 11 event categories with automated CSV and JSON export endpoints.',
      'Generates comprehensive printable HTML dossiers for academic evaluation and competition judging.'
    ],
    execute: (self) => {
      window.dispatchEvent(new Event('resize'));
    }
  }
];

class ShowcaseWalkthroughController {
  constructor() {
    this.isActive = false;
    this.currentStageIndex = 0;
    this.autoPlayInterval = null;
    this.autoPlayRemainingSec = 18;
    this.autoPlayDuration = 18;

    this.elements = {};
  }

  init() {
    this.buildOverlayDom();
    this.bindDom();
  }

  buildOverlayDom() {
    if (document.getElementById('showcase-overlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'showcase-overlay';
    overlay.className = 'showcase-overlay hidden';
    overlay.innerHTML = `
      <div class="showcase-card">
        <div class="showcase-header">
          <div class="showcase-header-left">
            <span class="showcase-badge">AeroFusion '26 Showcase</span>
            <span id="showcase-stage-counter" class="showcase-stage-counter">Stage 1 of 10</span>
          </div>
          <button id="btn-showcase-close" class="showcase-close" title="Exit Showcase Mode">&times;</button>
        </div>

        <div class="showcase-progress-bar-bg">
          <div id="showcase-progress-bar" class="showcase-progress-bar" style="width: 14%;"></div>
        </div>

        <div class="showcase-body">
          <div class="showcase-meta-row">
            <span id="showcase-subsystem-pill" class="showcase-subsystem-pill">AVIONICS</span>
            <span id="showcase-auto-timer" class="showcase-timer-pill">Auto-advance in 18s</span>
          </div>

          <h2 id="showcase-title" class="showcase-title">System Diagnostics & Edge Readiness</h2>

          <div id="showcase-action-banner" class="showcase-action-banner">
            <span>⚡ Action:</span> <span id="showcase-action-text">Resetting all subsystems...</span>
          </div>

          <div class="showcase-talking-points">
            <div class="showcase-tp-label">🎙 PRESENTATION TALKING POINTS:</div>
            <ul id="showcase-tp-list" class="showcase-tp-list">
              <li>Talking point 1</li>
            </ul>
          </div>
        </div>

        <div class="showcase-footer">
          <div class="showcase-footer-left">
            <button id="btn-showcase-autoplay" class="btn btn-outline" style="font-size: 11px; padding: 4px 10px;">
              <span>⏸ Pause Auto</span>
            </button>
          </div>
          <div class="showcase-footer-right">
            <button id="btn-showcase-prev" class="btn btn-outline" style="font-size: 11px; padding: 4px 12px;">
              <span>◀ Prev</span>
            </button>
            <button id="btn-showcase-next" class="btn btn-primary" style="font-size: 11px; padding: 4px 14px;">
              <span>Next ▶</span>
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
  }

  bindDom() {
    this.elements = {
      overlay: document.getElementById('showcase-overlay'),
      stageCounter: document.getElementById('showcase-stage-counter'),
      progressBar: document.getElementById('showcase-progress-bar'),
      subsystemPill: document.getElementById('showcase-subsystem-pill'),
      autoTimer: document.getElementById('showcase-auto-timer'),
      title: document.getElementById('showcase-title'),
      actionText: document.getElementById('showcase-action-text'),
      tpList: document.getElementById('showcase-tp-list'),
      btnClose: document.getElementById('btn-showcase-close'),
      btnAutoPlay: document.getElementById('btn-showcase-autoplay'),
      btnPrev: document.getElementById('btn-showcase-prev'),
      btnNext: document.getElementById('btn-showcase-next'),
      btnTriggerHeader: document.getElementById('btn-showcase-walkthrough')
    };

    if (this.elements.btnClose) {
      this.elements.btnClose.addEventListener('click', () => this.stop());
    }

    if (this.elements.btnPrev) {
      this.elements.btnPrev.addEventListener('click', () => this.prevStage());
    }

    if (this.elements.btnNext) {
      this.elements.btnNext.addEventListener('click', () => this.nextStage());
    }

    if (this.elements.btnAutoPlay) {
      this.elements.btnAutoPlay.addEventListener('click', () => this.toggleAutoPlay());
    }

    if (this.elements.btnTriggerHeader) {
      this.elements.btnTriggerHeader.addEventListener('click', () => this.start());
    }
  }

  start() {
    this.isActive = true;
    this.currentStageIndex = 0;
    this.autoPlayRemainingSec = this.autoPlayDuration;

    if (this.elements.overlay) {
      this.elements.overlay.classList.remove('hidden');
    }

    notifications.show(
      'Competition Showcase Mode',
      'Starting guided 10-stage demonstration walkthrough.',
      'info',
      4000
    );
    eventLog.addEvent('Competition Showcase Mode initiated by operator.', 'NOTICE', 'OPERATOR');

    this.renderStage();
    this.startAutoPlayTimer();
  }

  stop() {
    this.isActive = false;
    this.stopAutoPlayTimer();

    if (this.elements.overlay) {
      this.elements.overlay.classList.add('hidden');
    }

    notifications.show('Showcase Exited', 'Returned to manual C2 command mode.', 'info', 2500);
    eventLog.addEvent('Competition Showcase Mode terminated.', 'INFO', 'OPERATOR');
  }

  renderStage() {
    const stage = DEMO_STAGES[this.currentStageIndex];
    if (!stage) return;

    // 1. Switch to stage's view in dashboard
    this.switchToView(stage.viewId);

    // 2. Update Overlay Text & Counter
    if (this.elements.stageCounter) {
      this.elements.stageCounter.textContent = `Stage ${stage.index} of ${DEMO_STAGES.length}`;
    }

    const progressPct = Math.round((stage.index / DEMO_STAGES.length) * 100);
    if (this.elements.progressBar) {
      this.elements.progressBar.style.width = `${progressPct}%`;
    }

    if (this.elements.subsystemPill) {
      this.elements.subsystemPill.textContent = stage.subsystem;
    }

    if (this.elements.title) {
      this.elements.title.textContent = stage.title;
    }

    if (this.elements.actionText) {
      this.elements.actionText.textContent = stage.actionNote;
    }

    if (this.elements.tpList) {
      this.elements.tpList.innerHTML = stage.talkingPoints
        .map(tp => `<li>${tp}</li>`)
        .join('');
    }

    // 3. Update Prev/Next button states
    if (this.elements.btnPrev) {
      this.elements.btnPrev.disabled = this.currentStageIndex === 0;
    }
    if (this.elements.btnNext) {
      this.elements.btnNext.textContent = this.currentStageIndex === DEMO_STAGES.length - 1 ? 'Finish 🏁' : 'Next ▶';
    }

    // 4. Execute stage's live actions
    try {
      stage.execute(this);
    } catch (err) {
      console.error('Error executing showcase stage action:', err.message);
    }
  }

  switchToView(viewId) {
    const navItems = document.querySelectorAll('.nav-item');
    const viewSections = document.querySelectorAll('.view-section');

    navItems.forEach(item => {
      if (item.getAttribute('data-view') === viewId) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    viewSections.forEach(section => {
      if (section.id === viewId) {
        section.classList.add('active');
      } else {
        section.classList.remove('active');
      }
    });
  }

  nextStage() {
    if (this.currentStageIndex < DEMO_STAGES.length - 1) {
      this.currentStageIndex++;
      this.autoPlayRemainingSec = this.autoPlayDuration;
      this.renderStage();
    } else {
      this.stop();
      notifications.show('Showcase Complete', '10-Stage competition demonstration completed successfully!', 'success', 5000);
    }
  }

  prevStage() {
    if (this.currentStageIndex > 0) {
      this.currentStageIndex--;
      this.autoPlayRemainingSec = this.autoPlayDuration;
      this.renderStage();
    }
  }

  toggleAutoPlay() {
    if (this.autoPlayInterval) {
      this.stopAutoPlayTimer();
      if (this.elements.btnAutoPlay) this.elements.btnAutoPlay.textContent = '▶ Resume Auto';
      if (this.elements.autoTimer) this.elements.autoTimer.textContent = 'Paused';
    } else {
      this.startAutoPlayTimer();
      if (this.elements.btnAutoPlay) this.elements.btnAutoPlay.textContent = '⏸ Pause Auto';
    }
  }

  startAutoPlayTimer() {
    this.stopAutoPlayTimer();
    this.autoPlayInterval = setInterval(() => {
      this.autoPlayRemainingSec--;
      if (this.elements.autoTimer) {
        this.elements.autoTimer.textContent = `Auto-advance in ${this.autoPlayRemainingSec}s`;
      }

      if (this.autoPlayRemainingSec <= 0) {
        if (this.currentStageIndex < DEMO_STAGES.length - 1) {
          this.nextStage();
        } else {
          this.stop();
        }
      }
    }, 1000);
  }

  stopAutoPlayTimer() {
    if (this.autoPlayInterval) {
      clearInterval(this.autoPlayInterval);
      this.autoPlayInterval = null;
    }
  }
}

export const showcaseWalkthrough = new ShowcaseWalkthroughController();
