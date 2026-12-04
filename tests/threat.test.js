/**
 * AEGIS-7 Threat Engine & Incident Management Unit Tests
 * Phase 7: Threat & Incident Management
 *
 * Tests multi-source threat classification, CV confidence thresholds,
 * deduplication logic, RF anomaly triage, acknowledgment workflow,
 * and the /api/threats HTTP API endpoint.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

// --- Unit Tests for ThreatEngine ---

describe('ThreatEngine - Classification & Lifecycle', () => {
  const { ThreatEngine, THREAT_SEVERITY, INCIDENT_SOURCES } = require('../backend/simulation/threatEngine');

  it('should initialize with empty incidents and zeroed counters', () => {
    const engine = new ThreatEngine();
    const stats = engine.getStats();

    assert.strictEqual(stats.total, 0);
    assert.strictEqual(stats.notice, 0);
    assert.strictEqual(stats.warning, 0);
    assert.strictEqual(stats.critical, 0);
    assert.strictEqual(stats.emergency, 0);
    assert.strictEqual(stats.acknowledged, 0);
    assert.strictEqual(stats.unacknowledged, 0);
    assert.strictEqual(stats.incidentCount, 0);
    assert.deepStrictEqual(engine.getIncidents(), []);
  });

  it('should classify CV detections according to confidence thresholds', () => {
    const engine = new ThreatEngine();

    // Person at 70% confidence (< 85% high threshold) -> WARNING
    const inc1 = engine.processDetection({
      objectClass: 'person',
      confidence: 0.70,
      category: 'person'
    });
    assert.ok(inc1);
    assert.strictEqual(inc1.severity, THREAT_SEVERITY.WARNING);
    assert.strictEqual(inc1.source, INCIDENT_SOURCES.CV_DETECTION);
    assert.strictEqual(inc1.acknowledged, false);

    // Car at 85% confidence (>= 80% threshold) -> WARNING
    const inc2 = engine.processDetection({
      objectClass: 'car',
      confidence: 0.85,
      category: 'vehicle'
    });
    assert.ok(inc2);
    assert.strictEqual(inc2.severity, THREAT_SEVERITY.WARNING);

    // Airplane at 90% confidence (>= 75% threshold) -> EMERGENCY
    const inc3 = engine.processDetection({
      objectClass: 'airplane',
      confidence: 0.90,
      category: 'vehicle'
    });
    assert.ok(inc3);
    assert.strictEqual(inc3.severity, THREAT_SEVERITY.EMERGENCY);

    // Unlisted/unknown class -> NOTICE
    const inc4 = engine.processDetection({
      objectClass: 'umbrella',
      confidence: 0.65,
      category: 'unknown'
    });
    assert.ok(inc4);
    assert.strictEqual(inc4.severity, THREAT_SEVERITY.NOTICE);
  });

  it('should enforce deduplication window for repeated CV detections of same class', () => {
    const engine = new ThreatEngine();

    const first = engine.processDetection({ objectClass: 'person', confidence: 0.90 });
    assert.ok(first, 'First detection of person should create an incident');

    // Immediate second detection of person should be deduplicated
    const second = engine.processDetection({ objectClass: 'person', confidence: 0.92 });
    assert.strictEqual(second, null, 'Immediate second detection of person must be suppressed');

    // Detection of different class should be processed immediately
    const otherClass = engine.processDetection({ objectClass: 'truck', confidence: 0.88 });
    assert.ok(otherClass, 'Different object class should not be deduplicated');
  });

  it('should classify RF anomalies with appropriate severity', () => {
    const engine = new ThreatEngine();

    // COMPLETE_LOSS / DISCONNECTED -> CRITICAL
    const rfLost = engine.processRFAnomaly({
      state: 'DISCONNECTED',
      signalPercent: 0,
      packetLossPercent: 100,
      profile: 'COMPLETE_LOSS'
    });
    assert.strictEqual(rfLost.severity, THREAT_SEVERITY.CRITICAL);
    assert.strictEqual(rfLost.source, INCIDENT_SOURCES.RF_ANOMALY);

    // DEGRADED / UNSTABLE -> WARNING
    const rfDegraded = engine.processRFAnomaly({
      state: 'DEGRADED',
      signalPercent: 65,
      packetLossPercent: 12,
      profile: 'MILD_INTERFERENCE'
    });
    assert.strictEqual(rfDegraded.severity, THREAT_SEVERITY.WARNING);

    // CONNECTED -> NOTICE
    const rfNominal = engine.processRFAnomaly({
      state: 'CONNECTED',
      signalPercent: 100,
      packetLossPercent: 0,
      profile: 'NORMAL'
    });
    assert.strictEqual(rfNominal.severity, THREAT_SEVERITY.NOTICE);
  });

  it('should classify autonomous failsafe events as EMERGENCY', () => {
    const engine = new ThreatEngine();

    const failsafe = engine.processFailsafe({
      policy: 'RTH',
      blackoutDurationSec: '3.5',
      timestamp: new Date().toISOString()
    });

    assert.strictEqual(failsafe.severity, THREAT_SEVERITY.EMERGENCY);
    assert.strictEqual(failsafe.source, INCIDENT_SOURCES.FAILSAFE);
    assert.ok(failsafe.title.includes('RTH'));
  });

  it('should classify critical state transitions and ignore benign transitions', () => {
    const engine = new ThreatEngine();

    // Critical transition -> CRITICAL
    const crit = engine.processStateTransition({
      from: 'MISSION_ACTIVE',
      to: 'EMERGENCY',
      reason: 'Critical hardware anomaly'
    });
    assert.ok(crit);
    assert.strictEqual(crit.severity, THREAT_SEVERITY.CRITICAL);

    // Caution transition -> WARNING
    const warn = engine.processStateTransition({
      from: 'MISSION_ACTIVE',
      to: 'CAUTION',
      reason: 'Approaching geofence boundary'
    });
    assert.ok(warn);
    assert.strictEqual(warn.severity, THREAT_SEVERITY.WARNING);

    // Normal transition -> null
    const benign = engine.processStateTransition({
      from: 'IDLE',
      to: 'READY',
      reason: 'Pre-flight check passed'
    });
    assert.strictEqual(benign, null);
  });

  it('should allow creation of manual operator incidents', () => {
    const engine = new ThreatEngine();

    const manual = engine.createManualIncident(
      'Perimeter Intrusion Reported',
      'Ground observer reported visual sighting near Sector B',
      THREAT_SEVERITY.CRITICAL
    );

    assert.ok(manual.id.startsWith('INC-'));
    assert.strictEqual(manual.source, INCIDENT_SOURCES.OPERATOR);
    assert.strictEqual(manual.severity, THREAT_SEVERITY.CRITICAL);
    assert.strictEqual(manual.acknowledged, false);
  });

  it('should manage individual and bulk incident acknowledgment workflow', () => {
    const engine = new ThreatEngine();

    const inc1 = engine.createManualIncident('Incident 1', 'Test', THREAT_SEVERITY.WARNING);
    const inc2 = engine.createManualIncident('Incident 2', 'Test', THREAT_SEVERITY.NOTICE);

    let stats = engine.getStats();
    assert.strictEqual(stats.total, 2);
    assert.strictEqual(stats.unacknowledged, 2);
    assert.strictEqual(stats.acknowledged, 0);

    // Acknowledge single incident
    const ackResult = engine.acknowledgeIncident(inc1.id, 'operator-alpha');
    assert.ok(ackResult);
    assert.strictEqual(ackResult.acknowledged, true);
    assert.strictEqual(ackResult.acknowledgedBy, 'operator-alpha');
    assert.ok(ackResult.acknowledgedAt);

    stats = engine.getStats();
    assert.strictEqual(stats.acknowledged, 1);
    assert.strictEqual(stats.unacknowledged, 1);

    // Acknowledging an already acknowledged incident is idempotent
    engine.acknowledgeIncident(inc1.id, 'operator-beta');
    stats = engine.getStats();
    assert.strictEqual(stats.acknowledged, 1);

    // Bulk acknowledge remaining
    const bulkCount = engine.acknowledgeAll('supervisor');
    assert.strictEqual(bulkCount, 1);

    stats = engine.getStats();
    assert.strictEqual(stats.acknowledged, 2);
    assert.strictEqual(stats.unacknowledged, 0);
  });

  it('should filter incidents and reset properly', () => {
    const engine = new ThreatEngine();

    engine.createManualIncident('Warn Inc', 'desc', THREAT_SEVERITY.WARNING);
    engine.createManualIncident('Notice Inc', 'desc', THREAT_SEVERITY.NOTICE);
    engine.createManualIncident('Crit Inc', 'desc', THREAT_SEVERITY.CRITICAL);

    // Filter by severity
    const warnings = engine.getIncidents({ severity: THREAT_SEVERITY.WARNING });
    assert.strictEqual(warnings.length, 1);
    assert.strictEqual(warnings[0].title, 'Warn Inc');

    // Filter by limit
    const limited = engine.getIncidents({ limit: 2 });
    assert.strictEqual(limited.length, 2);

    // Reset
    engine.reset();
    assert.strictEqual(engine.getIncidents().length, 0);
    assert.strictEqual(engine.getStats().total, 0);
  });
});

// --- HTTP API Tests for /api/threats ---

describe('/api/threats HTTP Endpoint', () => {
  const { app } = require('../server');
  let testServer;
  const TEST_PORT = 3094;

  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      testServer.close(resolve);
    });
  });

  it('should return threat statistics and incident history with 200 OK', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/threats`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        assert.ok(res.headers['content-type'].includes('application/json'));

        let body = '';
        res.on('data', (chunk) => body += chunk);
        res.on('end', () => {
          const data = JSON.parse(body);
          assert.ok(data.stats, 'Response must include stats');
          assert.strictEqual(typeof data.stats.total, 'number');
          assert.strictEqual(typeof data.stats.notice, 'number');
          assert.strictEqual(typeof data.stats.warning, 'number');
          assert.strictEqual(typeof data.stats.critical, 'number');
          assert.strictEqual(typeof data.stats.emergency, 'number');
          assert.strictEqual(typeof data.stats.acknowledged, 'number');
          assert.strictEqual(typeof data.stats.unacknowledged, 'number');
          assert.ok(Array.isArray(data.incidents), 'Response must include incidents array');
          resolve();
        });
      }).on('error', reject);
    });
  });
});
