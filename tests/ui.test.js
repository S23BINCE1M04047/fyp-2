/**
 * AEGIS-7 Phase 2 UI Foundation & Asset Verification Tests
 * Tests HTML structure, static CSS/JS delivery, and required dashboard DOM elements.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { app, server } = require('../server');

const TEST_PORT = 3098;
let testServer;

before((t, done) => {
  testServer = http.createServer(app);
  testServer.listen(TEST_PORT, done);
});

after((t, done) => {
  testServer.close(done);
});

function httpGet(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}${urlPath}`, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data
        });
      });
    }).on('error', reject);
  });
}

test('Static CSS Assets Delivery', async () => {
  const cssFiles = [
    '/css/main.css',
    '/css/dashboard.css',
    '/css/components.css',
    '/css/responsive.css'
  ];

  for (const file of cssFiles) {
    const res = await httpGet(file);
    assert.strictEqual(res.statusCode, 200, `Failed to fetch ${file}`);
    assert.ok(res.data.length > 50, `${file} is unexpectedly empty`);
  }
});

test('Modular ES JS Assets Delivery', async () => {
  const jsFiles = [
    '/js/app.js',
    '/js/socketClient.js',
    '/js/utils/constants.js',
    '/js/utils/formatters.js',
    '/js/components/notifications.js',
    '/js/components/eventLog.js',
    '/js/components/statusIndicators.js',
    '/js/modules/missionControl.js',
    '/js/modules/aiVision.js',
    '/js/modules/faceSurveillance.js',
    '/js/modules/evidenceGallery.js',
    '/js/services/audioService.js'
  ];

  for (const file of jsFiles) {
    const res = await httpGet(file);
    assert.strictEqual(res.statusCode, 200, `Failed to fetch ${file}`);
    assert.ok(res.data.length > 50, `${file} is unexpectedly empty`);
  }
});

test('Dashboard HTML Structural Integrity', async () => {
  const res = await httpGet('/simulation');
  assert.strictEqual(res.statusCode, 200);

  // Core navigation
  assert.ok(res.data.includes('data-view="view-overview"'), 'Missing overview tab');
  assert.ok(res.data.includes('data-view="view-mission"'), 'Missing mission tab');
  assert.ok(res.data.includes('data-view="view-vision"'), 'Missing vision tab');
  assert.ok(res.data.includes('data-view="view-evidence"'), 'Missing evidence tab');
  assert.ok(res.data.includes('data-view="view-rf"'), 'Missing rf tab');
  assert.ok(res.data.includes('data-view="view-threats"'), 'Missing threats tab');
  assert.ok(res.data.includes('data-view="view-telemetry"'), 'Missing telemetry tab');
  assert.ok(res.data.includes('data-view="view-experiments"'), 'Missing experiments tab');
  assert.ok(res.data.includes('data-view="view-reports"'), 'Missing reports tab');
  assert.ok(res.data.includes('data-view="view-settings"'), 'Missing settings tab');

  // Key Topbar elements
  assert.ok(res.data.includes('id="btn-presentation-mode"'), 'Missing presentation button');
  assert.ok(res.data.includes('id="btn-toggle-notifs"'), 'Missing notif bell button');
  assert.ok(res.data.includes('id="btn-toggle-audio"'), 'Missing master audio toggle');
  assert.ok(res.data.includes('id="slider-master-volume"'), 'Missing audio volume slider');
  assert.ok(res.data.includes('id="topbar-audio-status"'), 'Missing audio status indicator');
  assert.ok(res.data.includes('id="topbar-latency"'), 'Missing latency indicator');
  assert.ok(res.data.includes('id="topbar-clock"'), 'Missing clock indicator');

  // Metric cards
  assert.ok(res.data.includes('id="card-mission-state"'), 'Missing mission state card');
  assert.ok(res.data.includes('id="card-ai-status"'), 'Missing AI status card');
  assert.ok(res.data.includes('id="card-rf-status"'), 'Missing RF status card');
  assert.ok(res.data.includes('id="card-battery-level"'), 'Missing battery card');

  // Tactical Previews & Event stream
  assert.ok(res.data.includes('id="event-stream-list"'), 'Missing event stream container');
  assert.ok(res.data.includes('id="event-stream-search"'), 'Missing event search input');
  assert.ok(res.data.includes('id="btn-export-events-csv"'), 'Missing CSV export button');
  assert.ok(res.data.includes('id="btn-export-events-json"'), 'Missing JSON export button');
  assert.ok(res.data.includes('id="c2-modal"'), 'Missing universal C2 modal dialog');
  assert.ok(res.data.includes('id="notif-drawer"'), 'Missing notification drawer');

  // Mission & Computer Vision elements
  assert.ok(res.data.includes('id="mission-tactical-canvas"'), 'Missing tactical canvas');
  assert.ok(res.data.includes('id="card-mode-auto"'), 'Missing Option A Auto Patrol card');
  assert.ok(res.data.includes('id="card-mode-manual"'), 'Missing Option B Manual Control card');
  assert.ok(res.data.includes('id="slider-drone-speed"'), 'Missing drone speed slider');
  assert.ok(res.data.includes('id="mc-speed-readout"'), 'Missing speed readout');
  assert.ok(res.data.includes('id="mc-active-zone-banner"'), 'Missing active zone HUD banner');
  assert.ok(res.data.includes('id="btn-simulate-projectile"'), 'Missing simulate projectile button');
  assert.ok(res.data.includes('id="vision-video-feed"'), 'Missing optical video feed');
  assert.ok(res.data.includes('id="vision-overlay-canvas"'), 'Missing detection overlay canvas');
  assert.ok(res.data.includes('id="slider-confidence"'), 'Missing confidence threshold slider');
  assert.ok(res.data.includes('id="slider-interval"'), 'Missing inference interval slider');
  assert.ok(res.data.includes('id="btn-open-enroll-modal"'), 'Missing reference enrollment button');
  assert.ok(res.data.includes('id="slider-face-similarity"'), 'Missing biometric similarity slider');
  assert.ok(res.data.includes('id="evidence-grid-container"'), 'Missing evidence grid container');
  assert.ok(res.data.includes('id="search-evidence-input"'), 'Missing evidence search input');
});
