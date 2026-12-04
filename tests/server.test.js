/**
 * AEGIS-7 Phase 1 Smoke Test
 * Tests Express HTTP server initialization, API health route, and basic configuration.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { app, server } = require('../server');
const appConfig = require('../config/appConfig');

const TEST_PORT = 3099;
let testServer;

before((t, done) => {
  testServer = http.createServer(app);
  testServer.listen(TEST_PORT, done);
});

after((t, done) => {
  testServer.close(done);
});

test('Server Configuration Validation', () => {
  assert.strictEqual(appConfig.appName, 'AEGIS-7');
  assert.ok(appConfig.paths.public);
  assert.ok(appConfig.paths.data);
});

test('HTTP GET /api/health returns 200 and valid JSON status', async () => {
  const res = await new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}/api/health`, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: JSON.parse(data)
        });
      });
    }).on('error', reject);
  });

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.status, 'ONLINE');
  assert.strictEqual(res.body.system, 'AEGIS-7');
  assert.ok(res.body.version);
  assert.ok(res.body.uptimeSeconds >= 0);
});

test('HTTP GET / returns website homepage', async () => {
  const res = await new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}/`, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          data
        });
      });
    }).on('error', reject);
  });

  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.data.includes('AEGIS-7'));
  assert.ok(res.data.includes('Enter Simulation'));
});

test('HTTP GET /simulation returns index.html dashboard', async () => {
  const res = await new Promise((resolve, reject) => {
    http.get(`http://localhost:${TEST_PORT}/simulation`, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          data
        });
      });
    }).on('error', reject);
  });

  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.data.includes('AEGIS-7'));
  assert.ok(res.data.includes('AEROSPACE C2'));
});
