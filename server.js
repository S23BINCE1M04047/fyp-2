/**
 * AEGIS-7 Command & Control Server
 * Express & Socket.IO backend serving the dashboard and handling real-time telemetry.
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const appConfig = require('./config/appConfig');
const setupSocketHandler = require('./backend/socket/socketHandler');
const dbService = require('./backend/database/dbService');

// Initialize Express application and HTTP server
const app = express();
const server = http.createServer(app);

// Initialize Socket.IO with CORS enabled for local development
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

// Middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve static assets for public website
app.use('/website', express.static(appConfig.paths.website));

// --- AEGIS-7 Public Website Routes ---
app.get('/', (req, res) => {
  res.sendFile(path.join(appConfig.paths.website, 'index.html'));
});

app.get('/about', (req, res) => {
  res.sendFile(path.join(appConfig.paths.website, 'about.html'));
});

app.get('/technology', (req, res) => {
  res.sendFile(path.join(appConfig.paths.website, 'technology.html'));
});

app.get('/team', (req, res) => {
  res.sendFile(path.join(appConfig.paths.website, 'team.html'));
});

app.get('/future', (req, res) => {
  res.sendFile(path.join(appConfig.paths.website, 'future.html'));
});

app.get('/contact', (req, res) => {
  res.sendFile(path.join(appConfig.paths.website, 'contact.html'));
});

// --- Existing Simulation Dashboard Entrypoint ---
app.get('/simulation', (req, res) => {
  res.sendFile(path.join(appConfig.paths.public, 'index.html'));
});

// Serve static frontend assets from public/ (simulation dashboard assets)
app.use(express.static(appConfig.paths.public));

// Serve local persistent data files (evidence captures, reference photos)
app.use('/data', express.static(appConfig.paths.data));

// Ensure required data storage directories exist
const referenceDir = path.join(appConfig.paths.data, 'reference');
const evidenceDir = path.join(appConfig.paths.data, 'evidence', 'faces');

[
  appConfig.paths.data,
  appConfig.paths.experiments,
  appConfig.paths.events,
  appConfig.paths.exports,
  referenceDir,
  evidenceDir
].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Mount Socket.IO handlers, State Machine, Mission Engine, and Telemetry Engine
const { stateMachine, telemetryEngine, missionEngine, communicationEngine, recoveryEngine, threatEngine, batteryEngine, damageEngine, experimentEngine, metricsEngine } = setupSocketHandler(io);
const reportGenerator = require('./backend/simulation/reportGenerator');

// API Status & Health Check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ONLINE',
    system: appConfig.appName,
    version: appConfig.version,
    subtitle: appConfig.subtitle,
    event: appConfig.eventTag,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    nodeVersion: process.version,
    memoryUsageMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    simulationState: stateMachine.getState(),
    telemetryRunning: telemetryEngine.isRunning,
    missionId: missionEngine.missionId,
    rfState: communicationEngine.rfMetrics.state
  });
});

// API endpoint to inspect current telemetry snapshot
app.get('/api/telemetry', (req, res) => {
  res.json(telemetryEngine.getTelemetry());
});

// API endpoint to inspect complete mission info, waypoints, and geofences
app.get('/api/mission', (req, res) => {
  res.json(missionEngine.getMissionInfo());
});

// API endpoint to inspect RF link metrics and failsafe policy
app.get('/api/rf', (req, res) => {
  res.json(communicationEngine.getMetrics());
});

// API endpoint to inspect threat incidents and statistics
app.get('/api/threats', (req, res) => {
  res.json({
    stats: threatEngine.getStats(),
    incidents: threatEngine.getIncidents({ limit: 50 })
  });
});

// API endpoint to inspect LiPo battery dynamics
app.get('/api/battery', (req, res) => {
  res.json(batteryEngine.getMetrics());
});

// API endpoint to inspect subsystem damage and faults
app.get('/api/damage', (req, res) => {
  res.json(damageEngine.getHealth());
});

// API endpoint to inspect state transition history
app.get('/api/state/history', (req, res) => {
  res.json(stateMachine.getHistory());
});

// --- Zone & Flight Control REST APIs ---
app.get('/api/zones', (req, res) => {
  const zones = telemetryEngine.zoneEngine ? telemetryEngine.zoneEngine.zones : [];
  res.json({ zones, activeZones: telemetryEngine.telemetry.activeZones || [] });
});

app.post('/api/drone/mode', (req, res) => {
  const { mode } = req.body || {};
  const ok = telemetryEngine.setFlightMode(mode);
  io.emit('flight_mode:update', { mode: telemetryEngine.flightMode });
  res.json({ success: ok, mode: telemetryEngine.flightMode });
});

app.post('/api/drone/destination', (req, res) => {
  const { lat, lon, altMeters } = req.body || {};
  if (lat === undefined || lon === undefined) {
    return res.status(400).json({ error: 'lat and lon are required' });
  }
  const dest = telemetryEngine.setManualDestination(lat, lon, altMeters);
  io.emit('manual:destination_set', dest);
  res.json({ success: true, destination: dest });
});

app.post('/api/drone/speed', (req, res) => {
  const { multiplier } = req.body || {};
  const mult = telemetryEngine.setSpeedMultiplier(multiplier);
  io.emit('speed:update', { multiplier: mult, speedMps: telemetryEngine.telemetry.speedMps });
  res.json({ success: true, multiplier: mult, speedMps: telemetryEngine.telemetry.speedMps });
});

app.post('/api/damage/projectile', (req, res) => {
  const { zoneId, damageAmount } = req.body || {};
  const result = damageEngine.applyProjectileImpact(zoneId || 'ZONE-RED-01', damageAmount || 20.0);
  res.json(result);
});

// --- Emergency Self-Destruction Protocol REST APIs ---
app.post('/api/drone/self-destruct', (req, res) => {
  const { reason } = req.body || {};
  const result = telemetryEngine.initiateSelfDestruct(reason || 'OPERATOR COMMAND', true);
  res.json(result);
});

app.post('/api/drone/self-destruct/abort', (req, res) => {
  const result = telemetryEngine.abortSelfDestruct();
  if (!result.success) {
    return res.status(400).json(result);
  }
  res.json(result);
});

app.get('/api/drone/self-destruct/status', (req, res) => {
  res.json(telemetryEngine.getSelfDestructStatus());
});

// --- Relational Database & Evidence REST APIs ---
app.get('/api/database/events', (req, res) => {
  const limit = parseInt(req.query.limit, 10) || 100;
  const category = req.query.category || null;
  const events = dbService.getRecentEvents(limit, category);
  res.json(events);
});

app.get('/api/database/export/json', (req, res) => {
  const table = req.query.table || 'events';
  const data = dbService.exportTableJSON(table);
  res.json(data);
});

app.get('/api/database/export/csv', (req, res) => {
  const table = req.query.table || 'events';
  const csv = dbService.exportTableCSV(table);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${table}_export.csv"`);
  res.send(csv);
});

app.get('/api/rf/incidents', (req, res) => {
  const limit = parseInt(req.query.limit, 10) || 50;
  res.json(dbService.getRFIncidents(limit));
});

app.get('/api/evidence', (req, res) => {
  const limit = parseInt(req.query.limit, 10) || 100;
  res.json(dbService.getEvidenceList(limit));
});

app.get('/api/evidence/image/:filename', (req, res) => {
  const safeFilename = path.basename(req.params.filename);
  const filePath = path.join(appConfig.paths.data, 'evidence', 'faces', safeFilename);
  if (fs.existsSync(filePath)) {
    res.sendFile(filePath);
  } else {
    res.status(404).send('Evidence image not found');
  }
});

app.post('/api/evidence', (req, res) => {
  const { filename, relative_path, confidence, matched_reference, match_similarity, label, bbox, notes, imageBase64 } = req.body || {};
  
  if (imageBase64 && filename) {
    try {
      const faceDir = path.join(appConfig.paths.data, 'evidence', 'faces');
      if (!fs.existsSync(faceDir)) {
        fs.mkdirSync(faceDir, { recursive: true });
      }
      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
      fs.writeFileSync(path.join(faceDir, filename), Buffer.from(base64Data, 'base64'));
    } catch (err) {
      console.warn('Error saving evidence image file:', err.message);
    }
  }

  const id = dbService.logEvidence({
    filename,
    relative_path: relative_path || `data/evidence/faces/${filename}`,
    confidence,
    matched_reference: !!matched_reference,
    match_similarity,
    label: label || 'Unknown Subject',
    bbox: bbox || [],
    notes: notes || ''
  });

  io.emit('evidence:new', {
    id,
    filename,
    confidence,
    matched_reference: !!matched_reference,
    match_similarity,
    label,
    timestamp: new Date().toISOString()
  });

  res.json({ success: true, id });
});

app.delete('/api/evidence/:id', (req, res) => {
  const item = dbService.getEvidenceById(req.params.id);
  if (item && item.filename) {
    const filePath = path.join(appConfig.paths.data, 'evidence', 'faces', path.basename(item.filename));
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.warn('Could not unlink evidence file:', err.message);
      }
    }
  }
  const ok = dbService.deleteEvidence(req.params.id);
  res.json({ success: ok });
});

// --- Phase E: AI Face Reference Enrollment REST APIs ---
app.get('/api/reference/enrolled', (req, res) => {
  const metaPath = path.join(appConfig.paths.data, 'reference', 'enrolled.json');
  if (fs.existsSync(metaPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      return res.json({ enrolled: true, ...data });
    } catch (err) {
      return res.json({ enrolled: false });
    }
  }
  res.json({ enrolled: false });
});

app.post('/api/reference/enroll', (req, res) => {
  const { name, template, imageBase64, notes } = req.body || {};
  if (!name || !template) {
    return res.status(400).json({ success: false, error: 'Subject name and biometric template are required.' });
  }

  const refDir = path.join(appConfig.paths.data, 'reference');
  if (!fs.existsSync(refDir)) {
    fs.mkdirSync(refDir, { recursive: true });
  }

  let imagePath = null;
  if (imageBase64) {
    try {
      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
      fs.writeFileSync(path.join(refDir, 'enrolled_face.jpg'), Buffer.from(base64Data, 'base64'));
      imagePath = '/data/reference/enrolled_face.jpg';
    } catch (err) {
      console.warn('Error saving enrolled reference face photo:', err.message);
    }
  }

  const enrollmentRecord = {
    enrolled: true,
    name: name.trim(),
    template,
    imagePath: imagePath || '/data/reference/enrolled_face.jpg',
    enrolledAt: new Date().toISOString(),
    notes: notes || 'Locally enrolled biometric reference template'
  };

  fs.writeFileSync(
    path.join(refDir, 'enrolled.json'),
    JSON.stringify(enrollmentRecord, null, 2),
    'utf8'
  );

  io.emit('reference:enrolled', {
    name: enrollmentRecord.name,
    enrolledAt: enrollmentRecord.enrolledAt
  });

  res.json({ success: true, ...enrollmentRecord });
});

app.delete('/api/reference/enrolled', (req, res) => {
  const refDir = path.join(appConfig.paths.data, 'reference');
  const metaPath = path.join(refDir, 'enrolled.json');
  const imgPath = path.join(refDir, 'enrolled_face.jpg');

  if (fs.existsSync(metaPath)) {
    try { fs.unlinkSync(metaPath); } catch (e) {}
  }
  if (fs.existsSync(imgPath)) {
    try { fs.unlinkSync(imgPath); } catch (e) {}
  }

  io.emit('reference:cleared', { timestamp: new Date().toISOString() });
  res.json({ success: true, enrolled: false });
});

// --- Phase 9 Research Experiment & Analytics API ---

// API endpoint to retrieve scenario library
app.get('/api/scenarios', (req, res) => {
  res.json(experimentEngine.scenarioManager.getScenarios());
});

// API endpoint to retrieve experiment trials history
app.get('/api/experiments', (req, res) => {
  res.json(experimentEngine.getTrialHistory());
});

// API endpoint to inspect a specific trial run
app.get('/api/experiments/:id', (req, res) => {
  const trial = experimentEngine.getTrialDetails(req.params.id);
  if (!trial) return res.status(404).json({ error: 'Experiment trial not found' });
  res.json(trial);
});

// API endpoint to start an experiment trial
app.post('/api/experiments/run', (req, res) => {
  try {
    const { scenarioId, options } = req.body || {};
    const trial = experimentEngine.startTrial(scenarioId, options);
    res.json({ success: true, trial });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// API endpoint to stop the active trial
app.post('/api/experiments/stop', (req, res) => {
  const trial = experimentEngine.stopTrial();
  res.json({ success: true, trial });
});

// API endpoint to download trial CSV data
app.get('/api/experiments/:id/export/csv', (req, res) => {
  const trial = experimentEngine.getTrialDetails(req.params.id);
  if (!trial) return res.status(404).send('Trial not found');
  const csv = reportGenerator.generateCSV(trial);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${trial.id}.csv"`);
  res.send(csv);
});

// API endpoint to view or print HTML research report
app.get('/api/experiments/:id/export/report', (req, res) => {
  const trial = experimentEngine.getTrialDetails(req.params.id);
  if (!trial) return res.status(404).send('Trial not found');
  const html = reportGenerator.generateHTMLReport(trial);
  res.setHeader('Content-Type', 'text/html');
  res.send(html);
});

// API endpoint to calculate ground-truth CV evaluation metrics
app.post('/api/metrics/cv/evaluate', (req, res) => {
  const { groundTruth, predictions, iouThreshold } = req.body || {};
  const evalResult = metricsEngine.evaluateDetectionPerformance(groundTruth, predictions, iouThreshold);
  res.json(evalResult);
});

// API endpoint to retrieve synthetic aerospace dataset
app.get('/api/metrics/cv/synthetic', (req, res) => {
  res.json(metricsEngine.getSyntheticBenchmarkDataset());
});

// --- Phase 10 System Diagnostics & Master Control API ---

// API endpoint to retrieve full system diagnostic status
app.get('/api/system/status', (req, res) => {
  res.json({
    status: 'HEALTHY',
    appName: appConfig.appName,
    targetEvent: appConfig.eventTag,
    uptimeSec: Number(process.uptime().toFixed(1)),
    timestamp: new Date().toISOString(),
    state: stateMachine.getState(),
    battery: batteryEngine.getMetrics(),
    rf: communicationEngine.getMetrics(),
    damage: damageEngine.getHealth(),
    threats: threatEngine.getStats(),
    scenariosCount: experimentEngine.scenarioManager.getScenarios().length,
    experimentsCount: experimentEngine.getTrialHistory().length,
    nodeVersion: process.version
  });
});

// API endpoint to execute full master reset of all subsystems
app.post('/api/system/reset', (req, res) => {
  telemetryEngine.reset();
  communicationEngine.reset();
  threatEngine.reset();
  batteryEngine.recharge();
  damageEngine.repairAll();
  stateMachine.reset('IDLE');
  
  io.emit('telemetry:update', telemetryEngine.getTelemetry());
  io.emit('state:change', {
    previousState: 'UNKNOWN',
    currentState: 'IDLE',
    reason: 'Master system reset invoked via REST API',
    timestamp: new Date().toISOString()
  });
  io.emit('battery:metrics', batteryEngine.getMetrics());
  io.emit('damage:metrics', damageEngine.getHealth());
  io.emit('rf:metrics', communicationEngine.getMetrics());
  io.emit('incident:stats', threatEngine.getStats());

  res.json({ success: true, message: 'AEGIS-7 master subsystem reset complete' });
});

// --- Public Website Contact Submission API ---
app.post('/api/contact', (req, res) => {
  const { name, email, organization, subject, message } = req.body || {};

  if (!name || !email || !subject || !message) {
    return res.status(400).json({
      success: false,
      error: 'Name, email, subject, and message are required fields.'
    });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({
      success: false,
      error: 'A valid email address is required.'
    });
  }

  try {
    const contactData = {
      name: String(name).trim(),
      email: String(email).trim(),
      organization: String(organization || '').trim(),
      subject: String(subject).trim(),
      message: String(message).trim(),
      receivedAt: new Date().toISOString()
    };

    dbService.logEvent({
      category: 'CONTACT',
      severity: 'NOTICE',
      message: `Inquiry from ${contactData.name} (${contactData.email}): ${contactData.subject}`,
      metadata: contactData
    });

    res.json({
      success: true,
      configured: true,
      message: 'Thank you for reaching out. Your inquiry has been received by the AEGIS-7 project team.'
    });
  } catch (err) {
    console.warn('Error recording contact inquiry:', err.message);
    res.json({
      success: true,
      configured: true,
      message: 'Your inquiry has been registered. The AEGIS-7 team will respond via the provided email.'
    });
  }
});

// Start Server when run directly
const PORT = appConfig.server.port;
if (require.main === module) {
  server.listen(PORT, () => {
    console.log('================================================================');
    console.log(`  ${appConfig.appName} — Autonomous Mission & Resilience Platform`);
    console.log(`  Event: ${appConfig.eventTag}`);
    console.log(`  Status: C2 Server listening at http://localhost:${PORT}`);
    console.log(`  Environment: ${appConfig.server.env} | Node.js: ${process.version}`);
    console.log(`  Telemetry Engine: ACTIVE (2 Hz broadcast interval)`);
    console.log(`  RF Resilience Engine: ACTIVE (${communicationEngine.rfMetrics.state})`);
    console.log(`  Threat Classification Engine: ACTIVE (${threatEngine.getStats().total} incidents)`);
    console.log(`  LiPo Battery Engine: ACTIVE (6S 22.2V - ${batteryEngine.percent}% SoC)`);
    console.log(`  Subsystem Damage Engine: ACTIVE (Health: ${damageEngine.getOverallHealth()}%)`);
    console.log(`  Research Experiment Engine: ACTIVE (${experimentEngine.scenarioManager.getScenarios().length} scenarios loaded)`);
    console.log('================================================================');
  });
}

module.exports = { app, server, io, stateMachine, telemetryEngine, missionEngine, communicationEngine, recoveryEngine, threatEngine, batteryEngine, damageEngine, experimentEngine, metricsEngine, reportGenerator };
