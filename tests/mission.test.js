/**
 * AEGIS-7 Mission Navigation & Waypoint Engine Unit Tests
 * Tests waypoint CRUD operations, distance/bearing math, patrol loop advance, and geofences.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { app } = require('../server');
const MissionEngine = require('../backend/simulation/missionEngine');
const missionConfig = require('../config/missionConfig');

const TEST_PORT = 3096;
let testServer;

before((t, done) => {
  testServer = http.createServer(app);
  testServer.listen(TEST_PORT, done);
});

after((t, done) => {
  testServer.close(done);
});

function httpGetJson(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}${urlPath}`, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          body: JSON.parse(data)
        });
      });
    }).on('error', reject);
  });
}

test('Mission Engine: Initialized with default waypoints and Islamabad home base', () => {
  const engine = new MissionEngine();
  const info = engine.getMissionInfo();

  assert.strictEqual(info.missionId, 'MSN-701-PATROL');
  assert.strictEqual(info.homeBase.id, 'WP-0');
  assert.strictEqual(info.waypoints.length, missionConfig.defaultWaypoints.length);
  assert.ok(info.geofenceZones.length >= 3);
});

test('Mission Engine: Add and Remove custom waypoints', () => {
  const engine = new MissionEngine();
  const initialCount = engine.waypoints.length;

  // Add Custom Waypoint
  const added = engine.addWaypoint({
    name: 'Radar Ridge',
    lat: 33.6990,
    lon: 73.0550,
    altMeters: 50.0
  });

  assert.strictEqual(engine.waypoints.length, initialCount + 1);
  assert.strictEqual(added.name, 'Radar Ridge');
  assert.strictEqual(added.lat, 33.6990);

  // Remove Custom Waypoint
  const removed = engine.removeWaypoint(added.id);
  assert.strictEqual(removed, true);
  assert.strictEqual(engine.waypoints.length, initialCount);
});

test('Mission Engine: Haversine distance and bearing calculation', () => {
  const engine = new MissionEngine();
  const baseLat = 33.6844;
  const baseLon = 73.0479;
  
  // Point due North ~ 1000m
  const northLat = 33.6934;
  const northLon = 73.0479;

  const dist = engine.calculateDistanceMeters(baseLat, baseLon, northLat, northLon);
  assert.ok(dist > 900 && dist < 1100, `Expected ~1000m, got ${dist}m`);

  const bearing = engine.calculateBearingDeg(baseLat, baseLon, northLat, northLon);
  assert.strictEqual(bearing, 0, `Expected 0° (North), got ${bearing}°`);
});

test('Mission Engine: Waypoint arrival detection and patrol advance', () => {
  const engine = new MissionEngine();
  const target = engine.getTargetWaypoint();
  assert.ok(target);

  let reachedEventFired = false;
  engine.on('waypoint:reached', (ev) => {
    reachedEventFired = true;
    assert.strictEqual(ev.waypoint.id, target.id);
  });

  // Check arrival at exact waypoint coordinates
  const arrived = engine.checkWaypointArrival(target.lat, target.lon);
  assert.strictEqual(arrived, true);
  assert.strictEqual(reachedEventFired, true);

  // Waypoint should have advanced
  const nextTarget = engine.getTargetWaypoint();
  assert.notStrictEqual(nextTarget.id, target.id);
});

test('Mission Engine: Route Profile Switching', () => {
  const engine = new MissionEngine();

  // Switch to Eastern Reconnaissance
  engine.setRoute('EAST_RECON');
  assert.strictEqual(engine.activeRouteId, 'EAST_RECON');
  assert.strictEqual(engine.waypoints.length, 2);

  // Switch to Base Tight Orbit
  engine.setRoute('BASE_SURVEILLANCE');
  assert.strictEqual(engine.activeRouteId, 'BASE_SURVEILLANCE');
  assert.strictEqual(engine.waypoints.length, 3);
});

test('HTTP GET /api/mission returns complete flight plan and geofences', async () => {
  const res = await httpGetJson('/api/mission');
  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.body.missionId);
  assert.ok(Array.isArray(res.body.waypoints));
  assert.ok(Array.isArray(res.body.geofenceZones));
  assert.ok(res.body.waypoints.length >= 2);
});
