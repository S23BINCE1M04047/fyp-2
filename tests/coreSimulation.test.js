/**
 * AEGIS-7 Core Simulation & Mathematical Integrity Test Suite
 * Validates:
 * - Dual flight modes: Option A (Auto Patrol) vs Option B (Manual Click-to-Move)
 * - Smooth kinematic displacement without coordinate teleportation
 * - Dynamic speed multiplier scaling (0.5x to 5.0x)
 * - Mathematical damage & health complementarity (Damage = 100 - Health)
 * - Projectile threat impact simulation with 5-second cooldown
 * - SQLite relational persistence for simulation events and exports
 * - Flight control & zone REST endpoints
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

describe('AEGIS-7 Phase B: Core Simulation, Kinematics & Relational DB Suite', () => {
  const TEST_PORT = 3088;
  const {
    app,
    stateMachine,
    telemetryEngine,
    damageEngine,
    missionEngine,
    communicationEngine
  } = require('../server');
  const dbService = require('../backend/database/dbService');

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
      if (communicationEngine && typeof communicationEngine.stopMonitor === 'function') {
        communicationEngine.stopMonitor();
      }
      testServer.close(resolve);
    });
  });

  it('1. Enforces strict mathematical complementarity: Damage% + Health% === 100%', () => {
    damageEngine.repairAll();
    assert.strictEqual(damageEngine.getOverallHealth(), 100);
    assert.strictEqual(damageEngine.getDamagePercent(), 0);

    // Apply 25% damage
    damageEngine.applyDamage(25);
    assert.strictEqual(damageEngine.getOverallHealth(), 75);
    assert.strictEqual(damageEngine.getDamagePercent(), 25);
    assert.strictEqual(damageEngine.getOverallHealth() + damageEngine.getDamagePercent(), 100);

    // Set damage directly to 60%
    damageEngine.setDamage(60);
    assert.strictEqual(damageEngine.getOverallHealth(), 40);
    assert.strictEqual(damageEngine.getDamagePercent(), 60);
    assert.strictEqual(damageEngine.getOverallHealth() + damageEngine.getDamagePercent(), 100);

    // Reset back to nominal 100% health
    damageEngine.repairAll();
    assert.strictEqual(damageEngine.getOverallHealth(), 100);
    assert.strictEqual(damageEngine.getDamagePercent(), 0);
  });

  it('2. Enforces projectile impact cooldown to prevent multiple impacts per frame', () => {
    damageEngine.repairAll();
    damageEngine.lastProjectileImpactTime = 0; // Clear cooldown

    // First impact should succeed
    const res1 = damageEngine.applyProjectileImpact('ZONE-RED-01', 20.0);
    assert.strictEqual(res1.success, true);
    assert.strictEqual(res1.damageApplied, 20.0);
    assert.strictEqual(res1.damagePercent, 20.0);
    assert.strictEqual(res1.healthPercent, 80.0);

    // Second impact immediately after (< 5000ms) must be rejected by cooldown
    const res2 = damageEngine.applyProjectileImpact('ZONE-RED-01', 20.0);
    assert.strictEqual(res2.success, false);
    assert.strictEqual(res2.reason, 'COOLDOWN_ACTIVE');
    assert.strictEqual(damageEngine.getDamagePercent(), 20.0); // Unchanged

    damageEngine.repairAll();
  });

  it('3. Operates Option A: Autonomous Patrol Mode through sequential waypoints', () => {
    telemetryEngine.reset();
    telemetryEngine.setFlightMode('AUTO_PATROL');
    assert.strictEqual(telemetryEngine.flightMode, 'AUTO_PATROL');

    const telem = telemetryEngine.getTelemetry();
    assert.strictEqual(telem.flightMode, 'AUTO_PATROL');
    assert.ok(telem.targetWaypoint !== null);
  });

  it('4. Operates Option B: Manual Click-to-Move navigation with non-teleporting smooth kinematics', () => {
    telemetryEngine.reset();
    const startLat = telemetryEngine.telemetry.position.lat;
    const startLon = telemetryEngine.telemetry.position.lon;

    // Set a manual destination ~500 meters away
    const targetLat = startLat + 0.003;
    const targetLon = startLon + 0.003;
    const dest = telemetryEngine.setManualDestination(targetLat, targetLon, 45.0);

    assert.strictEqual(telemetryEngine.flightMode, 'MANUAL_CONTROL');
    assert.strictEqual(dest.arrived, false);
    assert.strictEqual(dest.lat, targetLat);

    // Run 5 kinematic physics ticks
    for (let i = 0; i < 5; i++) {
      telemetryEngine.tick();
    }

    const telem = telemetryEngine.getTelemetry();
    // Drone MUST move toward target but MUST NOT teleport immediately to destination
    assert.notStrictEqual(telem.position.lat, startLat, 'Drone should have moved from start latitude');
    assert.notStrictEqual(telem.position.lat, targetLat, 'Drone must NOT immediately teleport to target latitude');
    assert.ok(telem.speedMps > 0, 'Speed must be positive while traveling to manual destination');
  });

  it('5. Dynamically scales flight speed with speed multiplier (0.5x to 5.0x)', () => {
    telemetryEngine.setFlightMode('AUTO_PATROL');
    telemetryEngine.setSpeedMultiplier(0.5);
    assert.strictEqual(telemetryEngine.speedMultiplier, 0.5);
    telemetryEngine.tick();
    const speedHalf = telemetryEngine.telemetry.speedMps;

    telemetryEngine.setSpeedMultiplier(2.0);
    assert.strictEqual(telemetryEngine.speedMultiplier, 2.0);
    telemetryEngine.tick();
    const speedDouble = telemetryEngine.telemetry.speedMps;

    assert.ok(speedDouble > speedHalf, '2.0x speed should be substantially higher than 0.5x speed');

    // Restore to 1.0x
    telemetryEngine.setSpeedMultiplier(1.0);
    assert.strictEqual(telemetryEngine.speedMultiplier, 1.0);
  });

  it('6. Records and exports simulation events in SQLite relational database', () => {
    const testId = `TEST-EVT-${Date.now()}`;
    const loggedId = dbService.logEvent({
      id: testId,
      type: 'SIMULATION_TEST',
      category: 'TEST',
      severity: 'INFO',
      lat: 33.6844,
      lon: 73.0479,
      details: { test: true }
    });

    assert.strictEqual(loggedId, testId);

    const recent = dbService.getRecentEvents(10, 'TEST');
    assert.ok(recent.length >= 1);
    assert.strictEqual(recent[0].id, testId);

    const jsonExport = dbService.exportTableJSON('events');
    assert.ok(Array.isArray(jsonExport));
    assert.ok(jsonExport.length >= 1);

    const csvExport = dbService.exportTableCSV('events');
    assert.ok(typeof csvExport === 'string');
    assert.ok(csvExport.includes('event_type'));
    assert.ok(csvExport.includes('SIMULATION_TEST'));
  });

  it('7. REST API: /api/zones returns defined geofences and active status', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/zones`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const data = JSON.parse(body);
          assert.ok(Array.isArray(data.zones));
          assert.ok(data.zones.length >= 3);
          const safeZone = data.zones.find(z => z.type === 'SAFE');
          const redZone = data.zones.find(z => z.type === 'RED' || z.type === 'RESTRICTED');
          assert.ok(safeZone, 'SAFE zone should be defined');
          assert.ok(redZone, 'RED zone should be defined');
          resolve();
        });
      }).on('error', reject);
    });
  });

  it('8. REST API: Controls flight mode and speed via POST endpoints', () => {
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify({ multiplier: 1.5 });
      const req = http.request({
        hostname: 'localhost',
        port: TEST_PORT,
        path: '/api/drone/speed',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const resp = JSON.parse(body);
          assert.strictEqual(resp.success, true);
          assert.strictEqual(resp.multiplier, 1.5);
          resolve();
        });
      });
      req.on('error', reject);
      req.write(postData);
      req.end();
    });
  });
});
