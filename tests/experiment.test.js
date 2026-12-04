/**
 * AEGIS-7 Research Experiment & Analytics Engine Unit Tests
 * Phase 9: Research Experiment Framework & Analytics
 *
 * Tests ScenarioManager, MetricsEngine, ReportGenerator, ExperimentEngine,
 * and Research Analytics REST API endpoints on isolated test port 3092.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');

// --- Unit Tests for ScenarioManager ---

describe('ScenarioManager - Research Benchmark Scenarios', () => {
  const { ScenarioManager } = require('../backend/simulation/scenarioManager');

  it('should define all 5 core benchmark scenarios', () => {
    const manager = new ScenarioManager();
    const scenarios = manager.getScenarios();

    assert.strictEqual(scenarios.length, 5);
    const ids = scenarios.map(s => s.id);
    assert.ok(ids.includes('SCENARIO_A'));
    assert.ok(ids.includes('SCENARIO_B'));
    assert.ok(ids.includes('SCENARIO_C'));
    assert.ok(ids.includes('SCENARIO_D'));
    assert.ok(ids.includes('SCENARIO_E'));
  });

  it('should return scenario details by identifier', () => {
    const manager = new ScenarioManager();
    const scA = manager.getScenario('SCENARIO_A');

    assert.ok(scA);
    assert.strictEqual(scA.code, 'EXP-A-NOMINAL');
    assert.strictEqual(scA.durationSec, 30);
    assert.ok(Array.isArray(scA.plannedEvents));
    assert.ok(scA.plannedEvents.length > 0);
    assert.strictEqual(scA.initialRFProfile, 'NORMAL');
    assert.strictEqual(scA.initialBatteryPercent, 100.0);
  });

  it('should return null for unknown scenario identifiers', () => {
    const manager = new ScenarioManager();
    assert.strictEqual(manager.getScenario('NON_EXISTENT'), null);
  });
});

// --- Unit Tests for MetricsEngine ---

describe('MetricsEngine - Computer Vision Math & Statistical Analytics', () => {
  const metricsEngine = require('../backend/simulation/metricsEngine');

  it('should correctly normalize bounding box representations', () => {
    // COCO [x, y, w, h]
    const norm1 = metricsEngine.normalizeBox([10, 20, 30, 40], 'xywh');
    assert.deepStrictEqual(norm1, [10, 20, 40, 60]);

    // TF [ymin, xmin, ymax, xmax]
    const norm2 = metricsEngine.normalizeBox([20, 10, 60, 40], 'yxyx');
    assert.deepStrictEqual(norm2, [10, 20, 40, 60]);

    // Object { x, y, width, height }
    const norm3 = metricsEngine.normalizeBox({ x: 10, y: 20, width: 30, height: 40 });
    assert.deepStrictEqual(norm3, [10, 20, 40, 60]);
  });

  it('should calculate exact Intersection-over-Union (IoU)', () => {
    // Identical boxes -> IoU = 1.0
    const iouIdentical = metricsEngine.calculateIoU([10, 10, 20, 20], [10, 10, 20, 20]);
    assert.strictEqual(iouIdentical, 1.0);

    // Completely disjoint boxes -> IoU = 0.0
    const iouDisjoint = metricsEngine.calculateIoU([0, 0, 10, 10], [50, 50, 10, 10]);
    assert.strictEqual(iouDisjoint, 0.0);

    // 50% overlap geometry:
    // Box A: [0, 0, 20, 20] area = 400
    // Box B: [10, 0, 20, 20] area = 400
    // Intersection: [10, 0, 20, 20] -> w=10, h=20, area = 200
    // Union = 400 + 400 - 200 = 600. IoU = 200 / 600 = 0.3333
    const iouPartial = metricsEngine.calculateIoU([0, 0, 20, 20], [10, 0, 20, 20]);
    assert.strictEqual(iouPartial, 0.3333);
  });

  it('should evaluate object detection performance with precision, recall, and F1', () => {
    const gt = [
      { class: 'person', bbox: [100, 100, 50, 80] },
      { class: 'car', bbox: [200, 200, 100, 60] }
    ];

    const preds = [
      { class: 'person', bbox: [102, 98, 48, 82], score: 0.92 }, // TP
      { class: 'drone', bbox: [500, 500, 40, 40], score: 0.85 }   // FP (no matching GT)
      // GT car is missed -> FN
    ];

    const res = metricsEngine.evaluateDetectionPerformance(gt, preds, 0.5);

    assert.strictEqual(res.totalGroundTruth, 2);
    assert.strictEqual(res.totalPredictions, 2);
    assert.strictEqual(res.truePositives, 1);
    assert.strictEqual(res.falsePositives, 1);
    assert.strictEqual(res.falseNegatives, 1);
    assert.strictEqual(res.precision, 0.5); // 1 / 2
    assert.strictEqual(res.recall, 0.5);    // 1 / 2
    assert.strictEqual(res.f1Score, 0.5);
    assert.ok(res.meanIoU > 0.8);
  });

  it('should compute descriptive statistics on inference latency', () => {
    const latencies = [20, 25, 22, 30, 28, 24, 21, 26, 29, 25];
    const stats = metricsEngine.computeLatencyStats(latencies);

    assert.strictEqual(stats.count, 10);
    assert.strictEqual(stats.minMs, 20);
    assert.strictEqual(stats.maxMs, 30);
    assert.strictEqual(stats.meanMs, 25);
    assert.ok(stats.p95Ms >= 29);
    assert.ok(stats.avgFps > 35 && stats.avgFps < 45);
  });

  it('should provide synthetic aerospace evaluation dataset', () => {
    const ds = metricsEngine.getSyntheticBenchmarkDataset();
    assert.ok(Array.isArray(ds.groundTruth));
    assert.ok(Array.isArray(ds.samplePredictions));
    assert.ok(ds.groundTruth.length >= 5);
  });
});

// --- Unit Tests for ReportGenerator ---

describe('ReportGenerator - Research Dossiers & CSV Formatting', () => {
  const reportGenerator = require('../backend/simulation/reportGenerator');

  const mockTrial = {
    id: 'TRL-TEST-001',
    scenarioId: 'SCENARIO_A',
    scenario: { name: 'Nominal Perimeter Patrol', code: 'EXP-A-NOMINAL' },
    timestamp: '2026-03-29T10:00:00.000Z',
    durationSec: 10,
    status: 'COMPLETED',
    finalState: 'MISSION_COMPLETE',
    summaryMetrics: {
      completionRatePct: 100,
      failsafesTriggered: 0,
      avgPacketLossPct: 0.0,
      energyConsumedWh: 2.5,
      finalHealthPct: 100
    },
    telemetryLog: [
      { elapsedSec: 0.0, state: 'READY', lat: 33.6, lon: 73.0, alt: 0, speed: 0, rfSignal: 100, rfLoss: 0, batterySoC: 100, voltage: 25.2, current: 1.2, systemHealth: 100 },
      { elapsedSec: 5.0, state: 'MISSION_ACTIVE', lat: 33.601, lon: 73.001, alt: 35, speed: 12, rfSignal: 98, rfLoss: 0, batterySoC: 98, voltage: 24.8, current: 18.5, systemHealth: 100 }
    ],
    eventsLog: [
      { elapsedSec: 0.0, type: 'STATE_CHANGE', note: 'Pre-flight checks' }
    ]
  };

  it('should generate properly formatted CSV data', () => {
    const csv = reportGenerator.generateCSV(mockTrial);

    assert.strictEqual(typeof csv, 'string');
    const lines = csv.trim().split('\n');
    assert.ok(lines.length >= 3);
    assert.ok(lines[0].includes('ElapsedSec'));
    assert.ok(lines[0].includes('BatterySoCPct'));
    assert.ok(lines[1].includes('0.0'));
    assert.ok(lines[2].includes('5.0'));
  });

  it('should generate a standalone printable HTML dossier', () => {
    const html = reportGenerator.generateHTMLReport(mockTrial);

    assert.strictEqual(typeof html, 'string');
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(html.includes('AEGIS-7 Research Evaluation Report'));
    assert.ok(html.includes('TRL-TEST-001'));
    assert.ok(html.includes('Nominal Perimeter Patrol'));
    assert.ok(html.includes('MISSION_COMPLETE'));
  });
});

// --- Unit Tests for ExperimentEngine ---

describe('ExperimentEngine - Automated Trial Execution', () => {
  const ExperimentEngine = require('../backend/simulation/experimentEngine');
  const { StateMachine, STATES } = require('../backend/simulation/stateMachine');
  const TelemetryEngine = require('../backend/simulation/telemetryEngine');
  const { BatteryEngine } = require('../backend/simulation/batteryEngine');
  const { DamageEngine } = require('../backend/simulation/damageEngine');
  const { CommunicationEngine } = require('../backend/simulation/communicationEngine');

  it('should initialize and manage trial lifecycle', () => {
    const fsm = new StateMachine(STATES.IDLE);
    const telem = new TelemetryEngine(fsm);
    const batt = new BatteryEngine(fsm);
    const dmg = new DamageEngine();
    const comm = new CommunicationEngine();

    const expEngine = new ExperimentEngine({
      stateMachine: fsm,
      telemetryEngine: telem,
      batteryEngine: batt,
      damageEngine: dmg,
      communicationEngine: comm
    });

    assert.strictEqual(expEngine.activeTrial, null);

    // Start a trial at 10x timeScale for rapid execution
    const trial = expEngine.startTrial('SCENARIO_A', { timeScale: 10.0 });
    assert.ok(trial);
    assert.strictEqual(trial.status, 'RUNNING');
    assert.strictEqual(trial.scenarioId, 'SCENARIO_A');

    // Trying to start another trial while running should throw
    assert.throws(() => {
      expEngine.startTrial('SCENARIO_B');
    }, /is currently running/);

    // Abort/stop trial
    const stopped = expEngine.stopTrial();
    assert.strictEqual(stopped.status, 'ABORTED');
    assert.strictEqual(expEngine.timerId, null);

    telem.pause();
    comm.stopMonitor();
  });
});

// --- Research Experiment HTTP Endpoints Tests (Port 3092) ---

describe('Research Experiment & Analytics HTTP Endpoints', () => {
  const TEST_PORT = 3092;
  const { app, experimentEngine } = require('../server');
  let testServer;

  before(() => {
    return new Promise((resolve) => {
      testServer = http.createServer(app);
      testServer.listen(TEST_PORT, resolve);
    });
  });

  after(() => {
    return new Promise((resolve) => {
      if (experimentEngine && experimentEngine.timerId) {
        clearInterval(experimentEngine.timerId);
      }
      testServer.close(resolve);
    });
  });

  it('GET /api/scenarios returns 200 and benchmark scenarios list', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/scenarios`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const list = JSON.parse(body);
          assert.ok(Array.isArray(list));
          assert.strictEqual(list.length, 5);
          assert.strictEqual(list[0].id, 'SCENARIO_A');
          resolve();
        });
      }).on('error', reject);
    });
  });

  it('GET /api/experiments returns 200 and history list', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/experiments`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const list = JSON.parse(body);
          assert.ok(Array.isArray(list));
          resolve();
        });
      }).on('error', reject);
    });
  });

  it('GET /api/metrics/cv/synthetic returns 200 and synthetic dataset', () => {
    return new Promise((resolve, reject) => {
      http.get(`http://localhost:${TEST_PORT}/api/metrics/cv/synthetic`, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const data = JSON.parse(body);
          assert.ok(data.groundTruth);
          assert.ok(data.samplePredictions);
          resolve();
        });
      }).on('error', reject);
    });
  });

  it('POST /api/metrics/cv/evaluate calculates precision and recall from payload', () => {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify({
        groundTruth: [{ class: 'drone', bbox: [50, 50, 40, 40] }],
        predictions: [{ class: 'drone', bbox: [52, 50, 38, 40], score: 0.9 }],
        iouThreshold: 0.5
      });

      const req = http.request(`http://localhost:${TEST_PORT}/api/metrics/cv/evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        }
      }, (res) => {
        assert.strictEqual(res.statusCode, 200);
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          const result = JSON.parse(body);
          assert.strictEqual(result.truePositives, 1);
          assert.strictEqual(result.falsePositives, 0);
          assert.strictEqual(result.precision, 1.0);
          assert.strictEqual(result.recall, 1.0);
          assert.strictEqual(result.f1Score, 1.0);
          resolve();
        });
      });

      req.on('error', reject);
      req.write(payload);
      req.end();
    });
  });

  it('POST /api/experiments/run starts trial and POST /api/experiments/stop aborts it', () => {
    return new Promise((resolve, reject) => {
      const runPayload = JSON.stringify({ scenarioId: 'SCENARIO_A' });

      const runReq = http.request(`http://localhost:${TEST_PORT}/api/experiments/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(runPayload)
        }
      }, (runRes) => {
        assert.strictEqual(runRes.statusCode, 200);
        let runBody = '';
        runRes.on('data', chunk => runBody += chunk);
        runRes.on('end', () => {
          const runData = JSON.parse(runBody);
          assert.strictEqual(runData.success, true);
          assert.strictEqual(runData.trial.status, 'RUNNING');

          // Now stop trial
          const stopReq = http.request(`http://localhost:${TEST_PORT}/api/experiments/stop`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
          }, (stopRes) => {
            assert.strictEqual(stopRes.statusCode, 200);
            let stopBody = '';
            stopRes.on('data', chunk => stopBody += chunk);
            stopRes.on('end', () => {
              const stopData = JSON.parse(stopBody);
              assert.strictEqual(stopData.success, true);
              assert.strictEqual(stopData.trial.status, 'ABORTED');
              resolve();
            });
          });

          stopReq.on('error', reject);
          stopReq.end();
        });
      });

      runReq.on('error', reject);
      runReq.write(runPayload);
      runReq.end();
    });
  });
});
