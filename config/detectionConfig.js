/**
 * AEGIS-7 Computer Vision & Detection Pipeline Configuration
 * Defines confidence thresholds, category color schemes, inference intervals, and model metadata.
 */

const detectionConfig = {
  model: {
    name: 'COCO-SSD',
    architecture: 'MobileNetV2',
    backend: 'webgl',
    maxDetections: 20
  },

  thresholds: {
    defaultConfidence: 0.60,
    minConfidence: 0.20,
    maxConfidence: 0.95,
    defaultInferenceIntervalMs: 150,
    highLatencyWarningMs: 250,
    lowFpsWarning: 5.0
  },

  categoryColors: {
    person: '#20C5E8',     // Cyan
    vehicle: '#3285FF',    // Blue
    animal: '#22C55E',     // Green
    equipment: '#F5A623',  // Amber
    unknown: '#8A9BB2'     // Muted
  },

  classCategories: {
    person: 'person',
    car: 'vehicle',
    motorcycle: 'vehicle',
    airplane: 'vehicle',
    bus: 'vehicle',
    train: 'vehicle',
    truck: 'vehicle',
    boat: 'vehicle',
    bicycle: 'vehicle',
    bird: 'animal',
    cat: 'animal',
    dog: 'animal',
    horse: 'animal',
    sheep: 'animal',
    cow: 'animal',
    backpack: 'equipment',
    handbag: 'equipment',
    suitcase: 'equipment',
    cell_phone: 'equipment',
    laptop: 'equipment'
  },

  disclaimer: 'AEGIS-7 executes local browser-based inference using COCO-SSD on optical frames. Detected objects are statistical visual classifications, not confirmed security threats.'
};

module.exports = detectionConfig;
