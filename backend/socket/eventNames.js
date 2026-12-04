/**
 * AEGIS-7 Telemetry and Socket Event Definitions
 * Standardized constants for server-client real-time messaging.
 */

const SOCKET_EVENTS = {
  // System & Connection Handshake
  CONNECT: 'connect',
  DISCONNECT: 'disconnect',
  SYSTEM_HANDSHAKE: 'system:handshake',
  SYSTEM_PING: 'system:ping',
  SYSTEM_ALERT: 'system:alert',
  SYSTEM_RESET_ALL: 'system:reset_all',
  SYSTEM_STATUS: 'system:status',

  // Telemetry Stream
  TELEMETRY_UPDATE: 'telemetry:update',
  TELEMETRY_START: 'telemetry:start',
  TELEMETRY_PAUSE: 'telemetry:pause',
  TELEMETRY_RESET: 'telemetry:reset',

  // State Machine Transitions
  STATE_CHANGE: 'state:change',
  STATE_TRANSITION: 'state:transition',
  STATE_TRANSITION_REJECTED: 'state:transition_rejected',

  // Operator Commands (Client -> Server)
  CMD_SET_STATE: 'cmd:set_state',
  CMD_SET_FLIGHT_MODE: 'cmd:set_flight_mode',
  CMD_SET_MANUAL_DESTINATION: 'cmd:set_manual_destination',
  CMD_SET_SPEED_MULTIPLIER: 'cmd:set_speed_multiplier',
  CMD_MISSION_START: 'cmd:mission_start',
  CMD_MISSION_PAUSE: 'cmd:mission_pause',
  CMD_MISSION_RESUME: 'cmd:mission_resume',
  CMD_MISSION_STOP: 'cmd:mission_stop',
  CMD_MISSION_RTH: 'cmd:mission_rth',
  CMD_SELF_DESTRUCT: 'cmd:self_destruct',
  CMD_SELF_DESTRUCT_ABORT: 'cmd:self_destruct_abort',

  // Zone & Threat Events
  ZONE_ENTER: 'zone:enter',
  ZONE_EXIT: 'zone:exit',
  DAMAGE_PROJECTILE_IMPACT: 'damage:projectile_impact',
  EMERGENCY_DESTRUCT_TRIGGERED: 'emergency:destruct_triggered',
  EMERGENCY_DESTRUCT_TICK: 'emergency:destruct_tick',
  EMERGENCY_DESTRUCT_ABORTED: 'emergency:destruct_aborted',
  EMERGENCY_DESTRUCT_DETONATED: 'emergency:destruct_detonated',

  // Waypoint & Navigation Commands
  WP_UPDATE_LIST: 'wp:update_list',
  WP_ADD: 'wp:add',
  WP_REMOVE: 'wp:remove',
  WP_SELECT_ROUTE: 'wp:select_route',
  WP_REACHED: 'wp:reached',
  MISSION_INFO: 'mission:info',

  // RF Link Simulation
  RF_STATUS_UPDATE: 'rf:status_update',
  RF_SET_PROFILE: 'rf:set_profile',
  RF_METRICS: 'rf:metrics',
  RF_SET_FAILSAFE_POLICY: 'rf:set_failsafe_policy',
  RF_TRIGGER_JAMMING: 'rf:trigger_jamming',
  RF_TRIGGER_RECOVERY: 'rf:trigger_recovery',
  RF_FAILSAFE_TRIGGERED: 'rf:failsafe_triggered',
  RF_RECOVERY_COMPLETED: 'rf:recovery_completed',
  RF_JAMMING_DETECTED: 'rf:jamming_detected',
  RF_FREQUENCY_BLACKLISTED: 'rf:frequency_blacklisted',
  RF_BLACKLIST_UPDATED: 'rf:blacklist_updated',
  RF_INCIDENT_LOGGED: 'rf:incident_logged',
  CMD_RF_CLEAR_BLACKLIST: 'cmd:rf_clear_blacklist',

  // Computer Vision Events (Client -> Server audit logging)
  CV_DETECTION_EVENT: 'cv:detection_event',
  CV_METRICS_UPDATE: 'cv:metrics_update',

  // Threat & Incident Management
  INCIDENT_NEW: 'incident:new',
  INCIDENT_ACKNOWLEDGE: 'incident:acknowledge',
  INCIDENT_ACKNOWLEDGE_ALL: 'incident:acknowledge_all',
  INCIDENT_ACKNOWLEDGED: 'incident:acknowledged',
  INCIDENT_BULK_ACKNOWLEDGED: 'incident:bulk_acknowledged',
  INCIDENT_STATS: 'incident:stats',
  INCIDENT_CREATE_MANUAL: 'incident:create_manual',
  INCIDENT_RESET: 'incident:reset',

  // Battery & Power Management
  BATTERY_METRICS: 'battery:metrics',
  BATTERY_SET_LEVEL: 'battery:set_level',
  BATTERY_RECHARGE: 'battery:recharge',

  // Damage & Subsystem Fault Injection
  DAMAGE_METRICS: 'damage:metrics',
  DAMAGE_INJECT_FAULT: 'damage:inject_fault',
  DAMAGE_REPAIR_ALL: 'damage:repair_all',

  // Research Experiment Framework & Evaluation
  EXPERIMENT_START: 'experiment:start',
  EXPERIMENT_STOP: 'experiment:stop',
  EXPERIMENT_PROGRESS: 'experiment:progress',
  EXPERIMENT_COMPLETE: 'experiment:complete',
  EXPERIMENT_LIST: 'experiment:list',
  METRICS_EVAL_CV: 'metrics:eval_cv'
};

module.exports = SOCKET_EVENTS;
