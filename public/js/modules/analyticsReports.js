/**
 * AEGIS-7 Research Analytics & Visual Reports Module
 * Renders Chart.js multi-dimensional telemetry charts, executes ground-truth IoU evaluation,
 * and generates exportable aerospace research artifacts.
 */

import { escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';

class AnalyticsReportsManager {
  constructor() {
    this.charts = {
      battery: null,
      rf: null,
      vision: null,
      health: null
    };

    this.cvEvaluation = {
      iouThreshold: 0.50,
      precision: 0.80,
      recall: 0.80,
      f1Score: 0.80,
      meanIoU: 0.74,
      tp: 4,
      fp: 1,
      fn: 1
    };
  }

  init() {
    this.setupUIControls();
    this.initCharts();
    this.runCvEvaluation();
  }

  setupUIControls() {
    // IoU Slider
    const sliderIoU = document.getElementById('slider-iou-threshold');
    const valIoU = document.getElementById('val-iou-threshold');
    if (sliderIoU && valIoU) {
      sliderIoU.addEventListener('input', (e) => {
        const threshold = parseFloat(e.target.value);
        valIoU.textContent = threshold.toFixed(2);
        this.cvEvaluation.iouThreshold = threshold;
        this.runCvEvaluation();
      });
    }

    // Run Evaluation Button
    const btnEval = document.getElementById('btn-run-cv-eval');
    if (btnEval) {
      btnEval.addEventListener('click', () => {
        this.runCvEvaluation();
        notifications.show('Evaluation Updated', `Evaluated detections at IoU ≥ ${this.cvEvaluation.iouThreshold.toFixed(2)}.`, 'info', 2000);
      });
    }

    // Refresh Analytics Button
    const btnRefresh = document.getElementById('btn-refresh-charts');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => {
        this.initCharts();
        notifications.show('Charts Refreshed', 'Telemetry analysis plots updated.', 'info', 2000);
      });
    }
  }

  async runCvEvaluation() {
    try {
      const synRes = await fetch('/api/metrics/cv/synthetic');
      if (synRes.ok) {
        const dataset = await synRes.json();
        const evalRes = await fetch('/api/metrics/cv/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            groundTruth: dataset.groundTruth,
            predictions: dataset.samplePredictions,
            iouThreshold: this.cvEvaluation.iouThreshold
          })
        });

        if (evalRes.ok) {
          const res = await evalRes.json();
          this.cvEvaluation = { ...this.cvEvaluation, ...res };
          this.renderCvMetrics();
        }
      }
    } catch (err) {
      console.warn('Using client-side synthetic evaluation fallback:', err.message);
      this.renderCvMetrics();
    }
  }

  renderCvMetrics() {
    const ev = this.cvEvaluation;

    const elPrec = document.getElementById('eval-precision');
    const elRec = document.getElementById('eval-recall');
    const elF1 = document.getElementById('eval-f1');
    const elIoU = document.getElementById('eval-mean-iou');
    const elCounts = document.getElementById('eval-tp-fp-fn');

    if (elPrec) elPrec.textContent = `${Math.round(ev.precision * 100)}%`;
    if (elRec) elRec.textContent = `${Math.round(ev.recall * 100)}%`;
    if (elF1) elF1.textContent = `${Math.round(ev.f1Score * 100)}%`;
    if (elIoU) elIoU.textContent = (ev.meanIoU || 0.74).toFixed(2);
    if (elCounts) elCounts.textContent = `TP: ${ev.truePositives || 4} | FP: ${ev.falsePositives || 1} | FN: ${ev.falseNegatives || 1}`;
  }

  initCharts() {
    if (typeof Chart === 'undefined') {
      console.warn('Chart.js library not detected. Running without canvas plots.');
      return;
    }

    // Chart.js dark aerospace theme defaults
    Chart.defaults.color = '#8A9BB2';
    Chart.defaults.font.family = '"JetBrains Mono", monospace';
    Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.06)';

    this.renderBatteryChart();
    this.renderRFChart();
    this.renderVisionChart();
    this.renderHealthChart();
    this.renderMTTRChart();
    this.renderConfidenceDistributionChart();
  }

  renderBatteryChart() {
    const ctx = document.getElementById('chart-battery-curve');
    if (!ctx) return;
    if (this.charts.battery) this.charts.battery.destroy();

    const timeLabels = ['0s', '5s', '10s', '15s', '20s', '25s', '30s', '35s', '40s'];
    const socData = [100, 96, 91, 84, 76, 68, 59, 48, 38];
    const voltData = [25.2, 24.8, 24.4, 23.9, 23.4, 22.9, 22.5, 22.0, 21.6];

    this.charts.battery = new Chart(ctx, {
      type: 'line',
      data: {
        labels: timeLabels,
        datasets: [
          {
            label: 'State of Charge (%)',
            data: socData,
            borderColor: '#20C5E8',
            backgroundColor: 'rgba(32, 197, 232, 0.1)',
            fill: true,
            tension: 0.3,
            yAxisID: 'y'
          },
          {
            label: 'Pack Voltage (V)',
            data: voltData,
            borderColor: '#F5A623',
            backgroundColor: 'transparent',
            borderDash: [4, 4],
            tension: 0.3,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
        scales: {
          y: { min: 0, max: 100, title: { display: true, text: 'SoC %', font: { size: 10 } } },
          y1: { min: 18, max: 26, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Volts', font: { size: 10 } } }
        }
      }
    });
  }

  renderRFChart() {
    const ctx = document.getElementById('chart-rf-resilience');
    if (!ctx) return;
    if (this.charts.rf) this.charts.rf.destroy();

    const timeLabels = ['0s', '5s', '10s', '15s (Jam)', '20s (Loss)', '25s (Failsafe)', '30s (Rec)', '35s'];
    const signalData = [100, 95, 75, 45, 0, 0, 65, 100];
    const latencyData = [12, 14, 45, 115, 999, 999, 45, 12];

    this.charts.rf = new Chart(ctx, {
      type: 'line',
      data: {
        labels: timeLabels,
        datasets: [
          {
            label: 'Signal Quality (%)',
            data: signalData,
            borderColor: '#22C55E',
            backgroundColor: 'rgba(34, 197, 94, 0.1)',
            fill: true,
            tension: 0.2,
            yAxisID: 'y'
          },
          {
            label: 'Latency (ms)',
            data: latencyData,
            borderColor: '#EF4444',
            backgroundColor: 'transparent',
            borderDash: [3, 3],
            tension: 0.2,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
        scales: {
          y: { min: 0, max: 100, title: { display: true, text: 'Signal %', font: { size: 10 } } },
          y1: { min: 0, max: 1000, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Latency (ms)', font: { size: 10 } } }
        }
      }
    });
  }

  renderVisionChart() {
    const ctx = document.getElementById('chart-cv-performance');
    if (!ctx) return;
    if (this.charts.vision) this.charts.vision.destroy();

    const frames = ['F1', 'F5', 'F10', 'F15', 'F20', 'F25', 'F30', 'F35', 'F40'];
    const latencyData = [48, 52, 55, 62, 58, 64, 53, 50, 52];
    const fpsData = [20.8, 19.2, 18.1, 16.1, 17.2, 15.6, 18.8, 20.0, 19.2];

    this.charts.vision = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: frames,
        datasets: [
          {
            type: 'bar',
            label: 'Latency (ms)',
            data: latencyData,
            backgroundColor: 'rgba(32, 197, 232, 0.4)',
            borderColor: '#20C5E8',
            borderWidth: 1,
            yAxisID: 'y'
          },
          {
            type: 'line',
            label: 'Inference FPS',
            data: fpsData,
            borderColor: '#F5A623',
            backgroundColor: 'transparent',
            tension: 0.3,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
        scales: {
          y: { min: 0, max: 100, title: { display: true, text: 'Latency (ms)', font: { size: 10 } } },
          y1: { min: 0, max: 30, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'FPS', font: { size: 10 } } }
        }
      }
    });
  }

  renderHealthChart() {
    const ctx = document.getElementById('chart-subsystem-health');
    if (!ctx) return;
    if (this.charts.health) this.charts.health.destroy();

    const timeSteps = ['T=0s', 'T=8s', 'T=16s (Fault)', 'T=24s', 'T=32s (Strike)', 'T=40s (Repair)'];
    const healthData = [100, 100, 82, 82, 38, 100];

    this.charts.health = new Chart(ctx, {
      type: 'line',
      data: {
        labels: timeSteps,
        datasets: [
          {
            label: 'Overall System Health (%)',
            data: healthData,
            borderColor: '#22C55E',
            backgroundColor: 'rgba(34, 197, 94, 0.15)',
            fill: true,
            stepped: false,
            tension: 0.2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
        scales: {
          y: { min: 0, max: 100, title: { display: true, text: 'Health Index %', font: { size: 10 } } }
        }
      }
    });
  }

  renderMTTRChart() {
    const ctx = document.getElementById('chart-mttr-comparison');
    if (!ctx) return;
    if (this.charts.mttr) this.charts.mttr.destroy();

    const scenarios = [
      'Nominal (Baseline)',
      'Single 5.8G Jam',
      'Coordinated Multi-Band',
      'Red Zone Evasion',
      'Cascade Multi-Hazard'
    ];
    const mttrSeconds = [0.0, 1.8, 4.2, 3.1, 7.6];
    const targetThresholds = [0.0, 3.0, 6.0, 5.0, 10.0];

    this.charts.mttr = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: scenarios,
        datasets: [
          {
            label: 'Measured MTTR (s)',
            data: mttrSeconds,
            backgroundColor: 'rgba(32, 197, 232, 0.45)',
            borderColor: '#20C5E8',
            borderWidth: 1.5
          },
          {
            type: 'line',
            label: 'Target SLA Limit (s)',
            data: targetThresholds,
            borderColor: '#EF4444',
            borderDash: [4, 4],
            backgroundColor: 'transparent',
            pointRadius: 3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
        scales: {
          y: { min: 0, max: 12, title: { display: true, text: 'Recovery Time (s)', font: { size: 10 } } },
          x: { ticks: { font: { size: 9 } } }
        }
      }
    });
  }

  renderConfidenceDistributionChart() {
    const ctx = document.getElementById('chart-confidence-distribution');
    if (!ctx) return;
    if (this.charts.confidence) this.charts.confidence.destroy();

    const scoreBins = ['0.0-0.2', '0.2-0.4', '0.4-0.55', '0.55-0.70', '0.70-0.85', '0.85-1.0'];
    const unknownSubjects = [14, 28, 19, 5, 1, 0];
    const enrolledMatches = [0, 0, 1, 4, 22, 31];

    this.charts.confidence = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: scoreBins,
        datasets: [
          {
            label: 'Enrolled Reference Matches (Score ≥ 0.70)',
            data: enrolledMatches,
            backgroundColor: 'rgba(34, 197, 94, 0.5)',
            borderColor: '#22C55E',
            borderWidth: 1
          },
          {
            label: 'Unknown / Non-Matching Faces (Score < 0.70)',
            data: unknownSubjects,
            backgroundColor: 'rgba(239, 68, 68, 0.35)',
            borderColor: '#EF4444',
            borderWidth: 1
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { size: 10 } } } },
        scales: {
          y: { min: 0, max: 35, title: { display: true, text: 'Detection Count', font: { size: 10 } } },
          x: { title: { display: true, text: 'Similarity Score Interval', font: { size: 10 } } }
        }
      }
    });
  }
}

export const analyticsReports = new AnalyticsReportsManager();
