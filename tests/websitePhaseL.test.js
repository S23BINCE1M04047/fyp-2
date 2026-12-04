/**
 * AEGIS-7 Phase L Test Suite:
 * Premium Aerospace Technology Website, About, Technology, Team, Future, Contact & Simulation Portal
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { app } = require('../server');

const TEST_PORT = 3105;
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

describe('AEGIS-7 Phase L: Premium Aerospace Website Suite', () => {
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

  it('1. GET / returns 200 OK and complete landing page with hero, meet-aegis, architecture & simulation CTA', async () => {
    const res = await requestGet('/');
    assert.strictEqual(res.status, 200);
    assert.match(res.headers['content-type'], /html/);
    assert.ok(res.body.includes('AEGIS-7'));
    assert.ok(res.body.includes('Beyond Flight'));
    assert.ok(res.body.includes('Meet AEGIS-7'));
    assert.ok(res.body.includes('AI-Driven Surveillance'));
    assert.ok(res.body.includes('Autonomous Mission Control'));
    assert.ok(res.body.includes('Communication Resilience'));
    assert.ok(res.body.includes('href="/simulation"'));
  });

  it('2. GET /about returns 200 OK and contains story, vision & research development scope', async () => {
    const res = await requestGet('/about');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('Built on Curiosity'));
    assert.ok(res.body.includes('Our Vision'));
    assert.ok(res.body.includes('What We Are Building'));
  });

  it('3. GET /technology returns 200 OK and details AI, navigation, RF resilience & 3D simulation', async () => {
    const res = await requestGet('/technology');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('Engineered Around Intelligence'));
    assert.ok(res.body.includes('AI &amp; Computer Vision') || res.body.includes('AI & Computer Vision'));
    assert.ok(res.body.includes('Autonomous Navigation'));
    assert.ok(res.body.includes('Communication Resilience'));
    assert.ok(res.body.includes('Three.js') || res.body.includes('3D Flight Simulation') || res.body.includes('3D Simulation'));
  });

  it('4. GET /team returns 200 OK and lists student developers & supervisor Dr. Iftikhar Rasheed', async () => {
    const res = await requestGet('/team');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('Ali Aman Nizami'));
    assert.ok(res.body.includes('Rauf Azam'));
    assert.ok(res.body.includes('Saood Shuraim'));
    assert.ok(res.body.includes('Dr. Iftikhar Rasheed'));
    assert.ok(res.body.includes('Top 2% Scientist'));
  });

  it('5. GET /future returns 200 OK and outlines 5-phase roadmap including NAIC ambition', async () => {
    const res = await requestGet('/future');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('From Academic Research'));
    assert.ok(res.body.includes('Research &amp; Development') || res.body.includes('Research & Development'));
    assert.ok(res.body.includes('Hardware Integration'));
    assert.ok(res.body.includes('Controlled Validation'));
    assert.ok(res.body.includes('Product Development'));
    assert.ok(res.body.includes('National Aerospace Incubation Centre') || res.body.includes('NAIC'));
  });

  it('6. GET /contact returns 200 OK, correct phone, email, and functional contact form markup', async () => {
    const res = await requestGet('/contact');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('+92 333 4968413'));
    assert.ok(res.body.includes('amannizami60@gmail.com'));
    assert.ok(res.body.includes('Ali Aman Nizami'));
    assert.ok(res.body.includes('id="contact-form"'));
    assert.ok(res.body.includes('id="contact-email"'));
    assert.ok(res.body.includes('id="contact-message"'));
  });

  it('7. GET /simulation returns 200 OK and loads the original C2 simulation dashboard intact', async () => {
    const res = await requestGet('/simulation');
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.includes('AEROSPACE C2'));
    assert.ok(res.body.includes('data-view="view-overview"'));
    assert.ok(res.body.includes('id="mission-tactical-canvas"'));
    assert.ok(res.body.includes('id="canvas-3d-simulation"'));
  });

  it('8. Static Assets: Delivers /website/css/aegis.css and /website/js/aegis.js with 200 OK', async () => {
    const cssRes = await requestGet('/website/css/aegis.css');
    assert.strictEqual(cssRes.status, 200);
    assert.ok(cssRes.body.length > 500);

    const jsRes = await requestGet('/website/js/aegis.js');
    assert.strictEqual(jsRes.status, 200);
    assert.ok(jsRes.body.length > 200);
  });

  it('9. POST /api/contact: Validates submission and responds with appropriate status', async () => {
    // Missing required fields
    const badRes = await requestPost('/api/contact', { name: '', email: '' });
    assert.strictEqual(badRes.status, 400);
    assert.strictEqual(badRes.body.success, false);

    // Invalid email format
    const invalidEmailRes = await requestPost('/api/contact', {
      name: 'Col. Vance',
      email: 'not-an-email',
      subject: 'UAV Inquiry',
      message: 'Testing contact validation pipeline'
    });
    assert.strictEqual(invalidEmailRes.status, 400);
    assert.strictEqual(invalidEmailRes.body.success, false);

    // Valid contact inquiry
    const goodRes = await requestPost('/api/contact', {
      name: 'Col. Jonathan Vance',
      email: 'vance@defense-lab.org',
      organization: 'Advanced Aerospace Labs',
      subject: 'Autonomous Swarm Collaboration Inquiry',
      message: 'We are interested in evaluating the AEGIS-7 resilience framework under multi-spectral interference.'
    });
    assert.strictEqual(goodRes.status, 200);
    assert.strictEqual(goodRes.body.success, true);
    assert.ok(goodRes.body.message);
  });

  it('10. Image Delivery: Delivers all 8 actual photographs and screenshots with 200 OK', async () => {
    const images = [
      '/website/assets/images/hero/aegis-hero.jpg',
      '/website/assets/images/product/mission-control.jpg',
      '/website/assets/images/product/3d-simulator.jpg',
      '/website/assets/images/product/ai-surveillance.jpg',
      '/website/assets/images/team/ali-aman.jpg',
      '/website/assets/images/team/rauf-azam.jpg',
      '/website/assets/images/team/saood-shuraim.jpg',
      '/website/assets/images/supervisor/dr-iftikhar-rasheed.jpg'
    ];

    for (const img of images) {
      const res = await requestGet(img);
      assert.strictEqual(res.status, 200, `Failed to load image: ${img}`);
      assert.ok(res.body.length > 500, `Image content too small for: ${img}`);
    }
  });
});
