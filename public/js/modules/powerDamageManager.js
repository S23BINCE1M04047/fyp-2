/**
 * AEGIS-7 Battery & Subsystem Damage Management Module
 * Handles real-time telemetry rendering of 6S LiPo power dynamics, individual cell voltages,
 * aerospace subsystem health breakdown, and interactive fault injection controls.
 */

import { formatPercent, escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { statusIndicators } from '../components/statusIndicators.js';
import { socketClient } from '../socketClient.js';

class PowerDamageManager {
  constructor() {
    this.battery = {
      percent: 100,
      voltageVolts: 25.2,
      currentAmps: 1.2,
      status: 'Nominal',
      temperatureC: 26.0,
      estimatedMinutesRemaining: 24.5,
      energyConsumedWh: 0.0,
      cellVoltages: [4.2, 4.2, 4.2, 4.2, 4.2, 4.2],
      cycleCount: 12
    };

    this.damage = {
      overallHealthPercent: 100,
      subsystems: {
        propulsion: { health: 100, status: 'Nominal', rotors: { r1: { health: 100 }, r2: { health: 100 }, r3: { health: 100 }, r4: { health: 100 } } },
        sensors: { health: 100, status: 'Nominal', gps: { status: 'NOMINAL' } },
        structure: { health: 100, status: 'Nominal' },
        payload: { health: 100, status: 'Nominal' }
      },
      activeFaults: [],
      effects: { speedCapMps: 18.0, batteryDrawMultiplier: 1.0 }
    };
  }

  init() {
    this.setupUIControls();
    this.renderBattery();
    this.renderDamage();
  }

  /**
   * Handle Battery Metrics Broadcast from Socket
   */
  handleBatteryMetrics(data) {
    if (!data) return;
    this.battery = { ...this.battery, ...data };
    this.renderBattery();
    statusIndicators.updateBattery(this.battery.percent, this.battery.status);
  }

  /**
   * Handle Damage / Subsystem Health Broadcast from Socket
   */
  handleDamageMetrics(data) {
    if (!data) return;
    this.damage = { ...this.damage, ...data };
    this.renderDamage();
  }

  setupUIControls() {
    // 1. Fault Injection Buttons
    document.querySelectorAll('[data-fault-key]').forEach(btn => {
      btn.addEventListener('click', () => {
        const faultKey = btn.dataset.faultKey;
        if (socketClient.socket) {
          socketClient.socket.emit('damage:inject_fault', faultKey, (res) => {
            if (res && res.success) {
              notifications.show('Fault Injected', `Aerospace fault [${faultKey}] active.`, 'warning', 3000);
              eventLog.addEvent(`Fault Injected: ${faultKey} applied to flight model.`, 'WARNING', 'DAMAGE-SIM');
            }
          });
        }
      });
    });

    // 2. Repair All Subsystems Button
    const btnRepair = document.getElementById('btn-repair-all');
    if (btnRepair) {
      btnRepair.addEventListener('click', () => {
        if (socketClient.socket) {
          socketClient.socket.emit('damage:repair_all', (res) => {
            if (res && res.success) {
              notifications.show('Subsystems Repaired', 'All components restored to 100% nominal.', 'success', 2500);
              eventLog.addEvent('Subsystems Repaired: 100% nominal baseline restored.', 'INFO', 'MAINTENANCE');
            }
          });
        }
      });
    }

    // 3. Battery Action Buttons
    const btnRecharge = document.getElementById('btn-battery-recharge');
    if (btnRecharge) {
      btnRecharge.addEventListener('click', () => {
        if (socketClient.socket) {
          socketClient.socket.emit('battery:recharge', (res) => {
            if (res && res.success) {
              notifications.show('Battery Recharged', '6S LiPo pack restored to 100% SoC.', 'success', 2500);
              eventLog.addEvent('Battery hot-swapped / recharged to 100%.', 'INFO', 'POWER');
            }
          });
        }
      });
    }

    const btnSetLow = document.getElementById('btn-battery-set-low');
    if (btnSetLow) {
      btnSetLow.addEventListener('click', () => {
        if (socketClient.socket) {
          socketClient.socket.emit('battery:set_level', 28.0, () => {
            notifications.show('Battery Drained (Low)', 'Pack SoC reduced to 28% for testing.', 'warning', 2500);
          });
        }
      });
    }

    const btnSetCrit = document.getElementById('btn-battery-set-crit');
    if (btnSetCrit) {
      btnSetCrit.addEventListener('click', () => {
        if (socketClient.socket) {
          socketClient.socket.emit('battery:set_level', 12.0, () => {
            notifications.show('Battery Critical', 'Pack SoC reduced to 12% (Failsafe threshold).', 'critical', 3000);
          });
        }
      });
    }
  }

  renderBattery() {
    const b = this.battery;

    // SoC Display
    const elSoc = document.getElementById('bat-soc-percent');
    if (elSoc) elSoc.textContent = `${b.percent.toFixed(1)}%`;

    const elBar = document.getElementById('bat-soc-bar');
    if (elBar) {
      elBar.style.width = `${Math.max(0, Math.min(100, b.percent))}%`;
      if (b.percent <= 15) {
        elBar.style.backgroundColor = 'var(--color-red)';
      } else if (b.percent <= 30) {
        elBar.style.backgroundColor = 'var(--color-amber)';
      } else {
        elBar.style.backgroundColor = 'var(--color-cyan)';
      }
    }

    // Status Badge
    const elStatus = document.getElementById('bat-status-badge');
    if (elStatus) {
      elStatus.textContent = b.status;
      elStatus.className = `status-pill ${
        b.status === 'Nominal' ? 'online' :
        b.status === 'Attention' ? 'pending' :
        b.status === 'Low' ? 'pending' : 'offline'
      }`;
    }

    // Voltage & Current
    const elVolt = document.getElementById('bat-pack-voltage');
    if (elVolt) elVolt.textContent = `${b.voltageVolts.toFixed(2)} V`;

    const elAmps = document.getElementById('bat-current-draw');
    if (elAmps) elAmps.textContent = `${b.currentAmps.toFixed(1)} A`;

    const elRuntime = document.getElementById('bat-est-runtime');
    if (elRuntime) elRuntime.textContent = `${b.estimatedMinutesRemaining.toFixed(1)} min`;

    const elTemp = document.getElementById('bat-temp');
    if (elTemp) elTemp.textContent = `${b.temperatureC ? b.temperatureC.toFixed(1) : 26.0} °C`;

    const elEnergy = document.getElementById('bat-energy-wh');
    if (elEnergy) elEnergy.textContent = `${b.energyConsumedWh ? b.energyConsumedWh.toFixed(1) : 0.0} Wh`;

    // Cell Voltages 1-6
    if (Array.isArray(b.cellVoltages)) {
      b.cellVoltages.forEach((v, idx) => {
        const cellNum = idx + 1;
        const elVal = document.getElementById(`bat-cell-${cellNum}-val`);
        const elCellBar = document.getElementById(`bat-cell-${cellNum}-bar`);
        if (elVal) elVal.textContent = `${v.toFixed(2)}V`;
        if (elCellBar) {
          // Normalized cell voltage from 3.3V (0%) to 4.2V (100%)
          const pct = Math.max(0, Math.min(100, ((v - 3.3) / 0.9) * 100));
          elCellBar.style.width = `${pct}%`;
          elCellBar.style.backgroundColor = v <= 3.5 ? 'var(--color-red)' : v <= 3.7 ? 'var(--color-amber)' : 'var(--color-green)';
        }
      });
    }
  }

  renderDamage() {
    const d = this.damage;
    const sub = d.subsystems || {};

    // Overall Health
    const elHealth = document.getElementById('damage-overall-health');
    if (elHealth) {
      elHealth.textContent = `${d.overallHealthPercent}%`;
      elHealth.style.color = d.overallHealthPercent >= 80 ? 'var(--color-green)' :
                             d.overallHealthPercent >= 50 ? 'var(--color-amber)' : 'var(--color-red)';
    }

    const elHealthBar = document.getElementById('damage-health-bar');
    if (elHealthBar) {
      elHealthBar.style.width = `${d.overallHealthPercent}%`;
      elHealthBar.style.backgroundColor = d.overallHealthPercent >= 80 ? 'var(--color-green)' :
                                          d.overallHealthPercent >= 50 ? 'var(--color-amber)' : 'var(--color-red)';
    }

    // Subsystem Health Scores
    const elProp = document.getElementById('damage-health-propulsion');
    if (elProp && sub.propulsion) elProp.textContent = `${sub.propulsion.health}%`;

    const elSens = document.getElementById('damage-health-sensors');
    if (elSens && sub.sensors) elSens.textContent = `${sub.sensors.health}%`;

    const elStruc = document.getElementById('damage-health-structure');
    if (elStruc && sub.structure) elStruc.textContent = `${sub.structure.health}%`;

    const elPay = document.getElementById('damage-health-payload');
    if (elPay && sub.payload) elPay.textContent = `${sub.payload.health}%`;

    // Rotors R1-R4
    if (sub.propulsion && sub.propulsion.rotors) {
      ['r1', 'r2', 'r3', 'r4'].forEach(rKey => {
        const r = sub.propulsion.rotors[rKey];
        const elR = document.getElementById(`rotor-${rKey}-val`);
        if (elR && r) {
          elR.textContent = `${r.health}%`;
          elR.style.color = r.health >= 80 ? 'var(--color-green)' :
                            r.health >= 50 ? 'var(--color-amber)' : 'var(--color-red)';
        }
      });
    }

    // Active Faults List
    const elFaultsList = document.getElementById('damage-faults-list');
    if (elFaultsList) {
      if (!d.activeFaults || d.activeFaults.length === 0) {
        elFaultsList.innerHTML = `<span style="color: var(--color-green); font-size: 11px;">✓ All systems operating within normal parameters. No active faults.</span>`;
      } else {
        elFaultsList.innerHTML = d.activeFaults.map(f => `
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 8px; margin-bottom: 4px; background: rgba(239, 68, 68, 0.1); border-left: 2px solid var(--color-red); border-radius: 2px; font-size: 11px;">
            <span style="color: var(--color-red); font-weight: 600;">⚠ ${escapeHtml(f.name)}</span>
            <span style="color: var(--text-dim); font-family: var(--font-mono); font-size: 10px;">${escapeHtml(f.severity)}</span>
          </div>
        `).join('');
      }
    }
  }
}

export const powerDamageManager = new PowerDamageManager();
