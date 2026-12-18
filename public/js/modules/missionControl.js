/**
 * AEGIS-7 Interactive Tactical Flight Map & Mission Control Module
 * Phase C: Full-Screen Zone & Mission Control
 * 
 * Features:
 * - Option A (Auto Patrol) vs Option B (Manual Click-to-Move) dual flight modes
 * - Non-teleporting smooth kinematic navigation
 * - Speed multiplier controls (0.5x, 1x, 1.5x, 2x, 3x, custom slider)
 * - Real-time geofence visualization (Safe green, Caution amber, Red hostile hazard crosshatch, RF spectrum)
 * - Virtual projectile threat trajectory and impact shockwave animation
 * - Live HUD indicators (Health/Damage mathematical lock, battery, RF frequency, kinematics)
 */

import { formatAltitude, formatSpeed, formatHeading, formatDuration, escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { socketClient } from '../socketClient.js';
import { audioService } from '../services/audioService.js';

class MissionControlModule {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.miniCanvas = null;
    this.miniCtx = null;

    // Map Center Reference (Islamabad Base)
    this.centerLat = 33.6844;
    this.centerLon = 73.0479;
    this.zoomScale = 18000; // Pixels per degree latitude

    // Active Mission Data
    this.missionInfo = null;
    this.waypoints = [];
    this.geofenceZones = [];
    this.breadcrumbs = [];
    this.maxBreadcrumbs = 150;

    // Dual Flight Mode State (Option A vs Option B)
    this.flightMode = 'AUTO_PATROL'; // 'AUTO_PATROL' or 'MANUAL_CONTROL'
    this.manualDestination = null;
    this.speedMultiplier = 1.0;

    // Threat & Projectile Visuals
    this.projectiles = []; // Active incoming virtual projectiles
    this.explosions = [];  // Particle shockwaves
    this.particles = [];   // Radiating blast debris particles
    this.screenFlashAlpha = 0.0;
    this.isDestroyed = false;
    this.shakeDuration = 0;
    this.shakeMagnitude = 0;

    // Active Zone Status
    this.currentActiveZone = { name: 'Base Safe Airspace', type: 'SAFE' };

    // View Layer Toggles
    this.showGrid = true;
    this.showGeofences = true;
    this.showBreadcrumbs = true;
    this.showRF = true;
    this.showLabels = true;
    this.followDrone = false;

    // Animation loop ID
    this.animFrameId = null;
  }

  init() {
    this.canvas = document.getElementById('mission-tactical-canvas');
    if (this.canvas) {
      this.ctx = this.canvas.getContext('2d');
      this.resizeCanvas(this.canvas);
      window.addEventListener('resize', () => this.resizeCanvas(this.canvas));
      this.setupCanvasInteractions();
    }

    this.miniCanvas = document.getElementById('overview-mini-canvas');
    if (this.miniCanvas) {
      this.miniCtx = this.miniCanvas.getContext('2d');
      this.resizeCanvas(this.miniCanvas);
      window.addEventListener('resize', () => this.resizeCanvas(this.miniCanvas));
    }

    this.setupUIControls();
    this.fetchInitialZones();
    this.startRenderLoop();
  }

  async fetchInitialZones() {
    try {
      const res = await fetch('/api/zones');
      if (res.ok) {
        const data = await res.json();
        if (data.zones && data.zones.length > 0) {
          this.geofenceZones = data.zones;
          this.renderActiveZonesList();
        }
      }
    } catch (e) {
      // Fallback to mission config zones if API loading
    }
  }

  resizeCanvas(cvs) {
    if (!cvs) return;
    const rect = cvs.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    cvs.width = rect.width * dpr;
    cvs.height = rect.height * dpr;
    cvs.style.width = `${rect.width}px`;
    cvs.style.height = `${rect.height}px`;
    const ctx = cvs.getContext('2d');
    ctx.scale(dpr, dpr);
  }

  /**
   * Convert Geo Coordinates (Lat, Lon) to Canvas Screen Coordinates (X, Y)
   */
  geoToScreen(lat, lon, width, height) {
    const cx = width / 2;
    const cy = height / 2;
    const latDiff = lat - this.centerLat;
    const lonDiff = lon - this.centerLon;
    const cosLat = Math.cos((this.centerLat * Math.PI) / 180);

    const x = cx + lonDiff * this.zoomScale * cosLat;
    const y = cy - latDiff * this.zoomScale; // Inverted Y
    return { x, y };
  }

  /**
   * Convert Canvas Screen Coordinates (X, Y) to Geo Coordinates (Lat, Lon)
   */
  screenToGeo(x, y, width, height) {
    const cx = width / 2;
    const cy = height / 2;
    const cosLat = Math.cos((this.centerLat * Math.PI) / 180);

    const lonDiff = (x - cx) / (this.zoomScale * cosLat);
    const latDiff = -(y - cy) / this.zoomScale;

    return {
      lat: Number((this.centerLat + latDiff).toFixed(5)),
      lon: Number((this.centerLon + lonDiff).toFixed(5))
    };
  }

  /**
   * Setup Interactive Map Clicks for Manual Control (Option B)
   */
  setupCanvasInteractions() {
    if (!this.canvas) return;

    this.canvas.addEventListener('click', (e) => {
      if (this.isDestroyed) {
        notifications.show('Tactical Map Locked', 'Platform destroyed. Reboot avionics to reset platform.', 'critical', 2500);
        return;
      }

      const rect = this.canvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      const coords = this.screenToGeo(clickX, clickY, rect.width, rect.height);

      // Set manual destination
      this.manualDestination = {
        lat: coords.lat,
        lon: coords.lon,
        altMeters: 45.0,
        arrived: false
      };

      // Auto-engage manual flight mode
      this.flightMode = 'MANUAL_CONTROL';
      this.updateFlightModeUI('MANUAL_CONTROL');

      // Dispatch to server via socket client
      socketClient.setManualDestination(coords.lat, coords.lon, 45.0);

      notifications.show(
        'Manual Target Charted',
        `Navigating smoothly to ${coords.lat.toFixed(4)}° N, ${coords.lon.toFixed(4)}° E.`,
        'info',
        2500
      );
      eventLog.addEvent(
        `Operator chartered manual vector to ${coords.lat}° N, ${coords.lon}° E (Option B Click-to-Move)`,
        'INFO',
        'NAVIGATION'
      );
    });
  }

  /**
   * Setup UI Buttons, Mode Selectors, and Speed Sliders
   */
  setupUIControls() {
    // 1. Two Flight Modes Selection (Option A vs Option B)
    const btnModeAuto = document.getElementById('btn-select-auto-patrol');
    const cardModeAuto = document.getElementById('card-mode-auto');
    if (btnModeAuto || cardModeAuto) {
      const selectAuto = () => {
        this.flightMode = 'AUTO_PATROL';
        this.updateFlightModeUI('AUTO_PATROL');
        socketClient.setFlightMode('AUTO_PATROL');
        notifications.show('Autonomous Patrol Engaged', 'Following pre-configured waypoint corridor.', 'success', 2500);
        eventLog.addEvent('Operator engaged OPTION A: Autonomous Patrol Mode', 'NOTICE', 'OPERATIONS');
      };
      if (btnModeAuto) btnModeAuto.addEventListener('click', (e) => { e.stopPropagation(); selectAuto(); });
      if (cardModeAuto) cardModeAuto.addEventListener('click', selectAuto);
    }

    const btnModeManual = document.getElementById('btn-select-manual-control');
    const cardModeManual = document.getElementById('card-mode-manual');
    if (btnModeManual || cardModeManual) {
      const selectManual = () => {
        this.flightMode = 'MANUAL_CONTROL';
        this.updateFlightModeUI('MANUAL_CONTROL');
        socketClient.setFlightMode('MANUAL_CONTROL');
        notifications.show('Manual Control Engaged', 'Click anywhere on tactical map to maneuver.', 'info', 3000);
        eventLog.addEvent('Operator engaged OPTION B: Manual Click-to-Move Mode', 'NOTICE', 'OPERATIONS');
      };
      if (btnModeManual) btnModeManual.addEventListener('click', (e) => { e.stopPropagation(); selectManual(); });
      if (cardModeManual) cardModeManual.addEventListener('click', selectManual);
    }

    // Patrol Controls
    const btnPause = document.getElementById('btn-mc-pause-patrol');
    if (btnPause) {
      btnPause.addEventListener('click', (e) => {
        e.stopPropagation();
        socketClient.pauseMission();
      });
    }

    const btnResume = document.getElementById('btn-mc-resume-patrol');
    if (btnResume) {
      btnResume.addEventListener('click', (e) => {
        e.stopPropagation();
        socketClient.resumeMission();
      });
    }

    const btnRth = document.getElementById('btn-mc-rth');
    if (btnRth) {
      btnRth.addEventListener('click', (e) => {
        e.stopPropagation();
        socketClient.returnToHome();
      });
    }

    const btnStop = document.getElementById('btn-mc-stop-patrol');
    if (btnStop) {
      btnStop.addEventListener('click', (e) => {
        e.stopPropagation();
        socketClient.setState('MISSION_TERMINATED', 'Operator terminated patrol');
      });
    }

    // Manual Destination Clear / Hover Control
    const btnClearDest = document.getElementById('btn-mc-clear-dest');
    if (btnClearDest) {
      btnClearDest.addEventListener('click', (e) => {
        e.stopPropagation();
        this.manualDestination = null;
        const destCoords = document.getElementById('mc-manual-dest-coords');
        if (destCoords) destCoords.textContent = 'None (Hovering In Place)';
        const destDist = document.getElementById('mc-manual-dest-dist');
        if (destDist) destDist.textContent = '0 m';
        const destStatus = document.getElementById('mc-manual-dest-status');
        if (destStatus) destStatus.textContent = 'Hovering';
        notifications.show('Target Cleared', 'Drone hovering in place at current coordinates.', 'info', 2000);
      });
    }

    // Follow Drone Toggle
    const btnCenterDrone = document.getElementById('btn-mc-center-drone');
    if (btnCenterDrone) {
      btnCenterDrone.addEventListener('click', (e) => {
        e.stopPropagation();
        this.followDrone = !this.followDrone;
        btnCenterDrone.classList.toggle('active', this.followDrone);
        if (this.followDrone && socketClient.latestTelemetry) {
          this.centerLat = socketClient.latestTelemetry.position.lat;
          this.centerLon = socketClient.latestTelemetry.position.lon;
        }
      });
    }

    // 2. Speed Controller Buttons & Slider (Section 2.2)
    const speedPresets = document.querySelectorAll('.speed-preset-btn');
    const sliderSpeed = document.getElementById('slider-drone-speed');

    speedPresets.forEach(btn => {
      btn.addEventListener('click', () => {
        const val = parseFloat(btn.dataset.speed) || 1.0;
        this.setSpeedMultiplier(val);
      });
    });

    if (sliderSpeed) {
      sliderSpeed.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value) || 1.0;
        this.setSpeedMultiplier(val, false);
      });
    }

    // 3. Zoom & Recenter Controls
    const btnZoomIn = document.getElementById('btn-map-zoom-in');
    if (btnZoomIn) {
      btnZoomIn.addEventListener('click', () => {
        this.zoomScale = Math.min(45000, this.zoomScale * 1.25);
      });
    }

    const btnZoomOut = document.getElementById('btn-map-zoom-out');
    if (btnZoomOut) {
      btnZoomOut.addEventListener('click', () => {
        this.zoomScale = Math.max(8000, this.zoomScale * 0.8);
      });
    }

    const btnRecenter = document.getElementById('btn-map-recenter');
    if (btnRecenter) {
      btnRecenter.addEventListener('click', () => {
        this.centerLat = 33.6844;
        this.centerLon = 73.0479;
        this.zoomScale = 18000;
        this.followDrone = false;
      });
    }

    // Layer Toggles
    const chkGrid = document.getElementById('chk-layer-grid');
    if (chkGrid) chkGrid.addEventListener('change', (e) => { this.showGrid = e.target.checked; });

    const chkZones = document.getElementById('chk-layer-zones');
    if (chkZones) chkZones.addEventListener('change', (e) => { this.showGeofences = e.target.checked; });

    const chkTrails = document.getElementById('chk-layer-trail');
    if (chkTrails) chkTrails.addEventListener('change', (e) => { this.showBreadcrumbs = e.target.checked; });

    const chkRF = document.getElementById('chk-layer-rf');
    if (chkRF) chkRF.addEventListener('change', (e) => { this.showRF = e.target.checked; });

    // Route Profile Selector
    const selectRoute = document.getElementById('select-mission-route');
    if (selectRoute) {
      selectRoute.addEventListener('change', (e) => {
        const routeId = e.target.value;
        if (socketClient.socket) {
          socketClient.socket.emit('wp:select_route', routeId);
        }
      });
    }

    // Threat Drill Action Buttons
    const btnSimProj = document.getElementById('btn-simulate-projectile');
    if (btnSimProj) {
      btnSimProj.addEventListener('click', () => {
        socketClient.triggerProjectileImpact('ZONE-RED-01', 20.0);
      });
    }

    const btnSimJam = document.getElementById('btn-simulate-jamming');
    if (btnSimJam) {
      btnSimJam.addEventListener('click', () => {
        socketClient.triggerJamming(8, 'COMPLETE_LOSS');
      });
    }

    const btnRecover = document.getElementById('btn-mc-rf-recover');
    if (btnRecover) {
      btnRecover.addEventListener('click', () => {
        socketClient.triggerRecovery();
      });
    }

    // Phase G: Emergency Self-Destruct Trigger & Dual-Failure Drill Buttons
    const btnSimDestruct = document.getElementById('btn-simulate-self-destruct');
    if (btnSimDestruct) {
      btnSimDestruct.addEventListener('click', () => {
        socketClient.triggerSelfDestruct('OPERATOR COMMAND');
      });
    }

    const btnSimDualFailure = document.getElementById('btn-simulate-dual-failure');
    if (btnSimDualFailure) {
      btnSimDualFailure.addEventListener('click', async () => {
        notifications.show('Dual-Failure Drill Active', 'Injecting 100% damage & complete RF blackout...', 'critical', 4000);
        try {
          await fetch('/api/damage/projectile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ zoneId: 'ZONE-RED-01', damageAmount: 100.0 })
          });
          socketClient.triggerJamming(15, 'COMPLETE_LOSS');
        } catch (e) {
          console.warn('Dual-failure drill error:', e);
        }
      });
    }

    // Modal Abort & Reset Buttons
    const btnAbortDestruct = document.getElementById('btn-self-destruct-abort');
    if (btnAbortDestruct) {
      btnAbortDestruct.addEventListener('click', () => {
        socketClient.abortSelfDestruct();
      });
    }

    const btnResetPlatform = document.getElementById('btn-self-destruct-reset');
    if (btnResetPlatform) {
      btnResetPlatform.addEventListener('click', async () => {
        try {
          await fetch('/api/system/reset', { method: 'POST' });
          const overlay = document.getElementById('self-destruct-overlay');
          if (overlay) overlay.style.display = 'none';
          this.isDestroyed = false;
          this.particles = [];
          this.screenFlashAlpha = 0.0;
          notifications.show('Platform Rebooted', 'Avionics, kinematics, and communications re-initialized to nominal.', 'success', 4000);
        } catch (e) {
          console.warn('System reset error:', e);
        }
      });
    }
  }

  /**
   * Set Dynamic Speed Multiplier and Synchronize UI & Server
   */
  setSpeedMultiplier(multiplier, updateSlider = true) {
    this.speedMultiplier = multiplier;

    // Update preset buttons
    document.querySelectorAll('.speed-preset-btn').forEach(b => {
      b.classList.toggle('active', parseFloat(b.dataset.speed) === multiplier);
    });

    // Update slider
    if (updateSlider) {
      const slider = document.getElementById('slider-drone-speed');
      if (slider) slider.value = multiplier;
    }

    // Calculate simulated nominal speed (nominal cruise is 12 m/s)
    const nominalSpeed = (12.0 * multiplier).toFixed(1);
    const readout = document.getElementById('mc-speed-readout');
    if (readout) {
      readout.textContent = `${multiplier.toFixed(1)}x Multiplier — ${nominalSpeed} m/s Ground Velocity`;
    }

    // Dispatch to server
    socketClient.setSpeedMultiplier(multiplier);
  }

  /**
   * Update Flight Mode UI Presentation (Option A vs Option B)
   */
  updateFlightModeUI(mode) {
    this.flightMode = mode;
    const cardAuto = document.getElementById('card-mode-auto');
    const cardManual = document.getElementById('card-mode-manual');
    const badgeAuto = document.getElementById('badge-mode-auto');
    const badgeManual = document.getElementById('badge-mode-manual');
    const clickHint = document.getElementById('mc-map-click-hint');

    if (mode === 'AUTO_PATROL') {
      if (cardAuto) cardAuto.classList.add('active');
      if (cardManual) cardManual.classList.remove('active');
      if (badgeAuto) { badgeAuto.textContent = 'ACTIVE MODE'; badgeAuto.style.opacity = '1'; }
      if (badgeManual) { badgeManual.textContent = 'STANDBY'; badgeManual.style.opacity = '0.6'; }
      if (clickHint) clickHint.textContent = '💡 Option A Active — Click map to switch to Manual Vectoring';
    } else {
      if (cardAuto) cardAuto.classList.remove('active');
      if (cardManual) cardManual.classList.add('active');
      if (badgeAuto) { badgeAuto.textContent = 'STANDBY'; badgeAuto.style.opacity = '0.6'; }
      if (badgeManual) { badgeManual.textContent = 'ACTIVE MODE'; badgeManual.style.opacity = '1'; }
      if (clickHint) clickHint.textContent = '🎯 Option B Active — Click map to chart new destination vector';
    }
  }

  /**
   * Synchronize Speed Multiplier from Server
   */
  updateSpeedUI(multiplier, speedMps) {
    this.speedMultiplier = multiplier;
    document.querySelectorAll('.speed-preset-btn').forEach(b => {
      b.classList.toggle('active', parseFloat(b.dataset.speed) === multiplier);
    });
    const readout = document.getElementById('mc-speed-readout');
    if (readout) {
      readout.textContent = `${multiplier.toFixed(1)}x Multiplier — ${speedMps.toFixed(1)} m/s Ground Velocity`;
    }
    const slider = document.getElementById('slider-drone-speed');
    if (slider) slider.value = multiplier;
    const slider3d = document.getElementById('slider-3d-speed');
    if (slider3d) slider3d.value = multiplier;
    const label3d = document.getElementById('sim3d-speed-label');
    if (label3d) label3d.textContent = `${multiplier.toFixed(1)}x (${Math.round(speedMps)} m/s)`;
  }

  /**
   * Set Manual Destination Point
   */
  setManualDestination(dest) {
    this.manualDestination = dest;
    const coordsEl = document.getElementById('mc-manual-dest-coords');
    if (coordsEl && dest) {
      coordsEl.textContent = `${dest.lat.toFixed(4)}° N, ${dest.lon.toFixed(4)}° E`;
    }
    const statusEl = document.getElementById('mc-manual-dest-status');
    if (statusEl) {
      statusEl.textContent = dest.arrived ? 'Arrived & Hovering' : 'In Transit';
      statusEl.style.color = dest.arrived ? 'var(--color-green)' : 'var(--color-amber)';
    }
  }

  handleManualArrived(data) {
    if (this.manualDestination) {
      this.manualDestination.arrived = true;
    }
    const statusEl = document.getElementById('mc-manual-dest-status');
    if (statusEl) {
      statusEl.textContent = 'Arrived & Hovering';
      statusEl.style.color = 'var(--color-green)';
    }
  }

  /**
   * Handle Geofence Boundary Entry
   */
  handleZoneEnter(data) {
    this.currentActiveZone = { name: data.name, type: data.type };
    this.updateActiveZoneBanner(data.name, data.type);
    this.renderActiveZonesList();
  }

  handleZoneExit(data) {
    this.updateActiveZoneBanner('Base Safe Airspace', 'SAFE');
    this.renderActiveZonesList();
  }

  /**
   * Update Tactical HUD Banner
   */
  updateActiveZoneBanner(name, type) {
    const banner = document.getElementById('mc-active-zone-banner');
    const text = document.getElementById('mc-active-zone-text');
    if (!banner || !text) return;

    banner.className = 'active-zone-hud-alert';
    if (type === 'RED' || type === 'RESTRICTED') {
      banner.classList.add('red');
      text.textContent = `CRITICAL: RED ZONE THREAT DETECTED — ${name.toUpperCase()}`;
    } else if (type === 'CAUTION') {
      banner.classList.add('caution');
      text.textContent = `CAUTION: BUFFER AIRSPACE — ${name.toUpperCase()}`;
    } else {
      banner.classList.add('safe');
      text.textContent = `SAFE AIRSPACE — ${name.toUpperCase()}`;
    }
  }

  renderActiveZonesList() {
    const list = document.getElementById('mc-active-zones-list');
    if (!list) return;

    list.innerHTML = this.geofenceZones.map(zone => {
      const isRed = zone.type === 'RED' || zone.type === 'RESTRICTED';
      const isCaution = zone.type === 'CAUTION';
      const color = isRed ? '#EF4444' : (isCaution ? '#F5A623' : '#22C55E');
      return `
        <div style="display: flex; align-items: center; justify-content: space-between; background: rgba(8, 13, 23, 0.7); border: 1px solid ${color}44; border-left: 3px solid ${color}; border-radius: 4px; padding: 6px 10px; font-size: 11px;">
          <div style="display: flex; flex-direction: column;">
            <span style="font-weight: 700; color: var(--text-primary);">${escapeHtml(zone.name)}</span>
            <span style="font-size: 9px; color: var(--text-dim); font-family: var(--font-mono);">${zone.radiusMeters}m radius | ${zone.type}</span>
          </div>
          <span style="font-size: 10px; font-weight: 700; color: ${color}; font-family: var(--font-mono);">${zone.type}</span>
        </div>
      `;
    }).join('');
  }

  /**
   * Spawn a simulated incoming projectile entity and visual shockwave
   */
  spawnProjectile(impactData) {
    const t = socketClient.latestTelemetry;
    const dronePos = t ? { lat: t.position.lat, lon: t.position.lon } : { lat: 33.688, lon: 73.055 };

    // Launch from Red Zone center or offset
    const redZone = this.geofenceZones.find(z => z.type === 'RED' || z.type === 'RESTRICTED');
    const launchLat = redZone ? redZone.centerLat : dronePos.lat + 0.004;
    const launchLon = redZone ? redZone.centerLon : dronePos.lon + 0.004;

    const proj = {
      id: `P-${Date.now()}`,
      startLat: launchLat,
      startLon: launchLon,
      currentLat: launchLat,
      currentLon: launchLon,
      targetLat: dronePos.lat,
      targetLon: dronePos.lon,
      progress: 0.0,
      speed: 0.035, // Completes transit in ~30 frames
      damageAmount: impactData.damageAmount || 20.0
    };

    this.projectiles.push(proj);

    // Audio cue for incoming projectile threat
    if (audioService && typeof audioService.playProjectileThreat === 'function') {
      audioService.playProjectileThreat();
    }

    // Camera shake
    this.shakeDuration = 18;
    this.shakeMagnitude = 7;

    // Flash canvas vignette
    const vig = document.getElementById('mc-canvas-vignette');
    if (vig) {
      vig.style.opacity = '1';
      setTimeout(() => { vig.style.opacity = '0'; }, 350);
    }
  }

  /**
   * Catastrophic Self-Destruction Blast Simulation
   * Multi-layer shockwaves, 65+ radiating fire/smoke particles, screen whiteout flash, and violent camera shake.
   */
  spawnSelfDestructBlast(pos = null) {
    const t = socketClient.latestTelemetry;
    const dronePos = pos || (t ? { lat: t.position.lat, lon: t.position.lon } : { lat: 33.688, lon: 73.055 });
    const screenPos = this.latLonToScreen(dronePos.lat, dronePos.lon, this.canvas.width, this.canvas.height);

    this.isDestroyed = true;
    this.screenFlashAlpha = 1.0;
    this.shakeDuration = 45;
    this.shakeMagnitude = 18;

    // Multi-layer shockwaves
    for (let s = 0; s < 4; s++) {
      this.explosions.push({
        x: screenPos.x,
        y: screenPos.y,
        radius: 6 + s * 8,
        maxRadius: 130 + s * 35,
        alpha: 1.0,
        lineWidth: 4 - s * 0.5,
        color: s % 2 === 0 ? 'rgba(239, 68, 68,' : 'rgba(245, 158, 11,'
      });
    }

    // 65+ radiating debris, spark, and smoke particles
    for (let i = 0; i < 65; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.0 + Math.random() * 8.5;
      const size = 2.0 + Math.random() * 5.5;
      const life = 35 + Math.floor(Math.random() * 40);
      const colorType = Math.random();
      let color = '#ffffff';
      if (colorType > 0.7) color = '#f59e0b';
      else if (colorType > 0.4) color = '#ef4444';
      else if (colorType > 0.15) color = '#f97316';

      this.particles.push({
        x: screenPos.x,
        y: screenPos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size,
        color,
        alpha: 1.0,
        maxLife: life,
        age: 0
      });
    }

    const vig = document.getElementById('mc-canvas-vignette');
    if (vig) {
      vig.style.opacity = '1.0';
      vig.style.boxShadow = 'inset 0 0 80px rgba(239, 68, 68, 0.9)';
    }
  }

  /**
   * Update Waypoints from Server
   */
  updateWaypoints(wps) {
    this.waypoints = wps || [];
    this.renderWaypointTable();
  }

  renderWaypointTable() {
    const tableBody = document.getElementById('mission-waypoint-table-body');
    if (!tableBody) return;

    if (this.waypoints.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--text-dim); padding: 10px;">No waypoints configured.</td></tr>`;
      return;
    }

    const currentWp = socketClient.latestTelemetry?.targetWaypoint?.id;

    tableBody.innerHTML = this.waypoints.map((wp, idx) => {
      const isCurrent = wp.id === currentWp;
      return `
        <tr class="${isCurrent ? 'active-waypoint-row' : ''}">
          <td style="font-weight: 700; color: ${isCurrent ? 'var(--color-cyan)' : 'var(--text-primary)'};">
            ${isCurrent ? '▶ ' : ''}${escapeHtml(wp.id)}
          </td>
          <td>${escapeHtml(wp.name)}</td>
          <td style="font-family: var(--font-mono); font-size: 10px;">
            ${wp.lat.toFixed(4)}, ${wp.lon.toFixed(4)}
          </td>
          <td style="font-family: var(--font-mono);">${wp.altMeters}m</td>
          <td>
            <button class="btn btn-outline btn-remove-wp" data-wp-id="${wp.id}" style="font-size: 9px; padding: 2px 4px; color: var(--color-red);">
              ✕
            </button>
          </td>
        </tr>
      `;
    }).join('');

    tableBody.querySelectorAll('.btn-remove-wp').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const wpId = btn.dataset.wpId;
        if (socketClient.socket && wpId) {
          socketClient.socket.emit('wp:remove', wpId);
        }
      });
    });
  }

  /**
   * Synchronize Real-Time Telemetry HUD Elements
   */
  updateTelemetryHUD(t) {
    if (!t) return;

    // Flight state pill
    const stateEl = document.getElementById('mc-flight-state');
    if (stateEl) {
      stateEl.textContent = t.state || 'READY';
      stateEl.className = `status-pill ${t.state === 'READY' || t.state === 'IDLE' ? 'online' : (t.state.includes('EMERGENCY') || t.state.includes('DESTROYED') ? 'offline' : 'sim')}`;
    }

    // Comm status pill
    const commEl = document.getElementById('mc-comm-status');
    if (commEl) {
      const freq = t.frequency || '5.8 GHz';
      const rfState = t.rfLink?.state || 'CONNECTED';
      commEl.textContent = `${freq} [${rfState}]`;
      commEl.style.color = rfState === 'DISCONNECTED' ? 'var(--color-red)' : (rfState === 'DEGRADED' ? 'var(--color-amber)' : 'var(--color-cyan)');
    }

    // Mathematical Health & Damage lock
    const healthBadge = document.getElementById('mc-health-badge');
    if (healthBadge) {
      const h = Math.round(t.healthPercent !== undefined ? t.healthPercent : 100);
      const d = Math.round(t.damagePercent !== undefined ? t.damagePercent : 0);
      healthBadge.textContent = `${h}% HEALTH (${d}% DMG)`;
      healthBadge.style.color = h < 40 ? '#EF4444' : (h < 75 ? '#F5A623' : '#22C55E');
    }

    // Battery badge
    const batBadge = document.getElementById('mc-battery-badge');
    if (batBadge && t.battery) {
      batBadge.textContent = `${t.battery.voltageVolts?.toFixed(1) || '24.8'}V | ${Math.round(t.battery.percent || 100)}% SoC`;
    }

    // Kinematics badge
    const kinBadge = document.getElementById('mc-kinematics-badge');
    if (kinBadge) {
      kinBadge.textContent = `${(t.speedMps || 0).toFixed(1)} m/s | ${Math.round(t.position?.headingDeg || 0).toString().padStart(3, '0')}° HDG`;
    }

    // Coords, Alt, Speed in Intel Card
    const coordsEl = document.getElementById('mc-drone-coords');
    if (coordsEl && t.position) {
      coordsEl.textContent = `${t.position.lat.toFixed(4)}° N, ${t.position.lon.toFixed(4)}° E`;
    }
    const altEl = document.getElementById('mc-drone-alt');
    if (altEl && t.position) {
      altEl.textContent = `${t.position.altMeters.toFixed(1)} m`;
    }
    const spdEl = document.getElementById('mc-drone-spd');
    if (spdEl) {
      spdEl.textContent = `${(t.speedMps || 0).toFixed(1)} m/s`;
    }
    const distBaseEl = document.getElementById('mc-drone-dist-base');
    if (distBaseEl && t.distanceToHomeMeters !== undefined) {
      distBaseEl.textContent = `${t.distanceToHomeMeters} m`;
    }

    // Option A Waypoint Progress
    const currentWpEl = document.getElementById('mc-auto-current-wp');
    if (currentWpEl) {
      currentWpEl.textContent = t.targetWaypoint ? `${t.targetWaypoint.id} (${t.targetWaypoint.name || ''})` : 'WP-1 (North Outpost Alpha)';
    }
    const nextWpEl = document.getElementById('mc-auto-next-wp');
    if (nextWpEl && this.waypoints.length > 0) {
      const nextIdx = ((t.currentWaypointIndex || 0) + 1) % this.waypoints.length;
      nextWpEl.textContent = this.waypoints[nextIdx] ? `${this.waypoints[nextIdx].id} (${this.waypoints[nextIdx].name || ''})` : '--';
    }
    const progressEl = document.getElementById('mc-auto-progress-pct');
    if (progressEl) {
      progressEl.textContent = `${(t.missionProgressPct || 0).toFixed(1)}%`;
    }

    // Option B Manual Distance Calculation
    if (this.manualDestination && t.position) {
      const dLat = (this.manualDestination.lat - t.position.lat) * 111000.0;
      const dLon = (this.manualDestination.lon - t.position.lon) * 111000.0 * Math.cos((t.position.lat * Math.PI) / 180);
      const distM = Math.round(Math.sqrt(dLat * dLat + dLon * dLon));

      const distEl = document.getElementById('mc-manual-dest-dist');
      if (distEl) distEl.textContent = `${distM} m`;

      if (distM <= 15 && !this.manualDestination.arrived) {
        this.manualDestination.arrived = true;
        this.handleManualArrived({ lat: t.position.lat, lon: t.position.lon });
      }
    }
  }

  /**
   * Main Canvas Render Loop
   */
  render() {
    const t = socketClient.latestTelemetry;

    // Update HUD
    if (t) {
      this.updateTelemetryHUD(t);

      // Breadcrumb trail
      if (t.speedMps > 0) {
        this.breadcrumbs.push({
          lat: t.position.lat,
          lon: t.position.lon,
          alt: t.position.altMeters
        });
        if (this.breadcrumbs.length > this.maxBreadcrumbs) {
          this.breadcrumbs.shift();
        }
      }

      // Auto-follow drone
      if (this.followDrone) {
        this.centerLat = t.position.lat;
        this.centerLon = t.position.lon;
      }
    }

    // Render Full Tactical Canvas
    if (this.canvas && this.ctx) {
      const rect = this.canvas.getBoundingClientRect();
      this.drawTacticalMap(this.ctx, rect.width, rect.height, t, false);
    }

    // Render Overview Mini Map
    if (this.miniCanvas && this.miniCtx) {
      const rect = this.miniCanvas.getBoundingClientRect();
      this.drawTacticalMap(this.miniCtx, rect.width, rect.height, t, true);
    }
  }

  /**
   * Draw Tactical Map on Canvas Context
   */
  drawTacticalMap(ctx, width, height, telemetry, isMini = false) {
    ctx.clearRect(0, 0, width, height);

    // Apply Camera Shake on Hostile Projectile Impact
    let shaken = false;
    if (this.shakeDuration > 0) {
      shaken = true;
      ctx.save();
      const dx = (Math.random() - 0.5) * this.shakeMagnitude;
      const dy = (Math.random() - 0.5) * this.shakeMagnitude;
      ctx.translate(dx, dy);
      this.shakeDuration--;
    }

    // 1. Radar Background
    ctx.fillStyle = '#03060a';
    ctx.fillRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;

    if (this.showGrid) {
      // Range Rings (400m, 800m, 1200m)
      ctx.strokeStyle = 'rgba(32, 197, 232, 0.08)';
      ctx.lineWidth = 1;
      const ringMeters = [400, 800, 1200];
      ringMeters.forEach(m => {
        const r = (m * this.zoomScale) / 111000;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();

        if (!isMini) {
          ctx.fillStyle = 'rgba(32, 197, 232, 0.3)';
          ctx.font = '9px "JetBrains Mono", monospace';
          ctx.fillText(`${m}m`, cx + r + 4, cy - 2);
        }
      });

      // Radial Crosshairs
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(width, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();
    }

    // 2. Geofence Zones (Safe, Caution, Hostile Red, RF Spectrum)
    if (this.showGeofences && this.geofenceZones) {
      this.geofenceZones.forEach(zone => {
        const pos = this.geoToScreen(zone.centerLat, zone.centerLon, width, height);
        const r = (zone.radiusMeters * this.zoomScale) / 111000;

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);

        if (zone.type === 'SAFE') {
          ctx.fillStyle = 'rgba(34, 197, 94, 0.08)';
          ctx.strokeStyle = 'rgba(34, 197, 94, 0.6)';
          ctx.lineWidth = 1.5;
          ctx.fill();
          ctx.setLineDash([5, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (zone.type === 'CAUTION') {
          ctx.fillStyle = 'rgba(245, 166, 35, 0.08)';
          ctx.strokeStyle = 'rgba(245, 166, 35, 0.65)';
          ctx.lineWidth = 1.5;
          ctx.fill();
          ctx.setLineDash([6, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          // RED / JAMMING ZONE (Animated Hazard Crosshatch)
          ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
          ctx.strokeStyle = '#EF4444';
          ctx.lineWidth = 2;
          ctx.fill();

          // Animated pulsating threat border
          const pulseBorder = r + Math.sin(Date.now() / 250) * 3;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, pulseBorder, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)';
          ctx.lineWidth = 1;
          ctx.stroke();

          // Hazard Crosshatch Pattern
          if (!isMini) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
            ctx.clip();
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.15)';
            ctx.lineWidth = 1.5;
            const step = 20;
            for (let x = pos.x - r; x < pos.x + r; x += step) {
              ctx.beginPath();
              ctx.moveTo(x - r, pos.y - r);
              ctx.lineTo(x + r, pos.y + r);
              ctx.stroke();
            }
            ctx.restore();
          }
        }

        // Zone Label
        if (!isMini && this.showLabels) {
          ctx.fillStyle = zone.color || '#E8EEF7';
          ctx.font = '10px "Inter", sans-serif';
          ctx.fillText(`⬚ ${zone.name}`, pos.x - 30, pos.y - r - 6);
        }
      });
    }

    // 3. RF Jamming Coverage Spectrum (Violet Waves)
    if (this.showRF && !isMini) {
      const redZone = this.geofenceZones.find(z => z.type === 'RED' || z.type === 'RESTRICTED');
      if (redZone) {
        const rfPos = this.geoToScreen(redZone.centerLat, redZone.centerLon, width, height);
        const rfR = ((redZone.radiusMeters * 1.3) * this.zoomScale) / 111000;
        
        ctx.beginPath();
        ctx.arc(rfPos.x, rfPos.y, rfR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 6]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = 'rgba(168, 85, 247, 0.7)';
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillText('📡 RF JAMMING EMISSION (5.8 GHz)', rfPos.x - 70, rfPos.y + rfR + 14);
      }
    }

    // 4. Flight Waypoint Route (Option A Autonomous Route)
    const homeBase = this.missionInfo?.homeBase || { lat: 33.6844, lon: 73.0479 };
    const homePos = this.geoToScreen(homeBase.lat, homeBase.lon, width, height);

    if (this.waypoints.length > 0) {
      ctx.beginPath();
      ctx.moveTo(homePos.x, homePos.y);

      this.waypoints.forEach(wp => {
        const wpPos = this.geoToScreen(wp.lat, wp.lon, width, height);
        ctx.lineTo(wpPos.x, wpPos.y);
      });

      if (this.missionInfo?.loopRoute) {
        ctx.lineTo(homePos.x, homePos.y);
      }

      ctx.strokeStyle = this.flightMode === 'AUTO_PATROL' ? 'rgba(32, 197, 232, 0.6)' : 'rgba(32, 197, 232, 0.2)';
      ctx.lineWidth = this.flightMode === 'AUTO_PATROL' ? 2 : 1;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 5. Option B: Manual Target & Vector Line
    if (this.manualDestination) {
      const destPos = this.geoToScreen(this.manualDestination.lat, this.manualDestination.lon, width, height);

      // Connecting vector line from drone to manual destination
      if (telemetry) {
        const dronePos = this.geoToScreen(telemetry.position.lat, telemetry.position.lon, width, height);
        ctx.beginPath();
        ctx.moveTo(dronePos.x, dronePos.y);
        ctx.lineTo(destPos.x, destPos.y);
        ctx.strokeStyle = 'rgba(245, 166, 35, 0.75)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Glowing Manual Target Marker with Pulsating Concentric Waves
      const pulseWave = 10 + Math.sin(Date.now() / 180) * 4;
      ctx.beginPath();
      ctx.arc(destPos.x, destPos.y, pulseWave, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(245, 166, 35, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#F5A623';
      ctx.beginPath();
      ctx.arc(destPos.x, destPos.y, 5, 0, Math.PI * 2);
      ctx.fill();

      if (!isMini) {
        ctx.fillStyle = '#F5A623';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText('◎ MANUAL TARGET', destPos.x + 12, destPos.y + 3);
      }
    }

    // 6. Breadcrumbs Trail
    if (this.showBreadcrumbs && this.breadcrumbs.length > 1) {
      ctx.beginPath();
      const first = this.geoToScreen(this.breadcrumbs[0].lat, this.breadcrumbs[0].lon, width, height);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < this.breadcrumbs.length; i++) {
        const pt = this.geoToScreen(this.breadcrumbs[i].lat, this.breadcrumbs[i].lon, width, height);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = 'rgba(50, 133, 255, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // 7. Base HQ Marker
    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.arc(homePos.x, homePos.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (!isMini && this.showLabels) {
      ctx.fillStyle = '#22C55E';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText('BASE (HQ)', homePos.x + 10, homePos.y + 3);
    }

    // 8. Waypoint Markers
    const activeTargetId = telemetry?.targetWaypoint?.id;
    this.waypoints.forEach(wp => {
      const p = this.geoToScreen(wp.lat, wp.lon, width, height);
      const isTarget = wp.id === activeTargetId && this.flightMode === 'AUTO_PATROL';

      if (isTarget) {
        const pulseR = 9 + Math.sin(Date.now() / 200) * 3;
        ctx.beginPath();
        ctx.arc(p.x, p.y, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(32, 197, 232, 0.85)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      ctx.fillStyle = isTarget ? '#20C5E8' : '#3285FF';
      ctx.beginPath();
      ctx.arc(p.x, p.y, isTarget ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();

      if (!isMini && this.showLabels) {
        ctx.fillStyle = isTarget ? '#20C5E8' : '#E8EEF7';
        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.fillText(`${wp.id}`, p.x + 8, p.y - 2);
      }
    });

    // 9. Drone Aircraft Glyph & Search Vector
    if (telemetry) {
      const dronePos = this.geoToScreen(telemetry.position.lat, telemetry.position.lon, width, height);
      const headingRad = ((telemetry.position.headingDeg - 90) * Math.PI) / 180;

      ctx.save();
      ctx.translate(dronePos.x, dronePos.y);
      ctx.rotate(headingRad);

      if (this.isDestroyed) {
        // Destroyed Platform Wreckage Marker (Red X with smoke halo)
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-10, -10);
        ctx.lineTo(10, 10);
        ctx.moveTo(10, -10);
        ctx.lineTo(-10, 10);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.4)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        // Forward Search Cone
        ctx.beginPath();
        ctx.moveTo(12, 0);
        ctx.lineTo(45, -16);
        ctx.lineTo(45, 16);
        ctx.closePath();
        ctx.fillStyle = 'rgba(32, 197, 232, 0.08)';
        ctx.fill();

        // Aircraft Triangle Silhouette
        ctx.beginPath();
        ctx.moveTo(14, 0);       // Nose
        ctx.lineTo(-9, -8);     // Left wing
        ctx.lineTo(-5, 0);      // Inner body
        ctx.lineTo(-9, 8);      // Right wing
        ctx.closePath();

        ctx.fillStyle = '#20C5E8';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Heading vector line
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(32, 0);
        ctx.strokeStyle = 'rgba(32, 197, 232, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      ctx.restore();

      // HUD Telemetry Pill attached to drone
      if (!isMini) {
        ctx.fillStyle = 'rgba(8, 13, 23, 0.85)';
        ctx.strokeStyle = this.isDestroyed ? 'rgba(239, 68, 68, 0.6)' : 'rgba(32, 197, 232, 0.4)';
        ctx.lineWidth = 1;
        ctx.fillRect(dronePos.x + 16, dronePos.y - 28, 110, 26);
        ctx.strokeRect(dronePos.x + 16, dronePos.y - 28, 110, 26);

        ctx.fillStyle = this.isDestroyed ? '#EF4444' : '#E8EEF7';
        ctx.font = '9px "JetBrains Mono", monospace';
        if (this.isDestroyed) {
          ctx.fillText(`STATUS: DESTROYED`, dronePos.x + 20, dronePos.y - 16);
          ctx.fillText(`AVIONICS OFFLINE`, dronePos.x + 20, dronePos.y - 5);
        } else {
          ctx.fillText(`ALT: ${telemetry.position.altMeters.toFixed(1)}m`, dronePos.x + 20, dronePos.y - 16);
          ctx.fillText(`SPD: ${telemetry.speedMps.toFixed(1)}m/s`, dronePos.x + 20, dronePos.y - 5);
        }
      }
    }

    // 10. Virtual Incoming Projectiles & Trajectories
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.progress += p.speed;

      // Interpolate current position
      const curLat = p.startLat + (p.targetLat - p.startLat) * p.progress;
      const curLon = p.startLon + (p.targetLon - p.startLon) * p.progress;
      const screenPos = this.geoToScreen(curLat, curLon, width, height);
      const startScreen = this.geoToScreen(p.startLat, p.startLon, width, height);

      // Draw projectile smoke tracer line
      ctx.beginPath();
      ctx.moveTo(startScreen.x, startScreen.y);
      ctx.lineTo(screenPos.x, screenPos.y);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Projectile Warhead
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(screenPos.x, screenPos.y, 4, 0, Math.PI * 2);
      ctx.fill();

      // Glowing missile halo
      ctx.beginPath();
      ctx.arc(screenPos.x, screenPos.y, 7, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Upon reaching target drone: Detonate shockwave
      if (p.progress >= 1.0) {
        this.explosions.push({
          x: screenPos.x,
          y: screenPos.y,
          radius: 6,
          maxRadius: 38,
          alpha: 1.0
        });
        this.projectiles.splice(i, 1);
      }
    }

    // 11. Shockwave Explosions
    for (let j = this.explosions.length - 1; j >= 0; j--) {
      const exp = this.explosions[j];
      exp.radius += 2.5;
      exp.alpha -= 0.04;

      ctx.beginPath();
      ctx.arc(exp.x, exp.y, exp.radius, 0, Math.PI * 2);
      const strokeColor = exp.color ? `${exp.color} ${Math.max(0, exp.alpha)})` : `rgba(239, 68, 68, ${Math.max(0, exp.alpha)})`;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = exp.lineWidth || 3;
      ctx.stroke();

      if (exp.alpha <= 0 || exp.radius >= exp.maxRadius) {
        this.explosions.splice(j, 1);
      }
    }

    // 11b. Radiating Debris & Fire Particles
    for (let pIdx = this.particles.length - 1; pIdx >= 0; pIdx--) {
      const p = this.particles[pIdx];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.age++;
      p.alpha = Math.max(0, 1.0 - (p.age / p.maxLife));

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (p.age >= p.maxLife) {
        this.particles.splice(pIdx, 1);
      }
    }

    // 11c. Screen Flash Overlay (Whiteout / Blast Flash)
    if (this.screenFlashAlpha > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 255, 255, ${this.screenFlashAlpha * 0.75})`;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      this.screenFlashAlpha *= 0.88;
    }

    // 12. Compass Rose
    if (!isMini) {
      this.drawCompassRose(ctx, width - 40, 40);
    }

    // Restore shake
    if (shaken) {
      ctx.restore();
    }
  }

  drawCompassRose(ctx, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);

    ctx.strokeStyle = 'rgba(32, 197, 232, 0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();

    // North Pointer (Red)
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.lineTo(4, -4);
    ctx.lineTo(-4, -4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#E8EEF7';
    ctx.font = '8px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', 0, -22);

    ctx.restore();
  }

  startRenderLoop() {
    const loop = () => {
      this.render();
      this.animFrameId = requestAnimationFrame(loop);
    };
    this.animFrameId = requestAnimationFrame(loop);
  }
}

export const missionControl = new MissionControlModule();
