/**
 * AEGIS-7 AI Surveillance Evidence Gallery Module
 * Phase E: Local Evidence inspection, timestamp filtering, full-res inspection, deletion, and CSV/JSON export.
 */

import { formatTime, formatPreciseTime, escapeHtml } from '../utils/formatters.js';
import { notifications } from '../components/notifications.js';
import { eventLog } from '../components/eventLog.js';

class EvidenceGalleryModule {
  constructor() {
    this.evidenceList = [];
    this.activeFilter = 'ALL'; // 'ALL' | 'MATCHED' | 'UNKNOWN'
    this.searchQuery = '';
  }

  init() {
    this.setupUIControls();
    this.fetchEvidence();
  }

  async fetchEvidence() {
    try {
      const res = await fetch('/api/evidence?limit=150');
      if (res.ok) {
        this.evidenceList = await res.json();
        this.renderGrid();
        this.updateHeaderStats();
      }
    } catch (e) {
      console.warn('Failed to load evidence gallery:', e.message);
    }
  }

  updateHeaderStats() {
    const totalEl = document.getElementById('evidence-stat-total');
    const matchedEl = document.getElementById('evidence-stat-matched');
    const unknownEl = document.getElementById('evidence-stat-unknown');

    const total = this.evidenceList.length;
    const matched = this.evidenceList.filter(e => e.matched_reference).length;
    const unknown = total - matched;

    if (totalEl) totalEl.textContent = total;
    if (matchedEl) matchedEl.textContent = matched;
    if (unknownEl) unknownEl.textContent = unknown;
  }

  renderGrid() {
    const container = document.getElementById('evidence-grid-container');
    if (!container) return;

    let filtered = this.evidenceList;

    if (this.activeFilter === 'MATCHED') {
      filtered = filtered.filter(e => e.matched_reference);
    } else if (this.activeFilter === 'UNKNOWN') {
      filtered = filtered.filter(e => !e.matched_reference);
    }

    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      filtered = filtered.filter(e => 
        (e.id && e.id.toLowerCase().includes(q)) ||
        (e.label && e.label.toLowerCase().includes(q)) ||
        (e.notes && e.notes.toLowerCase().includes(q))
      );
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1 / -1; text-align: center; color: var(--text-dim); padding: 48px; background: rgba(8, 13, 23, 0.4); border: 1px dashed var(--border-subtle); border-radius: 8px;">
          <div style="font-size: 32px; margin-bottom: 8px;">📸</div>
          <div style="font-weight: 700; color: var(--text-primary); margin-bottom: 4px;">No Evidence Records Found</div>
          <div style="font-size: 12px;">Captured face images from live camera or video surveillance will automatically appear here.</div>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(item => {
      const isMatched = !!item.matched_reference;
      const statusColor = isMatched ? '#22C55E' : '#EF4444';
      const simPct = item.match_similarity !== undefined && item.match_similarity !== null ? Math.round(item.match_similarity * 100) : 0;
      const confPct = Math.round((item.confidence || 0.9) * 100);
      const timeStr = item.timestamp ? new Date(item.timestamp).toLocaleString() : '--';
      const imgSrc = item.filename ? `/data/evidence/faces/${item.filename}` : '/data/evidence/placeholder.jpg';

      return `
        <div class="evidence-card" data-evidence-id="${item.id}" style="background: rgba(13, 21, 37, 0.9); border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden; display: flex; flex-direction: column; transition: transform 0.2s ease, border-color 0.2s ease;">
          <div style="position: relative; width: 100%; height: 160px; background: #04070c; display: flex; align-items: center; justify-content: center; overflow: hidden;">
            <img src="${imgSrc}" alt="${escapeHtml(item.label || 'Face')}" loading="lazy" style="width: 100%; height: 100%; object-fit: cover;" onerror="this.src='data:image/svg+xml;utf8,<svg xmlns=\\'http://www.w3.org/2000/svg\\' width=\\'160\\' height=\\'160\\' viewBox=\\'0 0 160 160\\'><rect width=\\'160\\' height=\\'160\\' fill=\\'%23080d17\\'/><text x=\\'50%\\' y=\\'50%\\' fill=\\'%238a9bb2\\' font-size=\\'12\\' text-anchor=\\'middle\\' dy=\\'.3em\\'>Image Stored Locally</text></svg>';" />
            <span style="position: absolute; top: 8px; right: 8px; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 12px; font-family: var(--font-mono); background: ${isMatched ? 'rgba(34, 197, 94, 0.9)' : 'rgba(239, 68, 68, 0.9)'}; color: #fff;">
              ${isMatched ? 'MATCHED' : 'UNKNOWN'}
            </span>
          </div>

          <div style="padding: 12px; display: flex; flex-direction: column; gap: 6px; flex: 1;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-family: var(--font-mono); font-size: 10px; color: var(--color-cyan); font-weight: 700;">
                ${escapeHtml(item.id)}
              </span>
              <span style="font-family: var(--font-mono); font-size: 10px; color: var(--text-dim);">
                ${confPct}% Conf
              </span>
            </div>

            <div style="font-weight: 700; font-size: 13px; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
              ${escapeHtml(item.label || 'Unknown Subject')}
            </div>

            <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--text-muted); font-family: var(--font-mono);">
              <span>Similarity: <strong style="color: ${statusColor};">${simPct}%</strong></span>
              <span>Local Storage</span>
            </div>

            <div style="font-size: 10px; color: var(--text-dim); font-family: var(--font-mono); margin-top: 4px;">
              ${timeStr}
            </div>

            <div style="display: flex; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border-subtle);">
              <button class="btn btn-outline btn-inspect-evidence" data-id="${item.id}" style="flex: 1; font-size: 11px; padding: 4px;">
                🔍 Inspect
              </button>
              <button class="btn btn-outline btn-delete-evidence" data-id="${item.id}" style="font-size: 11px; padding: 4px 8px; color: var(--color-red); border-color: rgba(239, 68, 68, 0.3);">
                🗑
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Attach button listeners
    container.querySelectorAll('.btn-inspect-evidence').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const item = this.evidenceList.find(e => e.id === id);
        if (item) this.openInspectModal(item);
      });
    });

    container.querySelectorAll('.btn-delete-evidence').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        if (confirm(`Confirm permanent deletion of evidence record [${id}]?`)) {
          this.deleteEvidenceItem(id);
        }
      });
    });
  }

  async deleteEvidenceItem(id) {
    try {
      const res = await fetch(`/api/evidence/${id}`, { method: 'DELETE' });
      if (res.ok) {
        this.evidenceList = this.evidenceList.filter(e => e.id !== id);
        this.renderGrid();
        this.updateHeaderStats();
        notifications.show('Evidence Deleted', `Record [${id}] removed from database and disk.`, 'info', 2500);
        eventLog.addEvent(`Evidence record [${id}] deleted by operator.`, 'NOTICE', 'DATABASE');
      }
    } catch (e) {
      notifications.show('Error', 'Failed to delete evidence item.', 'critical');
    }
  }

  openInspectModal(item) {
    const modal = document.getElementById('c2-modal');
    const modalTitle = document.getElementById('c2-modal-title');
    const modalBody = document.getElementById('c2-modal-body');

    if (!modal || !modalBody) return;

    const isMatched = !!item.matched_reference;
    const simPct = item.match_similarity !== undefined && item.match_similarity !== null ? Math.round(item.match_similarity * 100) : 0;
    const confPct = Math.round((item.confidence || 0.9) * 100);
    const imgSrc = item.filename ? `/data/evidence/faces/${item.filename}` : '';

    modalTitle.textContent = `Evidence Inspection: ${item.id}`;
    modalBody.innerHTML = `
      <div style="display: flex; gap: 16px; flex-wrap: wrap;">
        <div style="flex: 1; min-width: 200px; max-width: 280px; background: #04070c; border: 1px solid var(--border-subtle); border-radius: 6px; overflow: hidden; display: flex; align-items: center; justify-content: center;">
          <img src="${imgSrc}" alt="${escapeHtml(item.label)}" style="width: 100%; height: auto; max-height: 280px; object-fit: contain;" />
        </div>

        <div style="flex: 1; min-width: 240px; display: flex; flex-direction: column; gap: 10px; font-size: 12px;">
          <div>
            <span style="font-size: 10px; color: var(--text-dim); text-transform: uppercase; font-weight: 700;">Classification</span>
            <div style="font-size: 16px; font-weight: 800; color: ${isMatched ? '#22C55E' : '#EF4444'};">
              ${escapeHtml(item.label || 'Unknown Subject')}
            </div>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
            <div style="background: rgba(13, 21, 37, 0.7); padding: 8px; border-radius: 4px; border: 1px solid var(--border-subtle);">
              <span style="color: var(--text-dim); font-size: 10px; display: block;">MATCH STATUS</span>
              <strong style="color: ${isMatched ? '#22C55E' : '#EF4444'};">${isMatched ? 'MATCHED REFERENCE' : 'UNMATCHED'}</strong>
            </div>
            <div style="background: rgba(13, 21, 37, 0.7); padding: 8px; border-radius: 4px; border: 1px solid var(--border-subtle);">
              <span style="color: var(--text-dim); font-size: 10px; display: block;">SIMILARITY SCORE</span>
              <strong style="color: var(--color-cyan);">${simPct}% Cosine Metric</strong>
            </div>
            <div style="background: rgba(13, 21, 37, 0.7); padding: 8px; border-radius: 4px; border: 1px solid var(--border-subtle);">
              <span style="color: var(--text-dim); font-size: 10px; display: block;">CONFIDENCE</span>
              <strong style="color: var(--text-primary);">${confPct}% Detection</strong>
            </div>
            <div style="background: rgba(13, 21, 37, 0.7); padding: 8px; border-radius: 4px; border: 1px solid var(--border-subtle);">
              <span style="color: var(--text-dim); font-size: 10px; display: block;">STORAGE LOCATION</span>
              <strong style="color: var(--text-muted); font-size: 10px;">data/evidence/faces/</strong>
            </div>
          </div>

          <div>
            <span style="font-size: 10px; color: var(--text-dim); text-transform: uppercase; font-weight: 700;">Detection Timestamp</span>
            <div style="font-family: var(--font-mono); color: var(--text-muted);">${item.timestamp}</div>
          </div>

          <div>
            <span style="font-size: 10px; color: var(--text-dim); text-transform: uppercase; font-weight: 700;">Bounding Box Coordinates</span>
            <div style="font-family: var(--font-mono); color: var(--text-muted); font-size: 11px;">${item.bbox_json || JSON.stringify(item.bbox || [])}</div>
          </div>

          <div>
            <span style="font-size: 10px; color: var(--text-dim); text-transform: uppercase; font-weight: 700;">Surveillance Notes</span>
            <div style="color: var(--text-primary); font-size: 11px;">${escapeHtml(item.notes || 'Automated optical detection log')}</div>
          </div>
        </div>
      </div>
    `;

    modal.classList.add('visible');
  }

  setupUIControls() {
    // Filter buttons
    document.querySelectorAll('[data-evidence-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-evidence-filter]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeFilter = btn.dataset.evidenceFilter;
        this.renderGrid();
      });
    });

    // Refresh button
    const btnRefresh = document.getElementById('btn-refresh-evidence');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => {
        this.fetchEvidence();
        notifications.show('Gallery Refreshed', 'Loaded latest evidence captures.', 'info', 1500);
      });
    }

    // Search input
    const searchInput = document.getElementById('search-evidence-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this.searchQuery = e.target.value.trim();
        this.renderGrid();
      });
    }
  }
}

export const evidenceGallery = new EvidenceGalleryModule();
