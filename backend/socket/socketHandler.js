/**
 * AEGIS-7 Socket.IO Protocol Handler
 * Connects the backend State Machine, Telemetry Engine, Mission Engine, and RF Resilience Engine to the C2 client.
 */

const SOCKET_EVENTS = require('./eventNames');
const { StateMachine, STATES } = require('../simulation/stateMachine');
const TelemetryEngine = require('../simulation/telemetryEngine');
const MissionEngine = require('../simulation/missionEngine');
const { CommunicationEngine } = require('../simulation/communicationEngine');
const RecoveryEngine = require('../simulation/recoveryEngine');
const { ThreatEngine } = require('../simulation/threatEngine');
const { BatteryEngine } = require('../simulation/batteryEngine');
const { DamageEngine } = require('../simulation/damageEngine');
const ExperimentEngine = require('../simulation/experimentEngine');
const metricsEngine = require('../simulation/metricsEngine');
const appConfig = require('../../config/appConfig');

function setupSocketHandler(io) {
  // Initialize Core Aerospace Simulation Engines
  const stateMachine = new StateMachine(STATES.IDLE);
  const missionEngine = new MissionEngine();
  const threatEngine = new ThreatEngine();
  const batteryEngine = new BatteryEngine(stateMachine);
  const damageEngine = new DamageEngine(stateMachine, threatEngine);
  const telemetryEngine = new TelemetryEngine(stateMachine, missionEngine, batteryEngine, damageEngine);
  const communicationEngine = new CommunicationEngine(stateMachine, telemetryEngine);
  telemetryEngine.setCommunicationEngine(communicationEngine);
  const recoveryEngine = new RecoveryEngine(communicationEngine, stateMachine);
  const experimentEngine = new ExperimentEngine({
    stateMachine,
    telemetryEngine,
    communicationEngine,
    batteryEngine,
    damageEngine,
    threatEngine,
    missionEngine
  });

  // Automatically start the telemetry engine tick
  telemetryEngine.start();

  // Forward telemetry ticks to all connected Socket.IO clients
  telemetryEngine.on('telemetry', (telemetryData) => {
    io.emit(SOCKET_EVENTS.TELEMETRY_UPDATE, telemetryData);
  });

  // Forward Emergency Self-Destruction Lifecycle Events
  telemetryEngine.on('emergency:destruct_triggered', (data) => {
    io.emit(SOCKET_EVENTS.EMERGENCY_DESTRUCT_TRIGGERED, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'CRITICAL',
      message: `DEFENSIVE PROTOCOL: Self-Destruction countdown armed (${data.countdownSec}s). Reason: ${data.reason}`
    });
  });

  telemetryEngine.on('emergency:destruct_tick', (data) => {
    io.emit(SOCKET_EVENTS.EMERGENCY_DESTRUCT_TICK, data);
  });

  telemetryEngine.on('emergency:destruct_aborted', (data) => {
    io.emit(SOCKET_EVENTS.EMERGENCY_DESTRUCT_ABORTED, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'WARNING',
      message: 'DEFENSIVE PROTOCOL: Self-Destruction countdown aborted by operator.'
    });
  });

  telemetryEngine.on('emergency:destruct_detonated', (data) => {
    io.emit(SOCKET_EVENTS.EMERGENCY_DESTRUCT_DETONATED, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'CRITICAL',
      message: `PLATFORM DESTROYED: Defensive self-destruction detonated at [${data.position.lat.toFixed(5)}, ${data.position.lon.toFixed(5)}]. Avionics offline.`
    });
  });

  // Forward RF link metrics
  communicationEngine.on('rf:metrics', (metrics) => {
    io.emit(SOCKET_EVENTS.RF_METRICS, metrics);
  });

  // Forward Failsafe & Recovery Events
  communicationEngine.on('rf:failsafe_triggered', (data) => {
    io.emit(SOCKET_EVENTS.RF_FAILSAFE_TRIGGERED, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'CRITICAL',
      message: `AUTONOMOUS FAILSAFE ENGAGED: RF Blackout exceeded ${data.blackoutDurationSec}s. Executing ${data.policy}.`
    });
    // Feed failsafe events into threat engine
    threatEngine.processFailsafe(data);
  });

  communicationEngine.on('rf:recovery_completed', (data) => {
    io.emit(SOCKET_EVENTS.RF_RECOVERY_COMPLETED, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'NOTICE',
      message: `RF Communication Link Recovered on ${data.newFrequency} (MTTR: ${data.mttrSec}s)`
    });
  });

  communicationEngine.on('rf:jamming_detected', (data) => {
    io.emit(SOCKET_EVENTS.RF_JAMMING_DETECTED, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'CRITICAL',
      message: `HOSTILE JAMMING DETECTED: Frequency ${data.frequency} jammed in ${data.zoneId}! Initiating autonomous recovery.`
    });
  });

  communicationEngine.on('rf:frequency_blacklisted', (data) => {
    io.emit(SOCKET_EVENTS.RF_FREQUENCY_BLACKLISTED, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'WARNING',
      message: `FREQUENCY BLACKLISTED: ${data.blacklisted}. Autonomous carrier hopping to ${data.selectedAlternative}.`
    });
  });

  communicationEngine.on('rf:blacklist_updated', (data) => {
    io.emit(SOCKET_EVENTS.RF_BLACKLIST_UPDATED, data);
  });

  communicationEngine.on('rf:incident_logged', (data) => {
    io.emit(SOCKET_EVENTS.RF_INCIDENT_LOGGED, data);
  });

  // Feed RF profile changes into threat engine
  communicationEngine.on('rf:change', (rfData) => {
    io.emit(SOCKET_EVENTS.RF_STATUS_UPDATE, rfData);
    if (rfData.state !== 'CONNECTED' && rfData.state !== 'RESTORED') {
      threatEngine.processRFAnomaly(rfData);
    }
  });

  // Feed state transitions into threat engine
  stateMachine.on('transition', (transitionRecord) => {
    io.emit(SOCKET_EVENTS.STATE_TRANSITION, transitionRecord);
    threatEngine.processStateTransition(transitionRecord);
  });

  // Forward new incidents to all connected clients
  threatEngine.on('incident:new', (incident) => {
    io.emit(SOCKET_EVENTS.INCIDENT_NEW, incident);
    io.emit(SOCKET_EVENTS.INCIDENT_STATS, threatEngine.getStats());
  });

  threatEngine.on('incident:acknowledged', (incident) => {
    io.emit(SOCKET_EVENTS.INCIDENT_ACKNOWLEDGED, incident);
    io.emit(SOCKET_EVENTS.INCIDENT_STATS, threatEngine.getStats());
  });

  threatEngine.on('incident:bulk_acknowledged', (data) => {
    io.emit(SOCKET_EVENTS.INCIDENT_BULK_ACKNOWLEDGED, data);
    io.emit(SOCKET_EVENTS.INCIDENT_STATS, threatEngine.getStats());
  });

  // Forward Battery and Damage Metrics
  batteryEngine.on('battery:update', (metrics) => {
    io.emit(SOCKET_EVENTS.BATTERY_METRICS, metrics);
  });

  damageEngine.on('damage:change', (health) => {
    io.emit(SOCKET_EVENTS.DAMAGE_METRICS, health);
  });

  // Forward Experiment Engine Events
  experimentEngine.on('experiment:start', (data) => {
    io.emit(SOCKET_EVENTS.EXPERIMENT_START, data);
  });

  experimentEngine.on('experiment:progress', (data) => {
    io.emit(SOCKET_EVENTS.EXPERIMENT_PROGRESS, data);
  });

  experimentEngine.on('experiment:complete', (data) => {
    io.emit(SOCKET_EVENTS.EXPERIMENT_COMPLETE, data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'NOTICE',
      message: `Research Trial [${data.id}] completed with ${data.summaryMetrics.completionRatePct}% success rate.`
    });
  });

  // Forward Zone Boundary Events
  if (telemetryEngine.zoneEngine) {
    telemetryEngine.zoneEngine.on('zone:enter', (data) => {
      io.emit(SOCKET_EVENTS.ZONE_ENTER || 'zone:enter', data);
      io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
        severity: data.type === 'RED' ? 'CRITICAL' : (data.type === 'CAUTION' ? 'WARNING' : 'INFO'),
        message: `ZONE ENTRY: Drone entered ${data.name} (${data.type})`
      });
    });

    telemetryEngine.zoneEngine.on('zone:exit', (data) => {
      io.emit(SOCKET_EVENTS.ZONE_EXIT || 'zone:exit', data);
    });
  }

  // Forward Projectile Impacts
  damageEngine.on('projectile:impact', (data) => {
    io.emit(SOCKET_EVENTS.DAMAGE_PROJECTILE_IMPACT || 'damage:projectile_impact', data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'CRITICAL',
      message: `PROJECTILE IMPACT DETECTED: -${data.damageAmount}% health in ${data.zoneId}`
    });
  });

  telemetryEngine.on('manual:arrived', (data) => {
    io.emit('manual:arrived', data);
    io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
      severity: 'INFO',
      message: `Manual destination reached (${data.lat.toFixed(4)}, ${data.lon.toFixed(4)}). Hovering.`
    });
  });

  missionEngine.on('waypoint:reached', (data) => {
    io.emit(SOCKET_EVENTS.WP_REACHED, data);
  });

  // Forward Waypoint list changes (add, remove, route profile switch)
  missionEngine.on('waypoints:update', (waypoints) => {
    io.emit(SOCKET_EVENTS.WP_UPDATE_LIST, {
      waypoints,
      activeRouteId: missionEngine.activeRouteId,
      missionInfo: missionEngine.getMissionInfo()
    });
  });

  io.on('connection', (socket) => {
    // 1. Initial Handshake with current system status, telemetry, mission info, RF metrics, threat incidents, battery, and damage
    socket.emit(SOCKET_EVENTS.SYSTEM_HANDSHAKE, {
      system: appConfig.appName,
      version: appConfig.version,
      status: 'READY',
      serverTime: new Date().toISOString(),
      currentState: stateMachine.getState(),
      initialTelemetry: telemetryEngine.getTelemetry(),
      missionInfo: missionEngine.getMissionInfo(),
      rfMetrics: communicationEngine.getMetrics(),
      threatStats: threatEngine.getStats(),
      recentIncidents: threatEngine.getIncidents({ limit: 50 }),
      batteryMetrics: batteryEngine.getMetrics(),
      damageHealth: damageEngine.getHealth(),
      message: 'AEGIS-7 C2 real-time telemetry link established.'
    });

    // 2. High-precision ping for latency calculation
    socket.on(SOCKET_EVENTS.SYSTEM_PING, (clientTimestamp, callback) => {
      if (typeof callback === 'function') {
        callback({
          clientTimestamp,
          serverTimestamp: Date.now()
        });
      }
    });

    // 3. Command: Request State Transition
    socket.on(SOCKET_EVENTS.CMD_SET_STATE, (payload, callback) => {
      const targetState = payload?.state;
      const reason = payload?.reason || 'Operator request from C2 console';

      const result = stateMachine.transitionTo(targetState, reason, {
        clientId: socket.id
      });

      if (!result.success) {
        socket.emit(SOCKET_EVENTS.STATE_TRANSITION_REJECTED, result);
      }

      if (typeof callback === 'function') {
        callback(result);
      }
    });

    // 4. Command: Mission Start
    socket.on(SOCKET_EVENTS.CMD_MISSION_START, (callback) => {
      if (stateMachine.getState() === STATES.IDLE) {
        stateMachine.transitionTo(STATES.READY, 'Pre-flight systems initialized');
      }
      const res = stateMachine.transitionTo(STATES.MISSION_ACTIVE, 'Mission launched by operator');
      if (typeof callback === 'function') callback(res);
    });

    // 5. Command: Mission Pause
    socket.on(SOCKET_EVENTS.CMD_MISSION_PAUSE, (callback) => {
      const res = stateMachine.transitionTo(STATES.CAUTION, 'Mission paused by operator');
      if (res && res.success) {
        io.emit(SOCKET_EVENTS.TELEMETRY_UPDATE, telemetryEngine.getTelemetry());
      }
      if (typeof callback === 'function') callback(res);
    });

    // 6. Command: Mission Resume
    socket.on(SOCKET_EVENTS.CMD_MISSION_RESUME, (callback) => {
      const res = stateMachine.transitionTo(STATES.MISSION_ACTIVE, 'Mission resumed by operator');
      if (typeof callback === 'function') callback(res);
    });

    // 7. Command: Return To Home (RTH)
    socket.on(SOCKET_EVENTS.CMD_MISSION_RTH, (callback) => {
      const res = stateMachine.transitionTo(STATES.RETURN_HOME, 'Emergency RTH commanded by operator');
      if (typeof callback === 'function') callback(res);
    });

    // 7b. Flight Mode Switching (AUTO_PATROL vs MANUAL_CONTROL)
    socket.on(SOCKET_EVENTS.CMD_SET_FLIGHT_MODE || 'cmd:set_flight_mode', (payload, callback) => {
      const mode = typeof payload === 'string' ? payload : payload?.mode;
      const ok = telemetryEngine.setFlightMode(mode);
      io.emit('flight_mode:update', { mode: telemetryEngine.flightMode });
      if (typeof callback === 'function') callback({ success: ok, mode: telemetryEngine.flightMode });
    });

    // 7c. Manual Click-to-Move Destination
    socket.on(SOCKET_EVENTS.CMD_SET_MANUAL_DESTINATION || 'cmd:set_manual_destination', (payload, callback) => {
      const dest = telemetryEngine.setManualDestination(payload?.lat, payload?.lon, payload?.altMeters);
      io.emit('manual:destination_set', dest);
      if (typeof callback === 'function') callback({ success: true, destination: dest });
    });

    // 7d. Dynamic Speed Multiplier
    socket.on(SOCKET_EVENTS.CMD_SET_SPEED_MULTIPLIER || 'cmd:set_speed_multiplier', (payload, callback) => {
      const mult = typeof payload === 'number' ? payload : (payload?.multiplier || 1.0);
      const val = telemetryEngine.setSpeedMultiplier(mult);
      io.emit('speed:update', { multiplier: val, speedMps: telemetryEngine.telemetry.speedMps });
      if (typeof callback === 'function') callback({ success: true, multiplier: val });
    });

    // 7e. Projectile Threat Impact Simulation
    socket.on(SOCKET_EVENTS.DAMAGE_PROJECTILE_IMPACT || 'damage:projectile_impact', (payload, callback) => {
      const res = damageEngine.applyProjectileImpact(payload?.zoneId || 'ZONE-RED-01', payload?.damageAmount || 20.0);
      if (typeof callback === 'function') callback(res);
    });

    // 7f. Emergency Self-Destruct Command
    socket.on(SOCKET_EVENTS.CMD_SELF_DESTRUCT || 'cmd:self_destruct', (payload, callback) => {
      // If callback passed as first argument
      const cb = typeof payload === 'function' ? payload : callback;
      const reason = typeof payload === 'object' && payload?.reason ? payload.reason : 'OPERATOR COMMAND';
      const res = telemetryEngine.initiateSelfDestruct(reason, true);
      if (typeof cb === 'function') cb(res);
    });

    // 7g. Emergency Self-Destruct Abort Command
    socket.on(SOCKET_EVENTS.CMD_SELF_DESTRUCT_ABORT || 'cmd:self_destruct_abort', (callback) => {
      const res = telemetryEngine.abortSelfDestruct();
      if (typeof callback === 'function') callback(res);
    });

    // 8. Command: RF Link Profile Change
    socket.on(SOCKET_EVENTS.RF_SET_PROFILE, (profileName) => {
      communicationEngine.setProfile(profileName);
    });

    // 9. Command: RF Failsafe Policy Configuration
    socket.on(SOCKET_EVENTS.RF_SET_FAILSAFE_POLICY, (payload, callback) => {
      const res = communicationEngine.setFailsafePolicy(payload?.policy, payload?.delaySec);
      if (typeof callback === 'function') callback(res);
    });

    // 10. Command: Trigger Timed Jamming Barrage
    socket.on(SOCKET_EVENTS.RF_TRIGGER_JAMMING, (payload, callback) => {
      const res = communicationEngine.simulateJammingBarrage(payload?.durationSec || 8, payload?.profile || 'COMPLETE_LOSS');
      if (typeof callback === 'function') callback(res);
    });

    // 11. Command: Trigger Step Recovery Sequence
    socket.on(SOCKET_EVENTS.RF_TRIGGER_RECOVERY, (callback) => {
      communicationEngine.startAutonomousRecovery();
      if (typeof callback === 'function') callback({ success: true });
    });

    // 11b. Command: Clear Frequency Blacklist
    socket.on(SOCKET_EVENTS.CMD_RF_CLEAR_BLACKLIST || 'cmd:rf_clear_blacklist', (callback) => {
      communicationEngine.clearBlacklist();
      if (typeof callback === 'function') callback({ success: true, available: communicationEngine.getAvailableFrequencies() });
    });

    // 12. Command: Reset Simulation
    socket.on(SOCKET_EVENTS.TELEMETRY_RESET, (callback) => {
      telemetryEngine.reset();
      communicationEngine.reset();
      threatEngine.reset();
      batteryEngine.reset();
      damageEngine.reset();
      io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
        severity: 'NOTICE',
        message: 'Telemetry and Mission state machine reset to baseline origin.'
      });
      if (typeof callback === 'function') callback({ success: true });
    });

    // 12b. Master System Subsystem Reset
    socket.on(SOCKET_EVENTS.SYSTEM_RESET_ALL, (callback) => {
      telemetryEngine.reset();
      communicationEngine.reset();
      threatEngine.reset();
      batteryEngine.recharge();
      damageEngine.repairAll();
      if (stateMachine) stateMachine.reset(STATES.IDLE);
      io.emit(SOCKET_EVENTS.TELEMETRY_UPDATE, telemetryEngine.getTelemetry());
      io.emit(SOCKET_EVENTS.STATE_CHANGE, {
        previousState: 'UNKNOWN',
        currentState: STATES.IDLE,
        reason: 'Master system reset to launchpad IDLE',
        timestamp: new Date().toISOString()
      });
      io.emit(SOCKET_EVENTS.BATTERY_METRICS, batteryEngine.getMetrics());
      io.emit(SOCKET_EVENTS.DAMAGE_METRICS, damageEngine.getHealth());
      io.emit(SOCKET_EVENTS.RF_METRICS, communicationEngine.getMetrics());
      io.emit(SOCKET_EVENTS.INCIDENT_STATS, threatEngine.getStats());
      io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
        severity: 'NOTICE',
        message: 'AEGIS-7 master subsystem reset executed: all avionics, battery, RF, and damage restored to nominal.'
      });
      if (typeof callback === 'function') callback({ success: true });
    });

    // 13. Waypoint Commands: Add Waypoint
    socket.on(SOCKET_EVENTS.WP_ADD, (wpData, callback) => {
      const added = missionEngine.addWaypoint(wpData);
      io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
        severity: 'INFO',
        message: `New waypoint added: ${added.id} (${added.name})`
      });
      if (typeof callback === 'function') callback({ success: true, waypoint: added });
    });

    // 14. Waypoint Commands: Remove Waypoint
    socket.on(SOCKET_EVENTS.WP_REMOVE, (wpId, callback) => {
      const success = missionEngine.removeWaypoint(wpId);
      if (typeof callback === 'function') callback({ success });
    });

    // 15. Waypoint Commands: Select Route Profile
    socket.on(SOCKET_EVENTS.WP_SELECT_ROUTE, (routeId, callback) => {
      missionEngine.setRoute(routeId);
      io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
        severity: 'INFO',
        message: `Active flight plan switched to ${routeId}.`
      });
      if (typeof callback === 'function') callback({ success: true, routeId });
    });

    // 16. Query Mission Info
    socket.on(SOCKET_EVENTS.MISSION_INFO, (callback) => {
      if (typeof callback === 'function') {
        callback(missionEngine.getMissionInfo());
      }
    });

    // 17. Computer Vision Detection Event — classify via Threat Engine
    socket.on(SOCKET_EVENTS.CV_DETECTION_EVENT, (detectionData) => {
      // Feed CV detections into threat classification
      threatEngine.processDetection(detectionData);

      if (detectionData.confidence >= 0.80) {
        io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
          severity: 'NOTICE',
          message: `High-confidence optical target classified: ${detectionData.objectClass.toUpperCase()} (${Math.round(detectionData.confidence * 100)}%)`
        });
      }
    });

    // 18. Incident Commands: Acknowledge single incident
    socket.on(SOCKET_EVENTS.INCIDENT_ACKNOWLEDGE, (incidentId, callback) => {
      const result = threatEngine.acknowledgeIncident(incidentId, socket.id);
      if (typeof callback === 'function') callback({ success: !!result, incident: result });
    });

    // 19. Incident Commands: Acknowledge all incidents
    socket.on(SOCKET_EVENTS.INCIDENT_ACKNOWLEDGE_ALL, (callback) => {
      const count = threatEngine.acknowledgeAll(socket.id);
      if (typeof callback === 'function') callback({ success: true, count });
    });

    // 20. Incident Commands: Create manual operator incident
    socket.on(SOCKET_EVENTS.INCIDENT_CREATE_MANUAL, (payload, callback) => {
      const incident = threatEngine.createManualIncident(
        payload?.title || 'Manual Incident',
        payload?.description || 'Operator-injected incident',
        payload?.severity || 'WARNING'
      );
      if (typeof callback === 'function') callback({ success: true, incident });
    });

    // 21. Query Incident Stats
    socket.on(SOCKET_EVENTS.INCIDENT_STATS, (callback) => {
      if (typeof callback === 'function') callback(threatEngine.getStats());
    });

    // 22. Battery Commands: Set Level & Recharge
    socket.on(SOCKET_EVENTS.BATTERY_SET_LEVEL, (levelPercent, callback) => {
      const res = batteryEngine.setBatteryPercent(levelPercent);
      if (typeof callback === 'function') callback({ success: true, metrics: res });
    });

    socket.on(SOCKET_EVENTS.BATTERY_RECHARGE, (callback) => {
      const res = batteryEngine.recharge();
      io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
        severity: 'INFO',
        message: 'Flight battery hot-swapped / fully recharged to 100% capacity.'
      });
      if (typeof callback === 'function') callback({ success: true, metrics: res });
    });

    // 23. Damage Commands: Inject Fault & Repair All
    socket.on(SOCKET_EVENTS.DAMAGE_INJECT_FAULT, (scenarioKey, callback) => {
      const res = damageEngine.injectFault(scenarioKey);
      if (typeof callback === 'function') callback({ success: !!res, health: res });
    });

    socket.on(SOCKET_EVENTS.DAMAGE_REPAIR_ALL, (callback) => {
      const res = damageEngine.repairAll();
      io.emit(SOCKET_EVENTS.SYSTEM_ALERT, {
        severity: 'INFO',
        message: 'All aerospace subsystems repaired to nominal 100% baseline.'
      });
      if (typeof callback === 'function') callback({ success: true, health: res });
    });

    // 24. Research Experiment Commands
    socket.on(SOCKET_EVENTS.EXPERIMENT_START, (payload, callback) => {
      try {
        const trial = experimentEngine.startTrial(payload?.scenarioId, payload?.options);
        if (typeof callback === 'function') callback({ success: true, trial });
      } catch (err) {
        if (typeof callback === 'function') callback({ success: false, error: err.message });
      }
    });

    socket.on(SOCKET_EVENTS.EXPERIMENT_STOP, (callback) => {
      const finished = experimentEngine.stopTrial();
      if (typeof callback === 'function') callback({ success: true, trial: finished });
    });

    socket.on(SOCKET_EVENTS.EXPERIMENT_LIST, (callback) => {
      if (typeof callback === 'function') callback(experimentEngine.getTrialHistory());
    });

    // 25. Computer Vision Evaluation Command
    socket.on(SOCKET_EVENTS.METRICS_EVAL_CV, (payload, callback) => {
      const evalResult = metricsEngine.evaluateDetectionPerformance(
        payload?.groundTruth,
        payload?.predictions,
        payload?.iouThreshold
      );
      if (typeof callback === 'function') callback(evalResult);
    });

    socket.on('disconnect', (reason) => {
      // Disconnection handled cleanly
    });
  });

  return { stateMachine, telemetryEngine, missionEngine, communicationEngine, recoveryEngine, threatEngine, batteryEngine, damageEngine, experimentEngine, metricsEngine };
}

module.exports = setupSocketHandler;
