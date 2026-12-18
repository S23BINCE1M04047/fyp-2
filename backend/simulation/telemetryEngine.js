/**
 * AEGIS-7 Flight Dynamics & Telemetry Simulation Engine
 * Generates deterministic, state-synchronized simulated flight telemetry at configurable tick rates.
 * Supports Dual Flight Modes (Auto Waypoint Patrol & Smooth Manual Click-to-Move),
 * Dynamic Speed Scaling (0.5x to 5.0x), and Real-time Zone Boundary Detection.
 */

const { EventEmitter } = require('events');
const simulationConfig = require('../../config/simulationConfig');
const { STATES } = require('./stateMachine');
const { BatteryEngine } = require('./batteryEngine');
const { DamageEngine } = require('./damageEngine');
const ZoneEngine = require('./zoneEngine');
let dbService = null;
try {
  dbService = require('../database/dbService');
} catch (e) {
  // DB fallback
}

class TelemetryEngine extends EventEmitter {
  constructor(stateMachine, missionEngine = null, batteryEngine = null, damageEngine = null) {
    super();
    this.stateMachine = stateMachine;
    this.missionEngine = missionEngine;
    this.batteryEngine = batteryEngine || new BatteryEngine(this.stateMachine);
    this.damageEngine = damageEngine || new DamageEngine(this.stateMachine);
    this.zoneEngine = new ZoneEngine(this.stateMachine, this.damageEngine);
    this.communicationEngine = null;

    this.intervalId = null;
    this.isRunning = false;
    this.tickCount = 0;

    // Dual Flight Mode Management
    this.flightMode = 'AUTO_PATROL'; // 'AUTO_PATROL' | 'MANUAL_CONTROL'
    this.manualDestination = null;   // { lat, lon, altMeters, arrived: boolean, timestamp }
    this.safeEscapeTarget = null;    // Dynamic safe navigation vector away from hostile threats
    this.speedMultiplier = 1.0;      // Dynamic speed controller (0.5x to 5.0x)

    // Emergency Defensive Self-Destruction Protocol State
    this.selfDestructTimer = null;
    this.selfDestruct = {
      active: false,
      countdownSec: 0,
      totalDurationSec: 10,
      reason: '',
      isManual: false,
      initiatedAt: null,
      detonated: false
    };

    // Initial Telemetry State
    this.telemetry = {
      timestamp: new Date().toISOString(),
      missionId: this.missionEngine?.missionId || 'MSN-701-PATROL',
      missionName: this.missionEngine?.missionName || 'Operation Sentinel Perimeter',
      state: this.stateMachine ? this.stateMachine.getState() : STATES.IDLE,
      flightMode: this.flightMode,
      speedMultiplier: this.speedMultiplier,
      manualDestination: null,
      activeZones: [],
      selfDestruct: { ...this.selfDestruct },

      // Coordinates & Kinematics (Simulated)
      position: {
        lat: simulationConfig.origin.lat,
        lon: simulationConfig.origin.lon,
        altMeters: 0.0,
        headingDeg: simulationConfig.origin.headingDeg
      },
      speedMps: 0.0,
      climbRateMps: 0.0,
      
      // Waypoint & Navigation
      targetWaypoint: this.missionEngine?.getTargetWaypoint() || {
        id: 'WP-0',
        name: 'Home Base',
        lat: simulationConfig.origin.lat,
        lon: simulationConfig.origin.lon,
        altMeters: simulationConfig.origin.altMeters
      },
      currentWaypointIndex: 0,
      totalWaypoints: this.missionEngine?.waypoints.length || 4,
      missionProgressPct: 0.0,
      distanceToHomeMeters: 0.0,

      // Power & Systems (Simulated 6S LiPo)
      battery: {
        percent: this.batteryEngine.percent,
        voltageVolts: this.batteryEngine.voltageVolts,
        currentAmps: this.batteryEngine.currentAmps,
        status: this.batteryEngine.status,
        consumptionRatePctPerMin: simulationConfig.battery.idleDischargePerMin,
        temperatureC: this.batteryEngine.temperatureC,
        estimatedMinutesRemaining: this.batteryEngine.estimatedMinutesRemaining,
        cellVoltages: this.batteryEngine.getCellVoltages()
      },

      // Subsystem Health & Mathematical Damage Lock
      systemHealth: this.damageEngine ? this.damageEngine.getHealth() : null,
      healthPercent: this.damageEngine ? this.damageEngine.getOverallHealth() : 100,
      damagePercent: this.damageEngine ? this.damageEngine.getDamagePercent() : 0,

      // RF Communication Link (Simulated)
      rfLink: {
        state: 'CONNECTED',
        signalPercent: 100,
        packetLossPercent: 0,
        latencyMs: 12,
        profile: 'NORMAL',
        frequency: '5.8 GHz',
        carrierBand: '5.8 GHz',
        carrierFreqMhz: 5800.0,
        signalDbm: -45,
        snrDb: 28,
        blacklistedFrequencies: []
      },
      frequency: '5.8 GHz',

      // Simulation Meta
      isSimulated: true
    };

    // Listen to state machine changes if provided
    if (this.stateMachine) {
      this.stateMachine.on('transition', (record) => {
        this.telemetry.state = record.to;
        this.handleStateChange(record.to, record.from);
      });
    }

    // Listen to mission engine waypoint changes
    if (this.missionEngine) {
      this.missionEngine.on('waypoint:change', (data) => {
        this.telemetry.targetWaypoint = data.waypoint;
        this.telemetry.currentWaypointIndex = data.index;
      });
      this.missionEngine.on('waypoints:update', (wps) => {
        this.telemetry.totalWaypoints = wps.length;
        this.telemetry.targetWaypoint = this.missionEngine.getTargetWaypoint();
      });
    }

    // Forward zone events
    this.zoneEngine.on('zone:enter', (data) => this.emit('zone:enter', data));
    this.zoneEngine.on('zone:exit', (data) => this.emit('zone:exit', data));
  }

  /**
   * Handle dynamic parameters on state change
   */
  handleStateChange(newState, oldState) {
    switch (newState) {
      case 'AUTO_PATROL':
      case STATES.MISSION_ACTIVE:
      case STATES.SURVEILLANCE:
        this.flightMode = 'AUTO_PATROL';
        this.telemetry.flightMode = 'AUTO_PATROL';
        this.telemetry.speedMps = Math.min(
          simulationConfig.flightLimits.nominalSpeedMps * this.speedMultiplier,
          this.damageEngine?.getEffects()?.speedCapMps || 18.0
        );
        this.telemetry.battery.consumptionRatePctPerMin = simulationConfig.battery.activeDischargePerMin;
        if (this.missionEngine) {
          this.missionEngine.startTimer();
          this.telemetry.targetWaypoint = this.missionEngine.getTargetWaypoint();
        }
        break;

      case 'MANUAL_CONTROL':
        this.flightMode = 'MANUAL_CONTROL';
        this.telemetry.flightMode = 'MANUAL_CONTROL';
        this.telemetry.speedMps = Math.min(
          simulationConfig.flightLimits.nominalSpeedMps * this.speedMultiplier,
          this.damageEngine?.getEffects()?.speedCapMps || 18.0
        );
        break;

      case 'TAKEOFF':
        this.telemetry.climbRateMps = simulationConfig.flightLimits.climbRateMps;
        break;

      case STATES.RETURN_HOME:
        this.telemetry.speedMps = Math.min(
          simulationConfig.flightLimits.maxSpeedMps * this.speedMultiplier,
          this.damageEngine?.getEffects()?.speedCapMps || 18.0
        );
        this.telemetry.battery.consumptionRatePctPerMin = simulationConfig.battery.recoveryDischargePerMin;
        this.telemetry.targetWaypoint = this.missionEngine?.homeBase || {
          id: 'WP-0',
          name: 'Home Base (RTH)',
          lat: simulationConfig.origin.lat,
          lon: simulationConfig.origin.lon,
          altMeters: simulationConfig.origin.altMeters
        };
        break;

      case STATES.COMMUNICATION_DEGRADED:
      case 'JAMMING_DETECTED':
        this.setRFProfile('DEGRADED');
        break;

      case STATES.COMMUNICATION_LOST:
        this.setRFProfile('LOST');
        break;

      case STATES.RECOVERY:
        this.setRFProfile('RECOVERING');
        break;

      case STATES.CAUTION:
        this.telemetry.speedMps = 0.0;
        this.telemetry.climbRateMps = 0.0;
        this.telemetry.battery.consumptionRatePctPerMin = simulationConfig.battery.idleDischargePerMin;
        if (this.missionEngine) {
          this.missionEngine.stopTimer();
        }
        break;

      case STATES.IDLE:
      case 'DESTROYED':
      case STATES.SIMULATED_SHUTDOWN:
      case STATES.MISSION_COMPLETE:
      case 'MISSION_TERMINATED':
        this.telemetry.speedMps = 0.0;
        this.telemetry.climbRateMps = 0.0;
        this.telemetry.battery.consumptionRatePctPerMin = simulationConfig.battery.idleDischargePerMin;
        if (this.missionEngine) {
          this.missionEngine.stopTimer();
        }
        break;
    }
  }

  /**
   * Set simulated RF link profile
   */
  setRFProfile(profileName) {
    this.telemetry.rfLink.profile = profileName;
    switch (profileName.toUpperCase()) {
      case 'DEGRADED':
        this.telemetry.rfLink.state = 'DEGRADED';
        this.telemetry.rfLink.signalPercent = 45;
        this.telemetry.rfLink.packetLossPercent = 15;
        this.telemetry.rfLink.latencyMs = 120;
        break;
      case 'LOST':
        this.telemetry.rfLink.state = 'DISCONNECTED';
        this.telemetry.rfLink.signalPercent = 0;
        this.telemetry.rfLink.packetLossPercent = 100;
        this.telemetry.rfLink.latencyMs = 999;
        break;
      case 'RECOVERING':
        this.telemetry.rfLink.state = 'RECOVERING';
        this.telemetry.rfLink.signalPercent = 65;
        this.telemetry.rfLink.packetLossPercent = 5;
        this.telemetry.rfLink.latencyMs = 45;
        break;
      case 'NORMAL':
      default:
        this.telemetry.rfLink.state = 'CONNECTED';
        this.telemetry.rfLink.signalPercent = 100;
        this.telemetry.rfLink.packetLossPercent = 0;
        this.telemetry.rfLink.latencyMs = 12;
        break;
    }
    this.emit('rf:change', this.telemetry.rfLink);
  }

  /**
   * Set Flight Mode (AUTO_PATROL vs MANUAL_CONTROL)
   */
  setFlightMode(mode) {
    if (mode !== 'AUTO_PATROL' && mode !== 'MANUAL_CONTROL') return false;
    this.flightMode = mode;
    this.telemetry.flightMode = mode;

    if (mode === 'AUTO_PATROL') {
      if (this.stateMachine) {
        if (this.stateMachine.getState() === STATES.IDLE) {
          this.stateMachine.transitionTo(STATES.READY, 'Arming for autonomous patrol');
        }
        if (this.stateMachine.canTransitionTo('AUTO_PATROL')) {
          this.stateMachine.transitionTo('AUTO_PATROL', 'Switched to autonomous patrol mode');
        } else if (this.stateMachine.canTransitionTo(STATES.MISSION_ACTIVE)) {
          this.stateMachine.transitionTo(STATES.MISSION_ACTIVE, 'Switched to autonomous patrol mode');
        }
      }
    } else if (mode === 'MANUAL_CONTROL') {
      if (this.stateMachine) {
        if (this.stateMachine.getState() === STATES.IDLE) {
          this.stateMachine.transitionTo(STATES.READY, 'Arming for manual control');
        }
        if (this.stateMachine.canTransitionTo('MANUAL_CONTROL')) {
          this.stateMachine.transitionTo('MANUAL_CONTROL', 'Switched to operator manual click-to-move');
        }
      }
    }

    this.emit('flight_mode:change', { mode });
    return true;
  }

  /**
   * Set dynamic speed multiplier (0.5x, 1x, 1.5x, 2x, 3x, 5x, 10x)
   */
  setSpeedMultiplier(multiplier) {
    const val = Math.max(0.1, Math.min(10.0, parseFloat(multiplier) || 1.0));
    this.speedMultiplier = val;
    this.telemetry.speedMultiplier = val;
    this.emit('speed:change', { multiplier: val });
    return val;
  }

  /**
   * Command drone to travel towards a user-clicked destination (Non-teleporting smooth navigation)
   */
  setManualDestination(lat, lon, altMeters = 45.0) {
    this.manualDestination = {
      lat: Number(lat),
      lon: Number(lon),
      altMeters: Number(altMeters),
      arrived: false,
      timestamp: new Date().toISOString()
    };
    this.flightMode = 'MANUAL_CONTROL';
    this.telemetry.flightMode = 'MANUAL_CONTROL';
    this.telemetry.manualDestination = this.manualDestination;

    if (this.stateMachine) {
      const curState = this.stateMachine.getState();
      if (curState === STATES.IDLE) {
        this.stateMachine.transitionTo(STATES.READY, 'Arming before manual transit');
        if (this.stateMachine.canTransitionTo('MANUAL_CONTROL')) {
          this.stateMachine.transitionTo('MANUAL_CONTROL', `Navigating to ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
        }
      } else if (curState === STATES.READY) {
        if (this.stateMachine.canTransitionTo('MANUAL_CONTROL')) {
          this.stateMachine.transitionTo('MANUAL_CONTROL', `Navigating to ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
        }
      } else if (this.stateMachine.canTransitionTo('MANUAL_CONTROL')) {
        this.stateMachine.transitionTo('MANUAL_CONTROL', `Re-targeting manual destination: ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
      }
    }

    this.emit('manual:destination_set', this.manualDestination);
    if (dbService && typeof dbService.logEvent === 'function') {
      dbService.logEvent({
        type: 'MANUAL_DESTINATION_SET',
        category: 'NAVIGATION',
        severity: 'INFO',
        lat,
        lon,
        alt: altMeters,
        state: this.telemetry.state,
        details: this.manualDestination
      });
    }

    return this.manualDestination;
  }

  /**
   * Set safe escape route waypoint away from hostile interference
   */
  setSafeEscapeTarget(target) {
    this.safeEscapeTarget = {
      lat: Number(target.lat),
      lon: Number(target.lon),
      altMeters: Number(target.altMeters || 45.0),
      reason: target.reason || 'Safe escape route from hostile zone',
      timestamp: new Date().toISOString()
    };
    this.telemetry.safeEscapeTarget = this.safeEscapeTarget;
    this.emit('escape:target_set', this.safeEscapeTarget);
    return this.safeEscapeTarget;
  }

  /**
   * Link CommunicationEngine reference for cross-subsystem telemetry evaluation
   */
  setCommunicationEngine(commEngine) {
    this.communicationEngine = commEngine;
  }

  /**
   * Return current self-destruct protocol status
   */
  getSelfDestructStatus() {
    return { ...this.selfDestruct };
  }

  /**
   * Initiate Emergency Self-Destruction Protocol (10-second countdown)
   * @param {string} reason - Cause description
   * @param {boolean} isManual - Whether operator initiated or triggered by dual-failure auto gate
   */
  initiateSelfDestruct(reason = 'OPERATOR COMMAND', isManual = true) {
    if (this.selfDestruct.active) {
      return { success: false, message: 'Self-destruction countdown already active', countdownSec: this.selfDestruct.countdownSec };
    }
    if (this.selfDestruct.detonated) {
      return { success: false, message: 'Platform already detonated / destroyed' };
    }

    this.selfDestruct.active = true;
    this.selfDestruct.countdownSec = 10;
    this.selfDestruct.totalDurationSec = 10;
    this.selfDestruct.reason = reason;
    this.selfDestruct.isManual = Boolean(isManual);
    this.selfDestruct.initiatedAt = new Date().toISOString();
    this.selfDestruct.detonated = false;

    this.telemetry.selfDestruct = { ...this.selfDestruct };

    if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.EMERGENCY_COUNTDOWN)) {
      this.stateMachine.transitionTo(STATES.EMERGENCY_COUNTDOWN, `Self-destruction countdown armed: ${reason}`);
    }

    if (this.selfDestructTimer) {
      clearInterval(this.selfDestructTimer);
      this.selfDestructTimer = null;
    }

    this.emit('emergency:destruct_triggered', {
      countdownSec: this.selfDestruct.countdownSec,
      totalDurationSec: 10,
      reason: this.selfDestruct.reason,
      isManual: this.selfDestruct.isManual,
      initiatedAt: this.selfDestruct.initiatedAt
    });

    if (dbService && typeof dbService.logEvent === 'function') {
      dbService.logEvent({
        type: 'SELF_DESTRUCT_INITIATED',
        category: 'EMERGENCY',
        severity: 'CRITICAL',
        lat: this.telemetry.position.lat,
        lon: this.telemetry.position.lon,
        details: {
          reason: this.selfDestruct.reason,
          isManual: this.selfDestruct.isManual,
          countdownSec: 10
        }
      });
    }

    this.selfDestructTimer = setInterval(() => {
      this.selfDestruct.countdownSec--;
      this.telemetry.selfDestruct.countdownSec = this.selfDestruct.countdownSec;

      const progress = Number(((10 - this.selfDestruct.countdownSec) / 10).toFixed(2));

      this.emit('emergency:destruct_tick', {
        countdownSec: this.selfDestruct.countdownSec,
        progress,
        reason: this.selfDestruct.reason,
        isManual: this.selfDestruct.isManual
      });

      if (this.selfDestruct.countdownSec <= 0) {
        this.executeSelfDestructDetonation();
      }
    }, 1000);

    if (this.selfDestructTimer && typeof this.selfDestructTimer.unref === 'function') {
      this.selfDestructTimer.unref();
    }

    return {
      success: true,
      countdownSec: 10,
      reason: this.selfDestruct.reason,
      isManual: this.selfDestruct.isManual,
      initiatedAt: this.selfDestruct.initiatedAt
    };
  }

  /**
   * Abort Manual Self-Destruction Protocol
   * Only manually triggered sequences can be aborted. Dual-failure triggers are locked out.
   */
  abortSelfDestruct() {
    if (!this.selfDestruct.active) {
      return { success: false, error: 'No active self-destruction sequence to abort.' };
    }

    if (!this.selfDestruct.isManual) {
      return {
        success: false,
        error: 'Automatic self-destruction triggered by dual catastrophic failure cannot be aborted.'
      };
    }

    if (this.selfDestructTimer) {
      clearInterval(this.selfDestructTimer);
      this.selfDestructTimer = null;
    }

    this.selfDestruct.active = false;
    this.selfDestruct.countdownSec = 0;
    this.telemetry.selfDestruct = { ...this.selfDestruct };

    // Restore state machine
    if (this.stateMachine) {
      if (this.stateMachine.canTransitionTo(STATES.CAUTION)) {
        this.stateMachine.transitionTo(STATES.CAUTION, 'Self-destruction sequence aborted by operator command');
      } else if (this.stateMachine.canTransitionTo(STATES.READY)) {
        this.stateMachine.transitionTo(STATES.READY, 'Self-destruction sequence aborted by operator command');
      } else if (this.stateMachine.canTransitionTo(STATES.IDLE)) {
        this.stateMachine.transitionTo(STATES.IDLE, 'Self-destruction sequence aborted by operator command');
      }
    }

    if (dbService && typeof dbService.logEvent === 'function') {
      dbService.logEvent({
        type: 'SELF_DESTRUCT_ABORTED',
        category: 'EMERGENCY',
        severity: 'WARNING',
        lat: this.telemetry.position.lat,
        lon: this.telemetry.position.lon,
        details: { abortedBy: 'OPERATOR' }
      });
    }

    this.emit('emergency:destruct_aborted', {
      abortedAt: new Date().toISOString(),
      reason: 'OPERATOR_ABORT'
    });

    return { success: true, message: 'Self-destruction sequence successfully aborted.' };
  }

  /**
   * Finalize Detonation at t=0
   */
  executeSelfDestructDetonation() {
    if (this.selfDestructTimer) {
      clearInterval(this.selfDestructTimer);
      this.selfDestructTimer = null;
    }

    this.selfDestruct.active = false;
    this.selfDestruct.detonated = true;
    this.selfDestruct.countdownSec = 0;
    this.telemetry.selfDestruct = { ...this.selfDestruct };

    if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.DESTROYED)) {
      this.stateMachine.transitionTo(STATES.DESTROYED, 'Self-destruction countdown reached zero - Platform detonated');
    }

    // Zero out kinematics and altitude
    this.telemetry.speedMps = 0.0;
    this.telemetry.climbRateMps = 0.0;
    this.telemetry.position.altMeters = 0.0;

    // Stop continuous telemetry updates
    this.pause();

    const detPos = { ...this.telemetry.position };
    const ts = new Date().toISOString();

    if (dbService) {
      if (typeof dbService.logEvent === 'function') {
        dbService.logEvent({
          type: 'SELF_DESTRUCT_DETONATED',
          category: 'EMERGENCY',
          severity: 'CRITICAL',
          lat: detPos.lat,
          lon: detPos.lon,
          details: {
            reason: this.selfDestruct.reason,
            isManual: this.selfDestruct.isManual,
            finalDamage: this.telemetry.damagePercent,
            finalHealth: this.telemetry.healthPercent,
            finalBattery: this.telemetry.battery?.percent
          }
        });
      }

      if (typeof dbService.saveMissionSummary === 'function') {
        dbService.saveMissionSummary({
          id: `MSN-DEST-${Date.now()}`,
          mission_id: this.telemetry.missionId || 'MSN-701',
          start_time: this.selfDestruct.initiatedAt || ts,
          end_time: ts,
          total_duration_sec: 10,
          final_state: 'DESTROYED',
          final_damage: this.telemetry.damagePercent !== undefined ? this.telemetry.damagePercent : 100,
          final_battery: this.telemetry.battery?.percent !== undefined ? this.telemetry.battery.percent : 0,
          final_health: this.telemetry.healthPercent !== undefined ? this.telemetry.healthPercent : 0,
          jamming_count: 0,
          projectile_count: 0,
          recovery_attempts: 0,
          result: 'SELF_DESTRUCTED'
        });
      }
    }

    this.emit('emergency:destruct_detonated', {
      position: detPos,
      timestamp: ts,
      reason: this.selfDestruct.reason,
      isManual: this.selfDestruct.isManual
    });
  }

  clearSafeEscapeTarget() {
    this.safeEscapeTarget = null;
    this.telemetry.safeEscapeTarget = null;
    this.emit('escape:target_cleared');
  }

  /**
   * Simulation physics tick executed periodically
   */
  tick() {
    this.tickCount++;
    const deltaSec = simulationConfig.telemetryIntervalMs / 1000.0;
    const currentState = this.telemetry.state;

    // 1. Altitude Dynamics
    const flyingStates = [
      'AUTO_PATROL', 'MISSION_ACTIVE', 'MANUAL_CONTROL', 'TAKEOFF',
      'SURVEILLANCE', 'CAUTION', 'RED_ZONE', 'DAMAGED', 'DAMAGE_DETECTED',
      'JAMMING_DETECTED', 'COMMUNICATION_DEGRADED', 'RECOVERY', 'RESUMING_PATROL'
    ];

    if (flyingStates.includes(currentState)) {
      const targetAlt = simulationConfig.flightLimits.nominalAltMeters;
      if (this.telemetry.position.altMeters < targetAlt) {
        this.telemetry.climbRateMps = simulationConfig.flightLimits.climbRateMps;
        this.telemetry.position.altMeters = Math.min(targetAlt, this.telemetry.position.altMeters + (this.telemetry.climbRateMps * deltaSec));
      } else {
        this.telemetry.climbRateMps = 0.0;
        // Minor natural atmospheric wobble (±0.15 m)
        this.telemetry.position.altMeters = targetAlt + (Math.sin(this.tickCount * 0.2) * 0.15);
      }
    } else if (['IDLE', 'SIMULATED_SHUTDOWN', 'DESTROYED', 'MISSION_COMPLETE', 'MISSION_TERMINATED'].includes(currentState)) {
      if (this.telemetry.position.altMeters > 0) {
        this.telemetry.climbRateMps = -simulationConfig.flightLimits.climbRateMps;
        this.telemetry.position.altMeters = Math.max(0, this.telemetry.position.altMeters - (simulationConfig.flightLimits.climbRateMps * deltaSec));
      } else {
        this.telemetry.climbRateMps = 0.0;
      }
    }

    // 2. Speed Calculation & Damage Speed Capping
    const damageEffects = this.damageEngine ? this.damageEngine.getEffects() : {
      speedCapMps: 18.0,
      batteryDrawMultiplier: 1.0,
      gpsOffsetLat: 0.0,
      gpsOffsetLon: 0.0
    };

    if (flyingStates.includes(currentState) && currentState !== STATES.CAUTION) {
      let desiredSpeed = simulationConfig.flightLimits.nominalSpeedMps * this.speedMultiplier;
      if (this.speedMultiplier <= 2.0) {
        desiredSpeed = Math.min(desiredSpeed, simulationConfig.flightLimits.maxSpeedMps);
      }
      const dmgCap = damageEffects.speedCapMps < 18.0 ? damageEffects.speedCapMps : Infinity;
      this.telemetry.speedMps = Math.min(desiredSpeed, dmgCap);
    } else if (currentState === STATES.RETURN_HOME) {
      let desiredSpeed = simulationConfig.flightLimits.maxSpeedMps * this.speedMultiplier;
      const dmgCap = damageEffects.speedCapMps < 18.0 ? damageEffects.speedCapMps : Infinity;
      this.telemetry.speedMps = Math.min(desiredSpeed, dmgCap);
    } else {
      this.telemetry.speedMps = 0.0;
    }

    // 3. Navigation Target Selection (Safe Escape, Auto, or Manual)
    let target = null;
    const homeBase = this.missionEngine ? this.missionEngine.homeBase : simulationConfig.origin;

    if (this.safeEscapeTarget) {
      target = this.safeEscapeTarget;
    } else if (currentState === STATES.RETURN_HOME) {
      target = homeBase;
    } else if (this.flightMode === 'MANUAL_CONTROL') {
      if (this.manualDestination && !this.manualDestination.arrived) {
        target = this.manualDestination;
      } else {
        // Destination reached, hover in place
        target = null;
        this.telemetry.speedMps = 0.0;
      }
    } else {
      // AUTO_PATROL
      if (this.missionEngine) {
        target = this.missionEngine.getTargetWaypoint();
      } else {
        target = this.telemetry.targetWaypoint || simulationConfig.origin;
      }
    }

    // 4. Smooth Kinematic Displacement (No teleporting!)
    if (target && this.telemetry.speedMps > 0) {
      let desiredHeading = this.telemetry.position.headingDeg;
      if (this.missionEngine && typeof this.missionEngine.calculateBearingDeg === 'function') {
        desiredHeading = this.missionEngine.calculateBearingDeg(
          this.telemetry.position.lat,
          this.telemetry.position.lon,
          target.lat,
          target.lon
        );
      } else {
        // Direct Haversine bearing
        const y = Math.sin(((target.lon - this.telemetry.position.lon) * Math.PI) / 180) * Math.cos((target.lat * Math.PI) / 180);
        const x = Math.cos((this.telemetry.position.lat * Math.PI) / 180) * Math.sin((target.lat * Math.PI) / 180) -
                  Math.sin((this.telemetry.position.lat * Math.PI) / 180) * Math.cos((target.lat * Math.PI) / 180) * Math.cos(((target.lon - this.telemetry.position.lon) * Math.PI) / 180);
        desiredHeading = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      }

      // Smooth turn towards desired heading
      let diff = desiredHeading - this.telemetry.position.headingDeg;
      while (diff < -180) diff += 360;
      while (diff > 180) diff -= 360;
      const maxTurn = simulationConfig.flightLimits.turnRateDegPerSec * deltaSec;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), maxTurn);
      this.telemetry.position.headingDeg = (this.telemetry.position.headingDeg + step + 360) % 360;

      // Kinematic displacement
      const headingRad = (this.telemetry.position.headingDeg * Math.PI) / 180.0;
      const distanceMovedMeters = this.telemetry.speedMps * deltaSec;
      
      const deltaLat = (distanceMovedMeters * Math.cos(headingRad)) / 111000.0;
      const deltaLon = (distanceMovedMeters * Math.sin(headingRad)) / (111000.0 * Math.cos((this.telemetry.position.lat * Math.PI) / 180.0));

      this.telemetry.position.lat += deltaLat;
      this.telemetry.position.lon += deltaLon;

      // Check arrival at safe escape target
      if (this.safeEscapeTarget) {
        const dLatM = (this.safeEscapeTarget.lat - this.telemetry.position.lat) * 111000.0;
        const dLonM = (this.safeEscapeTarget.lon - this.telemetry.position.lon) * 111000.0 * Math.cos((this.telemetry.position.lat * Math.PI) / 180);
        const distToEscape = Math.sqrt(dLatM * dLatM + dLonM * dLonM);

        if (distToEscape <= 25.0) {
          const reached = this.safeEscapeTarget;
          this.safeEscapeTarget = null;
          this.telemetry.safeEscapeTarget = null;
          this.emit('escape:reached', reached);
        }
      }

      // Check arrival at manual destination
      if (this.flightMode === 'MANUAL_CONTROL' && this.manualDestination && !this.manualDestination.arrived) {
        const dLatM = (this.manualDestination.lat - this.telemetry.position.lat) * 111000.0;
        const dLonM = (this.manualDestination.lon - this.telemetry.position.lon) * 111000.0 * Math.cos((this.telemetry.position.lat * Math.PI) / 180);
        const distToManual = Math.sqrt(dLatM * dLatM + dLonM * dLonM);

        if (distToManual <= 15.0) {
          this.manualDestination.arrived = true;
          this.telemetry.speedMps = 0.0;
          this.emit('manual:arrived', { destination: this.manualDestination, lat: this.telemetry.position.lat, lon: this.telemetry.position.lon });

          if (dbService && typeof dbService.logEvent === 'function') {
            dbService.logEvent({
              type: 'MANUAL_DESTINATION_ARRIVED',
              category: 'NAVIGATION',
              severity: 'INFO',
              lat: this.telemetry.position.lat,
              lon: this.telemetry.position.lon,
              details: this.manualDestination
            });
          }
        }
      }

      // Check waypoint arrival in AUTO_PATROL
      if (this.flightMode === 'AUTO_PATROL' && this.missionEngine && flyingStates.includes(currentState) && currentState !== STATES.CAUTION) {
        this.missionEngine.checkWaypointArrival(this.telemetry.position.lat, this.telemetry.position.lon);
        this.telemetry.currentWaypointIndex = this.missionEngine.currentWaypointIndex;
        this.telemetry.totalWaypoints = this.missionEngine.waypoints.length;
        this.telemetry.targetWaypoint = this.missionEngine.getTargetWaypoint();

        // Advance mission progress
        this.telemetry.missionProgressPct = Math.min(100.0, this.telemetry.missionProgressPct + (0.2 * deltaSec * this.speedMultiplier));
        if (this.telemetry.missionProgressPct >= 100.0 && this.stateMachine) {
          if (this.stateMachine.canTransitionTo(STATES.MISSION_COMPLETE)) {
            this.stateMachine.transitionTo(STATES.MISSION_COMPLETE, 'Patrol route completed all scheduled waypoints');
          }
        }
      }
    }

    // 5. Distance to Home Base & RTH Completion
    const dLat = (homeBase.lat - this.telemetry.position.lat) * 111000.0;
    const dLon = (homeBase.lon - this.telemetry.position.lon) * 111000.0 * Math.cos((homeBase.lat * Math.PI) / 180);
    const distToHome = Math.sqrt(dLat * dLat + dLon * dLon);
    this.telemetry.distanceToHomeMeters = Math.round(distToHome);

    if (currentState === STATES.RETURN_HOME && distToHome <= (homeBase.radiusMeters || 15.0)) {
      this.telemetry.speedMps = 0.0;
      this.telemetry.position.lat = homeBase.lat;
      this.telemetry.position.lon = homeBase.lon;
      if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.MISSION_COMPLETE)) {
        this.stateMachine.transitionTo(STATES.MISSION_COMPLETE, 'Simulated drone arrived safely at Home Base');
      }
    }

    // 6. Real-time Zone Boundary Detection
    const zoneStatus = this.zoneEngine.checkDronePosition(
      this.telemetry.position.lat,
      this.telemetry.position.lon,
      this.telemetry.position.altMeters
    );
    this.telemetry.activeZones = zoneStatus.activeZones;

    // 7. Battery Simulation via BatteryEngine
    if (this.batteryEngine) {
      const bat = this.batteryEngine.tick(
        deltaSec,
        currentState,
        this.telemetry.speedMps,
        this.telemetry.climbRateMps,
        damageEffects.batteryDrawMultiplier
      );
      this.telemetry.battery = {
        percent: bat.percent,
        voltageVolts: bat.voltageVolts,
        currentAmps: bat.currentAmps,
        status: bat.status,
        consumptionRatePctPerMin: Number(((bat.currentAmps / (this.batteryEngine.capacityMah / 1000.0)) * (100.0 / 60.0)).toFixed(2)),
        temperatureC: bat.temperatureC,
        estimatedMinutesRemaining: bat.estimatedMinutesRemaining,
        energyConsumedWh: bat.energyConsumedWh,
        cellVoltages: bat.cellVoltages
      };
    }

    // 8. Subsystem Health and Strict Complementary Damage Lock
    if (this.damageEngine) {
      const h = this.damageEngine.getHealth();
      this.telemetry.systemHealth = h;
      this.telemetry.healthPercent = h.overallHealthPercent;
      this.telemetry.damagePercent = h.damagePercent;

      if (damageEffects.gpsOffsetLat !== 0 || damageEffects.gpsOffsetLon !== 0) {
        this.telemetry.position.lat += damageEffects.gpsOffsetLat;
        this.telemetry.position.lon += damageEffects.gpsOffsetLon;
      }
    }

    // 9. Automatic Dual-Failure Defensive Self-Destruct Gate
    // Criteria: Strictly requires BOTH 100% damage (or 0% health) AND communication blackout
    const isDamage100 = (this.telemetry.damagePercent >= 100 || this.telemetry.healthPercent <= 0);
    const isCommBlackout = (this.telemetry.rfLink?.state === 'DISCONNECTED') ||
                           (this.communicationEngine?.rfMetrics?.state === 'DISCONNECTED');

    if (isDamage100 && isCommBlackout) {
      if (!this.selfDestruct.active && !this.selfDestruct.detonated && currentState !== STATES.DESTROYED && currentState !== STATES.EMERGENCY_COUNTDOWN) {
        this.initiateSelfDestruct('CATASTROPHIC DAMAGE (100%) & COMPLETE COMMUNICATION LOSS', false);
      }
    } else if (isDamage100 && !isCommBlackout) {
      // 100% damage with communication working -> Emergency landing or recovery mode (do NOT self-destruct)
      if (this.stateMachine &&
          currentState !== STATES.EMERGENCY &&
          currentState !== STATES.RETURN_HOME &&
          currentState !== STATES.DESTROYED &&
          currentState !== STATES.EMERGENCY_COUNTDOWN) {
        if (this.stateMachine.canTransitionTo(STATES.EMERGENCY)) {
          this.stateMachine.transitionTo(STATES.EMERGENCY, 'Catastrophic damage sustained with operational link - Emergency protocol engaged');
        }
      }
    }

    this.telemetry.timestamp = new Date().toISOString();
    this.emit('telemetry', this.telemetry);
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.intervalId = setInterval(() => {
      this.tick();
    }, simulationConfig.telemetryIntervalMs);
    if (this.intervalId && typeof this.intervalId.unref === 'function') {
      this.intervalId.unref();
    }
  }

  pause() {
    if (!this.isRunning) return;
    this.isRunning = false;
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  reset() {
    if (this.selfDestructTimer) {
      clearInterval(this.selfDestructTimer);
      this.selfDestructTimer = null;
    }
    this.selfDestruct = {
      active: false,
      countdownSec: 0,
      totalDurationSec: 10,
      reason: '',
      isManual: false,
      initiatedAt: null,
      detonated: false
    };
    this.telemetry.selfDestruct = { ...this.selfDestruct };

    this.flightMode = 'AUTO_PATROL';
    this.manualDestination = null;
    this.speedMultiplier = 1.0;
    this.zoneEngine.reset();

    this.telemetry.position.lat = simulationConfig.origin.lat;
    this.telemetry.position.lon = simulationConfig.origin.lon;
    this.telemetry.position.altMeters = 0.0;
    this.telemetry.position.headingDeg = simulationConfig.origin.headingDeg;
    this.telemetry.speedMps = 0.0;
    this.telemetry.climbRateMps = 0.0;
    this.telemetry.missionProgressPct = 0.0;
    this.telemetry.flightMode = 'AUTO_PATROL';
    this.telemetry.speedMultiplier = 1.0;
    this.telemetry.manualDestination = null;
    this.telemetry.activeZones = [];

    if (this.batteryEngine) this.batteryEngine.reset();
    if (this.damageEngine) this.damageEngine.reset();
    this.telemetry.battery.percent = simulationConfig.battery.initialPercent;
    this.telemetry.battery.status = 'Nominal';
    this.setRFProfile('NORMAL');
    if (this.missionEngine) {
      this.missionEngine.reset();
      this.telemetry.targetWaypoint = this.missionEngine.getTargetWaypoint();
    }
    if (this.stateMachine) {
      this.stateMachine.reset(STATES.IDLE);
    }
    this.start();
  }

  getTelemetry() {
    return { ...this.telemetry };
  }
}

module.exports = TelemetryEngine;
