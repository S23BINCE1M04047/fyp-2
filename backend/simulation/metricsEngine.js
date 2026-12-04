/**
 * AEGIS-7 Research Metrics & Computer Vision Evaluation Engine
 * Mathematical implementation of Intersection-over-Union (IoU), Precision, Recall,
 * F1-score, and statistical latency distributions for aerospace surveillance evaluation.
 */

class MetricsEngine {
  constructor() {
    this.defaultIouThreshold = 0.50;
  }

  /**
   * Convert various bounding box formats into standardized [x1, y1, x2, y2]
   * Supports:
   * 1. Array [x, y, width, height] (COCO format)
   * 2. Array [ymin, xmin, ymax, xmax] (TensorFlow format)
   * 3. Object { x, y, width, height }
   */
  normalizeBox(box, format = 'xywh') {
    if (Array.isArray(box)) {
      if (format === 'xywh') {
        const [x, y, w, h] = box;
        return [x, y, x + w, y + h];
      } else if (format === 'yxyx') {
        const [ymin, xmin, ymax, xmax] = box;
        return [xmin, ymin, xmax, ymax];
      } else {
        // [x1, y1, x2, y2]
        return box;
      }
    } else if (typeof box === 'object' && box !== null) {
      if (box.x !== undefined && box.width !== undefined) {
        return [box.x, box.y, box.x + box.width, box.y + box.height];
      }
      if (box.x1 !== undefined && box.x2 !== undefined) {
        return [box.x1, box.y1, box.x2, box.y2];
      }
    }
    return [0, 0, 0, 0];
  }

  /**
   * Calculate Intersection-over-Union (IoU) between two bounding boxes
   * @param {Array|Object} boxA - First bounding box
   * @param {Array|Object} boxB - Second bounding box
   * @param {string} [format='xywh'] - 'xywh' | 'yxyx' | 'corners'
   * @returns {number} IoU score between 0.0 and 1.0
   */
  calculateIoU(boxA, boxB, format = 'xywh') {
    const [ax1, ay1, ax2, ay2] = this.normalizeBox(boxA, format);
    const [bx1, by1, bx2, by2] = this.normalizeBox(boxB, format);

    // Compute intersection rectangle
    const interX1 = Math.max(ax1, bx1);
    const interY1 = Math.max(ay1, by1);
    const interX2 = Math.min(ax2, bx2);
    const interY2 = Math.min(ay2, by2);

    const interWidth = Math.max(0, interX2 - interX1);
    const interHeight = Math.max(0, interY2 - interY1);
    const interArea = interWidth * interHeight;

    if (interArea === 0) return 0.0;

    // Compute individual areas
    const areaA = Math.max(0, ax2 - ax1) * Math.max(0, ay2 - ay1);
    const areaB = Math.max(0, bx2 - bx1) * Math.max(0, by2 - by1);

    const unionArea = areaA + areaB - interArea;
    if (unionArea <= 0) return 0.0;

    return Number((interArea / unionArea).toFixed(4));
  }

  /**
   * Evaluate a set of predictions against ground-truth annotations
   * @param {Array} groundTruth - Array of { class, bbox }
   * @param {Array} predictions - Array of { class, bbox, score }
   * @param {number} [iouThreshold=0.50] - Minimum IoU to count as True Positive
   * @returns {object} Precision, Recall, F1, TP, FP, FN, and detailed matches
   */
  evaluateDetectionPerformance(groundTruth = [], predictions = [], iouThreshold = this.defaultIouThreshold) {
    let tp = 0;
    let fp = 0;
    const matchedGtIndices = new Set();
    const matchDetails = [];

    // Sort predictions descending by confidence score if available
    const sortedPreds = [...predictions].sort((a, b) => (b.score || b.confidence || 0) - (a.score || a.confidence || 0));

    sortedPreds.forEach((pred, pIdx) => {
      let bestIoU = 0.0;
      let bestGtIdx = -1;

      groundTruth.forEach((gt, gIdx) => {
        if (matchedGtIndices.has(gIdx)) return;

        // Class must match
        const predClass = (pred.class || pred.objectClass || '').toLowerCase();
        const gtClass = (gt.class || gt.objectClass || '').toLowerCase();

        if (predClass === gtClass) {
          const iou = this.calculateIoU(pred.bbox, gt.bbox);
          if (iou > bestIoU) {
            bestIoU = iou;
            bestGtIdx = gIdx;
          }
        }
      });

      if (bestIoU >= iouThreshold && bestGtIdx !== -1) {
        tp++;
        matchedGtIndices.add(bestGtIdx);
        matchDetails.push({
          predictionIndex: pIdx,
          groundTruthIndex: bestGtIdx,
          class: pred.class || pred.objectClass,
          iou: bestIoU,
          status: 'TP'
        });
      } else {
        fp++;
        matchDetails.push({
          predictionIndex: pIdx,
          groundTruthIndex: -1,
          class: pred.class || pred.objectClass,
          iou: bestIoU,
          status: 'FP'
        });
      }
    });

    const fn = groundTruth.length - matchedGtIndices.size;

    // Precision = TP / (TP + FP)
    const precision = (tp + fp) > 0 ? Number((tp / (tp + fp)).toFixed(4)) : 0.0;

    // Recall = TP / (TP + FN)
    const recall = (tp + fn) > 0 ? Number((tp / (tp + fn)).toFixed(4)) : 0.0;

    // F1 = 2 * (P * R) / (P + R)
    const f1Score = (precision + recall) > 0
      ? Number(((2 * precision * recall) / (precision + recall)).toFixed(4))
      : 0.0;

    const meanIoU = matchDetails.filter(m => m.status === 'TP').length > 0
      ? Number((matchDetails.filter(m => m.status === 'TP').reduce((sum, m) => sum + m.iou, 0) / tp).toFixed(4))
      : 0.0;

    return {
      iouThreshold,
      totalGroundTruth: groundTruth.length,
      totalPredictions: predictions.length,
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      precision,
      recall,
      f1Score,
      meanIoU,
      matches: matchDetails
    };
  }

  /**
   * Compute descriptive statistics on inference latency samples
   * @param {number[]} latencySamples - Latency values in milliseconds
   */
  computeLatencyStats(latencySamples = []) {
    if (!latencySamples || latencySamples.length === 0) {
      return { count: 0, meanMs: 0, minMs: 0, maxMs: 0, p95Ms: 0, stdDevMs: 0, avgFps: 0 };
    }

    const sorted = [...latencySamples].sort((a, b) => a - b);
    const count = sorted.length;
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const mean = sum / count;

    const min = sorted[0];
    const max = sorted[count - 1];

    const p95Index = Math.min(count - 1, Math.floor(count * 0.95));
    const p95 = sorted[p95Index];

    const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / count;
    const stdDev = Math.sqrt(variance);

    const avgFps = mean > 0 ? Number((1000.0 / mean).toFixed(1)) : 0;

    return {
      count,
      meanMs: Number(mean.toFixed(2)),
      minMs: Number(min.toFixed(2)),
      maxMs: Number(max.toFixed(2)),
      p95Ms: Number(p95.toFixed(2)),
      stdDevMs: Number(stdDev.toFixed(2)),
      avgFps
    };
  }

  /**
   * Built-in Synthetic Aerospace Dataset for Offline Verification
   * Represents typical ground vehicle and personnel surveillance targets.
   */
  getSyntheticBenchmarkDataset() {
    return {
      groundTruth: [
        { id: 'GT-01', class: 'person', bbox: [120, 80, 45, 95] },
        { id: 'GT-02', class: 'car', bbox: [240, 160, 180, 85] },
        { id: 'GT-03', class: 'truck', bbox: [420, 110, 220, 140] },
        { id: 'GT-04', class: 'backpack', bbox: [168, 145, 30, 35] },
        { id: 'GT-05', class: 'person', bbox: [520, 280, 42, 90] }
      ],
      samplePredictions: [
        { class: 'person', bbox: [122, 78, 44, 98], score: 0.91 },  // Match GT-01 (high IoU)
        { class: 'car', bbox: [235, 155, 190, 90], score: 0.88 },    // Match GT-02 (high IoU)
        { class: 'truck', bbox: [415, 105, 230, 145], score: 0.82 }, // Match GT-03 (high IoU)
        { class: 'backpack', bbox: [165, 140, 32, 38], score: 0.76 },// Match GT-04 (high IoU)
        { class: 'car', bbox: [80, 320, 60, 40], score: 0.42 }       // False Positive
        // GT-05 is missed (False Negative)
      ]
    };
  }
}

module.exports = new MetricsEngine();
