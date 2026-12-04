/**
 * AEGIS-7 RF Communication Resilience & Link Degradation Engine
 * Software simulation of RF spectrum interference, frequency band modeling (5.8 GHz, 2.4 GHz, 900 MHz),
 * autonomous frequency blacklisting, multi-step channel hopping recovery, safe escape routing, and SQLite persistence.
 */

const { EventEmitter } = require('events');
const { STATES } = require('./stateMachine');

let dbService = null;
try {
  dbService = require('../database/dbService');
} catch (e) {
  // Graceful DB service fallback
}

const RF_STATES = {
  CONNECTED: 'CONNECTED',
  DEGRADED: 'DEGRADED',
  UNSTABLE: 'UNSTABLE',
  DISCONNECTED: 'DISCONNECTED',
  RECOVERING: 'RECOVERING',
  RESTORED: 'RESTORED'
};

const FREQUENCY_BANDS = {
  BAND_5_8: {
    id: '5.8 GHz',
    name: 'Primary High-Bandwidth C2 Link',
    freqMhz: 5800.0,
    band: '5.8 GHz',
    channel: 'Ch 149 (5745 MHz)',
    nominalDbm: -45,
    nominalSnr: 28
  },
  BAND_2_4: {
    id: '2.4 GHz',
    name: 'Secondary Industrial Long-Range C2',
    freqMhz: 2412.0,
    band: '2.4 GHz',
    channel: 'Ch 1 (2412 MHz)',
    nominalDbm: -55,
    nominalSnr: 24
  },
  BAND_900: {
    id: '900 MHz',
    name: 'Tertiary Sub-GHz Ultra-Reliable Failsafe',
    freqMhz: 915.0,
    band: '900 MHz',
    channel: '915 MHz ISM',
    nominalDbm: -62,
    nominalSnr: 20
  }
};

const RF_PROFILES = {
  NORMAL: {
    id: 'NORMAL',
    name: 'Normal Spectrum',
    state: RF_STATES.CONNECTED,
    signalPercent: 100,
    signalDbm: -45,
    packetLossPercent: 0,
    latencyMs: 12,
    snrDb: 28,
    noiseFloorDbm: -95,
    description: 'Clear RF channel. Nominal telemetry and command link.'
  },
  MILD_INTERFERENCE: {
    id: 'MILD_INTERFERENCE',
    name: 'Mild Environmental Noise',
    state: RF_STATES.DEGRADED,
    signalPercent: 75,
    signalDbm: -65,
    packetLossPercent: 8,
    latencyMs: 42,
    snrDb: 18,
    noiseFloorDbm: -82,
    description: 'Elevated noise floor. Telemetry packets experiencing light jitter.'
  },
  MODERATE_INTERFERENCE: {
    id: 'MODERATE_INTERFERENCE',
    name: 'Moderate Jamming Spike',
    state: RF_STATES.UNSTABLE,
    signalPercent: 45,
    signalDbm: -82,
    packetLossPercent: 28,
    latencyMs: 115,
    snrDb: 8,
    noiseFloorDbm: -72,
    description: 'Narrowband interference spike. Intermittent command packet delivery.'
  },
  SEVERE_INTERFERENCE: {
    id: 'SEVERE_INTERFERENCE',
    name: 'Severe Barrage Jamming',
    state: RF_STATES.UNSTABLE,
    signalPercent: 20,
    signalDbm: -98,
    packetLossPercent: 65,
    latencyMs: 290,
    snrDb: 2,
    noiseFloorDbm: -60,
    description: 'Wideband barrage interference. High packet loss and delayed C2 telemetry.'
  },
  COMPLETE_LOSS: {
    id: 'COMPLETE_LOSS',
    name: 'Complete Communication Blackout',
    state: RF_STATES.DISCONNECTED,
    signalPercent: 0,
    signalDbm: -115,
    packetLossPercent: 100,
    latencyMs: 999,
    snrDb: -6,
    noiseFloorDbm: -48,
    description: 'Total carrier disruption. 100% telemetry loss. Failsafe timeout active.'
  }
};

class CommunicationEngine extends EventEmitter {
  constructor(stateMachine = null, telemetryEngine = null) {
    super();
    this.stateMachine = stateMachine;
    this.telemetryEngine = telemetryEngine;

    // Frequency Bands Modeling
    this.frequencyBands = FREQUENCY_BANDS;
    this.currentBand = '5.8 GHz';
    this.frequencyBlacklist = new Map(); // frequency -> { blacklistedAt, reason, zoneId }
    this.activeIncident = null;
    this.incidentHistory = [];

    // Current RF Link State
    this.activeProfile = 'NORMAL';
    this.rfMetrics = {
      ...RF_PROFILES.NORMAL,
      timestamp: new Date().toISOString(),
      carrierFreqMhz: 5800.0,
      carrierBand: '5.8 GHz',
      linkUptimeSeconds: 0,
      blackoutDurationMs: 0,
      recoveryDurationMs: 0,
      lastEvent: 'Link established with nominal signal strength on 5.8 GHz'
    };

    // Failsafe Policy Configuration
    this.failsafePolicy = 'RTH'; // 'RTH' | 'LOITER' | 'ASCEND'
    this.failsafeDelaySec = 3.0; // 3 seconds before autonomous action
    this.blackoutStartTime = null;
    this.failsafeTriggered = false;

    // Internal Timers
    this.monitorInterval = null;
    this.recoveryTimer = null;
    this.barrageTimer = null;

    this.startMonitor();

    // Hook zone entry from telemetryEngine if attached
    if (this.telemetryEngine && this.telemetryEngine.zoneEngine) {
      this.telemetryEngine.zoneEngine.on('zone:enter', (zoneData) => {
        const isRed = zoneData.type === 'RED' || zoneData.type === 'RESTRICTED' || zoneData.zoneId === 'ZONE-RED-01';
        if (isRed) {
          this.handleHostileZoneJamming(zoneData);
        }
      });
    }
  }

  startMonitor() {
    if (this.monitorInterval) return;
    this.monitorInterval = setInterval(() => {
      this.tick();
    }, 500);
    if (this.monitorInterval && this.monitorInterval.unref) this.monitorInterval.unref();
  }

  stopMonitor() {
    if (this.monitorInterval) {
      clearInterval(this.monitorInterval);
      this.monitorInterval = null;
    }
  }

  /**
   * Periodic monitor tick
   */
  tick() {
    if (this.rfMetrics.state === RF_STATES.CONNECTED) {
      this.rfMetrics.linkUptimeSeconds += 0.5;
    }

    if (this.rfMetrics.state === RF_STATES.DISCONNECTED) {
      if (!this.blackoutStartTime) {
        this.blackoutStartTime = Date.now();
      }
      this.rfMetrics.blackoutDurationMs = Date.now() - this.blackoutStartTime;

      // Check if blackout exceeds failsafe threshold
      const elapsedSec = this.rfMetrics.blackoutDurationMs / 1000.0;
      if (elapsedSec >= this.failsafeDelaySec && !this.failsafeTriggered) {
        this.executeFailsafe();
      }
    } else {
      if (this.blackoutStartTime && this.rfMetrics.state !== RF_STATES.RECOVERING) {
        this.blackoutStartTime = null;
      }
    }

    this.rfMetrics.timestamp = new Date().toISOString();
    this.emit('rf:metrics', this.getMetrics());
  }

  /**
   * Set RF Profile
   */
  setProfile(profileKey) {
    const profile = RF_PROFILES[profileKey] || RF_PROFILES.NORMAL;
    this.activeProfile = profileKey;

    this.rfMetrics = {
      ...this.rfMetrics,
      ...profile,
      timestamp: new Date().toISOString(),
      carrierBand: this.currentBand,
      carrierFreqMhz: this.getCarrierFreqMhz(this.currentBand),
      lastEvent: `Profile switched to ${profile.name}`
    };

    // Update telemetry engine if attached
    if (this.telemetryEngine) {
      this.telemetryEngine.telemetry.rfLink = {
        state: profile.state,
        signalPercent: profile.signalPercent,
        packetLossPercent: profile.packetLossPercent,
        latencyMs: profile.latencyMs,
        profile: profileKey,
        frequency: this.currentBand,
        carrierBand: this.currentBand,
        carrierFreqMhz: this.getCarrierFreqMhz(this.currentBand),
        signalDbm: profile.signalDbm,
        snrDb: profile.snrDb,
        blacklistedFrequencies: Array.from(this.frequencyBlacklist.keys())
      };
    }

    // State machine updates
    if (this.stateMachine) {
      if (profile.state === RF_STATES.DISCONNECTED) {
        if (this.stateMachine.canTransitionTo(STATES.COMMUNICATION_LOST)) {
          this.stateMachine.transitionTo(STATES.COMMUNICATION_LOST, 'RF link carrier disconnected (100% packet loss)');
        }
      } else if (profile.state === RF_STATES.DEGRADED || profile.state === RF_STATES.UNSTABLE) {
        if (this.stateMachine.canTransitionTo(STATES.COMMUNICATION_DEGRADED)) {
          this.stateMachine.transitionTo(STATES.COMMUNICATION_DEGRADED, 'RF signal degradation detected');
        }
      } else if (profile.state === RF_STATES.CONNECTED) {
        if (this.stateMachine.getState() === STATES.COMMUNICATION_DEGRADED) {
          this.stateMachine.transitionTo(STATES.MISSION_ACTIVE, 'RF communication link restored to nominal state');
        }
      }
    }

    this.emit('rf:change', this.getMetrics());
    return this.getMetrics();
  }

  getCarrierFreqMhz(band) {
    switch (band) {
      case '2.4 GHz': return 2412.0;
      case '900 MHz': return 915.0;
      case '5.8 GHz':
      default:
        return 5800.0;
    }
  }

  /**
   * Frequency Blacklist Management
   */
  blacklistFrequency(freq, reason = 'HOSTILE_JAMMING', zoneId = 'ZONE-RED-01') {
    this.frequencyBlacklist.set(freq, {
      frequency: freq,
      blacklistedAt: new Date().toISOString(),
      reason,
      zoneId
    });

    if (dbService && typeof dbService.logEvent === 'function') {
      dbService.logEvent({
        type: 'FREQUENCY_BLACKLISTED',
        category: 'RF_RESILIENCE',
        severity: 'WARNING',
        frequency: freq,
        details: { frequency: freq, reason, zoneId, available: this.getAvailableFrequencies() }
      });
    }

    this.emit('rf:blacklist_updated', {
      blacklisted: Array.from(this.frequencyBlacklist.keys()),
      available: this.getAvailableFrequencies()
    });

    return Array.from(this.frequencyBlacklist.keys());
  }

  unblacklistFrequency(freq) {
    this.frequencyBlacklist.delete(freq);
    this.emit('rf:blacklist_updated', {
      blacklisted: Array.from(this.frequencyBlacklist.keys()),
      available: this.getAvailableFrequencies()
    });
    return Array.from(this.frequencyBlacklist.keys());
  }

  clearBlacklist() {
    this.frequencyBlacklist.clear();
    this.currentBand = '5.8 GHz';
    this.emit('rf:blacklist_updated', {
      blacklisted: [],
      available: this.getAvailableFrequencies()
    });
  }

  getAvailableFrequencies() {
    const all = ['5.8 GHz', '2.4 GHz', '900 MHz'];
    return all.filter(f => !this.frequencyBlacklist.has(f));
  }

  getNextAvailableFrequency() {
    const available = this.getAvailableFrequencies();
    if (available.length > 0) return available[0];
    // Fallback if all blacklisted
    return '900 MHz';
  }

  /**
   * Handle entry into simulated Hostile Jamming Zone
   */
  handleHostileZoneJamming(zoneData) {
    // If already recovering or already blacklisted in this zone, avoid re-triggering
    if (this.rfMetrics.state === RF_STATES.RECOVERING) return;
    this.startAutonomousRecovery(zoneData, this.currentBand);
  }

  /**
   * Execute 5-Step Autonomous Jamming Detection, Blacklist & Channel Hopping Recovery
   * @param {object} [zoneData]
   * @param {string} [affectedFreq]
   */
  startAutonomousRecovery(zoneData = null, affectedFreq = this.currentBand) {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);

    const now = Date.now();
    const recoveryStart = new Date().toISOString();
    const incidentId = `RF-INC-${now}-${Math.random().toString(36).substr(2, 4)}`;

    const currentPos = this.telemetryEngine?.getTelemetry()?.position || {
      lat: zoneData?.lat || 33.6940,
      lon: zoneData?.lon || 73.0620
    };
    const zoneId = zoneData?.zoneId || zoneData?.id || 'ZONE-RED-01';
    const damageBefore = this.telemetryEngine?.damageEngine?.getDamagePercent() || 0;

    // STEP 1 — JAMMING DETECTED
    this.rfMetrics.state = RF_STATES.DISCONNECTED;
    this.rfMetrics.signalPercent = 0;
    this.rfMetrics.signalDbm = -115;
    this.rfMetrics.snrDb = -6;
    this.rfMetrics.packetLossPercent = 100;
    this.rfMetrics.latencyMs = 999;
    this.rfMetrics.carrierBand = affectedFreq;
    this.rfMetrics.carrierFreqMhz = this.getCarrierFreqMhz(affectedFreq);
    this.rfMetrics.lastEvent = `JAMMING DETECTED: Wideband interference on ${affectedFreq} in ${zoneId}`;

    if (this.stateMachine && this.stateMachine.canTransitionTo('JAMMING_DETECTED')) {
      this.stateMachine.transitionTo('JAMMING_DETECTED', `RF Jamming detected on ${affectedFreq}`);
    } else if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.COMMUNICATION_LOST)) {
      this.stateMachine.transitionTo(STATES.COMMUNICATION_LOST, `RF Jamming detected on ${affectedFreq}`);
    }

    this.activeIncident = {
      id: incidentId,
      timestamp: recoveryStart,
      lat: currentPos.lat,
      lon: currentPos.lon,
      zone_id: zoneId,
      detected_freq: affectedFreq,
      rssi: -115,
      snr: -6,
      signal_status: 'JAMMED',
      threat_level: 'CRITICAL',
      blacklisted_freq: affectedFreq,
      alt_freq_selected: null,
      recovery_start: recoveryStart,
      recovery_end: null,
      mttr_sec: 0,
      damage_before: damageBefore,
      damage_after: damageBefore,
      mission_state: this.stateMachine ? this.stateMachine.getState() : 'JAMMING_DETECTED',
      recovery_result: 'IN_PROGRESS'
    };

    this.emit('rf:jamming_detected', {
      incidentId,
      zoneId,
      frequency: affectedFreq,
      rssi: -115,
      snr: -6,
      timestamp: recoveryStart
    });
    this.emit('rf:change', this.getMetrics());

    // STEP 2 — FREQUENCY BLACKLIST
    this.blacklistFrequency(affectedFreq, 'HOSTILE_JAMMING', zoneId);
    const nextFreq = this.getNextAvailableFrequency();
    this.activeIncident.alt_freq_selected = nextFreq;

    if (this.stateMachine && this.stateMachine.canTransitionTo('FREQUENCY_SWITCH')) {
      this.stateMachine.transitionTo('FREQUENCY_SWITCH', `Blacklisted ${affectedFreq}; Selecting ${nextFreq}`);
    }

    this.emit('rf:frequency_blacklisted', {
      blacklisted: affectedFreq,
      selectedAlternative: nextFreq,
      available: this.getAvailableFrequencies()
    });

    // STEP 3 & 4 — COMMUNICATION RECOVERY (Channel Hopping) & SAFE NAVIGATION
    if (this.stateMachine && this.stateMachine.canTransitionTo('RECOVERY')) {
      this.stateMachine.transitionTo('RECOVERY', `Switching carrier to ${nextFreq}`);
    }

    // STEP 4: Initiate safe escape vector away from red zone
    if (this.telemetryEngine) {
      const escapeWp = this.calculateEscapeWaypoint(zoneData || { centerLat: currentPos.lat, centerLon: currentPos.lon, radiusMeters: 450 });
      this.telemetryEngine.setSafeEscapeTarget(escapeWp);
    }

    let step = 0;
    const stepInterval = 400; // Fast and smooth simulation progression

    this.recoveryTimer = setInterval(() => {
      step++;

      if (step === 1) {
        // Step 3a: Carrier synchronization on new frequency
        this.rfMetrics.state = RF_STATES.RECOVERING;
        this.rfMetrics.carrierBand = nextFreq;
        this.rfMetrics.carrierFreqMhz = this.getCarrierFreqMhz(nextFreq);
        this.rfMetrics.signalPercent = 45;
        this.rfMetrics.signalDbm = -82;
        this.rfMetrics.snrDb = 12;
        this.rfMetrics.packetLossPercent = 30;
        this.rfMetrics.latencyMs = 95;
        this.rfMetrics.lastEvent = `Carrier sync locked on alternative frequency ${nextFreq}`;
        this.emit('rf:change', this.getMetrics());
      } else if (step === 2) {
        // Step 3b: Auth handshake & baud negotiation
        this.rfMetrics.signalPercent = 75;
        this.rfMetrics.signalDbm = -62;
        this.rfMetrics.snrDb = 18;
        this.rfMetrics.packetLossPercent = 8;
        this.rfMetrics.latencyMs = 38;
        this.rfMetrics.lastEvent = `Telemetry handshake established on ${nextFreq}`;
        this.emit('rf:change', this.getMetrics());
      } else if (step >= 3) {
        // Step 3c & Step 5: Full link restoration, Resume Patrol, Record Incident
        clearInterval(this.recoveryTimer);
        this.recoveryTimer = null;

        const totalRecoveryMs = Date.now() - now;
        const recoveryEnd = new Date().toISOString();
        const mttrSec = Number((totalRecoveryMs / 1000).toFixed(2));

        this.currentBand = nextFreq;
        this.rfMetrics.state = RF_STATES.CONNECTED;
        this.rfMetrics.signalPercent = 100;
        this.rfMetrics.signalDbm = this.getFrequencyNominalDbm(nextFreq);
        this.rfMetrics.snrDb = this.getFrequencyNominalSnr(nextFreq);
        this.rfMetrics.packetLossPercent = 0;
        this.rfMetrics.latencyMs = 14;
        this.rfMetrics.carrierBand = nextFreq;
        this.rfMetrics.carrierFreqMhz = this.getCarrierFreqMhz(nextFreq);
        this.rfMetrics.recoveryDurationMs = totalRecoveryMs;
        this.rfMetrics.lastEvent = `Communication restored on ${nextFreq} (MTTR: ${mttrSec}s)`;

        // Clear escape route and resume patrol
        if (this.telemetryEngine) {
          this.telemetryEngine.clearSafeEscapeTarget();
          
          // STEP 5: Route Hazard Avoidance
          if (this.telemetryEngine.missionEngine) {
            const zLat = zoneData?.centerLat || currentPos.lat;
            const zLon = zoneData?.centerLon || currentPos.lon;
            const zRad = zoneData?.radiusMeters || 450;
            this.telemetryEngine.missionEngine.avoidHazardousZone(zoneId, zLat, zLon, zRad);
          }
        }

        // State Machine: RESUMING_PATROL -> AUTO_PATROL
        if (this.stateMachine) {
          if (this.stateMachine.canTransitionTo('RESUMING_PATROL')) {
            this.stateMachine.transitionTo('RESUMING_PATROL', `Safe navigation complete; resuming route on ${nextFreq}`);
          }
          if (this.stateMachine.canTransitionTo('AUTO_PATROL')) {
            this.stateMachine.transitionTo('AUTO_PATROL', `Autonomous patrol resumed on ${nextFreq}`);
          } else if (this.stateMachine.canTransitionTo(STATES.MISSION_ACTIVE)) {
            this.stateMachine.transitionTo(STATES.MISSION_ACTIVE, `Patrol resumed on ${nextFreq}`);
          }
        }

        // Finalize Incident Record
        const damageAfter = this.telemetryEngine?.damageEngine?.getDamagePercent() || damageBefore;
        this.activeIncident.recovery_end = recoveryEnd;
        this.activeIncident.mttr_sec = mttrSec;
        this.activeIncident.damage_after = damageAfter;
        this.activeIncident.signal_status = 'RESTORED';
        this.activeIncident.recovery_result = 'SUCCESS';
        this.activeIncident.mission_state = this.stateMachine ? this.stateMachine.getState() : 'AUTO_PATROL';

        this.incidentHistory.unshift({ ...this.activeIncident });
        if (this.incidentHistory.length > 50) this.incidentHistory.pop();

        // Persist to relational SQLite database
        if (dbService && typeof dbService.logRFIncident === 'function') {
          dbService.logRFIncident(this.activeIncident);
        }

        this.emit('rf:recovery_completed', {
          incidentId,
          previouslyAffectedFreq: affectedFreq,
          newFrequency: nextFreq,
          recoveryDurationMs: totalRecoveryMs,
          mttrSec,
          timestamp: recoveryEnd
        });

        this.emit('rf:incident_logged', this.activeIncident);
        this.emit('rf:change', this.getMetrics());
      }
    }, stepInterval);

    if (this.recoveryTimer && this.recoveryTimer.unref) this.recoveryTimer.unref();
  }

  getFrequencyNominalDbm(freq) {
    switch (freq) {
      case '2.4 GHz': return -55;
      case '900 MHz': return -62;
      case '5.8 GHz':
      default:
        return -45;
    }
  }

  getFrequencyNominalSnr(freq) {
    switch (freq) {
      case '2.4 GHz': return 24;
      case '900 MHz': return 20;
      case '5.8 GHz':
      default:
        return 28;
    }
  }

  /**
   * Calculate Safe Escape Waypoint away from Hostile Red Zone
   */
  calculateEscapeWaypoint(zoneData) {
    const centerLat = zoneData.centerLat || 33.6940;
    const centerLon = zoneData.centerLon || 73.0620;
    const radiusM = zoneData.radiusMeters || 450;
    const escapeDistM = radiusM + 140; // 140m safe clearance

    const currentPos = this.telemetryEngine?.getTelemetry()?.position || { lat: centerLat, lon: centerLon };

    const dLat = (currentPos.lat - centerLat) * 111000.0;
    const dLon = (currentPos.lon - centerLon) * 111000.0 * Math.cos((centerLat * Math.PI) / 180);
    let angle = Math.atan2(dLon, dLat);

    if (Math.abs(dLat) < 5 && Math.abs(dLon) < 5) {
      angle = (225 * Math.PI) / 180; // South-West towards base
    }

    const deltaLatM = escapeDistM * Math.cos(angle);
    const deltaLonM = escapeDistM * Math.sin(angle);

    return {
      lat: Number((centerLat + (deltaLatM / 111000.0)).toFixed(5)),
      lon: Number((centerLon + (deltaLonM / (111000.0 * Math.cos((centerLat * Math.PI) / 180)))).toFixed(5)),
      altMeters: 45.0,
      reason: `Safe escape route exiting ${zoneData.name || 'Hostile Red Zone'}`
    };
  }

  /**
   * Execute Autonomous Failsafe when communication loss timeout is breached
   */
  executeFailsafe() {
    this.failsafeTriggered = true;
    const policy = this.failsafePolicy;
    const blackoutSec = (this.rfMetrics.blackoutDurationMs / 1000).toFixed(1);

    const eventPayload = {
      policy,
      blackoutDurationSec: blackoutSec,
      timestamp: new Date().toISOString()
    };

    this.rfMetrics.lastEvent = `FAILSAFE ACTIVATED (${policy}): Link blackout reached ${blackoutSec}s`;

    if (this.stateMachine) {
      if (policy === 'RTH') {
        if (this.stateMachine.canTransitionTo(STATES.RETURN_HOME)) {
          this.stateMachine.transitionTo(STATES.RETURN_HOME, `Autonomous Failsafe: RF loss exceeded ${blackoutSec}s`);
        }
      } else if (policy === 'LOITER') {
        if (this.stateMachine.canTransitionTo(STATES.CAUTION)) {
          this.stateMachine.transitionTo(STATES.CAUTION, `Autonomous Failsafe: RF loss - holding hover position`);
        }
      }
    }

    this.emit('rf:failsafe_triggered', eventPayload);
  }

  /**
   * Legacy / Benchmark Step Recovery Sequence (Maintained for backwards compatibility)
   */
  startRecoverySequence(stepIntervalMs = 1200) {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);

    const recoveryStartTime = Date.now();
    this.rfMetrics.state = RF_STATES.RECOVERING;
    this.rfMetrics.lastEvent = 'Autonomous link recovery sequence initiated';

    if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.RECOVERY)) {
      this.stateMachine.transitionTo(STATES.RECOVERY, 'Autonomous RF recovery handshakes started');
    }

    let step = 0;
    this.recoveryTimer = setInterval(() => {
      step++;

      if (step === 1) {
        this.rfMetrics.signalPercent = 35;
        this.rfMetrics.signalDbm = -88;
        this.rfMetrics.packetLossPercent = 45;
        this.rfMetrics.latencyMs = 120;
        this.rfMetrics.snrDb = 6;
        this.rfMetrics.lastEvent = 'RF carrier beacon re-acquired (35% signal)';
      } else if (step === 2) {
        this.rfMetrics.signalPercent = 70;
        this.rfMetrics.signalDbm = -68;
        this.rfMetrics.packetLossPercent = 15;
        this.rfMetrics.latencyMs = 45;
        this.rfMetrics.snrDb = 16;
        this.rfMetrics.lastEvent = 'Telemetry handshake verified (70% signal)';
      } else if (step === 3) {
        this.rfMetrics.state = RF_STATES.RESTORED;
        this.rfMetrics.signalPercent = 95;
        this.rfMetrics.signalDbm = -48;
        this.rfMetrics.packetLossPercent = 2;
        this.rfMetrics.latencyMs = 18;
        this.rfMetrics.snrDb = 24;
        this.rfMetrics.lastEvent = 'Full telemetry link verified (95% signal)';
      } else if (step >= 4) {
        clearInterval(this.recoveryTimer);
        this.recoveryTimer = null;

        const totalRecoveryMs = Date.now() - recoveryStartTime;
        this.rfMetrics.recoveryDurationMs = totalRecoveryMs;
        this.failsafeTriggered = false;
        this.blackoutStartTime = null;

        this.setProfile('NORMAL');
        this.rfMetrics.lastEvent = `RF Link fully restored (Recovery took ${(totalRecoveryMs / 1000).toFixed(1)}s)`;

        if (this.stateMachine && this.stateMachine.canTransitionTo(STATES.MISSION_ACTIVE)) {
          this.stateMachine.transitionTo(STATES.MISSION_ACTIVE, 'Communication link restored; continuing mission');
        }

        this.emit('rf:recovery_completed', {
          blackoutDurationMs: this.rfMetrics.blackoutDurationMs,
          recoveryDurationMs: totalRecoveryMs,
          timestamp: new Date().toISOString()
        });
      }

      this.emit('rf:change', this.getMetrics());
    }, stepIntervalMs);

    if (this.recoveryTimer && this.recoveryTimer.unref) this.recoveryTimer.unref();
  }

  /**
   * Run timed jamming barrage test experiment
   */
  simulateJammingBarrage(durationSec = 8, profile = 'COMPLETE_LOSS') {
    if (this.barrageTimer) clearTimeout(this.barrageTimer);

    this.setProfile(profile);

    this.barrageTimer = setTimeout(() => {
      this.startRecoverySequence(1000);
    }, durationSec * 1000);

    if (this.barrageTimer && this.barrageTimer.unref) this.barrageTimer.unref();

    return {
      barrageStarted: true,
      durationSec,
      targetProfile: profile
    };
  }

  setFailsafePolicy(policy, delaySec = 3.0) {
    if (['RTH', 'LOITER', 'ASCEND'].includes(policy)) {
      this.failsafePolicy = policy;
    }
    if (delaySec > 0 && delaySec <= 30) {
      this.failsafeDelaySec = delaySec;
    }
    return { policy: this.failsafePolicy, delaySec: this.failsafeDelaySec };
  }

  getMetrics() {
    return {
      ...this.rfMetrics,
      carrierBand: this.currentBand,
      carrierFreqMhz: this.getCarrierFreqMhz(this.currentBand),
      currentBand: this.currentBand,
      frequency: this.currentBand,
      failsafePolicy: this.failsafePolicy,
      failsafeDelaySec: this.failsafeDelaySec,
      blacklistedFrequencies: Array.from(this.frequencyBlacklist.keys()),
      availableFrequencies: this.getAvailableFrequencies(),
      activeIncident: this.activeIncident
    };
  }

  reset() {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    if (this.barrageTimer) clearTimeout(this.barrageTimer);
    this.failsafeTriggered = false;
    this.blackoutStartTime = null;
    this.currentBand = '5.8 GHz';
    this.frequencyBlacklist.clear();
    this.setProfile('NORMAL');
  }
}

module.exports = {
  RF_STATES,
  RF_PROFILES,
  FREQUENCY_BANDS,
  CommunicationEngine
};
