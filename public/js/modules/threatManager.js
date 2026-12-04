/**
 * AEGIS-7 Threat & Incident Management Frontend Module
 * Renders the incident timeline, manages acknowledgment workflows, provides filtering,
 * and updates overview severity counters.
 */

import { formatPreciseTime, escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';
import { statusIndicators } from '../components/statusIndicators.js';
import { socketClient } from '../socketClient.js';

// Severity color mapping
const SEVERITY_COLORS = {
  NOTICE: '#20C5E8',
  WARNING: '#F5A623',
  CRITICAL: '#EF4444',
  EMERGENCY: '#FF2D55'
};

// Source icon mapping
const SOURCE_ICONS = {
  CV_DETECTION: '🎯',
  RF_ANOMALY: '📡',
  STATE_VIOLATION: '⚙️',
  TELEMETRY_ALERT: '📊',
  OPERATOR: '👤',
  FAILSAFE: '🛡️'
};

class ThreatManager {
  constructor() {
    this.incidents = [];
    this.stats = { total: 0, notice: 0, warning: 0, critical: 0, emergency: 0, acknowledged: 0, unacknowledged: 0 };

    // Filter State
    this.filterSeverity = 'ALL';
    this.filterSource = 'ALL';
    this.filterAck = 'ALL';
    this.searchQuery = '';

    // DOM Refs
    this.timelineEl = null;
    this.counterTotal = null;
    this.counterUnack = null;
  }

  init() {
    this.timelineEl = document.getElementById('threat-timeline-list');
    this.counterTotal = document.getElementById('threat-counter-total');
    this.counterUnack = document.getElementById('threat-counter-unack');

    this.setupFilterControls();
    this.setupActionButtons();
    this.render();
  }

  /**
   * Bulk load incidents (e.g. from handshake or API fetch)
   */
  loadIncidents(incidents = []) {
    if (!Array.isArray(incidents)) return;
    this.incidents = [...incidents];
    this.render();
    this.updateOverviewCounters();
  }

  /**
   * Handle new incident from socket
   */
  handleNewIncident(incident) {
    this.incidents.unshift(incident);
    if (this.incidents.length > 200) this.incidents.pop();

    this.render();
    this.updateOverviewCounters();

    // Log to event stream
    eventLog.addEvent(
      `[INCIDENT] ${incident.title} — ${incident.description}`,
      incident.severity === 'EMERGENCY' ? 'CRITICAL' : incident.severity,
      'THREAT-ENGINE',
      { incidentId: incident.id }
    );

    // Show toast for WARNING and above
    if (incident.severity !== 'NOTICE') {
      const toastType = incident.severity === 'EMERGENCY' || incident.severity === 'CRITICAL' ? 'critical' : 'warning';
      notifications.show(
        `${SOURCE_ICONS[incident.source] || '⚠'} ${incident.severity}`,
        incident.title,
        toastType, 4000
      );
    }
  }

  /**
   * Handle stats update from socket
   */
  handleStatsUpdate(stats) {
    this.stats = stats;
    this.updateCounterDisplays();
    this.updateOverviewCounters();
  }

  /**
   * Handle incident acknowledged from socket
   */
  handleIncidentAcknowledged(incident) {
    const idx = this.incidents.findIndex(i => i.id === incident.id);
    if (idx !== -1) {
      this.incidents[idx] = incident;
    }
    this.render();
  }

  /**
   * Handle bulk acknowledgment from socket
   */
  handleBulkAcknowledged(data) {
    this.incidents.forEach(inc => {
      if (!inc.acknowledged) {
        inc.acknowledged = true;
        inc.acknowledgedAt = new Date().toISOString();
        inc.acknowledgedBy = data.operatorId || 'operator';
      }
    });
    this.render();
    notifications.show('All Incidents Acknowledged', `${data.count} incidents marked as reviewed.`, 'success', 3000);
  }

  setupFilterControls() {
    // Severity filter buttons
    document.querySelectorAll('[data-threat-severity]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-threat-severity]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.filterSeverity = btn.dataset.threatSeverity;
        this.render();
      });
    });

    // Source filter dropdown
    const sourceSelect = document.getElementById('threat-filter-source');
    if (sourceSelect) {
      sourceSelect.addEventListener('change', (e) => {
        this.filterSource = e.target.value;
        this.render();
      });
    }

    // Acknowledgment filter dropdown
    const ackSelect = document.getElementById('threat-filter-ack');
    if (ackSelect) {
      ackSelect.addEventListener('change', (e) => {
        this.filterAck = e.target.value;
        this.render();
      });
    }

    // Search input
    const searchInput = document.getElementById('threat-search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value.toLowerCase().trim();
        this.render();
      });
    }
  }

  setupActionButtons() {
    // Acknowledge All
    const btnAckAll = document.getElementById('btn-threat-ack-all');
    if (btnAckAll) {
      btnAckAll.addEventListener('click', () => {
        if (socketClient.socket) {
          socketClient.socket.emit('incident:acknowledge_all');
        }
      });
    }

    // Export Incidents JSON
    const btnExportJson = document.getElementById('btn-threat-export-json');
    if (btnExportJson) {
      btnExportJson.addEventListener('click', () => this.exportJSON());
    }

    // Export Incidents CSV
    const btnExportCsv = document.getElementById('btn-threat-export-csv');
    if (btnExportCsv) {
      btnExportCsv.addEventListener('click', () => this.exportCSV());
    }

    // Create Manual Incident
    const btnManual = document.getElementById('btn-threat-manual');
    if (btnManual) {
      btnManual.addEventListener('click', () => this.showManualIncidentModal());
    }
  }

  getFilteredIncidents() {
    return this.incidents.filter(inc => {
      if (this.filterSeverity !== 'ALL' && inc.severity !== this.filterSeverity) return false;
      if (this.filterSource !== 'ALL' && inc.source !== this.filterSource) return false;
      if (this.filterAck === 'UNACK' && inc.acknowledged) return false;
      if (this.filterAck === 'ACK' && !inc.acknowledged) return false;
      if (this.searchQuery) {
        const haystack = `${inc.title} ${inc.description} ${inc.source} ${inc.severity} ${inc.id}`.toLowerCase();
        if (!haystack.includes(this.searchQuery)) return false;
      }
      return true;
    });
  }

  render() {
    if (!this.timelineEl) return;

    const filtered = this.getFilteredIncidents();
    this.updateCounterDisplays();

    if (filtered.length === 0) {
      this.timelineEl.innerHTML = `
        <div style="padding: 40px; text-align: center; color: var(--text-dim);">
          <div style="font-size: 28px; margin-bottom: 8px;">🛡️</div>
          <div style="font-size: 13px;">No incidents matching current filters.</div>
          <div style="font-size: 11px; margin-top: 4px; color: var(--text-muted);">
            ${this.incidents.length === 0 ? 'Threat engine is monitoring. Incidents will appear when events are classified.' : `${this.incidents.length} total incidents — adjust filters to view.`}
          </div>
        </div>`;
      return;
    }

    this.timelineEl.innerHTML = filtered.map(inc => {
      const sevColor = SEVERITY_COLORS[inc.severity] || '#8A9BB2';
      const icon = SOURCE_ICONS[inc.source] || '⚠';
      const time = new Date(inc.timestamp).toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const ackBadge = inc.acknowledged
        ? `<span style="color: var(--color-green); font-size: 10px; font-weight: 700;">✓ ACK</span>`
        : `<button class="btn-ack-incident" data-incident-id="${escapeHtml(inc.id)}" style="font-size: 10px; padding: 2px 8px; background: rgba(245,166,35,0.2); border: 1px solid rgba(245,166,35,0.4); color: var(--color-amber); border-radius: 4px; cursor: pointer; font-family: var(--font-mono);">ACK</button>`;
      const confidenceStr = inc.confidence ? ` | ${Math.round(inc.confidence * 100)}% conf` : '';

      return `
        <div class="threat-incident-row" style="display: flex; align-items: flex-start; gap: 12px; padding: 10px 14px; border-left: 3px solid ${sevColor}; background: rgba(${inc.severity === 'EMERGENCY' ? '255,45,85' : inc.severity === 'CRITICAL' ? '239,68,68' : inc.severity === 'WARNING' ? '245,166,35' : '32,197,232'}, 0.06); margin-bottom: 6px; border-radius: 0 6px 6px 0; ${inc.acknowledged ? 'opacity: 0.6;' : ''}">
          <div style="flex-shrink: 0; font-size: 18px; margin-top: 2px;">${icon}</div>
          <div style="flex: 1; min-width: 0;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <span style="font-weight: 700; font-size: 12px; color: ${sevColor}; text-transform: uppercase;">${escapeHtml(inc.severity)}</span>
              <span style="font-size: 10px; color: var(--text-dim); font-family: var(--font-mono);">${time}</span>
            </div>
            <div style="font-size: 12px; font-weight: 600; color: var(--text-primary); margin-bottom: 3px;">${escapeHtml(inc.title)}</div>
            <div style="font-size: 11px; color: var(--text-muted); margin-bottom: 4px;">${escapeHtml(inc.description)}</div>
            <div style="display: flex; align-items: center; gap: 10px; font-size: 10px; color: var(--text-dim);">
              <span style="font-family: var(--font-mono);">${escapeHtml(inc.id)}</span>
              <span>SRC: ${escapeHtml(inc.source)}${confidenceStr}</span>
              ${ackBadge}
            </div>
          </div>
        </div>`;
    }).join('');

    // Bind ACK buttons
    this.timelineEl.querySelectorAll('.btn-ack-incident').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.incidentId;
        if (socketClient.socket) {
          socketClient.socket.emit('incident:acknowledge', id);
        }
      });
    });
  }

  updateCounterDisplays() {
    statusIndicators.updateThreat(this.stats);
  }

  updateOverviewCounters() {
    statusIndicators.updateThreat(this.stats);
  }

  showManualIncidentModal() {
    const content = `
      <div style="display: flex; flex-direction: column; gap: 14px;">
        <p style="font-size: 12px; color: var(--text-muted);">
          Create a manual incident for operator-observed events not captured by automated classification.
        </p>
        <div style="display: flex; flex-direction: column; gap: 6px;">
          <label style="font-size: 11px; text-transform: uppercase; color: var(--text-dim); font-weight: 700;">Incident Title</label>
          <input type="text" id="modal-manual-title" class="stream-search-input" style="width: 100%; padding: 8px;" placeholder="e.g., Suspicious movement at perimeter" />
        </div>
        <div style="display: flex; flex-direction: column; gap: 6px;">
          <label style="font-size: 11px; text-transform: uppercase; color: var(--text-dim); font-weight: 700;">Description</label>
          <textarea id="modal-manual-desc" class="stream-search-input" style="width: 100%; padding: 8px; min-height: 60px; resize: vertical;" placeholder="Describe the observed incident..."></textarea>
        </div>
        <div style="display: flex; flex-direction: column; gap: 6px;">
          <label style="font-size: 11px; text-transform: uppercase; color: var(--text-dim); font-weight: 700;">Severity</label>
          <select id="modal-manual-severity" class="stream-search-input" style="width: 100%; padding: 8px;">
            <option value="NOTICE">NOTICE — Informational</option>
            <option value="WARNING" selected>WARNING — Attention Required</option>
            <option value="CRITICAL">CRITICAL — Immediate Action</option>
            <option value="EMERGENCY">EMERGENCY — Highest Priority</option>
          </select>
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px;">
          <button id="modal-btn-submit-incident" class="btn btn-primary">Submit Incident</button>
        </div>
      </div>`;

    statusIndicators.showModal('Create Manual Incident Report', content);

    const submitBtn = document.getElementById('modal-btn-submit-incident');
    if (submitBtn) {
      submitBtn.addEventListener('click', () => {
        const title = document.getElementById('modal-manual-title')?.value?.trim();
        const description = document.getElementById('modal-manual-desc')?.value?.trim();
        const severity = document.getElementById('modal-manual-severity')?.value;

        if (!title) {
          notifications.show('Validation Error', 'Incident title is required.', 'warning', 2500);
          return;
        }

        if (socketClient.socket) {
          socketClient.socket.emit('incident:create_manual', { title, description: description || title, severity });
        }

        statusIndicators.closeModal();
        notifications.show('Incident Created', `Manual ${severity} incident submitted.`, 'info', 2500);
      });
    }
  }

  exportJSON() {
    if (this.incidents.length === 0) return;
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(this.incidents, null, 2));
    const dl = document.createElement('a');
    dl.setAttribute('href', dataStr);
    dl.setAttribute('download', `AEGIS7_Incidents_${Date.now()}.json`);
    dl.click();
  }

  exportCSV() {
    if (this.incidents.length === 0) return;
    const headers = ['ID', 'Timestamp', 'Severity', 'Source', 'Title', 'Description', 'Acknowledged', 'ObjectClass', 'Confidence'];
    const rows = this.incidents.map(i => [
      `"${i.id}"`, `"${i.timestamp}"`, `"${i.severity}"`, `"${i.source}"`,
      `"${(i.title || '').replace(/"/g, '""')}"`, `"${(i.description || '').replace(/"/g, '""')}"`,
      `"${i.acknowledged}"`, `"${i.objectClass || ''}"`, `"${i.confidence || ''}"`
    ]);
    const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const dl = document.createElement('a');
    dl.setAttribute('href', encodeURI(csv));
    dl.setAttribute('download', `AEGIS7_Incidents_${Date.now()}.csv`);
    dl.click();
  }
}

export const threatManager = new ThreatManager();
