/**
 * AEGIS-7 Threat Classification & Incident Management Engine
 * Ingests multi-source events (CV detections, RF anomalies, state transitions, telemetry alerts)
 * and produces structured incidents with severity classification, correlation, and acknowledgment tracking.
 */

const { EventEmitter } = require('events');

// Threat Severity Levels (ascending)
const THREAT_SEVERITY = {
  NOTICE: 'NOTICE',       // Informational — benign detection, normal operation
  WARNING: 'WARNING',     // Attention required — suspicious or elevated reading
  CRITICAL: 'CRITICAL',   // Immediate action needed — confirmed threat or system failure
  EMERGENCY: 'EMERGENCY'  // Highest — multi-source correlation or cascading failure
};

// Incident Source Categories
const INCIDENT_SOURCES = {
  CV_DETECTION: 'CV_DETECTION',       // Computer vision object detection
  RF_ANOMALY: 'RF_ANOMALY',           // Communication link degradation/loss
  STATE_VIOLATION: 'STATE_VIOLATION', // Unexpected or critical state transition
  TELEMETRY_ALERT: 'TELEMETRY_ALERT', // Battery, altitude, geofence breach
  OPERATOR: 'OPERATOR',               // Manual operator-injected incident
  FAILSAFE: 'FAILSAFE'                // Autonomous failsafe activation
};

// Classification Rules: CV detection class → threat level mapping
const CV_THREAT_RULES = {
  // Persons in surveillance zone
  person: {
    baseSeverity: THREAT_SEVERITY.WARNING,
    highConfidenceSeverity: THREAT_SEVERITY.CRITICAL,  // >= 85%
    confidenceThreshold: 0.85,
    label: 'Personnel Detection',
    description: 'Human subject identified in surveillance coverage area'
  },
  // Vehicles
  car: { baseSeverity: THREAT_SEVERITY.NOTICE, highConfidenceSeverity: THREAT_SEVERITY.WARNING, confidenceThreshold: 0.80, label: 'Vehicle Detection', description: 'Ground vehicle identified' },
  truck: { baseSeverity: THREAT_SEVERITY.WARNING, highConfidenceSeverity: THREAT_SEVERITY.CRITICAL, confidenceThreshold: 0.80, label: 'Heavy Vehicle Detection', description: 'Large vehicle detected in surveillance zone' },
  motorcycle: { baseSeverity: THREAT_SEVERITY.NOTICE, highConfidenceSeverity: THREAT_SEVERITY.WARNING, confidenceThreshold: 0.80, label: 'Motorcycle Detection', description: 'Two-wheeler identified' },
  bus: { baseSeverity: THREAT_SEVERITY.NOTICE, highConfidenceSeverity: THREAT_SEVERITY.WARNING, confidenceThreshold: 0.80, label: 'Bus Detection', description: 'Public transport vehicle identified' },
  boat: { baseSeverity: THREAT_SEVERITY.WARNING, highConfidenceSeverity: THREAT_SEVERITY.CRITICAL, confidenceThreshold: 0.80, label: 'Maritime Vessel', description: 'Watercraft detected' },
  airplane: { baseSeverity: THREAT_SEVERITY.CRITICAL, highConfidenceSeverity: THREAT_SEVERITY.EMERGENCY, confidenceThreshold: 0.75, label: 'Airborne Object', description: 'Aircraft detected in surveillance airspace' },
  // Equipment / suspicious objects
  backpack: { baseSeverity: THREAT_SEVERITY.WARNING, highConfidenceSeverity: THREAT_SEVERITY.CRITICAL, confidenceThreshold: 0.80, label: 'Unattended Item', description: 'Bag/pack detected without associated personnel' },
  suitcase: { baseSeverity: THREAT_SEVERITY.WARNING, highConfidenceSeverity: THREAT_SEVERITY.CRITICAL, confidenceThreshold: 0.80, label: 'Unattended Luggage', description: 'Suitcase detected in surveillance zone' },
  // Animals (generally low threat)
  bird: { baseSeverity: THREAT_SEVERITY.NOTICE, highConfidenceSeverity: THREAT_SEVERITY.NOTICE, confidenceThreshold: 0.90, label: 'Wildlife (Avian)', description: 'Bird detected — potential collision hazard' },
  dog: { baseSeverity: THREAT_SEVERITY.NOTICE, highConfidenceSeverity: THREAT_SEVERITY.NOTICE, confidenceThreshold: 0.85, label: 'Wildlife (Canine)', description: 'Dog detected in area' },
  cat: { baseSeverity: THREAT_SEVERITY.NOTICE, highConfidenceSeverity: THREAT_SEVERITY.NOTICE, confidenceThreshold: 0.85, label: 'Wildlife (Feline)', description: 'Cat detected in area' }
};

// Deduplication: how many ms before the same class triggers a new incident
const DEDUP_WINDOW_MS = 5000;

class ThreatEngine extends EventEmitter {
  constructor(options = {}) {
    super();
    this.incidents = [];
    this.maxIncidents = options.maxIncidents || 200;
    this.counters = {
      total: 0,
      notice: 0,
      warning: 0,
      critical: 0,
      emergency: 0,
      acknowledged: 0,
      unacknowledged: 0
    };
    this.lastDetectionMap = {}; // class -> timestamp for dedup
  }

  /**
   * Process a CV detection event and classify it as a threat incident
   * @param {object} detection - { objectClass, confidence, category, bbox, frameId, timestamp }
   * @returns {object|null} Created incident or null if deduplicated
   */
  processDetection(detection) {
    const cls = detection.objectClass;
    const confidence = detection.confidence;
    const now = Date.now();

    // Deduplication: skip if same class detected within window
    if (this.lastDetectionMap[cls] && (now - this.lastDetectionMap[cls]) < DEDUP_WINDOW_MS) {
      return null;
    }
    this.lastDetectionMap[cls] = now;

    // Look up classification rules
    const rule = CV_THREAT_RULES[cls];
    if (!rule) {
      // Unknown class — create NOTICE-level incident
      return this.createIncident({
        source: INCIDENT_SOURCES.CV_DETECTION,
        severity: THREAT_SEVERITY.NOTICE,
        title: `Unclassified Object: ${cls}`,
        description: `Detected ${cls} with ${Math.round(confidence * 100)}% confidence. No threat classification rule defined.`,
        details: detection
      });
    }

    // Determine severity based on confidence
    const severity = confidence >= rule.confidenceThreshold
      ? rule.highConfidenceSeverity
      : rule.baseSeverity;

    return this.createIncident({
      source: INCIDENT_SOURCES.CV_DETECTION,
      severity,
      title: `${rule.label}: ${cls.toUpperCase()}`,
      description: `${rule.description} — ${Math.round(confidence * 100)}% confidence.`,
      objectClass: cls,
      confidence,
      details: detection
    });
  }

  /**
   * Process an RF anomaly event
   * @param {object} rfEvent - { state, signalPercent, packetLossPercent, profile, ... }
   * @returns {object} Created incident
   */
  processRFAnomaly(rfEvent) {
    let severity = THREAT_SEVERITY.NOTICE;
    let title = 'RF Link Status Change';
    let description = `RF profile changed to ${rfEvent.profile || rfEvent.activeProfile || 'unknown'}.`;

    if (rfEvent.state === 'DISCONNECTED') {
      severity = THREAT_SEVERITY.CRITICAL;
      title = 'RF Communication Blackout';
      description = 'Complete loss of communication link. 100% packet loss detected.';
    } else if (rfEvent.state === 'UNSTABLE') {
      severity = THREAT_SEVERITY.WARNING;
      title = 'RF Link Unstable';
      description = `Signal degraded to ${rfEvent.signalPercent}%. Packet loss: ${rfEvent.packetLossPercent}%.`;
    } else if (rfEvent.state === 'DEGRADED') {
      severity = THREAT_SEVERITY.WARNING;
      title = 'RF Link Degraded';
      description = `Signal at ${rfEvent.signalPercent}%. Elevated latency and packet loss.`;
    } else if (rfEvent.state === 'CONNECTED') {
      severity = THREAT_SEVERITY.NOTICE;
      title = 'RF Link Nominal';
      description = 'Communication link restored to normal operating parameters.';
    }

    return this.createIncident({
      source: INCIDENT_SOURCES.RF_ANOMALY,
      severity,
      title,
      description,
      details: rfEvent
    });
  }

  /**
   * Process a failsafe activation event
   * @param {object} failsafeData - { policy, blackoutDurationSec, ... }
   * @returns {object} Created incident
   */
  processFailsafe(failsafeData) {
    return this.createIncident({
      source: INCIDENT_SOURCES.FAILSAFE,
      severity: THREAT_SEVERITY.EMERGENCY,
      title: `AUTONOMOUS FAILSAFE: ${failsafeData.policy}`,
      description: `Failsafe ${failsafeData.policy} engaged after ${failsafeData.blackoutDurationSec}s communication blackout.`,
      details: failsafeData
    });
  }

  /**
   * Process a state machine transition that warrants an incident
   * @param {object} transitionData - { from, to, reason }
   * @returns {object|null} Created incident or null for normal transitions
   */
  processStateTransition(transitionData) {
    const criticalStates = ['EMERGENCY', 'DAMAGE_DETECTED', 'LOW_BATTERY', 'COMMUNICATION_LOST'];
    const warningStates = ['CAUTION', 'COMMUNICATION_DEGRADED', 'RETURN_HOME'];

    if (criticalStates.includes(transitionData.to)) {
      return this.createIncident({
        source: INCIDENT_SOURCES.STATE_VIOLATION,
        severity: THREAT_SEVERITY.CRITICAL,
        title: `Critical State: ${transitionData.to}`,
        description: `System entered ${transitionData.to} from ${transitionData.from}. Reason: ${transitionData.reason}`,
        details: transitionData
      });
    }

    if (warningStates.includes(transitionData.to)) {
      return this.createIncident({
        source: INCIDENT_SOURCES.STATE_VIOLATION,
        severity: THREAT_SEVERITY.WARNING,
        title: `Elevated State: ${transitionData.to}`,
        description: `State machine transitioned to ${transitionData.to}. Reason: ${transitionData.reason}`,
        details: transitionData
      });
    }

    return null; // Normal transitions don't create incidents
  }

  /**
   * Process a telemetry-based alert (battery, altitude, geofence)
   * @param {object} alertData - { type, message, value, threshold }
   * @returns {object} Created incident
   */
  processTelemetryAlert(alertData) {
    let severity = THREAT_SEVERITY.WARNING;
    if (alertData.type === 'BATTERY_CRITICAL' || alertData.type === 'GEOFENCE_RESTRICTED') {
      severity = THREAT_SEVERITY.CRITICAL;
    } else if (alertData.type === 'BATTERY_LOW') {
      severity = THREAT_SEVERITY.WARNING;
    }

    return this.createIncident({
      source: INCIDENT_SOURCES.TELEMETRY_ALERT,
      severity,
      title: alertData.type.replace(/_/g, ' '),
      description: alertData.message || `Telemetry threshold breached: ${alertData.type}`,
      details: alertData
    });
  }

  /**
   * Create a manual operator-injected incident
   * @param {string} title
   * @param {string} description
   * @param {string} severity
   * @returns {object} Created incident
   */
  createManualIncident(title, description, severity = THREAT_SEVERITY.WARNING) {
    return this.createIncident({
      source: INCIDENT_SOURCES.OPERATOR,
      severity,
      title,
      description,
      details: { injectedBy: 'operator', manual: true }
    });
  }

  /**
   * Core incident creation method
   * @param {object} params - { source, severity, title, description, details, objectClass, confidence }
   * @returns {object} The created incident object
   */
  createIncident(params) {
    const incident = {
      id: `INC-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      source: params.source,
      severity: params.severity,
      title: params.title,
      description: params.description,
      objectClass: params.objectClass || null,
      confidence: params.confidence || null,
      acknowledged: false,
      acknowledgedAt: null,
      acknowledgedBy: null,
      details: params.details || {}
    };

    this.incidents.unshift(incident);
    if (this.incidents.length > this.maxIncidents) {
      this.incidents.pop();
    }

    // Update counters
    this.counters.total++;
    this.counters.unacknowledged++;
    const sevKey = params.severity.toLowerCase();
    if (this.counters[sevKey] !== undefined) {
      this.counters[sevKey]++;
    }

    this.emit('incident:new', incident);
    return incident;
  }

  /**
   * Acknowledge an incident by ID
   * @param {string} incidentId
   * @param {string} [operatorId='operator']
   * @returns {object|null} Updated incident or null if not found
   */
  acknowledgeIncident(incidentId, operatorId = 'operator') {
    const incident = this.incidents.find(i => i.id === incidentId);
    if (!incident) return null;
    if (incident.acknowledged) return incident; // Already acknowledged

    incident.acknowledged = true;
    incident.acknowledgedAt = new Date().toISOString();
    incident.acknowledgedBy = operatorId;

    this.counters.acknowledged++;
    this.counters.unacknowledged = Math.max(0, this.counters.unacknowledged - 1);

    this.emit('incident:acknowledged', incident);
    return incident;
  }

  /**
   * Acknowledge all unacknowledged incidents
   * @param {string} [operatorId='operator']
   * @returns {number} Count of newly acknowledged incidents
   */
  acknowledgeAll(operatorId = 'operator') {
    let count = 0;
    this.incidents.forEach(inc => {
      if (!inc.acknowledged) {
        inc.acknowledged = true;
        inc.acknowledgedAt = new Date().toISOString();
        inc.acknowledgedBy = operatorId;
        count++;
      }
    });
    this.counters.acknowledged += count;
    this.counters.unacknowledged = 0;
    if (count > 0) {
      this.emit('incident:bulk_acknowledged', { count, operatorId });
    }
    return count;
  }

  /**
   * Get filtered incidents
   * @param {object} [filters] - { severity, source, acknowledged, limit }
   * @returns {object[]}
   */
  getIncidents(filters = {}) {
    let result = [...this.incidents];

    if (filters.severity) {
      result = result.filter(i => i.severity === filters.severity);
    }
    if (filters.source) {
      result = result.filter(i => i.source === filters.source);
    }
    if (filters.acknowledged !== undefined) {
      result = result.filter(i => i.acknowledged === filters.acknowledged);
    }
    if (filters.limit) {
      result = result.slice(0, filters.limit);
    }

    return result;
  }

  /**
   * Get summary statistics
   * @returns {object}
   */
  getStats() {
    return {
      ...this.counters,
      incidentCount: this.incidents.length
    };
  }

  /**
   * Clear all incidents (for simulation reset)
   */
  reset() {
    this.incidents = [];
    this.lastDetectionMap = {};
    this.counters = {
      total: 0, notice: 0, warning: 0, critical: 0, emergency: 0,
      acknowledged: 0, unacknowledged: 0
    };
    this.emit('incident:reset');
  }
}

module.exports = {
  ThreatEngine,
  THREAT_SEVERITY,
  INCIDENT_SOURCES,
  CV_THREAT_RULES,
  DEDUP_WINDOW_MS
};
