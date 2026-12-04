/**
 * AEGIS-7 C2 Event Stream & Audit Log Component
 * Searchable, filterable, and exportable operational log interface.
 */

import { formatPreciseTime, escapeHtml } from '../utils/formatters.js';

class EventLogManager {
  constructor() {
    this.events = [];
    this.activeFilter = 'ALL';
    this.searchQuery = '';
    this.autoScroll = true;

    this.container = null;
    this.counterEl = null;
    this.searchInput = null;
    this.filterButtons = [];
    this.init();
  }

  init() {
    this.container = document.getElementById('event-stream-list');
    this.counterEl = document.getElementById('event-stream-count');
    this.searchInput = document.getElementById('event-stream-search');

    // Severity Filter Buttons
    const buttons = document.querySelectorAll('.filter-btn[data-severity]');
    this.filterButtons = buttons;
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        buttons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeFilter = btn.dataset.severity;
        this.render();
      });
    });

    // Search bar input
    if (this.searchInput) {
      this.searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value.toLowerCase().trim();
        this.render();
      });
    }

    // Clear log button
    const clearBtn = document.getElementById('btn-clear-event-log');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        this.clear();
      });
    }

    // Export JSON button
    const exportJsonBtn = document.getElementById('btn-export-events-json');
    if (exportJsonBtn) {
      exportJsonBtn.addEventListener('click', () => {
        this.exportJSON();
      });
    }

    // Export CSV button
    const exportCsvBtn = document.getElementById('btn-export-events-csv');
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener('click', () => {
        this.exportCSV();
      });
    }
  }

  /**
   * Append an event to the log
   * @param {string} message - Message description
   * @param {'INFO'|'NOTICE'|'WARNING'|'CRITICAL'|'SYSTEM'} [severity='INFO']
   * @param {string} [source='SYSTEM'] - Subsystem tag
   * @param {object} [metadata=null]
   */
  addEvent(message, severity = 'INFO', source = 'SYSTEM', metadata = null) {
    const event = {
      id: 'EVT-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      timestamp: new Date().toISOString(),
      displayTime: formatPreciseTime(new Date()),
      severity: severity.toUpperCase(),
      source: source.toUpperCase(),
      message,
      metadata
    };

    this.events.unshift(event);
    if (this.events.length > 500) this.events.pop(); // Cap at 500 events

    this.render();
    return event;
  }

  clear() {
    this.events = [];
    this.render();
    this.addEvent('Operational event stream cleared by operator.', 'INFO', 'OPERATOR');
  }

  getFilteredEvents() {
    return this.events.filter(ev => {
      // Severity check
      if (this.activeFilter !== 'ALL' && ev.severity !== this.activeFilter) {
        return false;
      }
      // Text search check
      if (this.searchQuery) {
        const matchesMsg = ev.message.toLowerCase().includes(this.searchQuery);
        const matchesSource = ev.source.toLowerCase().includes(this.searchQuery);
        const matchesSeverity = ev.severity.toLowerCase().includes(this.searchQuery);
        if (!matchesMsg && !matchesSource && !matchesSeverity) {
          return false;
        }
      }
      return true;
    });
  }

  render() {
    if (!this.container) return;

    const filtered = this.getFilteredEvents();

    if (this.counterEl) {
      this.counterEl.textContent = `${filtered.length} / ${this.events.length} Events`;
    }

    if (filtered.length === 0) {
      this.container.innerHTML = `
        <div class="stream-empty-state">
          <span>No events matching active filter [${this.activeFilter}]</span>
        </div>
      `;
      return;
    }

    this.container.innerHTML = filtered.map(ev => {
      const sevClass = ev.severity.toLowerCase();
      return `
        <div class="stream-row ${sevClass}">
          <span class="stream-time">[${ev.displayTime}]</span>
          <span class="stream-badge ${sevClass}">${ev.severity}</span>
          <span class="stream-source">[${escapeHtml(ev.source)}]</span>
          <span class="stream-msg">${escapeHtml(ev.message)}</span>
        </div>
      `;
    }).join('');
  }

  exportJSON() {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(this.events, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `AEGIS7_Events_${Date.now()}.json`);
    dlAnchor.click();
  }

  exportCSV() {
    if (this.events.length === 0) return;
    const headers = ['ID', 'Timestamp', 'Severity', 'Source', 'Message'];
    const rows = this.events.map(e => [
      `"${e.id}"`,
      `"${e.timestamp}"`,
      `"${e.severity}"`,
      `"${e.source}"`,
      `"${e.message.replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', encodeURI(csvContent));
    dlAnchor.setAttribute('download', `AEGIS7_Events_${Date.now()}.csv`);
    dlAnchor.click();
  }
}

export const eventLog = new EventLogManager();
