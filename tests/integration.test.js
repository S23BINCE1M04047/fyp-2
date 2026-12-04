/**
 * AEGIS-7 Full-Pipeline End-to-End System Integration Tests
 * Phase 10: Final Integration, Testing & Competition Presentation Mode
 *
 * Verifies seamless inter-operation across all 8 core subsystems:
 * Finite State Machine, Kinematics & Telemetry, Tactical Mission & Waypoints,
 * Edge Computer Vision Metrics, RF Communication Resilience, Threat Incident Triage,
 * 6S LiPo Electro-Chemistry, Aerospace Damage Modeling, and Research Analytics.
 *
 * Runs on isolated test port 3091.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

describe('AEGIS-7 End-to-End System Integration Suite', () => {
  const TEST_PORT = 3091;
  const {
    app,
    stateMachine,
    telemetryEngine,
    missionEngine,
    communicationEngine,
    recoveryEngine,
    threatEngine,
    batteryEngine,
    damageEngine,
    experimentEngine,
    metricsEngine,
    reportGenerator
  } = require('../server');

  let testServer;

  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      telemetryEngine.pause();
      communicationEngine.stopMonitor();
      if (experimentEngine.timerId) {
        clearInterval(experimentEngine.timerId);
      }
      testServer.close(resolve);
    });
  });

  // 1. Initial State & Diagnostics Verification
  it('1. Bootstraps cleanly with nominal initial parameters across all subsystems', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/system/status`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const status = JSON.parse(body);
          assert.strictEqual(status.status, 'HEALTHY');
          assert.strictEqual(status.appName, 'AEGIS-7');
          assert.strictEqual(status.state, 'IDLE');
          assert.strictEqual(status.battery.percent, 100.0);
          assert.strictEqual(status.rf.state, 'CONNECTED');
          assert.strictEqual(status.damage.overallHealthPercent, 100);
          assert.strictEqual(status.scenariosCount, 5);
          assert.ok(status.uptimeSec >= 0);
          resolve();
        });
      }).on('error', reject);
    });
  });

  // 2. Autonomous Mission Launch & Kinematic Patrol
  it('2. Advances state machine to MISSION_ACTIVE and updates kinematic flight physics', () => {
    // Transition to READY
    const readyRes = stateMachine.transitionTo('READY', 'Pre-flight checks passed');
    assert.strictEqual(readyRes.success, true);
    assert.strictEqual(stateMachine.getState(), 'READY');

    // Transition to MISSION_ACTIVE
    const launchRes = stateMachine.transitionTo('MISSION_ACTIVE', 'Autonomous takeoff');
    assert.strictEqual(launchRes.success, true);
    assert.strictEqual(stateMachine.getState(), 'MISSION_ACTIVE');

    // Run 3 physics ticks
    telemetryEngine.tick();
    telemetryEngine.tick();
    telemetryEngine.tick();

    const telem = telemetryEngine.getTelemetry();
    assert.strictEqual(telem.state, 'MISSION_ACTIVE');
    assert.ok(telem.position.altMeters > 0, 'Altitude should increase during flight');
    assert.ok(telem.speedMps > 0, 'Ground speed should increase towards cruise velocity');
    assert.ok(telem.battery.percent <= 100.0, 'Battery should begin normal consumption');
  });

  // 3. Computer Vision Target Detection & Threat Management Ingestion
  it('3. Ingests simulated CV target detection and triages as threat incident', () => {
    const rawDetection = {
      objectClass: 'person',
      confidence: 0.88,
      bbox: [150, 100, 60, 110],
      source: 'SYNTHETIC'
    };

    const incident = threatEngine.processDetection(rawDetection);
    assert.ok(incident, 'Incident should be created from high-confidence CV detection');
    assert.strictEqual(incident.source, 'CV_DETECTION');
    assert.strictEqual(incident.severity, 'CRITICAL');

    // Verify stats updated
    const stats = threatEngine.getStats();
    assert.ok(stats.total >= 1);
    assert.ok(stats.critical >= 1);

    // Acknowledge incident
    const ackRes = threatEngine.acknowledgeIncident(incident.id, 'OPERATOR_DESK');
    assert.strictEqual(ackRes.acknowledged, true);
  });

  // 4. Detects RF blackout, initiates autonomous failsafe RTH, and recovers link
  it('4. Detects RF blackout, initiates autonomous failsafe RTH, and recovers link', () => {
    // Set failsafe delay to 1 second for fast test execution
    communicationEngine.setFailsafePolicy('RTH', 1);

    // Inject complete RF loss
    communicationEngine.setProfile('COMPLETE_LOSS');
    assert.strictEqual(communicationEngine.rfMetrics.state, 'DISCONNECTED');
    assert.strictEqual(communicationEngine.rfMetrics.signalPercent, 0);
    assert.strictEqual(communicationEngine.rfMetrics.packetLossPercent, 100);

    // Step communication engine clock past 1s blackout threshold
    communicationEngine.tick();
    communicationEngine.blackoutStartTime = Date.now() - 1500;
    communicationEngine.tick();

    // Verify FSM switched to RETURN_HOME failsafe
    assert.strictEqual(stateMachine.getState(), 'RETURN_HOME');

    // Trigger recovery handshake
    communicationEngine.reset();
    assert.strictEqual(communicationEngine.rfMetrics.state, 'CONNECTED');
    assert.strictEqual(communicationEngine.rfMetrics.signalPercent, 100);
  });

  // 5. Aerospace Damage Tolerance & Power Compensation
  it('5. Handles subsystem fault injection, calculates health drop, and emergency RTL', () => {
    // Inject motor degradation
    const healthResult = damageEngine.injectFault('MOTOR_DEGRADATION');
    assert.ok(healthResult.overallHealthPercent < 100, 'Subsystem health should decrease below 100%');
    assert.ok(damageEngine.activeFaults.some(f => f.id === 'MOTOR_DEGRADATION'));

    // Verify battery current scaling under damage
    const damagedDraw = damageEngine.getEffects().batteryDrawMultiplier;
    assert.ok(damagedDraw >= 1.3, 'Damage should increase motor current draw');

    // Set battery below critical threshold (14.5%)
    batteryEngine.setBatteryPercent(14.5);
    assert.strictEqual(batteryEngine.percent, 14.5);
    assert.strictEqual(stateMachine.getState(), 'LOW_BATTERY');

    // Repair subsystems and recharge
    damageEngine.repairAll();
    assert.strictEqual(damageEngine.getOverallHealth(), 100);
    batteryEngine.recharge();
    assert.strictEqual(batteryEngine.percent, 100.0);
  });

  // 6. Research Experiment Execution & Publication-Grade Dossier Export
  it('6. Executes automated benchmark trial and exports CSV and printable HTML dossier', () => {
    return new Promise((resolve, reject) => {
      // Start trial for Scenario A at 10x speed
      const trial = experimentEngine.startTrial('SCENARIO_A', { timeScale: 10.0 });
      assert.ok(trial);
      assert.strictEqual(trial.status, 'RUNNING');

      // Complete trial
      const completed = experimentEngine.completeTrial('COMPLETED');
      assert.strictEqual(completed.status, 'COMPLETED');
      assert.strictEqual(completed.summaryMetrics.completionRatePct, 100);

      // Verify trial CSV export HTTP endpoint
      http.get(`http://localhost:${TEST_PORT}/api/experiments/${completed.id}/export/csv`, (csvRes) => {
        assert.strictEqual(csvRes.statusCode, 200);
        assert.ok(csvRes.headers['content-type'].includes('text/csv'));

        let csvBody = '';
        csvRes.on('data', chunk => csvBody += chunk);
        csvRes.on('end', () => {
          assert.ok(csvBody.includes('ElapsedSec'));
          assert.ok(csvBody.includes('BatterySoCPct'));

          // Verify printable HTML report HTTP endpoint
          http.get(`http://localhost:${TEST_PORT}/api/experiments/${completed.id}/export/report`, (htmlRes) => {
            assert.strictEqual(htmlRes.statusCode, 200);
            assert.ok(htmlRes.headers['content-type'].includes('text/html'));

            let htmlBody = '';
            htmlRes.on('data', chunk => htmlBody += chunk);
            htmlRes.on('end', () => {
              assert.ok(htmlBody.includes('<!DOCTYPE html>'));
              assert.ok(htmlBody.includes('AEGIS-7 Research Evaluation Report'));
              assert.ok(htmlBody.includes(completed.id));
              resolve();
            });
          }).on('error', reject);
        });
      }).on('error', reject);
    });
  });

  // 7. Master System Subsystem Reset
  it('7. POST /api/system/reset restores entire platform to nominal launchpad state', () => {
    return new Promise((resolve, reject) => {
      const req = http.request(`http://localhost:${TEST_PORT}/api/system/reset`, {
        method: 'POST'
      }, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const resp = JSON.parse(body);
          assert.strictEqual(resp.success, true);
          assert.strictEqual(stateMachine.getState(), 'IDLE');
          assert.strictEqual(batteryEngine.percent, 100.0);
          assert.strictEqual(damageEngine.getOverallHealth(), 100);
          assert.strictEqual(communicationEngine.rfMetrics.state, 'CONNECTED');
          assert.strictEqual(threatEngine.getStats().total, 0);
          resolve();
        });
      });
      req.on('error', reject);
      req.end();
    });
  });
});
