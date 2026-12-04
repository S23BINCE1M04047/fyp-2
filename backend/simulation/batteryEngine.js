/**
 * AEGIS-7 LiPo Battery & Power Simulation Engine
 * Research-grade electro-chemical modeling of a 6S (22.2V) Lithium-Polymer flight battery pack.
 * Computes dynamic discharge rates, voltage sag under current load, estimated flight time,
 * and autonomous low-power failsafe triggers.
 */

const { EventEmitter } = require('events');
const simulationConfig = require('../../config/simulationConfig');
const { STATES } = require('./stateMachine');

// Battery Operating Thresholds (% State of Charge)
const BATTERY_THRESHOLDS = {
  NOMINAL: 50.0,
  ATTENTION: 50.0,
  LOW: 30.0,
  CRITICAL: 15.0,
  EMERGENCY_SHUTDOWN: 5.0
};

// Current Draw Specifications (Amperes) by Flight Regime
const CURRENT_DRAW_PROFILES = {
  [STATES.IDLE]: 1.2,                // Avionics, onboard compute, telemetry radio
  [STATES.INITIALIZING]: 1.5,
  [STATES.READY]: 1.8,
  [STATES.MISSION_ACTIVE]: 18.5,      // Cruise patrol speed
  [STATES.SURVEILLANCE]: 16.5,       // Loiter / observation hover
  [STATES.CAUTION]: 17.0,
  [STATES.COMMUNICATION_DEGRADED]: 18.0,
  [STATES.COMMUNICATION_LOST]: 19.0,
  [STATES.RECOVERY]: 18.0,
  [STATES.RETURN_HOME]: 26.5,         // High-speed transit to base
  [STATES.LOW_BATTERY]: 22.0,
  [STATES.DAMAGE_DETECTED]: 24.0,     // Strained motors
  [STATES.EMERGENCY]: 28.0,           // Maximum power evasive / rapid descent
  [STATES.SIMULATED_SHUTDOWN]: 0.1,
  [STATES.MISSION_COMPLETE]: 0.8,
  [STATES.ERROR]: 1.0
};

class BatteryEngine extends EventEmitter {
  constructor(stateMachine = null, options = {}) {
    super();
    this.stateMachine = stateMachine;

    // Pack Specifications (6S 5200mAh 30C LiPo)
    this.capacityMah = options.capacityMah || 5200;
    this.cellCount = 6;
    this.nominalCellVoltage = 3.7;    // 3.7V per cell (22.2V nominal)
    this.maxCellVoltage = 4.2;        // 4.2V per cell (25.2V max charged)
    this.cutoffCellVoltage = 3.3;     // 3.3V per cell (19.8V cutoff)
    this.internalResistanceOhms = options.internalResistanceOhms || 0.024; // 24 mOhm pack IR

    // Dynamic State
    this.percent = options.initialPercent !== undefined ? options.initialPercent : simulationConfig.battery.initialPercent;
    this.remainingMah = (this.percent / 100.0) * this.capacityMah;
    this.voltageVolts = 25.2;         // Fully charged initially
    this.openCircuitVoltage = 25.2;
    this.currentAmps = 1.2;
    this.temperatureC = 26.0;         // Ambient 26°C
    this.status = 'Nominal';
    this.estimatedMinutesRemaining = 24.5;
    this.energyConsumedWh = 0.0;
    this.cycleCount = 12;

    // Threshold alert flags (to prevent spamming events)
    this.flags = {
      attentionEmitted: false,
      lowEmitted: false,
      criticalEmitted: false,
      shutdownEmitted: false
    };

    // Calculate initial voltage
    this.updateVoltages(this.currentAmps);
  }

  /**
   * Primary simulation tick called by TelemetryEngine
   * @param {number} deltaSec - Seconds elapsed since last tick (e.g. 0.5s)
   * @param {string} flightState - Current FSM state
   * @param {number} speedMps - Current forward velocity
   * @param {number} climbRateMps - Current vertical velocity
   * @param {number} damageMultiplier - Multiplier from damage engine (e.g. 1.0 to 1.6)
   */
  tick(deltaSec = 0.5, flightState = STATES.IDLE, speedMps = 0.0, climbRateMps = 0.0, damageMultiplier = 1.0) {
    if (this.percent <= 0) {
      this.percent = 0.0;
      this.remainingMah = 0.0;
      this.currentAmps = 0.0;
      this.updateVoltages(0);
      return this.getMetrics();
    }

    // 1. Calculate Base Current Draw based on Flight State
    let baseAmps = CURRENT_DRAW_PROFILES[flightState] || 15.0;

    // Dynamic modifier for climbing (+3.5A per m/s climb)
    if (climbRateMps > 0) {
      baseAmps += climbRateMps * 3.5;
    }

    // Dynamic modifier for high forward speed (+0.4A per m/s over 10m/s)
    if (speedMps > 10.0) {
      baseAmps += (speedMps - 10.0) * 0.4;
    }

    // 2. Apply Subsystem Damage Penalty (strained motors consume more current)
    const effectiveAmps = baseAmps * Math.max(1.0, damageMultiplier);
    this.currentAmps = Number(effectiveAmps.toFixed(2));

    // 3. Discharge Capacity
    // (Amperes * hours) -> mAh = Amperes * (deltaSec / 3600) * 1000
    const consumedMah = (this.currentAmps * (deltaSec / 3600.0)) * 1000.0;
    this.remainingMah = Math.max(0.0, this.remainingMah - consumedMah);
    this.percent = Number(((this.remainingMah / this.capacityMah) * 100.0).toFixed(2));

    // Energy consumed in Watt-hours: P = V * I -> Wh = V * A * (deltaSec / 3600)
    const consumedWh = this.voltageVolts * this.currentAmps * (deltaSec / 3600.0);
    this.energyConsumedWh = Number((this.energyConsumedWh + consumedWh).toFixed(2));

    // 4. Update Battery Thermal State (I^2 * R heating approximation)
    const heatGen = (this.currentAmps * this.currentAmps * this.internalResistanceOhms) * 0.005;
    const cooling = (this.temperatureC - 25.0) * 0.002;
    this.temperatureC = Number(Math.min(65.0, Math.max(25.0, this.temperatureC + (heatGen - cooling) * deltaSec)).toFixed(1));

    // 5. Update Electrochemical Voltages with Load Sag
    this.updateVoltages(this.currentAmps);

    // 6. Flight Time Estimation
    if (this.currentAmps > 2.0) {
      // Hours remaining = remainingAh / Amps -> minutes = hours * 60
      const remainingAh = this.remainingMah / 1000.0;
      this.estimatedMinutesRemaining = Number(((remainingAh / this.currentAmps) * 60.0).toFixed(1));
    } else {
      this.estimatedMinutesRemaining = 99.0;
    }

    // 7. Threshold Evaluations & Failsafe Triggering
    this.evaluateThresholds();

    const metrics = this.getMetrics();
    this.emit('battery:update', metrics);
    return metrics;
  }

  /**
   * Non-linear LiPo discharge curve with internal resistance sag:
   * V_cell = 3.3 + 0.9 * (SoC) - (I * R_cell)
   */
  updateVoltages(loadAmps) {
    const soc = Math.max(0.0, Math.min(1.0, this.percent / 100.0));
    
    // Open-circuit voltage curve modeling typical LiPo plateau:
    // High charge (1.0 -> 0.85): steep drop from 4.2 to 3.9V
    // Nominal plateau (0.85 -> 0.20): linear slope ~ 3.85V to 3.65V
    // Deep discharge (< 0.20): steep drop from 3.65V to 3.3V
    let ocCellV;
    if (soc > 0.85) {
      ocCellV = 3.9 + ((soc - 0.85) / 0.15) * 0.3; // 3.9 to 4.2V
    } else if (soc > 0.20) {
      ocCellV = 3.65 + ((soc - 0.20) / 0.65) * 0.25; // 3.65 to 3.9V
    } else {
      ocCellV = 3.3 + (soc / 0.20) * 0.35; // 3.3 to 3.65V
    }

    this.openCircuitVoltage = Number((ocCellV * this.cellCount).toFixed(2));

    // Voltage Sag under load: V_load = V_oc - (I * R_internal)
    const sag = loadAmps * this.internalResistanceOhms;
    const loadedPackV = Math.max(this.cutoffCellVoltage * this.cellCount, this.openCircuitVoltage - sag);
    this.voltageVolts = Number(loadedPackV.toFixed(2));
  }

  /**
   * Monitor battery thresholds and trigger warnings or state machine transitions
   */
  evaluateThresholds() {
    if (this.percent <= BATTERY_THRESHOLDS.EMERGENCY_SHUTDOWN) {
      this.status = 'Exhausted';
      if (!this.flags.shutdownEmitted) {
        this.flags.shutdownEmitted = true;
        this.emit('battery:shutdown', { percent: this.percent, voltage: this.voltageVolts });
        if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.SIMULATED_SHUTDOWN)) {
          this.stateMachine.transitionTo(STATES.SIMULATED_SHUTDOWN, 'Battery fully depleted (<5%) — emergency forced landing');
        }
      }
    } else if (this.percent <= BATTERY_THRESHOLDS.CRITICAL) {
      this.status = 'Critical';
      if (!this.flags.criticalEmitted) {
        this.flags.criticalEmitted = true;
        this.emit('battery:critical', { percent: this.percent, voltage: this.voltageVolts });
        // Auto-failsafe: initiate Return to Home
        if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.LOW_BATTERY)) {
          this.stateMachine.transitionTo(STATES.LOW_BATTERY, 'Critical battery reached (≤15%) — autonomous safety trigger');
        }
      }
    } else if (this.percent <= BATTERY_THRESHOLDS.LOW) {
      this.status = 'Low';
      if (!this.flags.lowEmitted) {
        this.flags.lowEmitted = true;
        this.emit('battery:low', { percent: this.percent, voltage: this.voltageVolts });
      }
    } else if (this.percent <= BATTERY_THRESHOLDS.ATTENTION) {
      this.status = 'Attention';
      if (!this.flags.attentionEmitted) {
        this.flags.attentionEmitted = true;
        this.emit('battery:attention', { percent: this.percent, voltage: this.voltageVolts });
      }
    } else {
      this.status = 'Nominal';
    }
  }

  /**
   * Set battery percentage explicitly (for testing scenarios)
   * @param {number} targetPercent (0 - 100)
   */
  setBatteryPercent(targetPercent) {
    const clamped = Math.max(0.0, Math.min(100.0, Number(targetPercent)));
    this.percent = clamped;
    this.remainingMah = (clamped / 100.0) * this.capacityMah;
    
    // Reset flags if set above thresholds
    if (this.percent > BATTERY_THRESHOLDS.CRITICAL) this.flags.criticalEmitted = false;
    if (this.percent > BATTERY_THRESHOLDS.LOW) this.flags.lowEmitted = false;
    if (this.percent > BATTERY_THRESHOLDS.ATTENTION) this.flags.attentionEmitted = false;
    if (this.percent > BATTERY_THRESHOLDS.EMERGENCY_SHUTDOWN) this.flags.shutdownEmitted = false;

    this.updateVoltages(this.currentAmps);
    this.evaluateThresholds();
    const metrics = this.getMetrics();
    this.emit('battery:update', metrics);
    return metrics;
  }

  /**
   * Recharge or hot-swap battery to 100%
   */
  recharge() {
    this.percent = 100.0;
    this.remainingMah = this.capacityMah;
    this.temperatureC = 25.5;
    this.status = 'Nominal';
    this.flags = {
      attentionEmitted: false,
      lowEmitted: false,
      criticalEmitted: false,
      shutdownEmitted: false
    };
    this.cycleCount++;
    this.updateVoltages(this.currentAmps);
    const metrics = this.getMetrics();
    this.emit('battery:recharged', metrics);
    return metrics;
  }

  /**
   * Individual cell voltages breakdown for avionics telemetry
   */
  getCellVoltages() {
    const avgCell = this.voltageVolts / this.cellCount;
    // Slight delta per cell for realistic simulation
    return [
      Number((avgCell + 0.01).toFixed(2)),
      Number((avgCell - 0.01).toFixed(2)),
      Number((avgCell + 0.00).toFixed(2)),
      Number((avgCell - 0.02).toFixed(2)),
      Number((avgCell + 0.02).toFixed(2)),
      Number((avgCell + 0.00).toFixed(2))
    ];
  }

  getMetrics() {
    return {
      percent: this.percent,
      voltageVolts: this.voltageVolts,
      openCircuitVoltage: this.openCircuitVoltage,
      currentAmps: this.currentAmps,
      temperatureC: this.temperatureC,
      status: this.status,
      estimatedMinutesRemaining: this.estimatedMinutesRemaining,
      remainingMah: Math.round(this.remainingMah),
      capacityMah: this.capacityMah,
      energyConsumedWh: this.energyConsumedWh,
      cycleCount: this.cycleCount,
      cellVoltages: this.getCellVoltages(),
      cellCount: this.cellCount
    };
  }

  reset() {
    this.percent = simulationConfig.battery.initialPercent;
    this.remainingMah = this.capacityMah;
    this.currentAmps = 1.2;
    this.temperatureC = 26.0;
    this.status = 'Nominal';
    this.energyConsumedWh = 0.0;
    this.flags = {
      attentionEmitted: false,
      lowEmitted: false,
      criticalEmitted: false,
      shutdownEmitted: false
    };
    this.updateVoltages(this.currentAmps);
  }
}

module.exports = {
  BatteryEngine,
  BATTERY_THRESHOLDS,
  CURRENT_DRAW_PROFILES
};
