/**
 * AEGIS-7 Phase G Test Suite: Emergency Defensive Self-Destruction Protocol
 * Verifies:
 * 1. Strict dual-failure criteria: Automatically triggers ONLY when BOTH 100% damage AND communication blackout occur.
 * 2. Single-condition safety: 100% damage with live comms engages EMERGENCY recovery landing, NOT self-destruct.
 * 3. Single-condition safety: Communication loss with healthy drone engages autonomous failsafe, NOT self-destruct.
 * 4. Manual operator self-destruct trigger with 10-second countdown lifecycle.
 * 5. Operator abort authority for manual self-destruct sequence.
 * 6. Dual-failure automatic self-destruct lock: cannot be aborted by operator.
 * 7. Detonation execution: State transitions to DESTROYED, zeroes velocity and altitude, stops telemetry, and logs to SQLite mission_summaries.
 * 8. REST API endpoints (/api/drone/self-destruct, /abort, /status) and full master reset restoration.
 */

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');

const { StateMachine, STATES } = require('../backend/simulation/stateMachine');
const TelemetryEngine = require('../backend/simulation/telemetryEngine');
const MissionEngine = require('../backend/simulation/missionEngine');
const { CommunicationEngine } = require('../backend/simulation/communicationEngine');
const { BatteryEngine } = require('../backend/simulation/batteryEngine');
const { DamageEngine } = require('../backend/simulation/damageEngine');
const { ThreatEngine } = require('../backend/simulation/threatEngine');
const dbService = require('../backend/database/dbService');
const { app } = require('../server');

const TEST_PORT = 3084;
let testServer = null;

function requestGet(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}${urlPath}`, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: body });
        }
      });
    }).on('error', reject);
  });
}

function requestPost(urlPath, payload = {}) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(payload);
    const req = http.request(`http://localhost:${TEST_PORT}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: body });
        }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

describe('AEGIS-7 Phase G: Emergency Defensive Self-Destruction Protocol Suite', () => {
  let stateMachine;
  let missionEngine;
  let threatEngine;
  let batteryEngine;
  let damageEngine;
  let telemetryEngine;
  let communicationEngine;

  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      if (testServer) {
        testServer.close(resolve);
      } else {
        resolve();
      }
    });
  });

  beforeEach(() => {
    stateMachine = new StateMachine(STATES.READY);
    missionEngine = new MissionEngine();
    threatEngine = new ThreatEngine();
    batteryEngine = new BatteryEngine(stateMachine);
    damageEngine = new DamageEngine(stateMachine, threatEngine);
    telemetryEngine = new TelemetryEngine(stateMachine, missionEngine, batteryEngine, damageEngine);
    communicationEngine = new CommunicationEngine(stateMachine, telemetryEngine);
    telemetryEngine.setCommunicationEngine(communicationEngine);
  });

  afterEach(() => {
    if (telemetryEngine) {
      telemetryEngine.pause();
      if (telemetryEngine.selfDestructTimer) {
        clearInterval(telemetryEngine.selfDestructTimer);
        telemetryEngine.selfDestructTimer = null;
      }
    }
    if (communicationEngine && typeof communicationEngine.stopMonitor === 'function') {
      communicationEngine.stopMonitor();
    }
  });

  it('1. Strictly enforces automatic dual-failure criteria: Triggers ONLY on 100% damage AND comms blackout', () => {
    // Platform starts nominal
    assert.strictEqual(telemetryEngine.selfDestruct.active, false);
    assert.strictEqual(stateMachine.getState(), STATES.READY);

    // Apply catastrophic 100% damage
    damageEngine.setDamage(100);
    assert.strictEqual(damageEngine.getOverallHealth(), 0);
    assert.strictEqual(damageEngine.getDamagePercent(), 100);

    // Sever simulated communications (DISCONNECTED / BLACKOUT)
    telemetryEngine.setRFProfile('LOST');
    assert.strictEqual(telemetryEngine.telemetry.rfLink.state, 'DISCONNECTED');

    let triggeredEvent = null;
    telemetryEngine.once('emergency:destruct_triggered', (data) => {
      triggeredEvent = data;
    });

    // Execute telemetry engine tick
    telemetryEngine.tick();

    // Verify automatic self-destruction initiated
    assert.strictEqual(telemetryEngine.selfDestruct.active, true);
    assert.strictEqual(telemetryEngine.selfDestruct.isManual, false);
    assert.strictEqual(telemetryEngine.selfDestruct.countdownSec, 10);
    assert.match(telemetryEngine.selfDestruct.reason, /CATASTROPHIC DAMAGE/i);
    assert.strictEqual(stateMachine.getState(), STATES.EMERGENCY_COUNTDOWN);
    assert.ok(triggeredEvent, 'Should emit emergency:destruct_triggered event');
    assert.strictEqual(triggeredEvent.countdownSec, 10);
    assert.strictEqual(triggeredEvent.isManual, false);
  });

  it('2. Single-condition safety: 100% damage with connected link engages EMERGENCY landing, NOT self-destruct', () => {
    // Apply 100% damage but keep communication profile NORMAL (CONNECTED)
    damageEngine.setDamage(100);
    telemetryEngine.setRFProfile('NORMAL');
    assert.strictEqual(telemetryEngine.telemetry.rfLink.state, 'CONNECTED');

    let destructTriggered = false;
    telemetryEngine.once('emergency:destruct_triggered', () => {
      destructTriggered = true;
    });

    // Execute tick
    telemetryEngine.tick();

    // Verify self-destruct was NOT triggered
    assert.strictEqual(telemetryEngine.selfDestruct.active, false);
    assert.strictEqual(destructTriggered, false);
    // Platform transitions to EMERGENCY state for emergency recovery landing
    assert.strictEqual(stateMachine.getState(), STATES.EMERGENCY);
  });

  it('3. Single-condition safety: Communication loss with healthy drone engages failsafe, NOT self-destruct', () => {
    // Keep drone 100% healthy (0% damage)
    damageEngine.repairAll();
    assert.strictEqual(damageEngine.getOverallHealth(), 100);

    // Blackout communications
    telemetryEngine.setRFProfile('LOST');
    assert.strictEqual(telemetryEngine.telemetry.rfLink.state, 'DISCONNECTED');

    let destructTriggered = false;
    telemetryEngine.once('emergency:destruct_triggered', () => {
      destructTriggered = true;
    });

    // Execute tick
    telemetryEngine.tick();

    // Verify self-destruct was NOT triggered
    assert.strictEqual(telemetryEngine.selfDestruct.active, false);
    assert.strictEqual(destructTriggered, false);
  });

  it('4. Operates manual operator self-destruct trigger with 10-second countdown lifecycle', () => {
    let tickCount = 0;
    telemetryEngine.on('emergency:destruct_tick', () => {
      tickCount++;
    });

    const res = telemetryEngine.initiateSelfDestruct('OPERATOR TEST TRIGGER', true);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.countdownSec, 10);
    assert.strictEqual(res.isManual, true);
    assert.strictEqual(stateMachine.getState(), STATES.EMERGENCY_COUNTDOWN);

    const status = telemetryEngine.getSelfDestructStatus();
    assert.strictEqual(status.active, true);
    assert.strictEqual(status.isManual, true);
    assert.strictEqual(status.countdownSec, 10);
  });

  it('5. Allows operator to successfully abort a manually triggered self-destruct countdown', () => {
    // Start manual self-destruct
    telemetryEngine.initiateSelfDestruct('OPERATOR TEST DRILL', true);
    assert.strictEqual(telemetryEngine.selfDestruct.active, true);

    let abortEventFired = false;
    telemetryEngine.once('emergency:destruct_aborted', (data) => {
      abortEventFired = true;
      assert.strictEqual(data.reason, 'OPERATOR_ABORT');
    });

    // Operator aborts
    const abortRes = telemetryEngine.abortSelfDestruct();
    assert.strictEqual(abortRes.success, true);
    assert.strictEqual(telemetryEngine.selfDestruct.active, false);
    assert.strictEqual(telemetryEngine.selfDestructTimer, null);
    assert.strictEqual(abortEventFired, true);

    // State machine restored from EMERGENCY_COUNTDOWN to CAUTION/READY
    assert.ok(stateMachine.getState() === STATES.CAUTION || stateMachine.getState() === STATES.READY);
  });

  it('6. Rejects abort request when self-destruct was triggered by automatic dual failure', () => {
    // Trigger automatic self-destruction
    damageEngine.setDamage(100);
    telemetryEngine.setRFProfile('LOST');
    telemetryEngine.tick();

    assert.strictEqual(telemetryEngine.selfDestruct.active, true);
    assert.strictEqual(telemetryEngine.selfDestruct.isManual, false);

    // Operator attempts to abort automatic dual-failure sequence
    const abortRes = telemetryEngine.abortSelfDestruct();
    assert.strictEqual(abortRes.success, false);
    assert.match(abortRes.error, /cannot be aborted/i);

    // Countdown remains strictly active
    assert.strictEqual(telemetryEngine.selfDestruct.active, true);
    assert.strictEqual(stateMachine.getState(), STATES.EMERGENCY_COUNTDOWN);
  });

  it('7. Detonation execution: Transitions to DESTROYED, zeroes speed and altitude, stops telemetry, and saves mission summary in SQLite', () => {
    // Drone in flight at 45m altitude and 12 m/s speed
    telemetryEngine.telemetry.position.altMeters = 45.0;
    telemetryEngine.telemetry.speedMps = 12.0;
    telemetryEngine.start();
    assert.strictEqual(telemetryEngine.isRunning, true);

    let detonatedEvent = null;
    telemetryEngine.once('emergency:destruct_detonated', (data) => {
      detonatedEvent = data;
    });

    // Arm and trigger detonation
    telemetryEngine.initiateSelfDestruct('FINAL TEST DETONATION', true);
    telemetryEngine.executeSelfDestructDetonation();

    // Verify platform state
    assert.strictEqual(stateMachine.getState(), STATES.DESTROYED);
    assert.strictEqual(telemetryEngine.telemetry.speedMps, 0.0);
    assert.strictEqual(telemetryEngine.telemetry.climbRateMps, 0.0);
    assert.strictEqual(telemetryEngine.telemetry.position.altMeters, 0.0);
    assert.strictEqual(telemetryEngine.isRunning, false);
    assert.strictEqual(telemetryEngine.selfDestruct.detonated, true);
    assert.ok(detonatedEvent, 'Should emit emergency:destruct_detonated');

    // Verify SQLite mission_summaries table record
    const summaries = dbService.getRecentMissionSummaries(5);
    assert.ok(summaries.length > 0, 'Should record mission summary in SQLite DB');
    const latest = summaries[0];
    assert.strictEqual(latest.final_state, 'DESTROYED');
    assert.strictEqual(latest.result, 'SELF_DESTRUCTED');
  });

  it('8. REST API: /api/drone/self-destruct, /abort, and /status endpoints operate correctly', async () => {
    // 1. Trigger manual self-destruct via REST API
    const postRes = await requestPost('/api/drone/self-destruct', { reason: 'API INTEGRATION TEST' });
    assert.strictEqual(postRes.status, 200);
    assert.strictEqual(postRes.body.success, true);
    assert.strictEqual(postRes.body.countdownSec, 10);
    assert.strictEqual(postRes.body.isManual, true);

    // 2. Query status via GET /api/drone/self-destruct/status
    const statusRes = await requestGet('/api/drone/self-destruct/status');
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusRes.body.active, true);
    assert.strictEqual(statusRes.body.isManual, true);

    // 3. Abort via POST /api/drone/self-destruct/abort
    const abortRes = await requestPost('/api/drone/self-destruct/abort');
    assert.strictEqual(abortRes.status, 200);
    assert.strictEqual(abortRes.body.success, true);

    // 4. Query status again to confirm aborted
    const statusAfter = await requestGet('/api/drone/self-destruct/status');
    assert.strictEqual(statusAfter.status, 200);
    assert.strictEqual(statusAfter.body.active, false);

    // 5. System Reset restores platform cleanly
    const resetRes = await requestPost('/api/system/reset');
    assert.strictEqual(resetRes.status, 200);
    assert.strictEqual(resetRes.body.success, true);
  });
});
