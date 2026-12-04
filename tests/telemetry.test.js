/**
 * AEGIS-7 Telemetry Engine & API Unit Tests
 * Tests kinematics tick physics, battery discharge simulation, RF profiles, and telemetry endpoints.
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { app, server, stateMachine, telemetryEngine } = require('../server');
const { StateMachine, STATES } = require('../backend/simulation/stateMachine');
const TelemetryEngine = require('../backend/simulation/telemetryEngine');
const simulationConfig = require('../config/simulationConfig');

const TEST_PORT = 3097;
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

test('Telemetry Engine: Initialized with valid Islamabad origin and nominal battery', () => {
  const fsm = new StateMachine(STATES.IDLE);
  const engine = new TelemetryEngine(fsm);
  const t = engine.getTelemetry();

  assert.strictEqual(t.state, STATES.IDLE);
  assert.strictEqual(t.position.lat, simulationConfig.origin.lat);
  assert.strictEqual(t.position.lon, simulationConfig.origin.lon);
  assert.strictEqual(t.battery.percent, 100.0);
  assert.strictEqual(t.rfLink.state, 'CONNECTED');
  assert.strictEqual(t.isSimulated, true);
});

test('Telemetry Engine: Advances kinematics, altitude, and battery on active ticks', () => {
  const fsm = new StateMachine(STATES.IDLE);
  const engine = new TelemetryEngine(fsm);

  // Transition to MISSION_ACTIVE
  fsm.transitionTo(STATES.READY);
  fsm.transitionTo(STATES.MISSION_ACTIVE);

  const initialLat = engine.getTelemetry().position.lat;
  const initialBat = engine.getTelemetry().battery.percent;

  // Run 10 ticks
  for (let i = 0; i < 10; i++) {
    engine.tick();
  }

  const updated = engine.getTelemetry();
  assert.strictEqual(updated.state, STATES.MISSION_ACTIVE);
  assert.ok(updated.speedMps > 0, 'Speed should be positive during mission');
  assert.ok(updated.position.altMeters > 0, 'Altitude should increase during climb');
  assert.ok(updated.position.lat !== initialLat, 'Latitude should shift with velocity');
  assert.ok(updated.battery.percent < initialBat, 'Battery should deplete during flight');
});

test('Telemetry Engine: RF Link Profiles dynamically alter signal and packet loss', () => {
  const fsm = new StateMachine(STATES.IDLE);
  const engine = new TelemetryEngine(fsm);

  // Profile: DEGRADED
  engine.setRFProfile('DEGRADED');
  let t = engine.getTelemetry();
  assert.strictEqual(t.rfLink.state, 'DEGRADED');
  assert.strictEqual(t.rfLink.signalPercent, 45);
  assert.strictEqual(t.rfLink.packetLossPercent, 15);

  // Profile: LOST
  engine.setRFProfile('LOST');
  t = engine.getTelemetry();
  assert.strictEqual(t.rfLink.state, 'DISCONNECTED');
  assert.strictEqual(t.rfLink.signalPercent, 0);
  assert.strictEqual(t.rfLink.packetLossPercent, 100);

  // Profile: NORMAL
  engine.setRFProfile('NORMAL');
  t = engine.getTelemetry();
  assert.strictEqual(t.rfLink.state, 'CONNECTED');
  assert.strictEqual(t.rfLink.signalPercent, 100);
  assert.strictEqual(t.rfLink.packetLossPercent, 0);
});

test('HTTP GET /api/telemetry returns live structured flight data', async () => {
  const res = await httpGetJson('/api/telemetry');
  assert.strictEqual(res.statusCode, 200);
  assert.ok(res.body.timestamp);
  assert.ok(res.body.position);
  assert.ok(typeof res.body.position.lat === 'number');
  assert.ok(typeof res.body.battery.percent === 'number');
  assert.ok(res.body.rfLink);
});

test('HTTP GET /api/state/history returns recorded transition trail', async () => {
  const res = await httpGetJson('/api/state/history');
  assert.strictEqual(res.statusCode, 200);
  assert.ok(Array.isArray(res.body));
  assert.ok(res.body.length >= 1);
  assert.ok(res.body[0].timestamp);
});
