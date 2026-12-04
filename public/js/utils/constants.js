/**
 * AEGIS-7 System Constants & Enums
 * Central definitions for flight states, communication states, threat severities, and event names.
 */

export const SYSTEM_INFO = {
  name: 'AEGIS-7',
  codeName: 'AEGIS-7 AEROSPACE C2',
  version: '1.0.0',
  eventTag: 'AeroFusion | NICAT AeroHack 2026',
  simMode: 'AUTONOMOUS'
};

export const MISSION_STATES = {
  IDLE: 'IDLE',
  INITIALIZING: 'INITIALIZING',
  READY: 'READY',
  MISSION_ACTIVE: 'MISSION_ACTIVE',
  SURVEILLANCE: 'SURVEILLANCE',
  CAUTION: 'CAUTION',
  COMMUNICATION_DEGRADED: 'COMMUNICATION_DEGRADED',
  COMMUNICATION_LOST: 'COMMUNICATION_LOST',
  RECOVERY: 'RECOVERY',
  RETURN_HOME: 'RETURN_HOME',
  LOW_BATTERY: 'LOW_BATTERY',
  DAMAGE_DETECTED: 'DAMAGE_DETECTED',
  EMERGENCY: 'EMERGENCY',
  EMERGENCY_COUNTDOWN: 'EMERGENCY_COUNTDOWN',
  DESTROYED: 'DESTROYED',
  SIMULATED_SHUTDOWN: 'SIMULATED_SHUTDOWN',
  MISSION_COMPLETE: 'MISSION_COMPLETE',
  ERROR: 'ERROR'
};

export const RF_STATES = {
  CONNECTED: 'CONNECTED',
  DEGRADED: 'DEGRADED',
  UNSTABLE: 'UNSTABLE',
  DISCONNECTED: 'DISCONNECTED',
  RECOVERING: 'RECOVERING',
  RESTORED: 'RESTORED'
};

export const EVENT_SEVERITY = {
  INFO: 'INFO',
  NOTICE: 'NOTICE',
  WARNING: 'WARNING',
  CRITICAL: 'CRITICAL',
  SYSTEM: 'SYSTEM'
};

export const THREAT_SEVERITY = {
  NOTICE: 'NOTICE',
  WARNING: 'WARNING',
  CRITICAL: 'CRITICAL',
  EMERGENCY: 'EMERGENCY'
};

export const BATTERY_THRESHOLDS = {
  NORMAL: 50,
  ATTENTION: 30,
  CRITICAL: 15
};

export const VIEWS = {
  OVERVIEW: 'view-overview',
  MISSION: 'view-mission',
  SIM3D: 'view-3d',
  VISION: 'view-vision',
  EVIDENCE: 'view-evidence',
  RF: 'view-rf',
  THREATS: 'view-threats',
  TELEMETRY: 'view-telemetry',
  EXPERIMENTS: 'view-experiments',
  REPORTS: 'view-reports',
  SETTINGS: 'view-settings'
};
