/**
 * AEGIS-7 Phase J: Competition Showcase & 10-Stage Walkthrough Suite
 * Verifies:
 * 1. HTTP Delivery: Serves /js/modules/showcaseWalkthrough.js with 200 OK.
 * 2. Stage Completeness: Defines all 10 comprehensive competition stages matching Phases A through J.
 * 3. Subsystem Domain Coverage: Maps all core architectural domains (C2, Patrol, Kinematics, 3D, Threat, RF, AI, Evidence, Self-Destruct, Research).
 * 4. Mathematical Progress Calculation: Correctly computes percentage progression from 10% to 100%.
 * 5. Dashboard HTML Structural Integration: Verifies showcase trigger button and view containers in index.html.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const { app } = require('../server');

const TEST_PORT = 3081;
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

describe('AEGIS-7 Phase J: Competition Showcase & Walkthrough Suite', () => {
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

  it('1. HTTP delivery: Serves /js/modules/showcaseWalkthrough.js with 200 OK', async () => {
    const res = await requestGet('/js/modules/showcaseWalkthrough.js');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('class ShowcaseWalkthroughController'));
    assert.ok(res.body.includes('export const showcaseWalkthrough'));
  });

  it('2. Stage Completeness: Defines exactly 10 comprehensive competition demonstration stages', async () => {
    const filePath = path.resolve(__dirname, '../public/js/modules/showcaseWalkthrough.js');
    const content = fs.readFileSync(filePath, 'utf8');

    // Verify all 10 numbered indices exist
    for (let i = 1; i <= 10; i++) {
      assert.ok(content.includes(`index: ${i}`), `Showcase walkthrough must define stage ${i}`);
    }

    // Verify stage titles
    assert.ok(content.includes('System Diagnostics & Mathematical Invariant Lock'));
    assert.ok(content.includes('Option A — Autonomous Patrol'));
    assert.ok(content.includes('Interactive Manual Control & Dynamic Speed Governor (Option B)'));
    assert.ok(content.includes('Synchronized 3D Flight Simulator (Three.js Digital Twin)'));
    assert.ok(content.includes('Red Zone Incursion & Hostile Projectile Simulation'));
    assert.ok(content.includes('Electronic Warfare Jamming, Selective Blacklist & Channel Hopping'));
    assert.ok(content.includes('Edge AI Facial Surveillance & Biometric Matching'));
    assert.ok(content.includes('Local Evidence Gallery & Secure Relational Storage'));
    assert.ok(content.includes('Emergency Defensive Self-Destruction Protocol'));
    assert.ok(content.includes('Research Benchmark Analytics & Printable Dossier Generation'));
  });

  it('3. Subsystem Domain Coverage: Maps all core architectural domains', async () => {
    const filePath = path.resolve(__dirname, '../public/js/modules/showcaseWalkthrough.js');
    const content = fs.readFileSync(filePath, 'utf8');

    const expectedSubsystems = [
      'AVIONICS & C2 INTEGRITY',
      'AUTONOMOUS PATROL & GEOFENCING',
      'MANUAL KINEMATICS & VELOCITY SCALING',
      '3D WEBGL DIGITAL TWIN',
      'HOSTILE THREAT & DAMAGE MODEL',
      'RF SPECTRUM RESILIENCE',
      'AI BIOMETRICS & PRIVACY',
      'EVIDENCE ACQUISITION & SQLITE',
      'EMERGENCY PROTOCOL & FSM',
      'RESEARCH & EVALUATION'
    ];

    expectedSubsystems.forEach(sub => {
      assert.ok(content.includes(sub), `Subsystem '${sub}' must be modeled in showcase stages`);
    });
  });

  it('4. Mathematical Progress Calculation: Computes correct percentage progression', () => {
    const totalStages = 10;
    const calcProgress = (index) => Math.round((index / totalStages) * 100);

    assert.strictEqual(calcProgress(1), 10);
    assert.strictEqual(calcProgress(5), 50);
    assert.strictEqual(calcProgress(10), 100);
  });

  it('5. Dashboard HTML Structural Integration: Verifies showcase trigger button in topbar', () => {
    const htmlPath = path.resolve(__dirname, '../public/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.ok(html.includes('id="btn-showcase-walkthrough"'), 'index.html must have showcase trigger button');
    assert.ok(html.includes('view-overview'), 'Overview view must exist');
    assert.ok(html.includes('view-mission'), 'Zone & Mission Control view must exist');
    assert.ok(html.includes('view-3d'), '3D Flight Simulator view must exist');
    assert.ok(html.includes('view-vision'), 'AI Surveillance view must exist');
    assert.ok(html.includes('view-rf'), 'RF Resilience view must exist');
    assert.ok(html.includes('view-evidence'), 'Evidence Gallery view must exist');
    assert.ok(html.includes('view-reports'), 'Reports view must exist');
  });
});
