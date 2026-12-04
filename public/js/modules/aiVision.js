/**
 * AEGIS-7 AI Computer Vision & Surveillance Pipeline
 * Browser-based TensorFlow.js COCO-SSD object detection engine with webcam, recorded video, and HUD overlays.
 */

import { formatTime, formatPreciseTime, escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { statusIndicators } from '../components/statusIndicators.js';
import { socketClient } from '../socketClient.js';
import { faceSurveillance } from './faceSurveillance.js';

class AIVisionModule {
  constructor() {
    this.model = null;
    this.modelStatus = 'UNLOADED'; // UNLOADED, LOADING, READY, ERROR
    this.modelInitTimeMs = 0;

    // Elements
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.overviewPreviewCanvas = null;
    this.overviewPreviewCtx = null;

    // Active Source: 'webcam' | 'file' | 'synthetic'
    this.activeSource = 'webcam';
    this.webcamStream = null;

    // Detection Parameters
    this.confidenceThreshold = 0.60;
    this.inferenceIntervalMs = 150;
    this.showBoundingBoxes = true;
    this.showLabels = true;
    this.showConfidence = true;
    this.detectionPaused = false;

    // Performance Metrics
    this.isInferring = false;
    this.intervalId = null;
    this.frameCount = 0;
    this.totalDetectionsCount = 0;
    this.lastInferenceDurationMs = 0;
    this.latencyHistory = [];
    this.fps = 0;
    this.lastFrameTime = performance.now();
    this.confidenceSum = 0;
    this.recentDetections = [];

    // Category Color Palette
    this.categoryColors = {
      person: '#20C5E8',     // Cyan
      car: '#3285FF',        // Blue
      truck: '#3285FF',
      bus: '#3285FF',
      motorcycle: '#3285FF',
      bicycle: '#3285FF',
      airplane: '#3285FF',
      boat: '#3285FF',
      bird: '#22C55E',       // Green
      dog: '#22C55E',
      cat: '#22C55E',
      backpack: '#F5A623',   // Amber
      handbag: '#F5A623',
      suitcase: '#F5A623',
      cell_phone: '#F5A623',
      default: '#F5A623'
    };

    // Throttle for event stream logging (prevents spamming 10 events per second)
    this.lastLoggedTimeByClass = {};
  }

  init() {
    this.video = document.getElementById('vision-video-feed');
    this.canvas = document.getElementById('vision-overlay-canvas');
    if (this.canvas) {
      this.ctx = this.canvas.getContext('2d');
    }

    this.overviewPreviewCanvas = document.getElementById('overview-optical-canvas');
    if (this.overviewPreviewCanvas) {
      this.overviewPreviewCtx = this.overviewPreviewCanvas.getContext('2d');
    }

    this.setupUIControls();
    this.loadModel();
  }

  /**
   * Load COCO-SSD Model via TensorFlow.js
   */
  async loadModel() {
    this.modelStatus = 'LOADING';
    this.updateStatusBadge();
    eventLog.addEvent('Initializing TensorFlow.js COCO-SSD object detection model...', 'INFO', 'AI_VISION');

    if (typeof cocoSsd === 'undefined') {
      this.modelStatus = 'ERROR';
      this.updateStatusBadge('TF.js Unavailable');
      eventLog.addEvent('COCO-SSD library not detected. Check network CDN connection.', 'CRITICAL', 'AI_VISION');
      notifications.show('AI Model Error', 'TensorFlow.js COCO-SSD library not loaded.', 'critical');
      return;
    }

    try {
      const start = performance.now();
      // Load model using MobileNetV2 architecture for optimal browser balance of speed and accuracy
      this.model = await cocoSsd.load({ base: 'mobilenet_v2' });
      this.modelInitTimeMs = Math.round(performance.now() - start);
      this.modelStatus = 'READY';

      this.updateStatusBadge();
      eventLog.addEvent(`COCO-SSD loaded successfully in ${this.modelInitTimeMs} ms (MobileNetV2 WebGL).`, 'INFO', 'AI_VISION');
      notifications.show('AI Surveillance Ready', `COCO-SSD model initialized in ${this.modelInitTimeMs}ms.`, 'success', 3000);

      // Start inference loop
      this.startInferenceLoop();
    } catch (err) {
      this.modelStatus = 'ERROR';
      this.updateStatusBadge('Load Failed');
      eventLog.addEvent(`Failed to load COCO-SSD: ${err.message}`, 'CRITICAL', 'AI_VISION');
      notifications.show('Model Load Error', err.message, 'critical');
    }
  }

  updateStatusBadge(customText = null) {
    const badge = document.getElementById('vision-model-status-badge');
    const initTimeEl = document.getElementById('vision-model-init-time');

    if (badge) {
      badge.className = `status-pill ${this.modelStatus === 'READY' ? 'online' : this.modelStatus === 'LOADING' ? 'sim' : 'offline'}`;
      badge.textContent = customText || this.modelStatus;
    }
    if (initTimeEl) {
      initTimeEl.textContent = `${this.modelInitTimeMs} ms`;
    }
  }

  /**
   * Start Webcam Stream
   */
  async startWebcam() {
    this.stopActiveSource();
    this.activeSource = 'webcam';
    this.updateSourceTabs();

    eventLog.addEvent('Requesting laptop webcam optical stream...', 'INFO', 'AI_VISION');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      notifications.show('Camera Unsupported', 'getUserMedia is not supported by your browser.', 'critical');
      eventLog.addEvent('Camera access unsupported by browser.', 'CRITICAL', 'AI_VISION');
      return;
    }

    try {
      const constraints = {
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user'
        },
        audio: false
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.webcamStream = stream;
      this.video.srcObject = stream;
      this.video.src = '';

      await new Promise(resolve => {
        this.video.onloadedmetadata = () => {
          this.video.play();
          resolve();
        };
      });

      this.updateSourceStatus('WEBCAM: ACTIVE', 'online');
      eventLog.addEvent('Laptop webcam optical stream active.', 'INFO', 'AI_VISION');
      notifications.show('Webcam Connected', 'Live surveillance camera active.', 'success', 2500);

      this.startInferenceLoop();
    } catch (err) {
      let msg = err.message;
      if (err.name === 'NotAllowedError') {
        msg = 'Camera permission denied by user or system policy.';
      } else if (err.name === 'NotFoundError') {
        msg = 'No physical webcam detected on this device.';
      } else if (err.name === 'NotReadableError') {
        msg = 'Webcam is currently in use by another application.';
      }

      this.updateSourceStatus('CAMERA UNAVAILABLE', 'offline');
      eventLog.addEvent(`Webcam acquisition failed: ${msg}`, 'WARNING', 'AI_VISION');
      notifications.show('Camera Unavailable', msg, 'warning', 4500);
    }
  }

  /**
   * Load Recorded Video File
   */
  loadVideoFile(file) {
    if (!file) return;

    this.stopActiveSource();
    this.activeSource = 'file';
    this.updateSourceTabs();

    const objectUrl = URL.createObjectURL(file);
    this.video.srcObject = null;
    this.video.src = objectUrl;
    this.video.loop = true;
    this.video.muted = true;

    const fileInfo = document.getElementById('vision-file-info');
    if (fileInfo) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      fileInfo.textContent = `${file.name} (${sizeMb} MB)`;
    }

    this.video.onloadedmetadata = () => {
      this.video.play();
      this.updateSourceStatus(`PLAYING: ${file.name.slice(0, 15)}...`, 'online');
      eventLog.addEvent(`Loaded recorded video file: ${file.name} (${file.type})`, 'INFO', 'AI_VISION');
      notifications.show('Video Loaded', `Processing recorded footage: ${file.name}`, 'info', 2500);
      this.startInferenceLoop();
    };

    this.video.onerror = (err) => {
      this.updateSourceStatus('VIDEO ERROR', 'offline');
      eventLog.addEvent(`Failed to play video file: ${file.name}`, 'CRITICAL', 'AI_VISION');
      notifications.show('Playback Error', 'Unsupported video format or invalid codec.', 'critical');
    };
  }

  /**
   * Load Synthetic Simulated Aerial Surveillance Feed (Fallback Demonstrator)
   */
  startSyntheticFeed() {
    this.stopActiveSource();
    this.activeSource = 'synthetic';
    this.updateSourceTabs();

    eventLog.addEvent('Initializing synthetic aerial surveillance video canvas...', 'INFO', 'AI_VISION');

    // Create offscreen synthetic simulation canvas
    const offCanvas = document.createElement('canvas');
    offCanvas.width = 640;
    offCanvas.height = 480;
    const offCtx = offCanvas.getContext('2d');

    let xPerson = 120;
    let xCar = 380;
    let tick = 0;

    const drawFrame = () => {
      tick++;
      // Dark tarmac ground plane
      offCtx.fillStyle = '#172230';
      offCtx.fillRect(0, 0, 640, 480);

      // Road markings
      offCtx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      offCtx.lineWidth = 4;
      offCtx.setLineDash([20, 20]);
      offCtx.beginPath();
      offCtx.moveTo(0, 240);
      offCtx.lineTo(640, 240);
      offCtx.stroke();
      offCtx.setLineDash([]);

      // Moving Vehicle Target (Blue rectangle resembling car top-down)
      xCar = (xCar + 2) % 680;
      offCtx.fillStyle = '#2b4c7e';
      offCtx.fillRect(xCar - 40, 180, 80, 45);
      offCtx.fillStyle = '#10223b';
      offCtx.fillRect(xCar - 20, 190, 40, 25); // Windshield

      // Moving Pedestrian Target
      xPerson = (xPerson + 1) % 680;
      offCtx.fillStyle = '#e8d8c8';
      offCtx.beginPath();
      offCtx.arc(xPerson, 320, 12, 0, Math.PI * 2);
      offCtx.fill();
      offCtx.fillStyle = '#3a506b';
      offCtx.fillRect(xPerson - 8, 332, 16, 26);

      // Overlay Timestamp
      offCtx.fillStyle = '#20C5E8';
      offCtx.font = '12px "JetBrains Mono", monospace';
      offCtx.fillText(`[AEGIS-7 OPTICAL SIM] UTC: ${new Date().toISOString().split('T')[1].slice(0, 8)}`, 20, 30);
    };

    const stream = offCanvas.captureStream(25); // 25 FPS synthetic stream
    setInterval(drawFrame, 40);

    this.video.srcObject = stream;
    this.video.src = '';
    this.video.play();

    this.updateSourceStatus('SYNTHETIC FEED ACTIVE', 'sim');
    notifications.show('Synthetic Optical Feed', 'Simulated aerial targets running for demonstration.', 'info', 2500);
    this.startInferenceLoop();
  }

  /**
   * Stop Active Video Source Cleanly
   */
  stopActiveSource() {
    this.stopInferenceLoop();

    if (this.webcamStream) {
      this.webcamStream.getTracks().forEach(track => {
        track.stop();
      });
      this.webcamStream = null;
    }

    if (this.video) {
      this.video.pause();
      this.video.srcObject = null;
      this.video.src = '';
    }

    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }

    this.updateSourceStatus('STANDBY', 'offline');
  }

  updateSourceStatus(text, statusClass = 'sim') {
    const el = document.getElementById('vision-source-status');
    if (el) {
      el.textContent = text;
      el.className = `status-pill ${statusClass}`;
    }
  }

  updateSourceTabs() {
    document.querySelectorAll('.vision-source-tab').forEach(tab => {
      if (tab.dataset.source === this.activeSource) {
        tab.classList.add('active');
      } else {
        tab.classList.remove('active');
      }
    });

    const fileControls = document.getElementById('vision-file-controls');
    if (fileControls) {
      fileControls.style.display = this.activeSource === 'file' ? 'flex' : 'none';
    }
  }

  /**
   * Start AI Inference Loop
   */
  startInferenceLoop() {
    this.stopInferenceLoop();

    this.intervalId = setInterval(async () => {
      if (this.detectionPaused || !this.model || this.modelStatus !== 'READY') return;
      if (!this.video || this.video.readyState < 2 || this.video.paused) return;
      if (this.isInferring) return; // Prevent overlapping inferences

      this.isInferring = true;
      try {
        await this.runInference();
      } catch (err) {
        // Suppress non-fatal frame decode errors
      } finally {
        this.isInferring = false;
      }
    }, this.inferenceIntervalMs);
  }

  stopInferenceLoop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  /**
   * Execute single inference cycle on active video frame
   */
  async runInference() {
    const start = performance.now();
    const rawPredictions = await this.model.detect(this.video);
    const duration = performance.now() - start;

    // Filter predictions by confidence threshold
    const filtered = rawPredictions.filter(p => p.score >= this.confidenceThreshold);

    // Calculate Latency & FPS
    this.lastInferenceDurationMs = duration;
    this.latencyHistory.push(duration);
    if (this.latencyHistory.length > 20) this.latencyHistory.shift();

    const now = performance.now();
    const deltaSec = (now - this.lastFrameTime) / 1000.0;
    this.lastFrameTime = now;
    if (deltaSec > 0) {
      const instantFps = 1.0 / deltaSec;
      this.fps = this.fps === 0 ? instantFps : (0.8 * this.fps + 0.2 * instantFps);
    }

    this.frameCount++;
    this.totalDetectionsCount += filtered.length;
    this.recentDetections = filtered;

    // Draw Bounding Boxes on Overlay Canvas
    this.renderDetectionOverlay(filtered);

    // Update Performance UI and Threat Counts
    this.updateMetricsUI(filtered, duration);

    // Process Structured Detection Events
    this.processDetectionEvents(filtered, duration);
  }

  /**
   * Draw aerospace-style HUD bounding boxes aligned with video
   */
  renderDetectionOverlay(predictions) {
    if (!this.canvas || !this.ctx || !this.video) return;

    // Match canvas dimensions to video rendered viewport
    const displayWidth = this.video.clientWidth || 640;
    const displayHeight = this.video.clientHeight || 480;

    if (this.canvas.width !== displayWidth || this.canvas.height !== displayHeight) {
      this.canvas.width = displayWidth;
      this.canvas.height = displayHeight;
    }

    const ctx = this.ctx;
    ctx.clearRect(0, 0, displayWidth, displayHeight);

    // Phase E: Process Real-Time AI Face Surveillance & Biometrics
    if (faceSurveillance && typeof faceSurveillance.processVideoFrame === 'function') {
      faceSurveillance.processVideoFrame(this.video, ctx, displayWidth, displayHeight);
    }

    if (!this.showBoundingBoxes || predictions.length === 0) return;

    // Intrinsic to rendered coordinate scale
    const videoWidth = this.video.videoWidth || displayWidth;
    const videoHeight = this.video.videoHeight || displayHeight;
    const scaleX = displayWidth / videoWidth;
    const scaleY = displayHeight / videoHeight;

    predictions.forEach(p => {
      const [rawX, rawY, rawW, rawH] = p.bbox;
      const x = rawX * scaleX;
      const y = rawY * scaleY;
      const w = rawW * scaleX;
      const h = rawH * scaleY;

      const color = this.categoryColors[p.class] || this.categoryColors.default;
      const scorePct = Math.round(p.score * 100);

      // 1. Box Stroke & Corner Brackets (Aerospace Reticle)
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(x, y, w, h);

      // Corner Brackets
      const cornerLen = Math.min(12, w / 4, h / 4);
      ctx.lineWidth = 3;
      ctx.beginPath();
      // Top-Left
      ctx.moveTo(x, y + cornerLen); ctx.lineTo(x, y); ctx.lineTo(x + cornerLen, y);
      // Top-Right
      ctx.moveTo(x + w - cornerLen, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + cornerLen);
      // Bottom-Left
      ctx.moveTo(x, y + h - cornerLen); ctx.lineTo(x, y + h); ctx.lineTo(x + cornerLen, y + h);
      // Bottom-Right
      ctx.moveTo(x + w - cornerLen, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - cornerLen);
      ctx.stroke();

      // 2. Class Label Badge
      if (this.showLabels) {
        const labelText = this.showConfidence
          ? `${p.class.toUpperCase()} [${scorePct}%]`
          : p.class.toUpperCase();

        ctx.font = '10px "JetBrains Mono", monospace';
        const textWidth = ctx.measureText(labelText).width;
        const tagHeight = 16;
        const tagY = y > 20 ? y - tagHeight : y;

        // Badge Background
        ctx.fillStyle = 'rgba(8, 13, 23, 0.85)';
        ctx.fillRect(x, tagY, textWidth + 10, tagHeight);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(x, tagY, textWidth + 10, tagHeight);

        // Badge Text
        ctx.fillStyle = color;
        ctx.fillText(labelText, x + 5, tagY + 12);
      }
    });
  }

  /**
   * Process structured detection events and send to Event Stream and Socket.IO
   */
  processDetectionEvents(predictions, duration) {
    const now = Date.now();

    predictions.forEach(p => {
      // Throttle event logging to at most once per 2.5 seconds per object class
      const lastLogged = this.lastLoggedTimeByClass[p.class] || 0;
      if (now - lastLogged > 2500) {
        this.lastLoggedTimeByClass[p.class] = now;

        const eventData = {
          eventType: 'OBJECT_DETECTED',
          objectClass: p.class,
          confidence: Number(p.score.toFixed(2)),
          bbox: p.bbox.map(v => Math.round(v)),
          source: this.activeSource,
          timestamp: new Date().toISOString(),
          latencyMs: Math.round(duration)
        };

        // Determine severity: notice for vehicles/persons in optical cone, info for others
        const severity = ['person', 'car', 'truck'].includes(p.class) ? 'NOTICE' : 'INFO';
        eventLog.addEvent(
          `AI Detection: ${p.class.toUpperCase()} (Confidence: ${Math.round(p.score * 100)}%, Latency: ${duration.toFixed(0)}ms)`,
          severity,
          'AI_VISION',
          eventData
        );

        // Forward to backend socket for audit trail
        if (socketClient.socket) {
          socketClient.socket.emit('cv:detection_event', eventData);
        }
      }
    });
  }

  /**
   * Update Performance Gauges & Threat Count Pills
   */
  updateMetricsUI(predictions, duration) {
    // Topbar & Overview status card
    statusIndicators.updateAI(
      this.modelStatus === 'READY' ? 'ACTIVE' : this.modelStatus,
      predictions.length,
      this.fps,
      duration
    );

    // Detailed Vision Module Metric Elements
    const elLatency = document.getElementById('vision-metric-latency');
    if (elLatency) elLatency.textContent = `${duration.toFixed(0)} ms`;

    const elFps = document.getElementById('vision-metric-fps');
    if (elFps) elFps.textContent = `${this.fps.toFixed(1)} FPS`;

    const elFrames = document.getElementById('vision-metric-frames');
    if (elFrames) elFrames.textContent = this.frameCount;

    const elDetections = document.getElementById('vision-metric-total');
    if (elDetections) elDetections.textContent = this.totalDetectionsCount;

    const elCurrentCount = document.getElementById('vision-metric-current-count');
    if (elCurrentCount) elCurrentCount.textContent = predictions.length;

    // Threat Count Pills on Dashboard
    const countInfo = document.getElementById('count-info');
    const countNotice = document.getElementById('count-notice');
    if (countInfo) countInfo.textContent = this.totalDetectionsCount;
    if (countNotice) countNotice.textContent = predictions.length;

    // Render Recent Detection Table
    this.renderRecentDetectionsTable(predictions);
  }

  renderRecentDetectionsTable(predictions) {
    const tableBody = document.getElementById('vision-detections-table-body');
    if (!tableBody) return;

    if (predictions.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="4" style="text-align: center; color: var(--text-dim); padding: 12px;">No active targets in optical field.</td></tr>`;
      return;
    }

    tableBody.innerHTML = predictions.map(p => {
      const color = this.categoryColors[p.class] || this.categoryColors.default;
      return `
        <tr>
          <td><strong style="color: ${color};">${escapeHtml(p.class.toUpperCase())}</strong></td>
          <td style="font-family: var(--font-mono);">${Math.round(p.score * 100)}%</td>
          <td style="font-family: var(--font-mono); font-size: 11px;">
            [${Math.round(p.bbox[0])}, ${Math.round(p.bbox[1])}, ${Math.round(p.bbox[2])}, ${Math.round(p.bbox[3])}]
          </td>
          <td><span class="status-pill online" style="font-size: 9px; padding: 1px 6px;">TRACKED</span></td>
        </tr>
      `;
    }).join('');
  }

  /**
   * Setup UI Event Listeners
   */
  setupUIControls() {
    // Source Selection Tabs
    document.querySelectorAll('.vision-source-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const source = tab.dataset.source;
        if (source === 'webcam') {
          this.startWebcam();
        } else if (source === 'file') {
          this.stopActiveSource();
          this.activeSource = 'file';
          this.updateSourceTabs();
          document.getElementById('vision-file-input')?.click();
        } else if (source === 'synthetic') {
          this.startSyntheticFeed();
        }
      });
    });

    // File Input
    const fileInput = document.getElementById('vision-file-input');
    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) this.loadVideoFile(file);
      });
    }

    // Video Play/Pause Button
    const btnPlayPause = document.getElementById('btn-video-play-pause');
    if (btnPlayPause) {
      btnPlayPause.addEventListener('click', () => {
        if (!this.video) return;
        if (this.video.paused) {
          this.video.play();
          btnPlayPause.textContent = '⏸ Pause';
        } else {
          this.video.pause();
          btnPlayPause.textContent = '▶ Play';
        }
      });
    }

    // Video Seek Bar
    const seekBar = document.getElementById('vision-seek-bar');
    if (seekBar && this.video) {
      this.video.addEventListener('timeupdate', () => {
        if (this.video.duration) {
          seekBar.value = (this.video.currentTime / this.video.duration) * 100;
          const timeDisplay = document.getElementById('vision-time-display');
          if (timeDisplay) {
            timeDisplay.textContent = `${Math.floor(this.video.currentTime)}s / ${Math.floor(this.video.duration)}s`;
          }
        }
      });

      seekBar.addEventListener('input', (e) => {
        if (this.video.duration) {
          this.video.currentTime = (e.target.value / 100) * this.video.duration;
        }
      });
    }

    // Playback Rate Selector
    const selectRate = document.getElementById('select-playback-rate');
    if (selectRate && this.video) {
      selectRate.addEventListener('change', (e) => {
        this.video.playbackRate = parseFloat(e.target.value);
      });
    }

    // Confidence Threshold Slider
    const sliderConfidence = document.getElementById('slider-confidence');
    const valConfidence = document.getElementById('val-confidence-threshold');
    if (sliderConfidence) {
      sliderConfidence.addEventListener('input', (e) => {
        this.confidenceThreshold = parseFloat(e.target.value);
        if (valConfidence) {
          valConfidence.textContent = `${Math.round(this.confidenceThreshold * 100)}%`;
        }
      });
    }

    // Inference Interval Slider
    const sliderInterval = document.getElementById('slider-interval');
    const valInterval = document.getElementById('val-inference-interval');
    if (sliderInterval) {
      sliderInterval.addEventListener('input', (e) => {
        this.inferenceIntervalMs = parseInt(e.target.value);
        if (valInterval) {
          valInterval.textContent = `${this.inferenceIntervalMs} ms`;
        }
        if (this.intervalId) {
          this.startInferenceLoop();
        }
      });
    }

    // Overlay Toggles
    const chkBoxes = document.getElementById('chk-vision-boxes');
    if (chkBoxes) chkBoxes.addEventListener('change', (e) => { this.showBoundingBoxes = e.target.checked; });

    const chkLabels = document.getElementById('chk-vision-labels');
    if (chkLabels) chkLabels.addEventListener('change', (e) => { this.showLabels = e.target.checked; });

    const chkConf = document.getElementById('chk-vision-conf');
    if (chkConf) chkConf.addEventListener('change', (e) => { this.showConfidence = e.target.checked; });

    // Pause/Resume Detection Button
    const btnPauseDetect = document.getElementById('btn-pause-detection');
    if (btnPauseDetect) {
      btnPauseDetect.addEventListener('click', () => {
        this.detectionPaused = !this.detectionPaused;
        btnPauseDetect.textContent = this.detectionPaused ? '▶ Resume AI Inference' : '⏸ Pause AI Inference';
        notifications.show('AI Inference', this.detectionPaused ? 'Detection paused by operator.' : 'Detection resumed.', 'info', 2000);
      });
    }

    // Clear Detection History
    const btnClearDetections = document.getElementById('btn-clear-detections');
    if (btnClearDetections) {
      btnClearDetections.addEventListener('click', () => {
        this.totalDetectionsCount = 0;
        this.frameCount = 0;
        this.recentDetections = [];
        this.renderRecentDetectionsTable([]);
        notifications.show('Metrics Reset', 'Detection counters reset to zero.', 'info', 2000);
      });
    }
  }
}

export const aiVision = new AIVisionModule();
