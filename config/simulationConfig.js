/**
 * AEGIS-7 Simulation & Telemetry Configuration
 * Defines flight dynamics constants, simulated telemetry bounds, and state machine parameters.
 */

const simulationConfig = {
  // Telemetry Engine Interval
  telemetryIntervalMs: 500, // 2 Hz update rate
  
  // Simulated Base Origin (Islamabad Region Test Grounds)
  origin: {
    lat: 33.6844,
    lon: 73.0479,
    altMeters: 45.0,
    headingDeg: 45.0
  },

  // Flight Dynamics Limits (Software Simulation)
  flightLimits: {
    nominalSpeedMps: 12.5,
    maxSpeedMps: 18.0,
    nominalAltMeters: 45.0,
    minAltMeters: 10.0,
    maxAltMeters: 120.0,
    climbRateMps: 2.5,
    turnRateDegPerSec: 15.0
  },

  // Simulated Battery Dynamics
  battery: {
    initialPercent: 100.0,
    idleDischargePerMin: 0.2,       // % per minute when IDLE / READY
    activeDischargePerMin: 1.5,     // % per minute during MISSION_ACTIVE
    recoveryDischargePerMin: 2.0,   // % per minute during emergency RTH
    thresholdAttention: 50.0,
    thresholdLow: 30.0,
    thresholdCritical: 15.0
  },

  // RF Link Simulation Defaults
  rfDefaults: {
    signalPercent: 100,
    packetLossPercent: 0,
    latencyMs: 12,
    state: 'CONNECTED'
  }
};

module.exports = simulationConfig;
