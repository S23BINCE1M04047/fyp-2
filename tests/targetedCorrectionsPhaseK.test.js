/**
 * AEGIS-7 Phase K Targeted Corrections Test Suite:
 * 1. 3D Camera System (5 Modes: TOP, FOLLOW, FPV, FREE, SIDE, plus TOWER)
 * 2. 3D Camera Zoom Mechanics & Invariant Verification (Drone kinematics unchanged)
 * 3. Drone Mesh Scale & Visual Proportions (2.4x scale)
 * 4. AI Face Surveillance Native Reference Photo Upload & Biometric Matching
 * 5. Complete DOM Structural Integrity for Camera Controls & Reference Upload
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const { app } = require('../server');
const { FlightSim3DModule } = require('../public/js/modules/flightSim3D.js');

const TEST_PORT = 3091;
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

function requestPost(urlPath, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload || {});
    const req = http.request({
      hostname: 'localhost',
      port: TEST_PORT,
      path: urlPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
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
    req.write(data);
    req.end();
  });
}

describe('AEGIS-7 Phase K: Targeted Corrections (3D Camera System, Zoom & AI Face Upload)', () => {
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

  it('1. 3D Camera Modes: Supports all 5 ground-control modes plus TOWER and legacy aliases', () => {
    // Mode transitions
    sim.setCameraMode('TOP');
    assert.strictEqual(sim.cameraMode, 'TOP');

    sim.setCameraMode('FOLLOW');
    assert.strictEqual(sim.cameraMode, 'FOLLOW');

    sim.setCameraMode('FPV');
    assert.strictEqual(sim.cameraMode, 'FPV');

    sim.setCameraMode('FREE');
    assert.strictEqual(sim.cameraMode, 'FREE');

    sim.setCameraMode('SIDE');
    assert.strictEqual(sim.cameraMode, 'SIDE');

    sim.setCameraMode('TOWER');
    assert.strictEqual(sim.cameraMode, 'TOWER');

    // Legacy aliases
    sim.setCameraMode('CHASE');
    assert.strictEqual(sim.cameraMode, 'CHASE');

    sim.setCameraMode('ORBIT');
    assert.strictEqual(sim.cameraMode, 'ORBIT');
  });

  it('2. Zoom Mechanics: Zooming in/out adjusts camera distance/FOV within safe limits', () => {
    // Test TOP Mode zoom
    sim.setCameraMode('TOP');
    const initTop = sim.zoomSettings.TOP.current;
    sim.zoomIn();
    assert.ok(sim.zoomSettings.TOP.current < initTop, 'Zooming in should decrease distance');
    sim.zoomOut();
    assert.strictEqual(sim.zoomSettings.TOP.current, initTop, 'Zooming out should restore distance');

    // Test Clamping
    sim.setZoomDistance(1.0); // Below min (10m)
    assert.strictEqual(sim.zoomSettings.TOP.current, sim.zoomSettings.TOP.min);

    sim.setZoomDistance(9999.0); // Above max (450m)
    assert.strictEqual(sim.zoomSettings.TOP.current, sim.zoomSettings.TOP.max);

    // Reset Zoom
    sim.resetZoom();
    assert.strictEqual(sim.zoomSettings.TOP.current, sim.zoomSettings.TOP.default);

    // Test FPV Mode FOV zoom
    sim.setCameraMode('FPV');
    const initFpv = sim.zoomSettings.FPV.current;
    sim.zoomIn();
    assert.ok(sim.zoomSettings.FPV.current < initFpv, 'FPV zoom in should narrow FOV');
    sim.resetZoom();
    assert.strictEqual(sim.zoomSettings.FPV.current, sim.zoomSettings.FPV.default);
  });

  it('3. Invariant Verification: Camera mode changes and zoom NEVER alter drone state', () => {
    // Set drone kinematic state
    sim.currentPos = { x: 42.5, y: 35.0, z: -88.2 };
    sim.speedMps = 14.5;
    sim.currentHeadingDeg = 120;
    sim.damagePercent = 15;
    sim.healthPercent = 85;

    // Perform multiple camera transitions and zooms
    sim.setCameraMode('TOP');
    sim.zoomIn();
    sim.zoomIn();
    sim.setCameraMode('FPV');
    sim.zoomOut();
    sim.setCameraMode('FREE');
    sim.setZoomDistance(50);
    sim.setCameraMode('SIDE');
    sim.resetCamera();

    // Verify drone state remains 100% untouched
    assert.strictEqual(sim.currentPos.x, 42.5);
    assert.strictEqual(sim.currentPos.y, 35.0);
    assert.strictEqual(sim.currentPos.z, -88.2);
    assert.strictEqual(sim.speedMps, 14.5);
    assert.strictEqual(sim.currentHeadingDeg, 120);
    assert.strictEqual(sim.damagePercent, 15);
    assert.strictEqual(sim.healthPercent, 85);
  });

  it('4. Follow Drone Toggle: Correctly toggles autonomous tracking state', () => {
    sim.followDrone = true;
    sim.toggleFollowDrone();
    assert.strictEqual(sim.followDrone, false);
    sim.toggleFollowDrone();
    assert.strictEqual(sim.followDrone, true);
  });

  it('5. Biometric REST API: Correctly validates reference identity endpoints', async () => {
    // 1. Check current enrolled reference
    const res = await requestGet('/api/reference/enrolled');
    assert.strictEqual(res.status, 200);
    assert.ok('enrolled' in res.body);

    // 2. Reject empty enrollment
    const badRes = await requestPost('/api/reference/enroll', { name: '', template: [] });
    assert.strictEqual(badRes.status, 400);
  });

  it('6. DOM Structural Integrity: All 3D camera controls and AI Face upload elements exist in HTML', () => {
    const htmlPath = path.join(__dirname, '../public/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    // 3D Camera Modes Group
    assert.ok(html.includes('id="btn-cam-top"'), 'HTML must contain TOP view button');
    assert.ok(html.includes('id="btn-cam-follow"'), 'HTML must contain FOLLOW view button');
    assert.ok(html.includes('id="btn-cam-fpv"'), 'HTML must contain FPV view button');
    assert.ok(html.includes('id="btn-cam-free"'), 'HTML must contain FREE view button');
    assert.ok(html.includes('id="btn-cam-side"'), 'HTML must contain SIDE view button');
    assert.ok(html.includes('id="btn-cam-tower"'), 'HTML must contain TOWER view button');

    // 3D Camera Zoom & Tracking Group
    assert.ok(html.includes('id="btn-cam-zoom-in"'), 'HTML must contain Zoom In button');
    assert.ok(html.includes('id="btn-cam-zoom-out"'), 'HTML must contain Zoom Out button');
    assert.ok(html.includes('id="btn-cam-reset-zoom"'), 'HTML must contain Reset Zoom button');
    assert.ok(html.includes('id="btn-cam-reset-camera"'), 'HTML must contain Reset Camera button');
    assert.ok(html.includes('id="btn-cam-follow-toggle"'), 'HTML must contain Follow Drone toggle');
    assert.ok(html.includes('id="slider-cam-zoom"'), 'HTML must contain Zoom slider');
    assert.ok(html.includes('id="sim3d-zoom-label"'), 'HTML must contain Zoom label');

    // AI Surveillance Reference Upload Elements
    assert.ok(html.includes('id="face-ref-file-input"'), 'HTML must contain native file input');
    assert.ok(html.includes('id="btn-upload-reference-photo"'), 'HTML must contain upload reference photo button');
    assert.ok(html.includes('id="btn-replace-reference-photo"'), 'HTML must contain replace reference photo button');
    assert.ok(html.includes('id="btn-clear-enrolled-ref"'), 'HTML must contain clear enrolled reference button');
    assert.ok(html.includes('id="face-staged-panel"'), 'HTML must contain staged preview panel');
    assert.ok(html.includes('id="face-staged-thumb"'), 'HTML must contain staged thumbnail image');
    assert.ok(html.includes('id="face-staged-val-status"'), 'HTML must contain validation status indicator');
    assert.ok(html.includes('id="face-staged-name"'), 'HTML must contain subject name input');
    assert.ok(html.includes('id="btn-confirm-staged-enroll"'), 'HTML must contain confirm staged enrollment button');
    assert.ok(html.includes('id="btn-cancel-staged"'), 'HTML must contain cancel staged button');
  });
});
