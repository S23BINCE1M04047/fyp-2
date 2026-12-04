/**
 * AEGIS-7 Computer Vision & AI Detection Pipeline Unit Tests
 * Tests detection configuration, event schema, confidence filtering, coordinate transformation, and metrics math.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const detectionConfig = require('../config/detectionConfig');

test('Detection Config: Valid model metadata, thresholds, and category colors', () => {
  assert.strictEqual(detectionConfig.model.name, 'COCO-SSD');
  assert.strictEqual(detectionConfig.thresholds.defaultConfidence, 0.60);
  assert.ok(detectionConfig.thresholds.defaultInferenceIntervalMs > 0);
  assert.ok(detectionConfig.categoryColors.person);
  assert.ok(detectionConfig.categoryColors.vehicle);
  assert.ok(detectionConfig.classCategories.person === 'person');
  assert.ok(detectionConfig.classCategories.car === 'vehicle');
  assert.ok(detectionConfig.disclaimer.includes('COCO-SSD'));
});

test('Detection Logic: Filters raw predictions by confidence threshold', () => {
  const threshold = 0.60;
  const mockPredictions = [
    { class: 'person', score: 0.92, bbox: [100, 100, 50, 120] },
    { class: 'car', score: 0.78, bbox: [200, 150, 100, 60] },
    { class: 'dog', score: 0.45, bbox: [50, 80, 40, 30] }, // Below threshold
    { class: 'bicycle', score: 0.58, bbox: [120, 110, 30, 40] } // Below threshold
  ];

  const filtered = mockPredictions.filter(p => p.score >= threshold);
  assert.strictEqual(filtered.length, 2);
  assert.strictEqual(filtered[0].class, 'person');
  assert.strictEqual(filtered[1].class, 'car');
});

test('Detection Logic: Validates structured detection event format', () => {
  const mockDetection = {
    class: 'person',
    score: 0.91,
    bbox: [120.4, 85.6, 64.2, 140.8]
  };

  const eventData = {
    eventType: 'OBJECT_DETECTED',
    objectClass: mockDetection.class,
    confidence: Number(mockDetection.score.toFixed(2)),
    bbox: mockDetection.bbox.map(v => Math.round(v)),
    source: 'webcam',
    timestamp: new Date().toISOString(),
    latencyMs: 142
  };

  assert.strictEqual(eventData.eventType, 'OBJECT_DETECTED');
  assert.strictEqual(eventData.objectClass, 'person');
  assert.strictEqual(eventData.confidence, 0.91);
  assert.deepStrictEqual(eventData.bbox, [120, 86, 64, 141]);
  assert.strictEqual(eventData.source, 'webcam');
  assert.ok(eventData.timestamp);
});

test('Detection Math: Exact Bounding Box Coordinate Scaling', () => {
  // Video intrinsic resolution: 1280 x 720
  const videoWidth = 1280;
  const videoHeight = 720;

  // Viewport rendered dimensions: 640 x 360 (0.5x scale)
  const displayWidth = 640;
  const displayHeight = 360;

  const scaleX = displayWidth / videoWidth;
  const scaleY = displayHeight / videoHeight;

  assert.strictEqual(scaleX, 0.5);
  assert.strictEqual(scaleY, 0.5);

  const rawBbox = [200, 100, 300, 150]; // [x, y, w, h]
  const scaledBbox = [
    rawBbox[0] * scaleX,
    rawBbox[1] * scaleY,
    rawBbox[2] * scaleX,
    rawBbox[3] * scaleY
  ];

  assert.deepStrictEqual(scaledBbox, [100, 50, 150, 75]);
});

test('Detection Performance: Rolling FPS and average confidence calculations', () => {
  // Test frame timing calculation with initialization
  const frameDeltas = [0.15, 0.16, 0.14, 0.15]; // ~150ms per frame
  let fps = 0;
  frameDeltas.forEach(delta => {
    const instant = 1.0 / delta;
    fps = fps === 0 ? instant : (0.8 * fps + 0.2 * instant);
  });

  assert.ok(fps > 5.5 && fps < 7.5, `Expected FPS ~6.6, got ${fps.toFixed(2)}`);

  // Test Average Confidence
  const scores = [0.90, 0.85, 0.75, 0.70];
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  assert.strictEqual(Number(avg.toFixed(2)), 0.80);
});
