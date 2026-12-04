/**
 * AEGIS-7 C2 Socket Client
 * Handles real-time telemetry stream ingestion, state transitions, and operator command dispatch.
 */

import { formatAltitude, formatSpeed, formatHeading, formatPercent } from './utils/formatters.js';
import { notifications } from './components/notifications.js';
import { eventLog } from './components/eventLog.js';
import { statusIndicators } from './components/statusIndicators.js';
import { missionControl } from './modules/missionControl.js';
import { rfSimulator } from './modules/rfSimulator.js';
import { threatManager } from './modules/threatManager.js';
import { powerDamageManager } from './modules/powerDamageManager.js';
import { experimentManager } from './modules/experimentManager.js';
import { audioService } from './services/audioService.js';
import { flightSim3D } from './modules/flightSim3D.js';

class SocketClient {
  constructor() {
    this.socket = null;
    this.connected = false;
    this.latestTelemetry = null;
    this.latencyMs = null;
    this.pingInterval = null;

    // DOM cache
    this.els = {
      connectionPill: document.getElementById('connection-status-pill'),
      connectionText: document.getElementById('connection-status-text'),
      topbarLatency: document.getElementById('topbar-latency'),
      topbarMissionId: document.getElementById('topbar-mission-id'),
      ribbonAlt: document.getElementById('ribbon-alt'),
      ribbonSpeed: document.getElementById('ribbon-speed'),
      ribbonHeading: document.getElementById('ribbon-heading'),
      ribbonWp: document.getElementById('ribbon-wp'),
      ribbonMode: document.getElementById('ribbon-mode')
    };
  }

  init() {
    if (typeof io === 'undefined') {
      eventLog.addEvent('Socket.IO library not detected. Running offline.', 'CRITICAL', 'SYSTEM');
      return;
    }

    this.socket = io({
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000
    });

    this.setupListeners();
  }

  setupListeners() {
    const s = this.socket;

    s.on('connect', () => {
      this.connected = true;
      if (this.els.connectionPill) this.els.connectionPill.className = 'status-pill online';
      if (this.els.connectionText) this.els.connectionText.textContent = 'ONLINE (C2 LINK)';
      
      eventLog.addEvent(`C2 Link Established [Socket: ${s.id}]`, 'INFO', 'SYSTEM');
      notifications.show('Telemetry Link Online', 'Real-time telemetry stream active.', 'success', 2500);

      this.startPingLoop();
    });

    s.on('system:handshake', (data) => {
      eventLog.addEvent(`Handshake from ${data.system} [State: ${data.currentState}]`, 'NOTICE', 'SYSTEM');
      if (data.initialTelemetry) {
        this.handleTelemetryUpdate(data.initialTelemetry);
      }
      if (data.missionInfo) {
        missionControl.missionInfo = data.missionInfo;
        missionControl.geofenceZones = data.missionInfo.geofenceZones || [];
        missionControl.updateWaypoints(data.missionInfo.waypoints || []);
      }
      if (data.threatStats) {
        threatManager.handleStatsUpdate(data.threatStats);
      }
      if (data.recentIncidents) {
        threatManager.loadIncidents(data.recentIncidents);
      }
      if (data.batteryMetrics) {
        powerDamageManager.handleBatteryMetrics(data.batteryMetrics);
      }
      if (data.damageHealth) {
        powerDamageManager.handleDamageMetrics(data.damageHealth);
      }
    });

    // Waypoint Updates
    s.on('wp:update_list', (data) => {
      missionControl.updateWaypoints(data.waypoints);
      const countEl = document.getElementById('mc-wp-count');
      if (countEl) countEl.textContent = `${data.waypoints.length} Waypoints`;
    });

    // Waypoint Reached Notification
    s.on('wp:reached', (data) => {
      notifications.show('Waypoint Reached', `${data.waypoint.id} (${data.waypoint.name}) completed.`, 'success', 3000);
      eventLog.addEvent(`Waypoint [${data.waypoint.id}] reached (${data.distanceMeters}m radius satisfied).`, 'INFO', 'MISSION');
    });

    // Real-time Telemetry Broadcast
    s.on('telemetry:update', (data) => {
      this.handleTelemetryUpdate(data);
    });

    // State Transition Broadcast
    s.on('state:transition', (record) => {
      const from = record.from || 'STARTUP';
      const to = record.to;
      const reason = record.reason || 'Normal transition';

      eventLog.addEvent(`State Transition: [${from}] ➔ [${to}] (${reason})`, 'NOTICE', 'MISSION');
      notifications.show(`State Change: ${to}`, reason, 'info', 3000);

      // Visual pulse on Mission card
      const stateCard = document.getElementById('card-mission-state');
      if (stateCard) {
        stateCard.textContent = to;
      }
      const mcFlightState = document.getElementById('mc-flight-state');
      if (mcFlightState) {
        mcFlightState.textContent = to;
      }

      // Audio state triggers
      if (to === 'EMERGENCY_COUNTDOWN') {
        audioService.startSelfDestructCountdown(10);
      } else if (to === 'COMMUNICATION_LOST') {
        audioService.startBlackoutBuzzer();
      } else if (to === 'DESTROYED') {
        audioService.playSelfDestructFinal();
      } else if (to === 'MISSION_ACTIVE' || to === 'AUTO_PATROL' || to === 'READY' || to === 'IDLE') {
        audioService.stopBlackoutBuzzer();
      }
    });

    // Transition Rejection Notification
    s.on('state:transition_rejected', (data) => {
      eventLog.addEvent(`Transition Rejected: ${data.error}`, 'WARNING', 'MISSION');
      notifications.show('Transition Rejected', data.error, 'warning', 4000);
    });

    // RF Link Status Changes
    s.on('rf:status_update', (rf) => {
      statusIndicators.updateRF(rf.state, rf.signalPercent, rf.packetLossPercent);
      rfSimulator.handleMetrics(rf);
      if (rf.state === 'DISCONNECTED') {
        notifications.show('RF Link Failure', 'Simulated communication connection lost.', 'critical', 5000);
        eventLog.addEvent('RF Link Failure: 100% simulated packet loss.', 'CRITICAL', 'RF_LINK');
        audioService.startBlackoutBuzzer();
      } else if (rf.state === 'DEGRADED') {
        notifications.show('RF Link Degraded', 'Simulated RF interference detected.', 'warning', 4000);
        eventLog.addEvent('RF Link Degraded: Signal quality dropped to 45%.', 'WARNING', 'RF_LINK');
        audioService.playJammingDetected();
      } else if (rf.state === 'CONNECTED' || rf.state === 'RESTORED') {
        audioService.stopBlackoutBuzzer();
      }
    });

    // Zone Entry and Exit Events
    s.on('zone:enter', (data) => {
      eventLog.addEvent(`ZONE BREACH: Entered ${data.name} (${data.type}) at ${data.lat?.toFixed(4)}, ${data.lon?.toFixed(4)}`, data.type === 'RED' ? 'CRITICAL' : 'WARNING', 'ZONE');
      notifications.show(`Zone Entry: ${data.name}`, `Type: ${data.type} airspace`, data.type === 'RED' ? 'critical' : 'warning', 4000);
      
      // Audio cues by zone type
      if (data.type === 'RED' || data.type === 'RESTRICTED') {
        audioService.playRedZone();
      } else if (data.type === 'CAUTION') {
        audioService.playCautionZone();
      } else {
        audioService.playSafeZone();
      }

      if (missionControl && typeof missionControl.handleZoneEnter === 'function') {
        missionControl.handleZoneEnter(data);
      }
    });

    s.on('zone:exit', (data) => {
      eventLog.addEvent(`ZONE EXIT: Departed ${data.name} (${data.type})`, 'INFO', 'ZONE');
      if (missionControl && typeof missionControl.handleZoneExit === 'function') {
        missionControl.handleZoneExit(data);
      }
    });

    // Hostile Projectile Impact Event
    s.on('damage:projectile_impact', (data) => {
      notifications.show('PROJECTILE IMPACT!', `Virtual hit in ${data.zoneId}: -${data.damageAmount || 20}% health`, 'critical', 5000);
      eventLog.addEvent(`PROJECTILE IMPACT: Virtual hostile missile in ${data.zoneId}. Damage: ${data.damagePercent}% | Health: ${data.healthPercent}%`, 'CRITICAL', 'HOSTILE_FIRE');
      audioService.playProjectileImpact();

      if (missionControl && typeof missionControl.spawnProjectile === 'function') {
        missionControl.spawnProjectile(data);
      }
      if (flightSim3D && typeof flightSim3D.spawnProjectile3D === 'function') {
        flightSim3D.spawnProjectile3D(data);
      }
    });

    // Flight Mode Update Event
    s.on('flight_mode:update', (data) => {
      if (missionControl && typeof missionControl.updateFlightModeUI === 'function') {
        missionControl.updateFlightModeUI(data.mode);
      }
    });

    // Speed Multiplier Update Event
    s.on('speed:update', (data) => {
      if (missionControl && typeof missionControl.updateSpeedUI === 'function') {
        missionControl.updateSpeedUI(data.multiplier, data.speedMps);
      }
    });

    // Manual Destination Set Event
    s.on('manual:destination_set', (dest) => {
      if (missionControl && typeof missionControl.setManualDestination === 'function') {
        missionControl.setManualDestination(dest);
      }
    });

    // Manual Arrival Event
    s.on('manual:arrived', (data) => {
      notifications.show('Destination Reached', `Drone holding position at ${data.lat?.toFixed(4)}, ${data.lon?.toFixed(4)}`, 'success', 3000);
      eventLog.addEvent(`Manual transit arrived at destination. Hovering.`, 'INFO', 'NAVIGATION');
      if (missionControl && typeof missionControl.handleManualArrived === 'function') {
        missionControl.handleManualArrived(data);
      }
    });

    // RF Metrics Stream (500ms ticks from CommunicationEngine)
    s.on('rf:metrics', (metrics) => {
      rfSimulator.handleMetrics(metrics);
    });

    // RF Failsafe Autonomously Triggered
    s.on('rf:failsafe_triggered', (data) => {
      rfSimulator.handleMetrics({ state: 'DISCONNECTED', ...data });
      notifications.show(
        '⚠ FAILSAFE ENGAGED',
        `Autonomous ${data.policy} triggered after ${data.blackoutDurationSec}s RF blackout.`,
        'critical', 6000
      );
      eventLog.addEvent(
        `AUTONOMOUS FAILSAFE: ${data.policy} executed after ${data.blackoutDurationSec}s communication loss.`,
        'CRITICAL', 'RF_LINK'
      );
      audioService.playFailsafeTriggered();
    });

    // RF Hostile Jamming Detected
    s.on('rf:jamming_detected', (data) => {
      notifications.show(
        '⚡ HOSTILE RF JAMMING',
        `Interference detected on ${data.frequency} in ${data.zoneId}. RSSI: ${data.rssi} dBm. Autonomous recovery active.`,
        'critical', 6000
      );
      eventLog.addEvent(
        `HOSTILE JAMMING: Frequency ${data.frequency} jammed in ${data.zoneId}. Blacklist initiated.`,
        'CRITICAL', 'RF_LINK'
      );
      audioService.playJammingDetected();
      if (rfSimulator && typeof rfSimulator.handleJammingDetected === 'function') {
        rfSimulator.handleJammingDetected(data);
      }
      const commEl = document.getElementById('mc-comm-status');
      if (commEl) {
        commEl.textContent = `${data.frequency} [JAMMED]`;
        commEl.style.color = 'var(--color-red)';
      }
    });

    // Frequency Blacklisted & Channel Hopping
    s.on('rf:frequency_blacklisted', (data) => {
      notifications.show(
        'Frequency Blacklisted',
        `Band ${data.blacklisted} locked out. Channel hopping to ${data.selectedAlternative}...`,
        'warning', 5000
      );
      eventLog.addEvent(
        `FREQUENCY BLACKLIST: ${data.blacklisted} added to lockout list. Selected candidate: ${data.selectedAlternative}.`,
        'WARNING', 'RF_LINK'
      );
      if (rfSimulator && typeof rfSimulator.handleFrequencyBlacklisted === 'function') {
        rfSimulator.handleFrequencyBlacklisted(data);
      }
    });

    // Blacklist Update
    s.on('rf:blacklist_updated', (data) => {
      if (rfSimulator && typeof rfSimulator.handleBlacklistUpdate === 'function') {
        rfSimulator.handleBlacklistUpdate(data);
      }
    });

    // RF Recovery Sequence Completed
    s.on('rf:recovery_completed', (data) => {
      rfSimulator.handleMetrics({ state: 'CONNECTED', recoveryDurationMs: data.recoveryDurationMs });
      audioService.stopBlackoutBuzzer();
      audioService.playRecoverySuccess();

      const recoverySec = data.mttrSec || (data.recoveryDurationMs / 1000).toFixed(1);
      notifications.show(
        'RF Link Restored',
        `Autonomous channel hop to ${data.newFrequency} successful! MTTR: ${recoverySec}s.`,
        'success', 5000
      );
      eventLog.addEvent(
        `RF Link Restored: Hopped from ${data.previouslyAffectedFreq || 'previous'} to ${data.newFrequency} in ${recoverySec}s.`,
        'NOTICE', 'RF_LINK'
      );
      if (rfSimulator && typeof rfSimulator.handleRecoveryCompleted === 'function') {
        rfSimulator.handleRecoveryCompleted(data);
      }
      const commEl = document.getElementById('mc-comm-status');
      if (commEl) {
        commEl.textContent = `${data.newFrequency} [RESTORED]`;
        commEl.style.color = 'var(--color-cyan)';
      }
    });

    // Emergency Self-Destruct Triggered Broadcast
    s.on('emergency:destruct_triggered', (data) => {
      const overlay = document.getElementById('self-destruct-overlay');
      const timerEl = document.getElementById('self-destruct-timer');
      const reasonEl = document.getElementById('self-destruct-reason');
      const abortBtn = document.getElementById('btn-self-destruct-abort');
      const lockedMsg = document.getElementById('self-destruct-locked-msg');
      const countdownBody = document.getElementById('self-destruct-countdown-body');
      const debriefBody = document.getElementById('self-destruct-debrief-body');
      const circle = document.getElementById('self-destruct-circle');

      if (overlay) overlay.style.display = 'flex';
      if (countdownBody) countdownBody.style.display = 'flex';
      if (debriefBody) debriefBody.style.display = 'none';
      if (timerEl) timerEl.textContent = data.countdownSec || 10;
      if (reasonEl) reasonEl.textContent = data.reason || 'OPERATOR COMMAND';
      if (circle) circle.style.strokeDashoffset = '0';

      if (data.isManual) {
        if (abortBtn) abortBtn.style.display = 'inline-flex';
        if (lockedMsg) lockedMsg.style.display = 'none';
      } else {
        if (abortBtn) abortBtn.style.display = 'none';
        if (lockedMsg) lockedMsg.style.display = 'block';
      }

      notifications.show(
        '⚠ SELF-DESTRUCTION ARMED',
        `Defensive protocol engaged. Detonation in ${data.countdownSec || 10} seconds.`,
        'critical', 10000
      );
      eventLog.addEvent(`SELF-DESTRUCT PROTOCOL: 10s countdown armed. Reason: ${data.reason}`, 'CRITICAL', 'MISSION');

      audioService.startSelfDestructCountdown(data.countdownSec || 10, (remainingSec) => {
        if (timerEl) timerEl.textContent = remainingSec;
        if (circle) {
          const circumference = 276.46;
          const offset = circumference * (1 - (remainingSec / 10));
          circle.style.strokeDashoffset = offset;
        }
      });
    });

    // Emergency Self-Destruct Tick
    s.on('emergency:destruct_tick', (data) => {
      const timerEl = document.getElementById('self-destruct-timer');
      if (timerEl) timerEl.textContent = data.countdownSec;
      const circle = document.getElementById('self-destruct-circle');
      if (circle) {
        const circumference = 276.46;
        const offset = circumference * (1 - (data.countdownSec / 10));
        circle.style.strokeDashoffset = offset;
      }
    });

    // Emergency Self-Destruct Aborted Broadcast
    s.on('emergency:destruct_aborted', (data) => {
      audioService.stopSelfDestructCountdown();
      const overlay = document.getElementById('self-destruct-overlay');
      if (overlay) overlay.style.display = 'none';

      notifications.show(
        'Self-Destruct Aborted',
        'Defensive protocol canceled by operator. Flight systems active.',
        'success', 5000
      );
      eventLog.addEvent('SELF-DESTRUCT ABORTED: Operator command halted defensive countdown.', 'NOTICE', 'MISSION');
    });

    // Emergency Self-Destruct Detonated Broadcast
    s.on('emergency:destruct_detonated', (data) => {
      audioService.playSelfDestructFinal();

      if (missionControl && typeof missionControl.spawnSelfDestructBlast === 'function') {
        missionControl.spawnSelfDestructBlast(data.position);
      }
      if (flightSim3D && typeof flightSim3D.triggerSelfDestruct3D === 'function') {
        flightSim3D.triggerSelfDestruct3D(data.position);
      }

      const countdownBody = document.getElementById('self-destruct-countdown-body');
      const debriefBody = document.getElementById('self-destruct-debrief-body');
      const debriefCoords = document.getElementById('debrief-coords');
      const debriefAlt = document.getElementById('debrief-altitude');
      const debriefBat = document.getElementById('debrief-battery');

      if (countdownBody) countdownBody.style.display = 'none';
      if (debriefBody) debriefBody.style.display = 'flex';

      if (debriefCoords && data.position) {
        debriefCoords.textContent = `${data.position.lat.toFixed(5)}° N, ${data.position.lon.toFixed(5)}° E`;
      }
      if (debriefAlt) {
        debriefAlt.textContent = `0.0 m (Ground Detonation)`;
      }
      if (debriefBat) {
        debriefBat.textContent = `Neutralized`;
      }

      notifications.show(
        '💥 PLATFORM DESTROYED',
        `Defensive self-destruction complete. Airframe neutralized.`,
        'critical', 15000
      );
      eventLog.addEvent(`PLATFORM DESTROYED: Defensive self-destruction detonated at target coordinates.`, 'CRITICAL', 'MISSION');
    });

    // RF Incident Saved to DB
    s.on('rf:incident_logged', (incident) => {
      if (rfSimulator && typeof rfSimulator.handleIncidentLogged === 'function') {
        rfSimulator.handleIncidentLogged(incident);
      }
    });

    // Threat & Incident Management Listeners
    s.on('incident:new', (incident) => {
      threatManager.handleNewIncident(incident);
    });

    s.on('incident:stats', (stats) => {
      threatManager.handleStatsUpdate(stats);
    });

    s.on('incident:acknowledged', (incident) => {
      threatManager.handleIncidentAcknowledged(incident);
    });

    s.on('incident:bulk_acknowledged', (data) => {
      threatManager.handleBulkAcknowledged(data);
    });

    // Battery & Power Metrics Broadcast
    s.on('battery:metrics', (data) => {
      powerDamageManager.handleBatteryMetrics(data);
    });

    // Subsystem Damage & Fault Broadcast
    s.on('damage:metrics', (data) => {
      powerDamageManager.handleDamageMetrics(data);
    });

    // Research Experiment Broadcasts
    s.on('experiment:start', (data) => {
      experimentManager.handleTrialStart(data);
    });

    s.on('experiment:progress', (data) => {
      experimentManager.handleTrialProgress(data);
    });

    s.on('experiment:complete', (data) => {
      experimentManager.handleTrialComplete(data);
    });

    // System-wide alerts from backend
    s.on('system:alert', (alert) => {
      const severity = alert.severity || 'INFO';
      const toastType = severity === 'CRITICAL' ? 'critical' : severity === 'WARNING' ? 'warning' : 'info';
      eventLog.addEvent(alert.message, severity, 'SYSTEM');
      if (severity === 'CRITICAL' || severity === 'WARNING') {
        notifications.show('System Alert', alert.message, toastType, 4000);
      }
    });

    s.on('disconnect', (reason) => {
      this.connected = false;
      if (this.els.connectionPill) this.els.connectionPill.className = 'status-pill offline';
      if (this.els.connectionText) this.els.connectionText.textContent = 'DISCONNECTED';
      if (this.els.topbarLatency) this.els.topbarLatency.textContent = '-- ms';

      eventLog.addEvent(`C2 Telemetry Link disconnected: ${reason}`, 'CRITICAL', 'SYSTEM');
      notifications.show('Telemetry Lost', `Connection closed: ${reason}`, 'critical');
      this.stopPingLoop();
    });
  }

  handleTelemetryUpdate(t) {
    this.latestTelemetry = t;

    // 1. Mission Status & Progress
    statusIndicators.updateMission(
      t.state,
      `${t.targetWaypoint.id} (${t.targetWaypoint.name})`,
      t.missionProgressPct
    );

    // 2. Flight Telemetry Ribbon
    if (this.els.ribbonAlt) this.els.ribbonAlt.textContent = formatAltitude(t.position.altMeters);
    if (this.els.ribbonSpeed) this.els.ribbonSpeed.textContent = formatSpeed(t.speedMps);
    if (this.els.ribbonHeading) this.els.ribbonHeading.textContent = formatHeading(t.position.headingDeg);
    if (this.els.ribbonWp) this.els.ribbonWp.textContent = t.targetWaypoint.id;
    if (this.els.ribbonMode) this.els.ribbonMode.textContent = t.state;

    // 3. Simulated Battery
    statusIndicators.updateBattery(t.battery.percent, t.battery.status);

    // 4. RF Link
    statusIndicators.updateRF(t.rfLink.state, t.rfLink.signalPercent, t.rfLink.packetLossPercent);

    // 5. Telemetry View Dedicated Displays
    const telemCoords = document.getElementById('telem-coords');
    if (telemCoords) {
      telemCoords.textContent = `${t.position.lat.toFixed(5)}° N, ${t.position.lon.toFixed(5)}° E`;
    }

    const telemAltClimb = document.getElementById('telem-alt-climb');
    if (telemAltClimb) {
      telemAltClimb.textContent = `${t.position.altMeters.toFixed(1)} m (${t.climbRateMps >= 0 ? '+' : ''}${t.climbRateMps.toFixed(1)} m/s)`;
    }

    const telemPower = document.getElementById('telem-power');
    if (telemPower) {
      telemPower.textContent = `${t.battery.percent.toFixed(1)}% | ${t.battery.voltageVolts.toFixed(2)} V`;
    }

    const telemPowerDraw = document.getElementById('telem-power-draw');
    if (telemPowerDraw) {
      telemPowerDraw.textContent = `${t.battery.currentAmps.toFixed(1)} A (${t.battery.status})`;
    }

    const telemRfStats = document.getElementById('telem-rf-stats');
    if (telemRfStats) {
      telemRfStats.textContent = `${t.rfLink.signalPercent}% | ${t.rfLink.latencyMs} ms`;
    }

    const telemRfLoss = document.getElementById('telem-rf-loss');
    if (telemRfLoss) {
      telemRfLoss.textContent = `${t.rfLink.packetLossPercent}% (Simulated)`;
    }

    const rawDump = document.getElementById('raw-telemetry-dump');
    if (rawDump) {
      rawDump.textContent = JSON.stringify(t, null, 2);
    }

    // 6. Synchronized 3D Flight Simulator Twin
    if (flightSim3D && typeof flightSim3D.handleTelemetry === 'function') {
      flightSim3D.handleTelemetry(t);
    }
  }

  startPingLoop() {
    this.stopPingLoop();
    this.pingInterval = setInterval(() => {
      if (!this.socket || !this.socket.connected) return;
      const start = Date.now();
      this.socket.emit('system:ping', start, (resp) => {
        const latency = Date.now() - resp.clientTimestamp;
        this.latencyMs = latency;
        if (this.els.topbarLatency) {
          this.els.topbarLatency.textContent = `${latency} ms`;
        }
      });
    }, 2000);
  }

  stopPingLoop() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  // --- Operator Commands ---

  setState(targetState, reason = 'Operator requested via C2') {
    if (!this.socket) return;
    this.socket.emit('cmd:set_state', { state: targetState, reason });
  }

  startMission() {
    if (!this.socket) return;
    this.socket.emit('cmd:mission_start');
  }

  pauseMission() {
    if (!this.socket) return;
    this.socket.emit('cmd:mission_pause');
  }

  resumeMission() {
    if (!this.socket) return;
    this.socket.emit('cmd:mission_resume');
  }

  returnToHome() {
    if (!this.socket) return;
    this.socket.emit('cmd:mission_rth');
  }

  setRFProfile(profileName) {
    if (!this.socket) return;
    this.socket.emit('rf:set_profile', profileName);
  }

  setFailsafePolicy(policy, delaySec) {
    if (!this.socket) return;
    this.socket.emit('rf:set_failsafe_policy', { policy, delaySec });
  }

  triggerJamming(durationSec = 8, profile = 'COMPLETE_LOSS') {
    if (!this.socket) return;
    this.socket.emit('rf:trigger_jamming', { durationSec, profile });
  }

  triggerRecovery() {
    if (!this.socket) return;
    this.socket.emit('rf:trigger_recovery');
  }

  triggerRFRecovery() {
    this.triggerRecovery();
  }

  clearRFBlacklist(callback) {
    if (!this.socket) return;
    this.socket.emit('cmd:rf_clear_blacklist', callback);
  }

  acknowledgeIncident(incidentId) {
    if (!this.socket) return;
    this.socket.emit('incident:acknowledge', incidentId);
  }

  acknowledgeAllIncidents() {
    if (!this.socket) return;
    this.socket.emit('incident:acknowledge_all');
  }

  createManualIncident(title, description, severity = 'WARNING') {
    if (!this.socket) return;
    this.socket.emit('incident:create_manual', { title, description, severity });
  }

  setBatteryLevel(percent) {
    if (!this.socket) return;
    this.socket.emit('battery:set_level', percent);
  }

  rechargeBattery() {
    if (!this.socket) return;
    this.socket.emit('battery:recharge');
  }

  injectDamageFault(scenarioKey) {
    if (!this.socket) return;
    this.socket.emit('damage:inject_fault', scenarioKey);
  }

  repairAllDamage() {
    if (!this.socket) return;
    this.socket.emit('damage:repair_all');
  }

  startExperiment(scenarioId, options = {}) {
    if (!this.socket) return;
    this.socket.emit('experiment:start', { scenarioId, options });
  }

  stopExperiment() {
    if (!this.socket) return;
    this.socket.emit('experiment:stop');
  }

  resetSimulation() {
    if (!this.socket) return;
    this.socket.emit('telemetry:reset');
    if (flightSim3D && typeof flightSim3D.resetPlatform === 'function') {
      flightSim3D.resetPlatform();
    }
  }

  setFlightMode(mode) {
    if (!this.socket) return;
    this.socket.emit('cmd:set_flight_mode', { mode });
  }

  setManualDestination(lat, lon, altMeters = 45.0) {
    if (!this.socket) return;
    this.socket.emit('cmd:set_manual_destination', { lat, lon, altMeters });
  }

  setSpeedMultiplier(multiplier) {
    if (!this.socket) return;
    this.socket.emit('cmd:set_speed_multiplier', { multiplier });
  }

  triggerProjectileImpact(zoneId = 'ZONE-RED-01', damageAmount = 20.0) {
    if (!this.socket) return;
    this.socket.emit('damage:projectile_impact', { zoneId, damageAmount });
  }

  triggerSelfDestruct(reason = 'OPERATOR COMMAND', callback = null) {
    if (!this.socket) return;
    this.socket.emit('cmd:self_destruct', { reason }, callback);
  }

  abortSelfDestruct(callback = null) {
    if (!this.socket) return;
    this.socket.emit('cmd:self_destruct_abort', callback);
  }

  resetAllSubsystems(callback) {
    if (!this.socket) return;
    this.socket.emit('system:reset_all', callback);
  }
}

export const socketClient = new SocketClient();
