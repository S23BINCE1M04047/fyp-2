/**
 * AEGIS-7 Phase D Test Suite: RF Resilience, Frequency Blacklist & Autonomous Recovery
 * Verifies:
 * 1. Multi-band frequency allocation (5.8 GHz primary, 2.4 GHz secondary, 900 MHz tertiary).
 * 2. Selective frequency blacklisting (only blacklists the affected carrier).
 * 3. Autonomous 5-step jamming detection, channel-hopping recovery, and MTTR calculation.
 * 4. Safe escape waypoint generation away from hostile red zone.
 * 5. Mission waypoint route avoidance diverting paths around hazardous zones.
 * 6. Relational SQLite persistence in rf_incidents table, REST endpoints, and CSV/JSON export.
 */

const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');

const { StateMachine, STATES } = require('../backend/simulation/stateMachine');
const TelemetryEngine = require('../backend/simulation/telemetryEngine');
const MissionEngine = require('../backend/simulation/missionEngine');
const { CommunicationEngine, FREQUENCY_BANDS } = require('../backend/simulation/communicationEngine');
const { BatteryEngine } = require('../backend/simulation/batteryEngine');
const { DamageEngine } = require('../backend/simulation/damageEngine');
const { ThreatEngine } = require('../backend/simulation/threatEngine');
const dbService = require('../backend/database/dbService');
const { app } = require('../server');

const TEST_PORT = 3087;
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

describe('AEGIS-7 Phase D: RF Resilience, Frequency Blacklist & Recovery Suite', () => {
  let stateMachine;
  let missionEngine;
  let threatEngine;
  let batteryEngine;
  let damageEngine;
  let telemetryEngine;
  let commEngine;

  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      if (commEngine) commEngine.stopMonitor();
      if (telemetryEngine) telemetryEngine.pause();
      testServer.close(resolve);
    });
  });

  beforeEach(() => {
    stateMachine = new StateMachine(STATES.IDLE);
    missionEngine = new MissionEngine();
    threatEngine = new ThreatEngine();
    batteryEngine = new BatteryEngine(stateMachine);
    damageEngine = new DamageEngine(stateMachine, threatEngine);
    telemetryEngine = new TelemetryEngine(stateMachine, missionEngine, batteryEngine, damageEngine);
    commEngine = new CommunicationEngine(stateMachine, telemetryEngine);
  });

  afterEach(() => {
    if (commEngine) commEngine.stopMonitor();
    if (telemetryEngine) telemetryEngine.pause();
  });

  it('1. Initializes with multi-band frequency model (5.8 GHz primary, 2.4 GHz backup, 900 MHz tertiary)', () => {
    assert.strictEqual(commEngine.currentBand, '5.8 GHz');
    assert.ok(FREQUENCY_BANDS.BAND_5_8, '5.8 GHz band must be modeled');
    assert.ok(FREQUENCY_BANDS.BAND_2_4, '2.4 GHz band must be modeled');
    assert.ok(FREQUENCY_BANDS.BAND_900, '900 MHz band must be modeled');

    const available = commEngine.getAvailableFrequencies();
    assert.strictEqual(available.length, 3);
    assert.deepStrictEqual(available, ['5.8 GHz', '2.4 GHz', '900 MHz']);
  });

  it('2. Selectively blacklists only the jammed frequency, keeping alternatives open', () => {
    // Blacklist only 5.8 GHz
    const blacklisted = commEngine.blacklistFrequency('5.8 GHz', 'HOSTILE_EW_JAMMING', 'ZONE-RED-01');
    assert.deepStrictEqual(blacklisted, ['5.8 GHz']);

    const available = commEngine.getAvailableFrequencies();
    assert.strictEqual(available.length, 2);
    assert.ok(!available.includes('5.8 GHz'), '5.8 GHz must not be available');
    assert.ok(available.includes('2.4 GHz'), '2.4 GHz must remain available');
    assert.ok(available.includes('900 MHz'), '900 MHz must remain available');

    // Next candidate should hop to 2.4 GHz
    const nextHop = commEngine.getNextAvailableFrequency();
    assert.strictEqual(nextHop, '2.4 GHz');

    // If 2.4 GHz is jammed later
    commEngine.blacklistFrequency('2.4 GHz', 'SECONDARY_JAMMING', 'ZONE-RED-01');
    const nextHop2 = commEngine.getNextAvailableFrequency();
    assert.strictEqual(nextHop2, '900 MHz');

    // Clear blacklist resets all
    commEngine.clearBlacklist();
    assert.strictEqual(commEngine.getAvailableFrequencies().length, 3);
  });

  it('3. Calculates safe escape waypoint with clearance radius away from hostile red zone', () => {
    const hostileZone = {
      name: 'Hostile EW Red Zone',
      centerLat: 33.6940,
      centerLon: 73.0620,
      radiusMeters: 450
    };

    // Telemetry at center of hostile zone
    telemetryEngine.telemetry.position.lat = 33.6940;
    telemetryEngine.telemetry.position.lon = 73.0620;

    const escapeWp = commEngine.calculateEscapeWaypoint(hostileZone);
    assert.ok(escapeWp.lat, 'Must have escape latitude');
    assert.ok(escapeWp.lon, 'Must have escape longitude');

    // Distance from hostile center to escape waypoint should exceed radius (450m + buffer >= 570m)
    const distM = missionEngine.calculateDistance(33.6940, 73.0620, escapeWp.lat, escapeWp.lon);
    assert.ok(distM >= 450, `Escape distance (${distM}m) must clear red zone boundary (450m)`);
  });

  it('4. Diverts flight plan waypoints to avoid previously detected hazardous zones (route avoidance)', () => {
    // Add a waypoint directly inside red zone
    missionEngine.addWaypoint({
      id: 'WP-HAZARD-TEST',
      name: 'Hostile Test WP',
      lat: 33.6940,
      lon: 73.0620,
      altMeters: 45.0
    });

    const initialDist = missionEngine.calculateDistance(33.6940, 73.0620, 33.6940, 73.0620);
    assert.strictEqual(initialDist, 0);

    // Apply route avoidance
    const divertedModified = missionEngine.avoidHazardousZone('ZONE-RED-01', 33.6940, 73.0620, 450);
    assert.strictEqual(divertedModified, true, 'Avoidance must return true when waypoints are diverted');

    const divertedWp = missionEngine.waypoints.find(w => w.id === 'WP-HAZARD-TEST');
    assert.ok(divertedWp, 'Diverted waypoint must exist');

    const afterDist = missionEngine.calculateDistance(33.6940, 73.0620, divertedWp.lat, divertedWp.lon);
    assert.ok(afterDist >= 450, `Diverted waypoint must now be outside danger radius (${afterDist}m >= 450m)`);
    assert.ok(divertedWp.name.includes('(Avoidance)'), 'Waypoint name should flag avoidance');
  });

  it('5. Executes 5-step autonomous recovery sequence and records incident MTTR', async () => {
    stateMachine.transitionTo(STATES.READY, 'Arming');
    stateMachine.transitionTo(STATES.AUTO_PATROL, 'Launching patrol');

    let jammingDetectedFired = false;
    let frequencyBlacklistedFired = false;
    let recoveryCompletedFired = false;
    let recoveryData = null;

    commEngine.on('rf:jamming_detected', (data) => {
      jammingDetectedFired = true;
      assert.strictEqual(data.frequency, '5.8 GHz');
      assert.strictEqual(data.rssi, -115);
    });

    commEngine.on('rf:frequency_blacklisted', (data) => {
      frequencyBlacklistedFired = true;
      assert.strictEqual(data.blacklisted, '5.8 GHz');
      assert.strictEqual(data.selectedAlternative, '2.4 GHz');
    });

    commEngine.on('rf:recovery_completed', (data) => {
      recoveryCompletedFired = true;
      recoveryData = data;
    });

    // Trigger autonomous recovery sequence on 5.8 GHz
    commEngine.startAutonomousRecovery({
      zoneId: 'ZONE-RED-01',
      centerLat: 33.6940,
      centerLon: 73.0620,
      radiusMeters: 450
    }, '5.8 GHz');

    assert.ok(jammingDetectedFired, 'Step 1: Jamming detected event must fire immediately');
    assert.ok(frequencyBlacklistedFired, 'Step 2: Frequency blacklisted event must fire immediately');
    assert.ok(commEngine.frequencyBlacklist.has('5.8 GHz'), '5.8 GHz must be in blacklist');

    // Wait for step timer (3 steps * 400ms = ~1200ms)
    await new Promise(r => setTimeout(r, 1600));

    assert.ok(recoveryCompletedFired, 'Step 3-5: Recovery completed event must fire');
    assert.ok(recoveryData, 'Recovery payload must exist');
    assert.strictEqual(recoveryData.newFrequency, '2.4 GHz');
    assert.ok(recoveryData.mttrSec >= 0.8, `MTTR (${recoveryData.mttrSec}s) must be tracked`);
    assert.strictEqual(commEngine.currentBand, '2.4 GHz');
    assert.strictEqual(commEngine.rfMetrics.state, 'CONNECTED');
  });

  it('6. Persists RF incident record to SQLite relational database with all required fields', () => {
    const testIncident = {
      id: `RF-TEST-${Date.now()}`,
      timestamp: new Date().toISOString(),
      lat: 33.6940,
      lon: 73.0620,
      zone_id: 'ZONE-RED-01',
      detected_freq: '5.8 GHz',
      rssi: -115,
      snr: -6,
      signal_status: 'RESTORED',
      threat_level: 'CRITICAL',
      blacklisted_freq: '5.8 GHz',
      alt_freq_selected: '2.4 GHz',
      recovery_start: new Date(Date.now() - 1500).toISOString(),
      recovery_end: new Date().toISOString(),
      mttr_sec: 1.5,
      damage_before: 0,
      damage_after: 0,
      mission_state: 'AUTO_PATROL',
      recovery_result: 'SUCCESS'
    };

    const id = dbService.logRFIncident(testIncident);
    assert.strictEqual(id, testIncident.id);

    const incidents = dbService.getRFIncidents(10);
    const found = incidents.find(i => i.id === testIncident.id);
    assert.ok(found, 'Incident must be retrievable from SQLite');
    assert.strictEqual(found.zone_id, 'ZONE-RED-01');
    assert.strictEqual(found.blacklisted_freq, '5.8 GHz');
    assert.strictEqual(found.alt_freq_selected, '2.4 GHz');
    assert.strictEqual(found.mttr_sec, 1.5);
    assert.strictEqual(found.recovery_result, 'SUCCESS');
  });

  it('7. REST API: GET /api/rf/incidents returns JSON list of logged jamming incidents', async () => {
    const res = await requestGet('/api/rf/incidents?limit=10');
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body), 'Response must be an array of incidents');
    assert.ok(res.body.length > 0, 'Should return at least one logged incident');
  });

  it('8. REST API: Exports rf_incidents table via CSV and JSON endpoints', async () => {
    // JSON export
    const jsonRes = await requestGet('/api/database/export/json?table=rf_incidents');
    assert.strictEqual(jsonRes.status, 200);
    assert.ok(Array.isArray(jsonRes.body), 'JSON export must be an array');

    // CSV export
    const csvRes = await requestGet('/api/database/export/csv?table=rf_incidents');
    assert.strictEqual(csvRes.status, 200);
    assert.ok(csvRes.raw.includes('id,timestamp,lat,lon,zone_id'), 'CSV must contain standard table headers');
  });
});
