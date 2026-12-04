/**
 * AEGIS-7 Communication Engine & Recovery Engine Unit Tests
 * Phase 6: RF Resilience Simulator
 *
 * Tests RF profile switching, failsafe triggering, recovery sequences,
 * MTTR calculation, and the /api/rf HTTP endpoint.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

// --- Unit Tests for CommunicationEngine ---

describe('CommunicationEngine', () => {
  const { CommunicationEngine, RF_PROFILES, RF_STATES } = require('../backend/simulation/communicationEngine');

  it('should initialize with NORMAL profile and CONNECTED state', () => {
    const engine = new CommunicationEngine();
    const metrics = engine.getMetrics();

    assert.strictEqual(metrics.state, RF_STATES.CONNECTED);
    assert.strictEqual(metrics.signalPercent, 100);
    assert.strictEqual(metrics.signalDbm, -45);
    assert.strictEqual(metrics.packetLossPercent, 0);
    assert.strictEqual(metrics.latencyMs, 12);
    assert.strictEqual(metrics.snrDb, 28);
    assert.strictEqual(metrics.noiseFloorDbm, -95);
    assert.strictEqual(metrics.failsafePolicy, 'RTH');
    assert.strictEqual(metrics.failsafeDelaySec, 3.0);

    engine.stopMonitor();
  });

  it('should correctly switch through all 5 RF profiles', () => {
    const engine = new CommunicationEngine();

    // Switch to MILD_INTERFERENCE
    engine.setProfile('MILD_INTERFERENCE');
    let m = engine.getMetrics();
    assert.strictEqual(m.state, RF_STATES.DEGRADED);
    assert.strictEqual(m.signalPercent, 75);
    assert.strictEqual(m.packetLossPercent, 8);

    // Switch to MODERATE_INTERFERENCE
    engine.setProfile('MODERATE_INTERFERENCE');
    m = engine.getMetrics();
    assert.strictEqual(m.state, RF_STATES.UNSTABLE);
    assert.strictEqual(m.signalPercent, 45);
    assert.strictEqual(m.packetLossPercent, 28);

    // Switch to SEVERE_INTERFERENCE
    engine.setProfile('SEVERE_INTERFERENCE');
    m = engine.getMetrics();
    assert.strictEqual(m.state, RF_STATES.UNSTABLE);
    assert.strictEqual(m.signalPercent, 20);
    assert.strictEqual(m.packetLossPercent, 65);

    // Switch to COMPLETE_LOSS
    engine.setProfile('COMPLETE_LOSS');
    m = engine.getMetrics();
    assert.strictEqual(m.state, RF_STATES.DISCONNECTED);
    assert.strictEqual(m.signalPercent, 0);
    assert.strictEqual(m.packetLossPercent, 100);

    // Switch back to NORMAL
    engine.setProfile('NORMAL');
    m = engine.getMetrics();
    assert.strictEqual(m.state, RF_STATES.CONNECTED);
    assert.strictEqual(m.signalPercent, 100);

    engine.stopMonitor();
  });

  it('should configure failsafe policy and delay', () => {
    const engine = new CommunicationEngine();

    const res1 = engine.setFailsafePolicy('LOITER', 5.0);
    assert.strictEqual(res1.policy, 'LOITER');
    assert.strictEqual(res1.delaySec, 5.0);

    const res2 = engine.setFailsafePolicy('ASCEND', 10.0);
    assert.strictEqual(res2.policy, 'ASCEND');
    assert.strictEqual(res2.delaySec, 10.0);

    // Invalid policy should not change policy
    engine.setFailsafePolicy('INVALID_POLICY', 10.0);
    const m = engine.getMetrics();
    assert.strictEqual(m.failsafePolicy, 'ASCEND'); // policy unchanged

    // Invalid delay (0 or >30) should not change delay
    engine.setFailsafePolicy('RTH', 0);
    const m2 = engine.getMetrics();
    assert.strictEqual(m2.failsafePolicy, 'RTH'); // policy changed
    assert.strictEqual(m2.failsafeDelaySec, 10.0); // delay unchanged (0 is invalid)

    engine.stopMonitor();
  });

  it('should emit rf:metrics events from monitor tick', (_, done) => {
    const engine = new CommunicationEngine();
    let received = false;

    engine.on('rf:metrics', (metrics) => {
      if (!received) {
        received = true;
        assert.ok(metrics.timestamp);
        assert.strictEqual(metrics.state, RF_STATES.CONNECTED);
        assert.strictEqual(typeof metrics.signalPercent, 'number');
        engine.stopMonitor();
        done();
      }
    });
  });

  it('should emit rf:change event when profile is switched', (_, done) => {
    const engine = new CommunicationEngine();

    engine.on('rf:change', (rfData) => {
      assert.strictEqual(rfData.state, RF_STATES.UNSTABLE);
      assert.strictEqual(rfData.signalPercent, 45);
      engine.stopMonitor();
      done();
    });

    engine.setProfile('MODERATE_INTERFERENCE');
  });

  it('should trigger failsafe when blackout exceeds delay threshold', (_, done) => {
    const engine = new CommunicationEngine();
    engine.setFailsafePolicy('RTH', 0.5); // Very short delay for testing

    engine.on('rf:failsafe_triggered', (data) => {
      assert.strictEqual(data.policy, 'RTH');
      assert.ok(parseFloat(data.blackoutDurationSec) >= 0.5);
      assert.ok(data.timestamp);
      engine.stopMonitor();
      done();
    });

    // Trigger complete loss — failsafe should fire after 0.5s
    engine.setProfile('COMPLETE_LOSS');
  });

  it('should reset to NORMAL state and clear failsafe flags', () => {
    const engine = new CommunicationEngine();

    engine.setProfile('COMPLETE_LOSS');
    engine.failsafeTriggered = true;
    engine.blackoutStartTime = Date.now();

    engine.reset();

    const m = engine.getMetrics();
    assert.strictEqual(m.state, RF_STATES.CONNECTED);
    assert.strictEqual(m.signalPercent, 100);
    assert.strictEqual(engine.failsafeTriggered, false);
    assert.strictEqual(engine.blackoutStartTime, null);

    engine.stopMonitor();
  });

  it('should fallback to NORMAL for unknown profile keys', () => {
    const engine = new CommunicationEngine();

    engine.setProfile('NONEXISTENT_PROFILE');
    const m = engine.getMetrics();
    assert.strictEqual(m.state, RF_STATES.CONNECTED);
    assert.strictEqual(m.signalPercent, 100);

    engine.stopMonitor();
  });
});

// --- Unit Tests for RecoveryEngine ---

describe('RecoveryEngine', () => {
  const { CommunicationEngine, RF_STATES } = require('../backend/simulation/communicationEngine');
  const RecoveryEngine = require('../backend/simulation/recoveryEngine');

  it('should initialize with empty recovery history', () => {
    const commEngine = new CommunicationEngine();
    const recEngine = new RecoveryEngine(commEngine);

    assert.deepStrictEqual(recEngine.getHistory(), []);
    assert.strictEqual(recEngine.getMTTRSeconds(), 0);

    commEngine.stopMonitor();
  });

  it('should log recovery events and calculate MTTR', () => {
    const commEngine = new CommunicationEngine();
    const recEngine = new RecoveryEngine(commEngine);

    // Manually log recovery events
    recEngine.logRecovery('RF_LINK', { recoveryDurationMs: 4800, blackoutDurationMs: 8000 });
    recEngine.logRecovery('RF_LINK', { recoveryDurationMs: 5200, blackoutDurationMs: 8000 });

    const history = recEngine.getHistory();
    assert.strictEqual(history.length, 2);
    assert.strictEqual(history[0].type, 'RF_LINK');
    assert.ok(history[0].id.startsWith('REC-'));

    // MTTR = (4800 + 5200) / 2 / 1000 = 5.00 seconds
    const mttr = recEngine.getMTTRSeconds();
    assert.strictEqual(mttr, 5.0);

    commEngine.stopMonitor();
  });

  it('should emit recovery:logged event when recovery is logged', (_, done) => {
    const commEngine = new CommunicationEngine();
    const recEngine = new RecoveryEngine(commEngine);

    recEngine.on('recovery:logged', (entry) => {
      assert.ok(entry.id);
      assert.strictEqual(entry.type, 'TEST_TYPE');
      assert.strictEqual(entry.durationMs, 3000);
      commEngine.stopMonitor();
      done();
    });

    recEngine.logRecovery('TEST_TYPE', { recoveryDurationMs: 3000, blackoutDurationMs: 5000 });
  });
});

// --- HTTP API Tests ---

describe('/api/rf HTTP Endpoint', () => {
  const { app } = require('../server');
  let testServer;
  const TEST_PORT = 3095;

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

  it('should return RF metrics with 200 status', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/rf`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        assert.ok(res.headers['content-type'].includes('application/json'));

        let body = '';
        res.on('data', (chunk) => body += chunk);
        res.on('end', () => {
          const data = JSON.parse(body);
          // Validate essential fields
          assert.ok(data.state, 'Response should have state');
          assert.strictEqual(typeof data.signalPercent, 'number');
          assert.strictEqual(typeof data.packetLossPercent, 'number');
          assert.strictEqual(typeof data.latencyMs, 'number');
          assert.strictEqual(typeof data.snrDb, 'number');
          assert.strictEqual(typeof data.noiseFloorDbm, 'number');
          assert.ok(data.failsafePolicy, 'Response should have failsafePolicy');
          assert.strictEqual(typeof data.failsafeDelaySec, 'number');
          resolve();
        });
      }).on('error', reject);
    });
  });
});
