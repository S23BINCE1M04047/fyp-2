/**
 * AEGIS-7 Aerospace Subsystem Damage & Fault Injection Engine
 * Simulates physical, sensor, aerodynamic, and structural component degradation.
 * Computes aerodynamic drag penalties, motor efficiency losses, GPS coordinate drift,
 * and triggers safety-critical finite state machine transitions.
 */

const { EventEmitter } = require('events');
const { STATES } = require('./stateMachine');
let dbService = null;
try {
  dbService = require('../database/dbService');
} catch (e) {
  // DB fallback
}

// Standard Fault Injection Scenarios
const DAMAGE_SCENARIOS = {
  MOTOR_DEGRADATION: {
    id: 'MOTOR_DEGRADATION',
    name: 'Rotor 3 Mechanical Degradation',
    description: 'Motor bearing wear and partial rotor blade damage on Rotor 3 (40% efficiency). Strains adjacent motors.',
    severity: 'WARNING',
    subsystem: 'PROPULSION',
    effects: {
      rotorHealth: { r1: 100, r2: 100, r3: 40, r4: 95 },
      batteryDrawMultiplier: 1.35,
      speedCapMps: 8.5
    }
  },
  GPS_SPOOFING_DRIFT: {
    id: 'GPS_SPOOFING_DRIFT',
    name: 'GPS Telemetry Spoofing / Multipath Drift',
    description: 'Electromagnetic interference causing GPS satellite lock degradation and pseudo-range offset drift.',
    severity: 'WARNING',
    subsystem: 'SENSORS',
    effects: {
      gpsStatus: 'DRIFT',
      gpsDriftMeters: 65.0,
      batteryDrawMultiplier: 1.05
    }
  },
  STRUCTURAL_DRAG: {
    id: 'STRUCTURAL_DRAG',
    name: 'Airframe Structural Stress & Skin Drag',
    description: 'Airframe deformation / cracked fuselage fairing inducing high aerodynamic parasite drag.',
    severity: 'WARNING',
    subsystem: 'STRUCTURE',
    effects: {
      airframeHealth: 55,
      batteryDrawMultiplier: 1.25,
      speedCapMps: 9.0
    }
  },
  SEVERE_BIRD_STRIKE: {
    id: 'SEVERE_BIRD_STRIKE',
    name: 'Severe Aerial Bird Strike (Catastrophic)',
    description: 'High-energy foreign object collision destroying Rotor 2 and fracturing airframe spar. Immediate recovery required.',
    severity: 'CRITICAL',
    subsystem: 'PROPULSION',
    effects: {
      rotorHealth: { r1: 90, r2: 0, r3: 75, r4: 85 },
      airframeHealth: 35,
      gimbalStatus: 'JITTER',
      batteryDrawMultiplier: 1.65,
      speedCapMps: 4.5,
      triggersState: STATES.DAMAGE_DETECTED
    }
  },
  SENSOR_IMU_FAILURE: {
    id: 'SENSOR_IMU_FAILURE',
    name: 'Inertial Measurement Unit (IMU) Bias Anomaly',
    description: 'Accelerometer axis calibration drift and barometer sensor noise degrading attitude estimation.',
    severity: 'WARNING',
    subsystem: 'SENSORS',
    effects: {
      imuStatus: 'DEGRADED',
      baroStatus: 'ERRATIC',
      batteryDrawMultiplier: 1.10
    }
  }
};

class DamageEngine extends EventEmitter {
  constructor(stateMachine = null, threatEngine = null) {
    super();
    this.stateMachine = stateMachine;
    this.threatEngine = threatEngine;

    // Subsystem Health Baseline
    this.subsystems = {
      propulsion: {
        name: 'Propulsion & Rotors',
        health: 100,
        status: 'Nominal',
        rotors: {
          r1: { id: 'R1 (CW)', health: 100, tempC: 38 },
          r2: { id: 'R2 (CCW)', health: 100, tempC: 39 },
          r3: { id: 'R3 (CCW)', health: 100, tempC: 37 },
          r4: { id: 'R4 (CW)', health: 100, tempC: 38 }
        }
      },
      sensors: {
        name: 'Navigation Sensors',
        health: 100,
        status: 'Nominal',
        gps: { status: 'NOMINAL', satellites: 14, driftMeters: 0.0 },
        imu: { status: 'CALIBRATED', gyroDriftDeg: 0.0 },
        barometer: { status: 'NOMINAL', altErrorMeters: 0.0 }
      },
      structure: {
        name: 'Airframe & Hull',
        health: 100,
        status: 'Nominal',
        skinIntegrityPercent: 100,
        dragMultiplier: 1.0
      },
      payload: {
        name: 'Gimbal & Surveillance Optics',
        health: 100,
        status: 'Nominal',
        gimbal: 'STABLE',
        opticsClear: true
      }
    };

    // Active Faults Tracking
    this.activeFaults = [];
    this.driftCycle = 0;

    // Projectile Impact & Damage Simulation Tracking
    this.lastProjectileImpactTime = 0;
    this.projectileCooldownMs = 5000; // 5-second cooldown to prevent frame spam
    this.projectileCount = 0;
    this.projectileHistory = [];
  }

  /**
   * Inject a specific damage scenario
   * @param {string} scenarioKey - 'MOTOR_DEGRADATION' | 'GPS_SPOOFING_DRIFT' | 'STRUCTURAL_DRAG' | 'SEVERE_BIRD_STRIKE' | 'SENSOR_IMU_FAILURE'
   */
  injectFault(scenarioKey) {
    const scenario = DAMAGE_SCENARIOS[scenarioKey];
    if (!scenario) return null;

    // Record fault if not already active
    if (!this.activeFaults.some(f => f.id === scenario.id)) {
      this.activeFaults.push({
        id: scenario.id,
        name: scenario.name,
        timestamp: new Date().toISOString(),
        severity: scenario.severity
      });
    }

    // Apply scenario-specific effects
    const eff = scenario.effects;

    if (eff.rotorHealth) {
      if (eff.rotorHealth.r1 !== undefined) this.subsystems.propulsion.rotors.r1.health = eff.rotorHealth.r1;
      if (eff.rotorHealth.r2 !== undefined) this.subsystems.propulsion.rotors.r2.health = eff.rotorHealth.r2;
      if (eff.rotorHealth.r3 !== undefined) this.subsystems.propulsion.rotors.r3.health = eff.rotorHealth.r3;
      if (eff.rotorHealth.r4 !== undefined) this.subsystems.propulsion.rotors.r4.health = eff.rotorHealth.r4;
      
      const avgRotors = (this.subsystems.propulsion.rotors.r1.health +
                         this.subsystems.propulsion.rotors.r2.health +
                         this.subsystems.propulsion.rotors.r3.health +
                         this.subsystems.propulsion.rotors.r4.health) / 4;
      this.subsystems.propulsion.health = Math.round(avgRotors);
      this.subsystems.propulsion.status = this.subsystems.propulsion.health < 50 ? 'Critical' : 'Degraded';
    }

    if (eff.gpsStatus) {
      this.subsystems.sensors.gps.status = eff.gpsStatus;
      this.subsystems.sensors.gps.driftMeters = eff.gpsDriftMeters || 45.0;
      this.subsystems.sensors.health = Math.min(this.subsystems.sensors.health, 60);
      this.subsystems.sensors.status = 'Degraded';
    }

    if (eff.airframeHealth !== undefined) {
      this.subsystems.structure.health = eff.airframeHealth;
      this.subsystems.structure.skinIntegrityPercent = eff.airframeHealth;
      this.subsystems.structure.dragMultiplier = 1.35;
      this.subsystems.structure.status = eff.airframeHealth < 50 ? 'Damaged' : 'Degraded';
    }

    if (eff.gimbalStatus) {
      this.subsystems.payload.gimbal = eff.gimbalStatus;
      this.subsystems.payload.health = 50;
      this.subsystems.payload.status = 'Jitter';
    }

    if (eff.imuStatus) {
      this.subsystems.sensors.imu.status = eff.imuStatus;
      this.subsystems.sensors.barometer.status = eff.baroStatus || 'ERRATIC';
      this.subsystems.sensors.health = 55;
      this.subsystems.sensors.status = 'Degraded';
    }

    // State Machine Integration
    const overallHealth = this.getOverallHealth();
    if (eff.triggersState && this.stateMachine) {
      if (this.stateMachine.canTransitionTo(eff.triggersState)) {
        this.stateMachine.transitionTo(eff.triggersState, `Structural fault injected: ${scenario.name}`);
      }
    } else if (overallHealth < 40 && this.stateMachine) {
      if (this.stateMachine.canTransitionTo(STATES.DAMAGE_DETECTED)) {
        this.stateMachine.transitionTo(STATES.DAMAGE_DETECTED, `Critical subsystem damage (Health: ${overallHealth}%)`);
      }
    } else if (overallHealth < 70 && this.stateMachine) {
      if (this.stateMachine.canTransitionTo(STATES.CAUTION)) {
        this.stateMachine.transitionTo(STATES.CAUTION, `Subsystem degradation detected (Health: ${overallHealth}%)`);
      }
    }

    // Threat Engine Integration
    if (this.threatEngine) {
      this.threatEngine.createIncident({
        source: 'STATE_VIOLATION',
        severity: scenario.severity,
        title: `FAULT INJECTED: ${scenario.name}`,
        description: scenario.description,
        details: { scenarioKey, effects: scenario.effects }
      });
    }

    this.emit('damage:change', this.getHealth());
    return this.getHealth();
  }

  /**
   * Calculate overall system health index (0 to 100%)
   * Weighted: Propulsion 40%, Structure 25%, Sensors 20%, Payload 15%
   */
  getOverallHealth() {
    const p = this.subsystems.propulsion.health * 0.40;
    const s = this.subsystems.structure.health * 0.25;
    const n = this.subsystems.sensors.health * 0.20;
    const c = this.subsystems.payload.health * 0.15;
    return Math.round(p + s + n + c);
  }

  /**
   * Calculate exact damage percentage (0 to 100%)
   * Strict mathematical complement: Damage% = 100 - Health%
   */
  getDamagePercent() {
    return Math.max(0, Math.min(100, 100 - this.getOverallHealth()));
  }

  /**
   * Set exact damage percentage and update all subsystems proportionally
   * @param {number} damagePercent - 0 to 100
   * @param {string} [reason]
   */
  setDamage(damagePercent, reason = 'Damage level updated') {
    const clampedDmg = Math.max(0, Math.min(100, Math.round(damagePercent)));
    const targetHealth = 100 - clampedDmg;
    const scale = targetHealth / 100.0;

    // Scale all subsystems proportionally
    this.subsystems.propulsion.health = Math.round(100 * scale);
    this.subsystems.structure.health = Math.round(100 * scale);
    this.subsystems.sensors.health = Math.round(100 * scale);
    this.subsystems.payload.health = Math.round(100 * scale);

    // Update individual quadcopter rotors
    this.subsystems.propulsion.rotors.r1.health = Math.round(100 * scale);
    this.subsystems.propulsion.rotors.r2.health = Math.round(100 * scale);
    this.subsystems.propulsion.rotors.r3.health = Math.round(100 * scale);
    this.subsystems.propulsion.rotors.r4.health = Math.round(100 * scale);

    // Update statuses
    this.subsystems.propulsion.status = targetHealth < 30 ? 'Critical' : (targetHealth < 75 ? 'Degraded' : 'Nominal');
    this.subsystems.structure.status = targetHealth < 30 ? 'Damaged' : (targetHealth < 75 ? 'Degraded' : 'Nominal');
    this.subsystems.sensors.status = targetHealth < 30 ? 'Critical' : (targetHealth < 75 ? 'Degraded' : 'Nominal');
    this.subsystems.payload.status = targetHealth < 30 ? 'Offline' : (targetHealth < 75 ? 'Jitter' : 'Nominal');

    // Trigger state transitions if appropriate
    if (this.stateMachine) {
      if (clampedDmg >= 100) {
        if (this.stateMachine.canTransitionTo('CRITICAL_DAMAGE')) {
          this.stateMachine.transitionTo('CRITICAL_DAMAGE', `Drone sustained 100% damage: ${reason}`);
        } else if (this.stateMachine.canTransitionTo('EMERGENCY')) {
          this.stateMachine.transitionTo('EMERGENCY', `Drone sustained 100% damage: ${reason}`);
        }
      } else if (clampedDmg >= 75) {
        if (this.stateMachine.canTransitionTo('CRITICAL_DAMAGE')) {
          this.stateMachine.transitionTo('CRITICAL_DAMAGE', `Critical airframe damage (${clampedDmg}%): ${reason}`);
        }
      } else if (clampedDmg >= 20) {
        if (this.stateMachine.canTransitionTo('DAMAGED')) {
          this.stateMachine.transitionTo('DAMAGED', `Subsystem damage (${clampedDmg}%): ${reason}`);
        } else if (this.stateMachine.canTransitionTo('DAMAGE_DETECTED')) {
          this.stateMachine.transitionTo('DAMAGE_DETECTED', `Subsystem damage (${clampedDmg}%): ${reason}`);
        }
      }
    }

    const health = this.getHealth();
    this.emit('damage:change', health);
    return health;
  }

  /**
   * Apply incremental damage
   * @param {number} deltaPercent
   * @param {string} [reason]
   */
  applyDamage(deltaPercent, reason = 'Damage increment applied') {
    const currentDmg = this.getDamagePercent();
    return this.setDamage(currentDmg + deltaPercent, reason);
  }

  /**
   * Execute hostile projectile impact simulation with cooldown
   * @param {string} [zoneId='RED_ZONE'] - Source hostile zone
   * @param {number} [damageAmount=20.0] - Percentage damage dealt by impact
   * @param {object} [sourceCoords=null] - Projectile launch origin
   * @returns {object} { hit: boolean, cooldownActive: boolean, impactEvent, health }
   */
  applyProjectileImpact(zoneId = 'RED_ZONE', damageAmount = 20.0, sourceCoords = null) {
    const now = Date.now();
    const timeSinceLastImpact = now - this.lastProjectileImpactTime;

    if (timeSinceLastImpact < this.projectileCooldownMs) {
      return {
        success: false,
        hit: false,
        cooldownActive: true,
        reason: 'COOLDOWN_ACTIVE',
        remainingCooldownMs: this.projectileCooldownMs - timeSinceLastImpact
      };
    }

    this.lastProjectileImpactTime = now;
    this.projectileCount++;

    const prevDamage = this.getDamagePercent();
    const newDamage = Math.min(100, prevDamage + damageAmount);
    this.setDamage(newDamage, `Hostile projectile impact in ${zoneId}`);

    const impactEvent = {
      id: `PROJ-${now}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      zoneId,
      sourceCoords,
      damageApplied: damageAmount,
      damageBefore: prevDamage,
      damageAfter: newDamage,
      healthAfter: 100 - newDamage,
      speedCapMps: this.getEffects().speedCapMps,
      threatLevel: newDamage >= 75 ? 'EMERGENCY' : (newDamage >= 50 ? 'CRITICAL' : 'WARNING')
    };

    this.projectileHistory.unshift(impactEvent);
    if (this.projectileHistory.length > 50) this.projectileHistory.pop();

    // Log to relational SQLite database
    if (dbService && typeof dbService.logProjectileEvent === 'function') {
      dbService.logProjectileEvent({
        id: impactEvent.id,
        timestamp: impactEvent.timestamp,
        lat: sourceCoords?.lat || 0,
        lon: sourceCoords?.lon || 0,
        source_zone: zoneId,
        damage_applied: damageAmount,
        health_after: 100 - newDamage,
        threat_level: impactEvent.threatLevel
      });

      dbService.logEvent({
        id: `EVT-${impactEvent.id}`,
        type: 'PROJECTILE_IMPACT',
        category: 'HOSTILE_THREAT',
        severity: impactEvent.threatLevel,
        lat: sourceCoords?.lat || 0,
        lon: sourceCoords?.lon || 0,
        damage_pct: newDamage,
        health_pct: 100 - newDamage,
        details: impactEvent
      });
    }

    // Ingest into Threat Engine if available
    if (this.threatEngine && typeof this.threatEngine.createIncident === 'function') {
      this.threatEngine.createIncident({
        source: 'HOSTILE_PROJECTILE',
        severity: impactEvent.threatLevel,
        title: `HOSTILE PROJECTILE IMPACT: ${zoneId}`,
        description: `Virtual projectile hit drone in ${zoneId}. Damage increased by ${damageAmount}% (Total: ${newDamage}%, Health: ${100 - newDamage}%).`,
        details: impactEvent
      });
    }

    this.emit('projectile:impact', impactEvent);
    return {
      success: true,
      hit: true,
      cooldownActive: false,
      damageApplied: damageAmount,
      damagePercent: newDamage,
      healthPercent: 100 - newDamage,
      impactEvent,
      health: this.getHealth()
    };
  }

  /**
   * Compute dynamic flight effects for TelemetryEngine
   * Reduces speed cap proportionately as damage increases
   */
  getEffects() {
    let speedCap = 18.0; // Nominal max speed
    let drawMultiplier = 1.0;
    let gpsOffsetLat = 0.0;
    let gpsOffsetLon = 0.0;

    const damage = this.getDamagePercent();

    // Damage-based speed degradation
    if (damage >= 100) {
      speedCap = 0.0; // Zero speed, drone immobilized
      drawMultiplier = 2.0;
    } else if (damage >= 80) {
      speedCap = 3.0;
      drawMultiplier = 1.65;
    } else if (damage >= 60) {
      speedCap = 6.0;
      drawMultiplier = 1.5;
    } else if (damage >= 40) {
      speedCap = 10.0;
      drawMultiplier = 1.35;
    } else if (damage >= 20) {
      speedCap = 14.0;
      drawMultiplier = 1.2;
    }

    // Subsystem fault overrides
    this.activeFaults.forEach(fault => {
      const scenario = DAMAGE_SCENARIOS[fault.id];
      if (scenario && scenario.effects) {
        if (scenario.effects.speedCapMps && scenario.effects.speedCapMps < speedCap) {
          speedCap = scenario.effects.speedCapMps;
        }
        if (scenario.effects.batteryDrawMultiplier && scenario.effects.batteryDrawMultiplier > drawMultiplier) {
          drawMultiplier = scenario.effects.batteryDrawMultiplier;
        }
      }
    });

    // If GPS is drifting, apply subtle oscillating offset
    if (this.subsystems.sensors.gps.status === 'DRIFT') {
      this.driftCycle += 0.1;
      const metersOffset = this.subsystems.sensors.gps.driftMeters;
      // 111,000 meters per degree approx
      gpsOffsetLat = (Math.sin(this.driftCycle) * metersOffset) / 111000.0;
      gpsOffsetLon = (Math.cos(this.driftCycle * 0.8) * metersOffset) / 111000.0;
    }

    return {
      speedCapMps: speedCap,
      batteryDrawMultiplier: Number(drawMultiplier.toFixed(2)),
      gpsOffsetLat,
      gpsOffsetLon
    };
  }

  /**
   * Repair all subsystems to 100% factory nominal
   */
  repairAll() {
    this.activeFaults = [];
    this.driftCycle = 0;
    this.lastProjectileImpactTime = 0;
    this.projectileCount = 0;

    // Reset Propulsion
    this.subsystems.propulsion.health = 100;
    this.subsystems.propulsion.status = 'Nominal';
    this.subsystems.propulsion.rotors.r1 = { id: 'R1 (CW)', health: 100, tempC: 38 };
    this.subsystems.propulsion.rotors.r2 = { id: 'R2 (CCW)', health: 100, tempC: 39 };
    this.subsystems.propulsion.rotors.r3 = { id: 'R3 (CCW)', health: 100, tempC: 37 };
    this.subsystems.propulsion.rotors.r4 = { id: 'R4 (CW)', health: 100, tempC: 38 };

    // Reset Sensors
    this.subsystems.sensors.health = 100;
    this.subsystems.sensors.status = 'Nominal';
    this.subsystems.sensors.gps = { status: 'NOMINAL', satellites: 14, driftMeters: 0.0 };
    this.subsystems.sensors.imu = { status: 'CALIBRATED', gyroDriftDeg: 0.0 };
    this.subsystems.sensors.barometer = { status: 'NOMINAL', altErrorMeters: 0.0 };

    // Reset Structure
    this.subsystems.structure.health = 100;
    this.subsystems.structure.status = 'Nominal';
    this.subsystems.structure.skinIntegrityPercent = 100;
    this.subsystems.structure.dragMultiplier = 1.0;

    // Reset Payload
    this.subsystems.payload.health = 100;
    this.subsystems.payload.status = 'Nominal';
    this.subsystems.payload.gimbal = 'STABLE';
    this.subsystems.payload.opticsClear = true;

    // If state was DAMAGE_DETECTED, restore to READY or MISSION_ACTIVE
    if (this.stateMachine) {
      const curState = this.stateMachine.getState();
      if (['DAMAGED', 'DAMAGE_DETECTED', 'CRITICAL_DAMAGE', 'CAUTION'].includes(curState)) {
        if (this.stateMachine.canTransitionTo('AUTO_PATROL')) {
          this.stateMachine.transitionTo('AUTO_PATROL', 'Subsystems fully repaired; mission resumed');
        } else if (this.stateMachine.canTransitionTo(STATES.MISSION_ACTIVE)) {
          this.stateMachine.transitionTo(STATES.MISSION_ACTIVE, 'Subsystems fully repaired; mission resumed');
        } else if (this.stateMachine.canTransitionTo(STATES.READY)) {
          this.stateMachine.transitionTo(STATES.READY, 'Subsystems fully repaired; ready for deployment');
        }
      }
    }

    const health = this.getHealth();
    this.emit('damage:change', health);
    return health;
  }

  getHealth() {
    const overallHealth = this.getOverallHealth();
    const damagePct = 100 - overallHealth;

    return {
      overallHealthPercent: overallHealth,
      damagePercent: damagePct,
      subsystems: this.subsystems,
      activeFaults: [...this.activeFaults],
      effects: this.getEffects(),
      projectileStats: {
        totalImpacts: this.projectileCount,
        lastImpactTime: this.lastProjectileImpactTime,
        cooldownRemainingMs: Math.max(0, this.projectileCooldownMs - (Date.now() - this.lastProjectileImpactTime))
      }
    };
  }

  reset() {
    this.repairAll();
  }
}

module.exports = {
  DamageEngine,
  DAMAGE_SCENARIOS
};
