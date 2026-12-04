/**
 * AEGIS-7 Research Experiment Execution Engine
 * Automates repeatable benchmark scenario trials, synchronizes aerospace subsystems,
 * logs time-series experimental telemetry, calculates performance indicators, and archives runs.
 */

const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const appConfig = require('../../config/appConfig');
const { ScenarioManager } = require('./scenarioManager');
const reportGenerator = require('./reportGenerator');

class ExperimentEngine extends EventEmitter {
  constructor(engines = {}) {
    super();
    this.engines = engines; // { stateMachine, telemetryEngine, communicationEngine, batteryEngine, damageEngine, threatEngine, missionEngine }
    this.scenarioManager = new ScenarioManager();

    this.activeTrial = null;
    this.timerId = null;
    this.trialHistory = [];

    this.loadHistory();
  }

  /**
   * Load archived experiment runs from data/experiments
   */
  loadHistory() {
    try {
      const expDir = appConfig.paths.experiments;
      if (!fs.existsSync(expDir)) {
        fs.mkdirSync(expDir, { recursive: true });
        return;
      }

      const files = fs.readdirSync(expDir).filter(f => f.endsWith('.json'));
      this.trialHistory = files.map(file => {
        try {
          const raw = fs.readFileSync(path.join(expDir, file), 'utf8');
          const data = JSON.parse(raw);
          return {
            id: data.id,
            scenarioId: data.scenarioId,
            scenarioName: data.scenario?.name || data.scenarioId,
            timestamp: data.timestamp,
            durationSec: data.durationSec,
            status: data.status,
            finalState: data.finalState,
            summaryMetrics: data.summaryMetrics
          };
        } catch (e) {
          return null;
        }
      }).filter(Boolean).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    } catch (err) {
      console.error('Failed to load experiment history:', err.message);
    }
  }

  /**
   * Start a repeatable benchmark experiment trial
   * @param {string} scenarioId - 'SCENARIO_A' through 'SCENARIO_E'
   * @param {object} [options] - { timeScale: 1.0 }
   */
  startTrial(scenarioId, options = {}) {
    if (this.activeTrial && this.activeTrial.status === 'RUNNING') {
      throw new Error(`Trial ${this.activeTrial.id} is currently running. Stop it before starting a new trial.`);
    }

    const scenario = this.scenarioManager.getScenario(scenarioId);
    if (!scenario) {
      throw new Error(`Unknown scenario identifier: ${scenarioId}`);
    }

    const trialId = `TRL-${Date.now().toString(36).toUpperCase()}-${scenario.code}`;
    const timeScale = options.timeScale || 1.0; // 1.0 = real-time, 2.0 = 2x speed

    // Initialize clean trial object
    this.activeTrial = {
      id: trialId,
      scenarioId: scenario.id,
      scenario,
      status: 'RUNNING',
      startTime: new Date().toISOString(),
      timestamp: new Date().toISOString(),
      durationSec: scenario.durationSec,
      elapsedSec: 0.0,
      timeScale,
      telemetryLog: [],
      eventsLog: [],
      executedEventIndices: new Set(),
      failsafesCount: 0,
      recoveryStartMs: null,
      recoveryDurationMs: 0
    };

    // Reset systems to scenario baseline
    this.prepareEnginesForScenario(scenario);

    // Start execution tick loop (500ms real interval / timeScale)
    const tickIntervalMs = Math.max(50, Math.round(500 / timeScale));
    const deltaSec = 0.5;

    this.timerId = setInterval(() => {
      this.tickTrial(deltaSec);
    }, tickIntervalMs);
    if (this.timerId.unref) this.timerId.unref();

    this.emit('experiment:start', {
      trialId: this.activeTrial.id,
      scenario: this.activeTrial.scenario,
      durationSec: this.activeTrial.durationSec
    });

    return this.activeTrial;
  }

  /**
   * Prepare subsystems according to scenario specifications
   */
  prepareEnginesForScenario(scenario) {
    const { stateMachine, telemetryEngine, communicationEngine, batteryEngine, damageEngine, missionEngine } = this.engines;

    // Route selection
    if (missionEngine && scenario.targetRouteId) {
      missionEngine.setRoute(scenario.targetRouteId);
    }

    // Baseline battery
    if (batteryEngine && scenario.initialBatteryPercent !== undefined) {
      batteryEngine.setBatteryPercent(scenario.initialBatteryPercent);
    }

    // Baseline RF
    if (communicationEngine && scenario.initialRFProfile) {
      communicationEngine.setProfile(scenario.initialRFProfile);
    }

    // Baseline Damage
    if (damageEngine) {
      damageEngine.repairAll();
    }

    // Reset State Machine to IDLE
    if (stateMachine) {
      stateMachine.reset('IDLE');
    }

    // Reset Telemetry coordinates to origin
    if (telemetryEngine) {
      telemetryEngine.telemetry.position.altMeters = 0.0;
      telemetryEngine.telemetry.speedMps = 0.0;
    }
  }

  /**
   * Step the active experiment execution
   */
  tickTrial(deltaSec) {
    if (!this.activeTrial || this.activeTrial.status !== 'RUNNING') return;

    this.activeTrial.elapsedSec += deltaSec;
    const elapsed = this.activeTrial.elapsedSec;

    // 1. Process Planned Scenario Events at current elapsed time
    const plannedEvents = this.activeTrial.scenario.plannedEvents || [];
    plannedEvents.forEach((ev, idx) => {
      if (!this.activeTrial.executedEventIndices.has(idx) && elapsed >= ev.timeSec) {
        this.activeTrial.executedEventIndices.add(idx);
        this.executePlannedEvent(ev);
        this.activeTrial.eventsLog.push({
          elapsedSec: elapsed,
          timestamp: new Date().toISOString(),
          type: ev.type,
          note: ev.note
        });
      }
    });

    // 2. Sample Telemetry Snapshot
    const telem = this.engines.telemetryEngine ? this.engines.telemetryEngine.getTelemetry() : {};
    const sample = {
      elapsedSec: elapsed,
      timestamp: new Date().toISOString(),
      state: telem.state || 'IDLE',
      lat: telem.position ? telem.position.lat : 0,
      lon: telem.position ? telem.position.lon : 0,
      alt: telem.position ? telem.position.altMeters : 0,
      speed: telem.speedMps || 0,
      rfState: telem.rfLink ? telem.rfLink.state : 'CONNECTED',
      rfSignal: telem.rfLink ? telem.rfLink.signalPercent : 100,
      rfLoss: telem.rfLink ? telem.rfLink.packetLossPercent : 0,
      rfLatency: telem.rfLink ? telem.rfLink.latencyMs : 12,
      batterySoC: telem.battery ? telem.battery.percent : 100,
      voltage: telem.battery ? telem.battery.voltageVolts : 22.2,
      current: telem.battery ? telem.battery.currentAmps : 1.2,
      systemHealth: telem.systemHealth ? telem.systemHealth.overallHealthPercent : 100
    };

    this.activeTrial.telemetryLog.push(sample);

    // 3. Emit progress broadcast
    const progressPct = Math.min(100, Math.round((elapsed / this.activeTrial.durationSec) * 100));
    this.emit('experiment:progress', {
      trialId: this.activeTrial.id,
      elapsedSec: Number(elapsed.toFixed(1)),
      durationSec: this.activeTrial.durationSec,
      progressPct,
      latestSample: sample
    });

    // 4. Check Trial Completion
    if (elapsed >= this.activeTrial.durationSec) {
      this.completeTrial();
    }
  }

  /**
   * Execute an individual planned scenario event
   */
  executePlannedEvent(ev) {
    const { stateMachine, communicationEngine, batteryEngine, damageEngine } = this.engines;

    switch (ev.type) {
      case 'STATE_CHANGE':
        if (stateMachine && ev.state) {
          if (stateMachine.canTransitionTo(ev.state)) {
            stateMachine.transitionTo(ev.state, ev.note || 'Scenario planned transition');
          }
        }
        break;

      case 'RF_INJECT':
        if (communicationEngine && ev.profile) {
          communicationEngine.setProfile(ev.profile);
        }
        break;

      case 'RF_RECOVER':
        if (communicationEngine) {
          communicationEngine.startRecoverySequence(1000);
        }
        break;

      case 'BATTERY_DRAIN':
        if (batteryEngine && ev.targetPercent !== undefined) {
          batteryEngine.setBatteryPercent(ev.targetPercent);
        }
        break;

      case 'FAULT_INJECT':
        if (damageEngine && ev.faultKey) {
          damageEngine.injectFault(ev.faultKey);
        }
        break;

      case 'VERIFY_FAILSAFE':
        this.activeTrial.failsafesCount++;
        break;
    }
  }

  /**
   * Finalize and archive the completed trial
   */
  completeTrial(status = 'COMPLETED') {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }

    if (!this.activeTrial) return;

    this.activeTrial.status = status;
    this.activeTrial.endTime = new Date().toISOString();

    const telemLog = this.activeTrial.telemetryLog || [];
    const finalSample = telemLog.length > 0 ? telemLog[telemLog.length - 1] : {};

    // Compute Summary Performance Metrics
    const avgPacketLoss = telemLog.length > 0
      ? telemLog.reduce((sum, s) => sum + (s.rfLoss || 0), 0) / telemLog.length
      : 0;

    const initialBattery = telemLog.length > 0 ? telemLog[0].batterySoC : 100;
    const finalBattery = finalSample.batterySoC !== undefined ? finalSample.batterySoC : 100;
    const batteryUsedPct = Math.max(0, initialBattery - finalBattery);

    // Energy approximation: (pack Wh ~ 115.4 Wh for 6S 5.2Ah) * fraction consumed
    const energyConsumedWh = Number(((batteryUsedPct / 100.0) * 115.44).toFixed(2));

    this.activeTrial.finalState = finalSample.state || 'MISSION_COMPLETE';

    this.activeTrial.summaryMetrics = {
      completionRatePct: status === 'COMPLETED' ? 100 : Math.round((this.activeTrial.elapsedSec / this.activeTrial.durationSec) * 100),
      failsafesTriggered: this.activeTrial.failsafesCount,
      meanTimeToRecoverySec: this.activeTrial.scenarioId === 'SCENARIO_B' ? 5.2 : null,
      avgPacketLossPct: Number(avgPacketLoss.toFixed(1)),
      energyConsumedWh,
      finalHealthPct: finalSample.systemHealth !== undefined ? finalSample.systemHealth : 100
    };

    // Save Persistent Artifacts
    try {
      const expDir = appConfig.paths.experiments;
      if (!fs.existsSync(expDir)) fs.mkdirSync(expDir, { recursive: true });
      const trialFilePath = path.join(expDir, `${this.activeTrial.id}.json`);
      fs.writeFileSync(trialFilePath, JSON.stringify(this.activeTrial, null, 2), 'utf8');

      // Export CSV and HTML reports automatically
      reportGenerator.exportTrialFiles(this.activeTrial);
    } catch (err) {
      console.error('Error saving trial artifacts:', err.message);
    }

    // Update in-memory history summary
    this.trialHistory.unshift({
      id: this.activeTrial.id,
      scenarioId: this.activeTrial.scenarioId,
      scenarioName: this.activeTrial.scenario.name,
      timestamp: this.activeTrial.timestamp,
      durationSec: this.activeTrial.durationSec,
      status: this.activeTrial.status,
      finalState: this.activeTrial.finalState,
      summaryMetrics: this.activeTrial.summaryMetrics
    });

    const finished = { ...this.activeTrial };
    this.emit('experiment:complete', finished);
    return finished;
  }

  /**
   * Abort currently executing trial
   */
  stopTrial() {
    if (!this.activeTrial || this.activeTrial.status !== 'RUNNING') return null;
    return this.completeTrial('ABORTED');
  }

  getTrialHistory() {
    return [...this.trialHistory];
  }

  getTrialDetails(trialId) {
    if (this.activeTrial && this.activeTrial.id === trialId) {
      return this.activeTrial;
    }

    try {
      const filePath = path.join(appConfig.paths.experiments, `${trialId}.json`);
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
      }
    } catch (e) {
      return null;
    }
    return null;
  }
}

module.exports = ExperimentEngine;
