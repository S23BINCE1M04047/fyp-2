/**
 * AEGIS-7 Finite State Machine (FSM)
 * Deterministic mission state transition management with strict transition validation,
 * audit logging, and relational persistence.
 */

const { EventEmitter } = require('events');
let dbService = null;
try {
  dbService = require('../database/dbService');
} catch (e) {
  // Graceful fallback if database service is loading
}

// Comprehensive Set of Mission States
const STATES = {
  // Core Operational States
  IDLE: 'IDLE',
  INITIALIZING: 'INITIALIZING',
  READY: 'READY',
  TAKEOFF: 'TAKEOFF',
  AUTO_PATROL: 'AUTO_PATROL',
  MISSION_ACTIVE: 'MISSION_ACTIVE', // Preserved for backwards compatibility
  MANUAL_CONTROL: 'MANUAL_CONTROL',
  SURVEILLANCE: 'SURVEILLANCE',

  // Environmental & Threat States
  CAUTION: 'CAUTION',
  RED_ZONE: 'RED_ZONE',
  PROJECTILE_INCOMING: 'PROJECTILE_INCOMING',
  DAMAGED: 'DAMAGED',
  DAMAGE_DETECTED: 'DAMAGE_DETECTED', // Preserved for backwards compatibility
  CRITICAL_DAMAGE: 'CRITICAL_DAMAGE',

  // RF Communication & Resilience States
  JAMMING_DETECTED: 'JAMMING_DETECTED',
  COMMUNICATION_DEGRADED: 'COMMUNICATION_DEGRADED', // Preserved
  COMMUNICATION_LOST: 'COMMUNICATION_LOST',
  FREQUENCY_SWITCH: 'FREQUENCY_SWITCH',
  RECOVERY: 'RECOVERY',
  RESUMING_PATROL: 'RESUMING_PATROL',

  // Failsafe & Emergency States
  RETURN_HOME: 'RETURN_HOME',
  LOW_BATTERY: 'LOW_BATTERY',
  EMERGENCY: 'EMERGENCY',
  EMERGENCY_COUNTDOWN: 'EMERGENCY_COUNTDOWN',
  DESTROYED: 'DESTROYED',
  SIMULATED_SHUTDOWN: 'SIMULATED_SHUTDOWN', // Preserved
  MISSION_COMPLETE: 'MISSION_COMPLETE',
  MISSION_TERMINATED: 'MISSION_TERMINATED',
  ERROR: 'ERROR'
};

// Allowed State Transitions Graph
const TRANSITIONS_GRAPH = {
  [STATES.IDLE]: [
    STATES.INITIALIZING,
    STATES.READY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.ERROR
  ],
  [STATES.INITIALIZING]: [
    STATES.READY,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.READY]: [
    STATES.TAKEOFF,
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.TAKEOFF]: [
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.RETURN_HOME,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.AUTO_PATROL]: [
    STATES.MANUAL_CONTROL,
    STATES.SURVEILLANCE,
    STATES.CAUTION,
    STATES.RED_ZONE,
    STATES.PROJECTILE_INCOMING,
    STATES.JAMMING_DETECTED,
    STATES.COMMUNICATION_DEGRADED,
    STATES.COMMUNICATION_LOST,
    STATES.DAMAGED,
    STATES.DAMAGE_DETECTED,
    STATES.CRITICAL_DAMAGE,
    STATES.RETURN_HOME,
    STATES.LOW_BATTERY,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.MISSION_COMPLETE,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.MISSION_ACTIVE]: [
    STATES.AUTO_PATROL,
    STATES.MANUAL_CONTROL,
    STATES.SURVEILLANCE,
    STATES.CAUTION,
    STATES.RED_ZONE,
    STATES.PROJECTILE_INCOMING,
    STATES.JAMMING_DETECTED,
    STATES.COMMUNICATION_DEGRADED,
    STATES.COMMUNICATION_LOST,
    STATES.DAMAGED,
    STATES.DAMAGE_DETECTED,
    STATES.CRITICAL_DAMAGE,
    STATES.RETURN_HOME,
    STATES.LOW_BATTERY,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.MISSION_COMPLETE,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.MANUAL_CONTROL]: [
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.CAUTION,
    STATES.RED_ZONE,
    STATES.PROJECTILE_INCOMING,
    STATES.JAMMING_DETECTED,
    STATES.COMMUNICATION_DEGRADED,
    STATES.COMMUNICATION_LOST,
    STATES.DAMAGED,
    STATES.DAMAGE_DETECTED,
    STATES.CRITICAL_DAMAGE,
    STATES.RETURN_HOME,
    STATES.LOW_BATTERY,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.MISSION_COMPLETE,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.SURVEILLANCE]: [
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.CAUTION,
    STATES.RED_ZONE,
    STATES.PROJECTILE_INCOMING,
    STATES.JAMMING_DETECTED,
    STATES.COMMUNICATION_DEGRADED,
    STATES.COMMUNICATION_LOST,
    STATES.DAMAGED,
    STATES.DAMAGE_DETECTED,
    STATES.RETURN_HOME,
    STATES.LOW_BATTERY,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.MISSION_COMPLETE,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.CAUTION]: [
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.SURVEILLANCE,
    STATES.RED_ZONE,
    STATES.PROJECTILE_INCOMING,
    STATES.JAMMING_DETECTED,
    STATES.COMMUNICATION_LOST,
    STATES.DAMAGED,
    STATES.RETURN_HOME,
    STATES.LOW_BATTERY,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.RED_ZONE]: [
    STATES.PROJECTILE_INCOMING,
    STATES.DAMAGED,
    STATES.DAMAGE_DETECTED,
    STATES.CRITICAL_DAMAGE,
    STATES.JAMMING_DETECTED,
    STATES.COMMUNICATION_LOST,
    STATES.FREQUENCY_SWITCH,
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.PROJECTILE_INCOMING]: [
    STATES.DAMAGED,
    STATES.DAMAGE_DETECTED,
    STATES.CRITICAL_DAMAGE,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.AUTO_PATROL,
    STATES.MANUAL_CONTROL,
    STATES.RETURN_HOME,
    STATES.ERROR
  ],
  [STATES.DAMAGED]: [
    STATES.CRITICAL_DAMAGE,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.RETURN_HOME,
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.CAUTION,
    STATES.EMERGENCY,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.DAMAGE_DETECTED]: [
    STATES.DAMAGED,
    STATES.CRITICAL_DAMAGE,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.CAUTION,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.SIMULATED_SHUTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.CRITICAL_DAMAGE]: [
    STATES.EMERGENCY_COUNTDOWN,
    STATES.DESTROYED,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.SIMULATED_SHUTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.JAMMING_DETECTED]: [
    STATES.FREQUENCY_SWITCH,
    STATES.COMMUNICATION_LOST,
    STATES.RECOVERY,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.AUTO_PATROL,
    STATES.MANUAL_CONTROL,
    STATES.ERROR
  ],
  [STATES.COMMUNICATION_DEGRADED]: [
    STATES.JAMMING_DETECTED,
    STATES.FREQUENCY_SWITCH,
    STATES.COMMUNICATION_LOST,
    STATES.CAUTION,
    STATES.RECOVERY,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.ERROR
  ],
  [STATES.COMMUNICATION_LOST]: [
    STATES.FREQUENCY_SWITCH,
    STATES.RECOVERY,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.ERROR
  ],
  [STATES.FREQUENCY_SWITCH]: [
    STATES.RECOVERY,
    STATES.RESUMING_PATROL,
    STATES.AUTO_PATROL,
    STATES.COMMUNICATION_LOST,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.ERROR
  ],
  [STATES.RECOVERY]: [
    STATES.RESUMING_PATROL,
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.SURVEILLANCE,
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.ERROR
  ],
  [STATES.RESUMING_PATROL]: [
    STATES.AUTO_PATROL,
    STATES.MISSION_ACTIVE,
    STATES.MANUAL_CONTROL,
    STATES.CAUTION,
    STATES.RETURN_HOME,
    STATES.ERROR
  ],
  [STATES.RETURN_HOME]: [
    STATES.MISSION_COMPLETE,
    STATES.CAUTION,
    STATES.LOW_BATTERY,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.DESTROYED,
    STATES.SIMULATED_SHUTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.LOW_BATTERY]: [
    STATES.RETURN_HOME,
    STATES.EMERGENCY,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.DESTROYED,
    STATES.SIMULATED_SHUTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.EMERGENCY]: [
    STATES.RETURN_HOME,
    STATES.EMERGENCY_COUNTDOWN,
    STATES.DESTROYED,
    STATES.SIMULATED_SHUTDOWN,
    STATES.IDLE,
    STATES.ERROR
  ],
  [STATES.EMERGENCY_COUNTDOWN]: [
    STATES.DESTROYED,
    STATES.CAUTION,
    STATES.MISSION_ACTIVE,
    STATES.AUTO_PATROL,
    STATES.MANUAL_CONTROL,
    STATES.READY,
    STATES.IDLE,
    STATES.MISSION_TERMINATED,
    STATES.SIMULATED_SHUTDOWN,
    STATES.ERROR
  ],
  [STATES.DESTROYED]: [
    STATES.MISSION_TERMINATED,
    STATES.IDLE
  ],
  [STATES.SIMULATED_SHUTDOWN]: [
    STATES.MISSION_TERMINATED,
    STATES.IDLE,
    STATES.INITIALIZING
  ],
  [STATES.MISSION_COMPLETE]: [
    STATES.IDLE,
    STATES.READY,
    STATES.MISSION_TERMINATED,
    STATES.SIMULATED_SHUTDOWN
  ],
  [STATES.MISSION_TERMINATED]: [
    STATES.IDLE,
    STATES.READY
  ],
  [STATES.ERROR]: [
    STATES.IDLE,
    STATES.INITIALIZING,
    STATES.MISSION_TERMINATED
  ]
};

class StateMachine extends EventEmitter {
  constructor(initialState = STATES.IDLE) {
    super();
    this.currentState = initialState;
    this.history = [];
    this.maxHistoryLength = 200;

    // Record initial state entry
    this.recordTransition(null, this.currentState, 'System Startup Initial State', {});
  }

  getState() {
    return this.currentState;
  }

  canTransitionTo(targetState) {
    if (!STATES[targetState]) return false;
    if (this.currentState === targetState) return true;
    const allowed = TRANSITIONS_GRAPH[this.currentState] || [];
    return allowed.includes(targetState);
  }

  transitionTo(targetState, reason = 'Operator or System Event', metadata = {}) {
    if (!STATES[targetState]) {
      const err = new Error(`Unknown state: "${targetState}" is not a recognized mission state.`);
      this.emit('transition:error', { targetState, error: err.message });
      return { success: false, error: err.message };
    }

    if (this.currentState === targetState) {
      return { success: true, from: this.currentState, to: targetState, reason: 'Already in requested state' };
    }

    if (!this.canTransitionTo(targetState)) {
      const errMsg = `Invalid state transition: Cannot transition from [${this.currentState}] to [${targetState}].`;
      this.emit('transition:rejected', { from: this.currentState, to: targetState, reason: errMsg, metadata });
      return { success: false, error: errMsg };
    }

    const previousState = this.currentState;
    this.currentState = targetState;
    const transitionRecord = this.recordTransition(previousState, targetState, reason, metadata);

    this.emit('transition', transitionRecord);
    this.emit('state:change', transitionRecord);
    this.emit(`state:${targetState}`, transitionRecord);

    return { success: true, from: previousState, to: targetState, reason, record: transitionRecord };
  }

  recordTransition(from, to, reason, metadata) {
    const record = {
      id: `TR-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      from,
      to,
      reason,
      metadata
    };

    this.history.push(record);
    if (this.history.length > this.maxHistoryLength) {
      this.history.shift();
    }

    // Persist to relational database if service available
    if (dbService && typeof dbService.logEvent === 'function') {
      dbService.logEvent({
        type: 'STATE_TRANSITION',
        category: 'MISSION_STATE',
        severity: to === STATES.EMERGENCY || to === STATES.CRITICAL_DAMAGE || to === STATES.DESTROYED ? 'CRITICAL' : 'INFO',
        timestamp: record.timestamp,
        state: to,
        details: { from, to, reason, metadata }
      });
    }

    return record;
  }

  getHistory(limit = 50) {
    return this.history.slice(0, limit);
  }

  reset(initialState = STATES.IDLE) {
    const prev = this.currentState;
    this.currentState = initialState;
    this.history = [];
    return this.recordTransition(prev, initialState, 'State machine reset to baseline', {});
  }
}

module.exports = {
  STATES,
  TRANSITIONS_GRAPH,
  StateMachine
};
