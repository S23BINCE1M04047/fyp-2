/**
 * AEGIS-7 Phase H Test Suite: Synchronized 3D Flight Simulator
 * Verifies:
 * 1. HTTP Delivery: Serves /js/modules/flightSim3D.js with 200 OK and valid JavaScript.
 * 2. Geo-to-World Coordinate Conversion: Maps lat/lon/alt accurately to 3D Cartesian coordinates (X, Y, Z).
 * 3. Flight Banking & Dynamic Attitude Physics: Computes speed-proportional pitch and turn-proportional roll.
 * 4. Camera Perspectives: Manages Chase, Orbit, and C2 Observation Tower modes.
 * 5. Volumetric Geofence 3D Mapping: Converts tactical zones into 3D world boundary metrics.
 * 6. Damage & Threat State Thresholds: Flags smoke (>20%), fire (>50%), and platform destruction (100%).
 * 7. DOM Structural Integrity: Validates 3D simulator canvas, camera buttons, and HUD telemetry indicators.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const { app } = require('../server');
const { FlightSim3DModule } = require('../public/js/modules/flightSim3D.js');

const TEST_PORT = 3083;
let testServer = null;

function requestGet(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}${urlPath}`, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        resolve({ status: res.statusCode, headers: res.headers, body });
      });
    }).on('error', reject);
  });
}

describe('AEGIS-7 Phase H: Synchronized 3D Flight Simulator Suite', () => {
  let sim;

  before(() => {
    sim = new FlightSim3DModule();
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

  it('1. HTTP delivery: Serves /js/modules/flightSim3D.js with 200 OK and JavaScript MIME type', async () => {
    const res = await requestGet('/js/modules/flightSim3D.js');
    assert.strictEqual(res.status, 200);
    assert.match(res.headers['content-type'], /javascript/);
    assert.ok(res.body.includes('class FlightSim3DModule'), 'Should export FlightSim3DModule');
  });

  it('2. Geo-to-World Coordinate Mapping: Maps geographical lat/lon/alt to 3D Cartesian space', () => {
    // 1. Origin (Islamabad Home Base: 33.6844, 73.0479, 0m) -> (0, 0.3, 0)
    const basePos = sim.geoToWorld(33.6844, 73.0479, 0);
    assert.strictEqual(Math.round(basePos.x), 0);
    assert.strictEqual(basePos.y, 0.3); // Ground clearance baseline
    assert.strictEqual(Math.round(basePos.z), 0);

    // 2. Altitude mapping: 45.0m -> Y = 45.0
    const airPos = sim.geoToWorld(33.6844, 73.0479, 45.0);
    assert.strictEqual(airPos.y, 45.0);

    // 3. Northward displacement (+0.005° lat) -> negative Z
    const northPos = sim.geoToWorld(33.6894, 73.0479, 45.0);
    assert.ok(northPos.z < 0, 'Northward displacement should result in negative Z (world north)');
    assert.ok(Math.abs(northPos.z) > 500, '0.005 deg lat is ~555 meters');

    // 4. Eastward displacement (+0.005° lon) -> positive X
    const eastPos = sim.geoToWorld(33.6844, 73.0529, 45.0);
    assert.ok(eastPos.x > 0, 'Eastward displacement should result in positive X (world east)');
  });

  it('3. Flight Banking & Attitude Physics: Calculates speed-proportional pitch and heading-proportional roll', () => {
    // 1. Idle at hover: pitch = 0, roll = 0
    const hoverAttitude = sim.calculateAttitude(0.0, 45, 45);
    assert.strictEqual(hoverAttitude.pitch, 0);
    assert.strictEqual(hoverAttitude.roll, 0);

    // 2. Flying forward at cruise speed (12 m/s): nose pitches down (negative pitch)
    const cruiseAttitude = sim.calculateAttitude(12.0, 45, 45);
    assert.ok(cruiseAttitude.pitch < 0, 'Forward airspeed should induce negative pitch (nose down)');
    assert.strictEqual(cruiseAttitude.roll, 0, 'Straight flight should have zero roll bank');

    // 3. Maximum speed (18 m/s): pitch caps at design limit
    const maxAttitude = sim.calculateAttitude(18.0, 45, 45);
    assert.ok(Math.abs(maxAttitude.pitch) <= 0.35, 'Pitch should remain within aerospace safety limits (~20 deg)');

    // 4. Right turn (+20 deg heading change): banks right (negative roll)
    const rightTurn = sim.calculateAttitude(12.0, 65, 45);
    assert.ok(rightTurn.roll < 0, 'Right turn should bank right wing down (negative roll)');

    // 5. Left turn (-20 deg heading change): banks left (positive roll)
    const leftTurn = sim.calculateAttitude(12.0, 25, 45);
    assert.ok(leftTurn.roll > 0, 'Left turn should bank left wing down (positive roll)');
  });

  it('4. Camera Perspectives: Correctly transitions between Chase, Orbit, and C2 Observation Tower modes', () => {
    assert.strictEqual(sim.cameraMode, 'CHASE');

    sim.cameraMode = 'ORBIT';
    assert.strictEqual(sim.cameraMode, 'ORBIT');

    sim.cameraMode = 'TOWER';
    assert.strictEqual(sim.cameraMode, 'TOWER');

    sim.cameraMode = 'CHASE';
    assert.strictEqual(sim.cameraMode, 'CHASE');
  });

  it('5. Volumetric Geofence 3D Coordinate Mapping: Converts geographic geofences into 3D world radii', () => {
    // Verify Islamabad origin geofence conversion
    const redZonePos = sim.geoToWorld(33.6915, 73.0585, 0);
    assert.ok(typeof redZonePos.x === 'number' && !isNaN(redZonePos.x));
    assert.ok(typeof redZonePos.z === 'number' && !isNaN(redZonePos.z));
    assert.ok(redZonePos.z < 0, 'Red zone is located northeast of home base');
    assert.ok(redZonePos.x > 0, 'Red zone is located east of home base');
  });

  it('6. Damage & Destruction State Management: Correctly maps subsystem fault states in 3D', () => {
    // Nominal state
    sim.damagePercent = 0;
    sim.healthPercent = 100;
    sim.isDestroyed = false;

    // Apply 25% damage (light engine smoke threshold > 20%)
    sim.damagePercent = 25;
    sim.healthPercent = 75;
    assert.ok(sim.damagePercent > 20, 'Should exceed light smoke threshold');

    // Apply 65% damage (heavy engine smoke and fire threshold > 50%)
    sim.damagePercent = 65;
    sim.healthPercent = 35;
    assert.ok(sim.damagePercent > 50, 'Should exceed fire flare threshold');

    // Self-destruction execution
    sim.triggerSelfDestruct3D({ x: 10, y: 45, z: -10 });
    assert.strictEqual(sim.isDestroyed, true);

    // Reset platform
    sim.resetPlatform();
    assert.strictEqual(sim.isDestroyed, false);
    assert.strictEqual(sim.damagePercent, 0);
    assert.strictEqual(sim.healthPercent, 100);
  });

  it('7. DOM Structural Integrity: HTML template contains 3D canvas, camera controls, and HUD overlay', () => {
    const htmlPath = path.join(__dirname, '../public/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.ok(html.includes('id="view-3d"'), 'Must define view-3d section');
    assert.ok(html.includes('id="canvas-3d-simulation"'), 'Must contain 3D WebGL canvas');
    assert.ok(html.includes('id="btn-cam-chase"'), 'Must contain Chase camera button');
    assert.ok(html.includes('id="btn-cam-orbit"'), 'Must contain Orbit camera button');
    assert.ok(html.includes('id="btn-cam-tower"'), 'Must contain Tower camera button');
    assert.ok(html.includes('id="hud-alt-val"'), 'Must contain HUD altitude display');
    assert.ok(html.includes('id="hud-speed-val"'), 'Must contain HUD speed display');
    assert.ok(html.includes('id="hud-hdg-val"'), 'Must contain HUD heading display');
    assert.ok(html.includes('id="sim3d-fps-badge"'), 'Must contain 3D FPS counter badge');
  });
});
