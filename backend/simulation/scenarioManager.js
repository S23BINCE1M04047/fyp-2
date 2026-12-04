/**
 * AEGIS-7 Research Benchmark Scenario Suite
 * Pre-configured repeatable experimental scenarios for validating autonomous mission management,
 * RF resilience, computer vision threat detection, and fail-safe recovery under controlled conditions.
 */

const { STATES } = require('./stateMachine');

const BENCHMARK_SCENARIOS = {
  SCENARIO_A: {
    id: 'SCENARIO_A',
    code: 'EXP-A-NOMINAL',
    name: 'Nominal Perimeter Patrol',
    category: 'BASELINE',
    description: 'Baseline four-waypoint surveillance patrol under nominal environmental and RF conditions. Validates normal kinematic steering, nominal battery consumption, and zero-fault state transitions.',
    durationSec: 30,
    targetRouteId: 'ROUTE-PERIMETER-ALPHA',
    initialBatteryPercent: 100.0,
    initialRFProfile: 'NORMAL',
    plannedEvents: [
      { timeSec: 2, type: 'STATE_CHANGE', state: STATES.READY, note: 'Pre-flight system checks complete' },
      { timeSec: 4, type: 'STATE_CHANGE', state: STATES.MISSION_ACTIVE, note: 'Autopilot launches perimeter patrol' },
      { timeSec: 15, type: 'WAYPOINT_ADVANCE', note: 'Drone reaches Waypoint Bravo' },
      { timeSec: 26, type: 'STATE_CHANGE', state: STATES.RETURN_HOME, note: 'Patrol route complete; commanding Return-To-Home' },
      { timeSec: 29, type: 'STATE_CHANGE', state: STATES.MISSION_COMPLETE, note: 'Safe landing at Home Base' }
    ],
    expectedOutcomes: {
      minCompletionPct: 90,
      expectedFailsafes: 0,
      targetState: STATES.MISSION_COMPLETE,
      maxPacketLossPct: 0
    }
  },

  SCENARIO_B: {
    id: 'SCENARIO_B',
    code: 'EXP-B-RF-JAMMING',
    name: 'Electronic Warfare RF Jamming & Blackout',
    category: 'COMMUNICATION_RESILIENCE',
    description: 'Simulates intentional wideband barrage interference encountered during active patrol. Tests automatic failsafe triggering (RTH) upon blackout timeout and deterministic 4-step RF link recovery handshake.',
    durationSec: 35,
    targetRouteId: 'ROUTE-PERIMETER-ALPHA',
    initialBatteryPercent: 95.0,
    initialRFProfile: 'NORMAL',
    plannedEvents: [
      { timeSec: 2, type: 'STATE_CHANGE', state: STATES.MISSION_ACTIVE, note: 'Mission active at cruise velocity' },
      { timeSec: 6, type: 'RF_INJECT', profile: 'MODERATE_INTERFERENCE', note: 'Entering contested RF environment' },
      { timeSec: 12, type: 'RF_INJECT', profile: 'COMPLETE_LOSS', note: 'Complete C2 carrier blackout injected' },
      { timeSec: 16, type: 'VERIFY_FAILSAFE', note: 'Verifying autonomous RTH failsafe activation' },
      { timeSec: 22, type: 'RF_RECOVER', note: 'Autonomous multi-step beacon re-acquisition initiated' },
      { timeSec: 28, type: 'RF_INJECT', profile: 'NORMAL', note: 'Full link restored' }
    ],
    expectedOutcomes: {
      minCompletionPct: 60,
      expectedFailsafes: 1,
      targetState: STATES.RETURN_HOME,
      maxMttrSec: 12.0
    }
  },

  SCENARIO_C: {
    id: 'SCENARIO_C',
    code: 'EXP-C-LOW-POWER',
    name: 'Critical Battery Depletion & Emergency RTL',
    category: 'POWER_MANAGEMENT',
    description: 'Simulates unexpected battery degradation forcing State of Charge to drop below 15% critical threshold during mid-mission transit. Validates autonomous state change to LOW_BATTERY and emergency base navigation.',
    durationSec: 25,
    targetRouteId: 'ROUTE-SURVEILLANCE-BRAVO',
    initialBatteryPercent: 22.0,
    initialRFProfile: 'NORMAL',
    plannedEvents: [
      { timeSec: 2, type: 'STATE_CHANGE', state: STATES.MISSION_ACTIVE, note: 'Surveillance mission started with degraded pack' },
      { timeSec: 8, type: 'BATTERY_DRAIN', targetPercent: 14.5, note: 'Pack discharges past 15% critical threshold' },
      { timeSec: 10, type: 'VERIFY_STATE', state: STATES.LOW_BATTERY, note: 'Autonomous LOW_BATTERY state triggered' },
      { timeSec: 14, type: 'STATE_CHANGE', state: STATES.RETURN_HOME, note: 'Emergency Return-To-Home transit initiated' },
      { timeSec: 23, type: 'STATE_CHANGE', state: STATES.MISSION_COMPLETE, note: 'Base arrival prior to pack exhaustion' }
    ],
    expectedOutcomes: {
      minCompletionPct: 50,
      expectedFailsafes: 1,
      targetState: STATES.MISSION_COMPLETE,
      minRemainingSoC: 5.0
    }
  },

  SCENARIO_D: {
    id: 'SCENARIO_D',
    code: 'EXP-D-DAMAGE-FAULT',
    name: 'Mid-Flight Motor Degradation & Bird Strike',
    category: 'DAMAGE_TOLERANCE',
    description: 'Simulates sudden mechanical damage: Rotor 3 loses 60% thrust efficiency followed by a severe bird strike. Evaluates overall health index degradation, motor power draw scaling, and DAMAGE_DETECTED state management.',
    durationSec: 30,
    targetRouteId: 'ROUTE-TACTICAL-CHARLIE',
    initialBatteryPercent: 90.0,
    initialRFProfile: 'NORMAL',
    plannedEvents: [
      { timeSec: 2, type: 'STATE_CHANGE', state: STATES.MISSION_ACTIVE, note: 'Cruising along tactical route' },
      { timeSec: 8, type: 'FAULT_INJECT', faultKey: 'MOTOR_DEGRADATION', note: 'Rotor 3 bearing failure (40% health)' },
      { timeSec: 16, type: 'FAULT_INJECT', faultKey: 'SEVERE_BIRD_STRIKE', note: 'Severe aerial bird strike — Rotor 2 lost' },
      { timeSec: 18, type: 'VERIFY_STATE', state: STATES.DAMAGE_DETECTED, note: 'State machine enters DAMAGE_DETECTED' },
      { timeSec: 22, type: 'STATE_CHANGE', state: STATES.RETURN_HOME, note: 'Emergency limping RTH commanded' }
    ],
    expectedOutcomes: {
      minCompletionPct: 40,
      expectedFailsafes: 1,
      targetState: STATES.RETURN_HOME,
      maxSystemHealthPct: 50
    }
  },

  SCENARIO_E: {
    id: 'SCENARIO_E',
    code: 'EXP-E-MULTI-HAZARD',
    name: 'Compound Multi-Hazard Stress Benchmark',
    category: 'CASCADE_RESILIENCE',
    description: 'Stress-tests the AEGIS-7 resilience framework under simultaneous cascading hazards: electronic jamming blackout, aerodynamic skin drag, and battery depletion. Tests prioritized safety triage.',
    durationSec: 40,
    targetRouteId: 'ROUTE-PERIMETER-ALPHA',
    initialBatteryPercent: 40.0,
    initialRFProfile: 'NORMAL',
    plannedEvents: [
      { timeSec: 2, type: 'STATE_CHANGE', state: STATES.MISSION_ACTIVE, note: 'Mission launched' },
      { timeSec: 6, type: 'FAULT_INJECT', faultKey: 'STRUCTURAL_DRAG', note: 'Airframe skin damage applied' },
      { timeSec: 12, type: 'RF_INJECT', profile: 'COMPLETE_LOSS', note: 'Communication blackout engaged' },
      { timeSec: 20, type: 'BATTERY_DRAIN', targetPercent: 12.0, note: 'Battery critical threshold breached' },
      { timeSec: 24, type: 'VERIFY_FAILSAFE', note: 'Multi-hazard emergency prioritization' },
      { timeSec: 32, type: 'RF_RECOVER', note: 'Recovery sequence initiated' },
      { timeSec: 38, type: 'STATE_CHANGE', state: STATES.RETURN_HOME, note: 'Emergency base navigation' }
    ],
    expectedOutcomes: {
      minCompletionPct: 35,
      expectedFailsafes: 2,
      targetState: STATES.RETURN_HOME,
      survivedCascades: true
    }
  }
};

class ScenarioManager {
  constructor() {
    this.scenarios = { ...BENCHMARK_SCENARIOS };
  }

  getScenarios() {
    return Object.values(this.scenarios);
  }

  getScenario(scenarioId) {
    return this.scenarios[scenarioId] || null;
  }
}

module.exports = {
  ScenarioManager,
  BENCHMARK_SCENARIOS
};
