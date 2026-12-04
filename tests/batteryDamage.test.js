/**
 * AEGIS-7 Battery & Damage Engine Unit Tests
 * Phase 8: Battery & Damage Modeling
 *
 * Tests 6S LiPo electro-chemical discharge model, voltage sag, flight time estimation,
 * threshold warnings, aerospace subsystem fault injection, health index calculation,
 * and /api/battery + /api/damage HTTP endpoints.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

// --- Unit Tests for BatteryEngine ---

describe('BatteryEngine - 6S LiPo Dynamics', () => {
  const { BatteryEngine, BATTERY_THRESHOLDS } = require('../backend/simulation/batteryEngine');
  const { StateMachine, STATES } = require('../backend/simulation/stateMachine');

  it('should initialize with nominal 6S LiPo specifications and full charge', () => {
    const engine = new BatteryEngine();
    const m = engine.getMetrics();

    assert.strictEqual(m.percent, 100.0);
    assert.strictEqual(m.status, 'Nominal');
    assert.strictEqual(m.cellCount, 6);
    assert.strictEqual(m.capacityMah, 5200);
    assert.strictEqual(m.remainingMah, 5200);
    assert.ok(m.voltageVolts >= 24.5, 'Fully charged 6S LiPo should be ~25.2V');
    assert.strictEqual(m.cellVoltages.length, 6);
    assert.ok(m.cellVoltages[0] >= 4.1);
  });

  it('should consume significantly more current during active flight than idle', () => {
    const engine = new BatteryEngine();

    // Idle regime
    const idleMetrics = engine.tick(1.0, STATES.IDLE, 0.0, 0.0, 1.0);
    const idleAmps = idleMetrics.currentAmps;
    assert.ok(idleAmps <= 2.0, `Idle draw (${idleAmps}A) should be minimal avionics draw`);

    // Active mission cruise
    const activeMetrics = engine.tick(1.0, STATES.MISSION_ACTIVE, 12.0, 0.0, 1.0);
    const activeAmps = activeMetrics.currentAmps;
    assert.ok(activeAmps > 15.0, `Active flight draw (${activeAmps}A) should be significantly higher than idle`);

    // High climb rate should add current draw
    const climbMetrics = engine.tick(1.0, STATES.MISSION_ACTIVE, 12.0, 2.5, 1.0);
    assert.ok(climbMetrics.currentAmps > activeAmps, 'Climbing should require additional motor current');
  });

  it('should increase current draw under subsystem damage penalty', () => {
    const engine = new BatteryEngine();

    const normalMetrics = engine.tick(1.0, STATES.MISSION_ACTIVE, 12.0, 0.0, 1.0);
    const normalDraw = normalMetrics.currentAmps;

    // Apply 1.4x damage penalty
    const damagedMetrics = engine.tick(1.0, STATES.MISSION_ACTIVE, 12.0, 0.0, 1.4);
    assert.ok(damagedMetrics.currentAmps >= normalDraw * 1.35, 'Damage multiplier should scale up motor draw');
  });

  it('should trigger state machine transition when battery reaches critical threshold', () => {
    const fsm = new StateMachine(STATES.IDLE);
    fsm.transitionTo(STATES.READY);
    fsm.transitionTo(STATES.MISSION_ACTIVE);

    const engine = new BatteryEngine(fsm);

    // Set battery to 16% (just above critical)
    engine.setBatteryPercent(16.0);
    assert.strictEqual(fsm.getState(), STATES.MISSION_ACTIVE);

    // Drain down to 14.5% (past 15% critical threshold)
    engine.setBatteryPercent(14.5);
    assert.strictEqual(fsm.getState(), STATES.LOW_BATTERY, 'FSM should transition to LOW_BATTERY at <=15%');
  });

  it('should allow setting battery percentage and hot-swap recharging', () => {
    const engine = new BatteryEngine();

    engine.setBatteryPercent(25.0);
    assert.strictEqual(engine.percent, 25.0);
    assert.strictEqual(engine.status, 'Low');

    const initialCycles = engine.cycleCount;
    const recharged = engine.recharge();

    assert.strictEqual(recharged.percent, 100.0);
    assert.strictEqual(recharged.status, 'Nominal');
    assert.strictEqual(engine.cycleCount, initialCycles + 1);
  });
});

// --- Unit Tests for DamageEngine ---

describe('DamageEngine - Aerospace Subsystem Faults', () => {
  const { DamageEngine } = require('../backend/simulation/damageEngine');
  const { ThreatEngine } = require('../backend/simulation/threatEngine');
  const { StateMachine, STATES } = require('../backend/simulation/stateMachine');

  it('should initialize with 100% nominal health across all subsystems', () => {
    const engine = new DamageEngine();
    const h = engine.getHealth();

    assert.strictEqual(h.overallHealthPercent, 100);
    assert.strictEqual(h.subsystems.propulsion.health, 100);
    assert.strictEqual(h.subsystems.sensors.health, 100);
    assert.strictEqual(h.subsystems.structure.health, 100);
    assert.strictEqual(h.subsystems.payload.health, 100);
    assert.deepStrictEqual(h.activeFaults, []);
  });

  it('should inject MOTOR_DEGRADATION and apply speed and battery draw penalties', () => {
    const engine = new DamageEngine();

    const updated = engine.injectFault('MOTOR_DEGRADATION');
    assert.ok(updated);
    assert.strictEqual(engine.subsystems.propulsion.rotors.r3.health, 40);
    assert.ok(updated.overallHealthPercent < 100);

    const eff = engine.getEffects();
    assert.ok(eff.batteryDrawMultiplier > 1.0, 'Battery draw multiplier should increase');
    assert.ok(eff.speedCapMps < 18.0, 'Maximum speed should be capped due to degraded motor');
  });

  it('should inject GPS_SPOOFING_DRIFT and produce coordinate drift offsets', () => {
    const engine = new DamageEngine();

    engine.injectFault('GPS_SPOOFING_DRIFT');
    assert.strictEqual(engine.subsystems.sensors.gps.status, 'DRIFT');

    const eff = engine.getEffects();
    assert.ok(eff.gpsOffsetLat !== 0 || eff.gpsOffsetLon !== 0, 'Drift scenario should produce non-zero offsets');
  });

  it('should trigger DAMAGE_DETECTED state and create threat incident on catastrophic bird strike', () => {
    const fsm = new StateMachine(STATES.IDLE);
    fsm.transitionTo(STATES.READY);
    fsm.transitionTo(STATES.MISSION_ACTIVE);

    const threatEngine = new ThreatEngine();
    const engine = new DamageEngine(fsm, threatEngine);

    engine.injectFault('SEVERE_BIRD_STRIKE');

    assert.strictEqual(fsm.getState(), STATES.DAMAGE_DETECTED, 'Catastrophic bird strike must trigger DAMAGE_DETECTED state');
    assert.strictEqual(engine.subsystems.propulsion.rotors.r2.health, 0);

    // Verify incident was logged in ThreatEngine
    const incidents = threatEngine.getIncidents();
    assert.ok(incidents.length > 0);
    assert.ok(incidents[0].title.includes('Bird Strike') || incidents[0].title.includes('FAULT INJECTED'));
  });

  it('should restore all subsystems to 100% nominal on repairAll', () => {
    const engine = new DamageEngine();

    engine.injectFault('MOTOR_DEGRADATION');
    engine.injectFault('STRUCTURAL_DRAG');
    assert.ok(engine.getOverallHealth() < 90, 'Overall health should drop below 90%');

    engine.repairAll();
    const h = engine.getHealth();

    assert.strictEqual(h.overallHealthPercent, 100);
    assert.strictEqual(h.subsystems.propulsion.rotors.r3.health, 100);
    assert.deepStrictEqual(h.activeFaults, []);
  });
});

// --- HTTP API Tests for /api/battery and /api/damage ---

describe('HTTP Endpoints: /api/battery and /api/damage', () => {
  const { app } = require('../server');
  let testServer;
  const TEST_PORT = 3093;

  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      testServer.close(resolve);
    });
  });

  it('GET /api/battery returns 200 and complete 6S LiPo telemetry schema', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/battery`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        assert.ok(res.headers['content-type'].includes('application/json'));

        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const data = JSON.parse(body);
          assert.strictEqual(typeof data.percent, 'number');
          assert.strictEqual(typeof data.voltageVolts, 'number');
          assert.strictEqual(typeof data.currentAmps, 'number');
          assert.strictEqual(typeof data.status, 'string');
          assert.strictEqual(typeof data.estimatedMinutesRemaining, 'number');
          assert.ok(Array.isArray(data.cellVoltages));
          assert.strictEqual(data.cellVoltages.length, 6);
          resolve();
        });
      }).on('error', reject);
    });
  });

  it('GET /api/damage returns 200 and subsystem health breakdown', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/damage`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        assert.ok(res.headers['content-type'].includes('application/json'));

        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const data = JSON.parse(body);
          assert.strictEqual(typeof data.overallHealthPercent, 'number');
          assert.ok(data.subsystems);
          assert.ok(data.subsystems.propulsion);
          assert.ok(data.subsystems.sensors);
          assert.ok(data.subsystems.structure);
          assert.ok(data.subsystems.payload);
          assert.ok(Array.isArray(data.activeFaults));
          assert.ok(data.effects);
          resolve();
        });
      }).on('error', reject);
    });
  });
});
