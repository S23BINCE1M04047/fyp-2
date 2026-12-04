/**
 * AEGIS-7 Autonomous Recovery & Resilience Engine
 * Coordinates fail-safe recovery procedures, handles emergency fallbacks, and records recovery metrics.
 */

const { EventEmitter } = require('events');

class RecoveryEngine extends EventEmitter {
  constructor(communicationEngine = null, stateMachine = null) {
    super();
    this.commEngine = communicationEngine;
    this.stateMachine = stateMachine;
    this.recoveryHistory = [];

    if (this.commEngine) {
      this.commEngine.on('rf:recovery_completed', (record) => {
        this.logRecovery('RF_LINK', record);
      });
      this.commEngine.on('rf:failsafe_triggered', (record) => {
        this.emit('recovery:failsafe_engaged', record);
      });
    }
  }

  /**
   * Log a completed recovery event for research benchmarks
   */
  logRecovery(type, metrics) {
    const entry = {
      id: `REC-${Date.now()}`,
      type,
      timestamp: new Date().toISOString(),
      durationMs: metrics.recoveryDurationMs || 0,
      blackoutDurationMs: metrics.blackoutDurationMs || 0,
      details: metrics
    };
    this.recoveryHistory.unshift(entry);
    if (this.recoveryHistory.length > 50) this.recoveryHistory.pop();
    this.emit('recovery:logged', entry);
    return entry;
  }

  /**
   * Calculate Mean Time To Recovery (MTTR) in seconds
   * @returns {number}
   */
  getMTTRSeconds() {
    if (this.recoveryHistory.length === 0) return 0;
    const totalMs = this.recoveryHistory.reduce((sum, r) => sum + r.durationMs, 0);
    return Number(((totalMs / this.recoveryHistory.length) / 1000).toFixed(2));
  }

  getHistory() {
    return [...this.recoveryHistory];
  }
}

module.exports = RecoveryEngine;
