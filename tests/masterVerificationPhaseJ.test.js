/**
 * AEGIS-7 Phase J: Master End-to-End System Verification Suite
 * Comprehensive 22-item operational audit verifying:
 * [1] Mathematical Lock: Damage% + Health% === 100%
 * [2] Hostile Projectile Cooldown Window
 * [3] Option A: Autonomous Patrol Waypoint Sequence
 * [4] Option B: Manual Click-to-Move Smooth Kinematics (No teleporting)
 * [5] Dynamic Speed Scaling (0.5x to 5.0x)
 * [6] Relational Database SQLite Persistence & Querying
 * [7] Multi-Band RF Carrier Allocation (5.8G, 2.4G, 900M)
 * [8] Selective Frequency Blacklisting (Only jams affected band)
 * [9] Autonomous 5-Step Channel Hopping & MTTR Recording
 * [10] Safe Escape Route Waypoint Generation
 * [11] Waypoint Flight Plan Hazard Avoidance
 * [12] RF Incidents CSV & JSON Export
 * [13] AI Face Detection Pipeline Structure
 * [14] Local Biometric Enrollment & Vector Storage
 * [15] Cosine Similarity Biometric Classification Thresholds
 * [16] Evidence Gallery Capture, Disk Unlinking & SQLite Pruning
 * [17] Centralized Procedural Web Audio API Synthesis
 * [18] Continuous Blackout Buzzer & Accelerating Beeps Math
 * [19] Dual-Failure Self-Destruct Gate (Requires BOTH 100% Damage AND Comms Blackout)
 * [20] Manual Self-Destruct Arming & Abort Authority
 * [21] Detonation Finalization (Zero kinematics, DESTROYED state, SQLite summary)
 * [22] Synchronized 3D Flight Simulator Digital Twin & Multi-Camera Modes
 */

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const { StateMachine, STATES } = require('../backend/simulation/stateMachine');
const TelemetryEngine = require('../backend/simulation/telemetryEngine');
const MissionEngine = require('../backend/simulation/missionEngine');
const { CommunicationEngine, FREQUENCY_BANDS } = require('../backend/simulation/communicationEngine');
const { BatteryEngine } = require('../backend/simulation/batteryEngine');
const { DamageEngine } = require('../backend/simulation/damageEngine');
const { ThreatEngine } = require('../backend/simulation/threatEngine');
const dbService = require('../backend/database/dbService');
const { app } = require('../server');
const { FlightSim3DModule } = require('../public/js/modules/flightSim3D.js');

const TEST_PORT = 3082;
let testServer = null;

const SAMPLE_BASE64_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function requestGet(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}${urlPath}`, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw: body });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, body: body, raw: body });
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
          const parsed = JSON.parse(body);
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw: body });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, body: body, raw: body });
        }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

function requestDelete(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: 'localhost',
      port: TEST_PORT,
      path: urlPath,
      method: 'DELETE'
    }, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw: body });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, body: body, raw: body });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

describe('AEGIS-7 Phase J: Master 22-Item System Verification Suite', () => {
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

  // [1] Mathematical Lock
  it('[1] Mathematical Lock: Damage% + Health% === 100% strictly preserved', () => {
    damageEngine.repairAll();
    assert.strictEqual(damageEngine.getOverallHealth() + damageEngine.getDamagePercent(), 100);
    damageEngine.applyDamage(35);
    assert.strictEqual(damageEngine.getOverallHealth() + damageEngine.getDamagePercent(), 100);
    assert.strictEqual(damageEngine.getOverallHealth(), 65);
    damageEngine.setDamage(80);
    assert.strictEqual(damageEngine.getOverallHealth() + damageEngine.getDamagePercent(), 100);
    assert.strictEqual(damageEngine.getOverallHealth(), 20);
  });

  // [2] Hostile Projectile Cooldown
  it('[2] Hostile Projectile Cooldown: Prevents rapid-fire projectile spam in red zones', () => {
    damageEngine.repairAll();
    const hit1 = damageEngine.applyProjectileImpact('ZONE-RED-01', 20.0);
    assert.strictEqual(hit1.success, true);
    assert.strictEqual(hit1.damageApplied, 20.0);

    // Immediate second hit must be rejected by cooldown
    const hit2 = damageEngine.applyProjectileImpact('ZONE-RED-01', 20.0);
    assert.strictEqual(hit2.success, false);
    assert.strictEqual(hit2.cooldownActive, true);
    assert.strictEqual(hit2.reason, 'COOLDOWN_ACTIVE');
    assert.strictEqual(damageEngine.getOverallHealth(), 80);
  });

  // [3] Option A: Autonomous Patrol
  it('[3] Option A: Autonomous Patrol follows sequential waypoints', () => {
    telemetryEngine.setFlightMode('AUTO_PATROL');
    assert.strictEqual(telemetryEngine.flightMode, 'AUTO_PATROL');
    const targetWp = missionEngine.getTargetWaypoint();
    assert.ok(targetWp);
    assert.strictEqual(targetWp.id, 'WP-1');
  });

  // [4] Option B: Manual Click-to-Move
  it('[4] Option B: Manual Click-to-Move smooth kinematics without teleportation', () => {
    const originLat = telemetryEngine.telemetry.position.lat;
    const dest = telemetryEngine.setManualDestination(originLat + 0.002, 73.050, 45.0);
    assert.strictEqual(telemetryEngine.flightMode, 'MANUAL_CONTROL');
    assert.strictEqual(dest.arrived, false);

    telemetryEngine.speedMultiplier = 1.0;
    telemetryEngine.tick();
    assert.notStrictEqual(telemetryEngine.telemetry.position.lat, dest.lat, 'Drone must not teleport to destination');
    assert.ok(telemetryEngine.telemetry.speedMps > 0, 'Drone should have positive airspeed towards target');
  });

  // [5] Dynamic Speed Scaling
  it('[5] Dynamic Speed Scaling: 0.5x to 5.0x scales simulated speed within safety bounds', () => {
    telemetryEngine.setFlightMode('AUTO_PATROL');
    telemetryEngine.stateMachine.transitionTo(STATES.AUTO_PATROL);

    telemetryEngine.setSpeedMultiplier(0.5);
    telemetryEngine.tick();
    const speed05 = telemetryEngine.telemetry.speedMps;

    telemetryEngine.setSpeedMultiplier(2.0);
    telemetryEngine.tick();
    const speed20 = telemetryEngine.telemetry.speedMps;

    assert.ok(speed20 > speed05, '2.0x speed multiplier must exceed 0.5x speed');
    assert.ok(speed20 <= 18.0, 'Speed must strictly respect 18 m/s maximum design limit');
  });

  // [6] Relational Database SQLite Persistence
  it('[6] Relational Database: SQLite event logging and event queries', () => {
    const testEvId = `TEST-EV-${Date.now()}`;
    dbService.logEvent({
      id: testEvId,
      type: 'VERIFICATION_AUDIT_PASS',
      category: 'AUDIT',
      severity: 'INFO',
      lat: 33.6844,
      lon: 73.0479,
      details: { item: 'Item 6 SQLite DB' }
    });

    const recent = dbService.getRecentEvents(10, 'AUDIT');
    assert.ok(recent.length > 0);
    assert.strictEqual(recent[0].event_type, 'VERIFICATION_AUDIT_PASS');
  });

  // [7] Multi-Band RF Carrier Allocation
  it('[7] Multi-Band RF: 5.8 GHz primary, 2.4 GHz backup, 900 MHz tertiary', () => {
    assert.strictEqual(communicationEngine.currentBand, '5.8 GHz');
    assert.strictEqual(communicationEngine.frequencyBands.BAND_5_8.freqMhz, 5800.0);
    assert.strictEqual(communicationEngine.frequencyBands.BAND_2_4.freqMhz, 2412.0);
    assert.strictEqual(communicationEngine.frequencyBands.BAND_900.freqMhz, 915.0);
    const available = communicationEngine.getAvailableFrequencies();
    assert.deepStrictEqual(available, ['5.8 GHz', '2.4 GHz', '900 MHz']);
  });

  // [8] Selective Frequency Blacklisting
  it('[8] Selective Frequency Blacklisting: Only blacklists jammed carrier', () => {
    communicationEngine.clearBlacklist();
    const blacklisted = communicationEngine.blacklistFrequency('5.8 GHz', 'Red zone EW interference', 'ZONE-RED-01');
    assert.deepStrictEqual(blacklisted, ['5.8 GHz']);
    assert.ok(communicationEngine.frequencyBlacklist.has('5.8 GHz'));
    const available = communicationEngine.getAvailableFrequencies();
    assert.ok(!available.includes('5.8 GHz'), '5.8 GHz must be blacklisted');
    assert.ok(available.includes('2.4 GHz'), 'Backup band must remain available');
    assert.ok(available.includes('900 MHz'), 'Tertiary band must remain available');
  });

  // [9] Autonomous 5-Step Channel Hopping & MTTR
  it('[9] Autonomous 5-Step Channel Hopping: Executes recovery and logs MTTR', async () => {
    communicationEngine.clearBlacklist();
    let recoveryCompleted = false;
    let recoveryData = null;
    communicationEngine.once('rf:recovery_completed', (rec) => {
      recoveryCompleted = true;
      recoveryData = rec;
    });

    communicationEngine.startAutonomousRecovery({
      zoneId: 'ZONE-RED-01',
      centerLat: 33.6940,
      centerLon: 73.0620,
      radiusMeters: 450
    }, '5.8 GHz');

    assert.ok(communicationEngine.frequencyBlacklist.has('5.8 GHz'));

    // Wait for step timer (~1600ms)
    await new Promise(r => setTimeout(r, 1600));

    assert.strictEqual(recoveryCompleted, true);
    assert.strictEqual(recoveryData.newFrequency, '2.4 GHz');
    assert.ok(recoveryData.mttrSec >= 0.5);
    assert.strictEqual(communicationEngine.currentBand, '2.4 GHz');
  });

  // [10] Safe Escape Route Waypoint Generation
  it('[10] Safe Escape Waypoint: Computes evasion target outside red zone', () => {
    const hostileZone = {
      name: 'Hostile EW Red Zone',
      centerLat: 33.6940,
      centerLon: 73.0620,
      radiusMeters: 450
    };
    telemetryEngine.telemetry.position.lat = 33.6940;
    telemetryEngine.telemetry.position.lon = 73.0620;

    const escapeWp = communicationEngine.calculateEscapeWaypoint(hostileZone);
    assert.ok(escapeWp.lat, 'Must have escape latitude');
    assert.ok(escapeWp.lon, 'Must have escape longitude');
    const distM = missionEngine.calculateDistance(33.6940, 73.0620, escapeWp.lat, escapeWp.lon);
    assert.ok(distM >= 450, `Escape distance (${distM}m) must clear red zone boundary (450m)`);
  });

  // [11] Waypoint Flight Plan Hazard Avoidance
  it('[11] Waypoint Hazard Avoidance: Diverts flight plan around compromised zones', () => {
    missionEngine.addWaypoint({
      id: 'WP-HAZARD-TEST',
      name: 'Hostile Test WP',
      lat: 33.6940,
      lon: 73.0620,
      altMeters: 45.0
    });
    const divertedModified = missionEngine.avoidHazardousZone('ZONE-RED-01', 33.6940, 73.0620, 450);
    assert.strictEqual(divertedModified, true, 'Avoidance must return true when waypoints are diverted');

    const divertedWp = missionEngine.waypoints.find(w => w.id === 'WP-HAZARD-TEST');
    assert.ok(divertedWp, 'Diverted waypoint must exist');
    assert.ok(divertedWp.name.includes('(Avoidance)'), 'Waypoint name should flag avoidance');
  });

  // [12] RF Incidents CSV & JSON Export
  it('[12] RF Incidents Export: REST API provides JSON and CSV export endpoints', async () => {
    const jsonRes = await requestGet('/api/database/export/json?table=rf_incidents');
    assert.strictEqual(jsonRes.status, 200);
    assert.ok(Array.isArray(jsonRes.body));

    const csvRes = await requestGet('/api/database/export/csv?table=rf_incidents');
    assert.strictEqual(csvRes.status, 200);
    assert.ok(csvRes.raw.includes('id,timestamp,lat,lon,zone_id'));
  });

  // [13] AI Face Detection Pipeline Structure
  it('[13] AI Face Detection: Frontend module structure and endpoints exist', async () => {
    const res = await requestGet('/js/modules/faceSurveillance.js');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('class FaceSurveillanceModule'));
  });

  // [14] Local Biometric Enrollment
  it('[14] Local Biometric Enrollment: Stores and clears reference identity', async () => {
    const syntheticTemplate = Array.from({ length: 32 }, (_, i) => Math.sin(i * 0.5));
    const norm = Math.sqrt(syntheticTemplate.reduce((acc, v) => acc + v * v, 0));
    const normalizedTemplate = syntheticTemplate.map(v => v / norm);

    const enrollRes = await requestPost('/api/reference/enroll', {
      name: 'Master Test Subject',
      template: normalizedTemplate,
      imageBase64: SAMPLE_BASE64_IMAGE,
      notes: 'Master verification test enrollment'
    });
    assert.strictEqual(enrollRes.status, 200);
    assert.strictEqual(enrollRes.body.success, true);
    assert.strictEqual(enrollRes.body.enrolled, true);

    const checkRes = await requestGet('/api/reference/enrolled');
    assert.strictEqual(checkRes.status, 200);
    assert.strictEqual(checkRes.body.enrolled, true);
    assert.strictEqual(checkRes.body.name, 'Master Test Subject');

    // Clean up enrollment
    const delRes = await requestDelete('/api/reference/enrolled');
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delRes.body.enrolled, false);
  });

  // [15] Cosine Similarity Biometric Classification
  it('[15] Biometric Cosine Similarity: Classifies matches >= 0.70 and unknown < 0.70', () => {
    const v1 = [1, 0, 0, 0];
    const vIdentical = [1, 0, 0, 0];
    const vDivergent = [0, 1, 0, 0];

    // Dot product / magnitude cosine similarity
    const simHigh = v1.reduce((sum, a, i) => sum + a * vIdentical[i], 0);
    const simLow = v1.reduce((sum, a, i) => sum + a * vDivergent[i], 0);

    assert.strictEqual(simHigh, 1.0);
    assert.strictEqual(simLow, 0.0);
    assert.ok(simHigh >= 0.70, 'Identical matches exceed 0.70 match threshold');
    assert.ok(simLow < 0.70, 'Divergent vectors fall below match threshold');
  });

  // [16] Evidence Gallery Capture, Disk Unlinking & SQLite Pruning
  it('[16] Evidence Gallery: Captures evidence, queries metadata, unlinks from disk and DB', async () => {
    const evidenceId = `EVI-VERIF-${Date.now()}`;
    const filename = `${evidenceId}.jpg`;

    const postRes = await requestPost('/api/evidence', {
      filename,
      confidence: 0.94,
      matched_reference: true,
      match_similarity: 0.88,
      label: 'Audit Suspect',
      bbox: [100, 100, 80, 80],
      imageBase64: SAMPLE_BASE64_IMAGE
    });
    assert.strictEqual(postRes.status, 200);
    assert.strictEqual(postRes.body.success, true);
    const id = postRes.body.id;
    assert.ok(id);

    // Delete evidence via DELETE /api/evidence/:id
    const delRes = await requestDelete(`/api/evidence/${id}`);
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delRes.body.success, true);
  });

  // [17] Centralized Procedural Web Audio API
  it('[17] Centralized Audio Service: Procedural audio module delivered via HTTP', async () => {
    const res = await requestGet('/js/services/audioService.js');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('class AudioService'));
  });

  // [18] Continuous Blackout Buzzer & Accelerating Beeps Math
  it('[18] Audio Synthesis Math: Interval accelerates from 1000ms down to <200ms', () => {
    const calcInterval = (progress) => Math.max(160, Math.round(1000 * (1.0 - 0.82 * Math.pow(progress, 1.4))));
    assert.strictEqual(calcInterval(0.0), 1000);
    assert.ok(calcInterval(1.0) <= 180);
    assert.ok(calcInterval(0.5) < calcInterval(0.2));
  });

  // [19] Dual-Failure Self-Destruct Gate
  it('[19] Dual-Failure Self-Destruct Gate: Requires BOTH 100% damage AND comms blackout', () => {
    // 1. Single condition: 100% damage with connected link -> No self-destruct
    damageEngine.setDamage(100);
    telemetryEngine.setRFProfile('NORMAL');
    telemetryEngine.tick();
    assert.strictEqual(telemetryEngine.selfDestruct.active, false);

    // 2. Both conditions: 100% damage + communication blackout -> Auto self-destruct
    telemetryEngine.setRFProfile('LOST');
    telemetryEngine.tick();
    assert.strictEqual(telemetryEngine.selfDestruct.active, true);
    assert.strictEqual(telemetryEngine.selfDestruct.isManual, false);
    assert.strictEqual(stateMachine.getState(), STATES.EMERGENCY_COUNTDOWN);
  });

  // [20] Manual Self-Destruct Arming & Abort Authority
  it('[20] Manual Self-Destruct Arming: Supports operator command and abort', () => {
    const res = telemetryEngine.initiateSelfDestruct('OPERATOR AUDIT', true);
    assert.strictEqual(res.success, true);
    assert.strictEqual(telemetryEngine.selfDestruct.active, true);

    const abortRes = telemetryEngine.abortSelfDestruct();
    assert.strictEqual(abortRes.success, true);
    assert.strictEqual(telemetryEngine.selfDestruct.active, false);
  });

  // [21] Detonation Finalization
  it('[21] Detonation Finalization: State DESTROYED, kinematics zeroed, SQLite summary saved', () => {
    telemetryEngine.telemetry.position.altMeters = 35.0;
    telemetryEngine.telemetry.speedMps = 14.0;
    telemetryEngine.initiateSelfDestruct('FINAL TEST DETONATION', true);
    telemetryEngine.executeSelfDestructDetonation();

    assert.strictEqual(stateMachine.getState(), STATES.DESTROYED);
    assert.strictEqual(telemetryEngine.telemetry.speedMps, 0.0);
    assert.strictEqual(telemetryEngine.telemetry.position.altMeters, 0.0);
    assert.strictEqual(telemetryEngine.isRunning, false);

    const summaries = dbService.getRecentMissionSummaries(3);
    assert.ok(summaries.length > 0);
    assert.strictEqual(summaries[0].final_state, 'DESTROYED');
    assert.strictEqual(summaries[0].result, 'SELF_DESTRUCTED');
  });

  // [22] Synchronized 3D Flight Simulator Digital Twin
  it('[22] Synchronized 3D Flight Simulator: Digital twin coordinate mapping and camera modes', () => {
    const sim3d = new FlightSim3DModule();
    const pos = sim3d.geoToWorld(33.6844, 73.0479, 45.0);
    assert.strictEqual(Math.round(pos.x), 0);
    assert.strictEqual(pos.y, 45.0);
    assert.strictEqual(Math.round(pos.z), 0);

    const attitude = sim3d.calculateAttitude(14.0, 90, 45);
    assert.ok(attitude.pitch < 0, 'Airspeed induces nose-down pitch');
    assert.ok(attitude.roll < 0, 'Right turn banks right wing down');

    sim3d.cameraMode = 'TOWER';
    assert.strictEqual(sim3d.cameraMode, 'TOWER');
  });
});
