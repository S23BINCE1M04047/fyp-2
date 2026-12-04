/**
 * AEGIS-7 Relational Database Service (SQLite via node:sqlite)
 * Provides persistent, structured storage for all 11 simulation event categories,
 * RF jamming incidents, evidence captures, and research evaluation metrics.
 */

const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const appConfig = require('../../config/appConfig');

class DatabaseService {
  constructor() {
    this.db = null;
    this.initDatabase();
  }

  initDatabase() {
    const dataDir = appConfig.paths.data || path.resolve(__dirname, '../../data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    const dbPath = path.join(dataDir, 'aegis7.db');
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        this.db = new DatabaseSync(dbPath);
        // Enable Write-Ahead Logging and 10s busy timeout for concurrent multi-process safety
        this.db.exec('PRAGMA journal_mode = WAL;');
        this.db.exec('PRAGMA busy_timeout = 10000;');
        this.createSchema();
        break;
      } catch (err) {
        if (attempt === 3) {
          console.error('Failed to initialize SQLite database:', err.message);
        } else {
          // Synchronous spin wait for busy lock resolution
          const waitMs = 60 * (attempt + 1);
          const start = Date.now();
          while (Date.now() - start < waitMs) {}
        }
      }
    }
  }

  createSchema() {
    if (!this.db) return;

    // 1. Unified Events Table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        category TEXT NOT NULL,
        severity TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        lat REAL,
        lon REAL,
        alt REAL,
        speed REAL,
        heading REAL,
        state TEXT,
        frequency REAL,
        rf_state TEXT,
        damage_pct REAL,
        health_pct REAL,
        details_json TEXT
      )
    `);

    // 2. RF Incidents & Recovery Table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS rf_incidents (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        lat REAL,
        lon REAL,
        zone_id TEXT,
        detected_freq TEXT,
        rssi REAL,
        snr REAL,
        signal_status TEXT,
        threat_level TEXT,
        blacklisted_freq TEXT,
        alt_freq_selected TEXT,
        recovery_start TEXT,
        recovery_end TEXT,
        mttr_sec REAL,
        damage_before REAL,
        damage_after REAL,
        mission_state TEXT,
        recovery_result TEXT
      )
    `);

    // 3. AI Face Surveillance Evidence Table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS evidence (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        filename TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        confidence REAL,
        matched_reference INTEGER,
        match_similarity REAL,
        label TEXT,
        bbox_json TEXT,
        notes TEXT
      )
    `);

    // 4. Projectile Threat & Impact Events Table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projectile_events (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        lat REAL,
        lon REAL,
        source_zone TEXT,
        damage_applied REAL,
        health_after REAL,
        threat_level TEXT
      )
    `);

    // 5. Mission Summaries & Evidence Preservation Table
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS mission_summaries (
        id TEXT PRIMARY KEY,
        mission_id TEXT,
        start_time TEXT,
        end_time TEXT,
        total_duration_sec REAL,
        final_state TEXT,
        final_damage REAL,
        final_battery REAL,
        final_health REAL,
        jamming_count INTEGER,
        projectile_count INTEGER,
        recovery_attempts INTEGER,
        result TEXT
      )
    `);
  }

  // --- Insertion Methods ---

  logEvent(evt) {
    if (!this.db) return null;
    const id = evt.id || `EVT-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    const timestamp = evt.timestamp || new Date().toISOString();
    const details = typeof evt.details === 'object' ? JSON.stringify(evt.details) : (evt.details || '{}');

    try {
      const stmt = this.db.prepare(`
        INSERT INTO events (
          id, event_type, category, severity, timestamp,
          lat, lon, alt, speed, heading, state,
          frequency, rf_state, damage_pct, health_pct, details_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        id,
        evt.type || evt.event_type || 'GENERAL',
        evt.category || 'SYSTEM',
        evt.severity || 'INFO',
        timestamp,
        evt.lat || 0.0,
        evt.lon || 0.0,
        evt.alt || 0.0,
        evt.speed || 0.0,
        evt.heading || 0.0,
        evt.state || 'UNKNOWN',
        evt.frequency || 2.4,
        evt.rf_state || 'CONNECTED',
        evt.damage_pct !== undefined ? evt.damage_pct : 0.0,
        evt.health_pct !== undefined ? evt.health_pct : 100.0,
        details
      );
      return id;
    } catch (e) {
      console.warn('DB logEvent error:', e.message);
      return null;
    }
  }

  logRFIncident(inc) {
    if (!this.db) return null;
    const id = inc.id || `RF-INC-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    try {
      const stmt = this.db.prepare(`
        INSERT INTO rf_incidents (
          id, timestamp, lat, lon, zone_id,
          detected_freq, rssi, snr, signal_status, threat_level,
          blacklisted_freq, alt_freq_selected, recovery_start, recovery_end,
          mttr_sec, damage_before, damage_after, mission_state, recovery_result
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        id,
        inc.timestamp || new Date().toISOString(),
        inc.lat || 0,
        inc.lon || 0,
        inc.zone_id || 'UNKNOWN',
        inc.detected_freq || '5.8 GHz',
        inc.rssi !== undefined ? inc.rssi : -95,
        inc.snr !== undefined ? inc.snr : -4,
        inc.signal_status || 'JAMMED',
        inc.threat_level || 'CRITICAL',
        inc.blacklisted_freq || '',
        inc.alt_freq_selected || '',
        inc.recovery_start || '',
        inc.recovery_end || '',
        inc.mttr_sec || 0.0,
        inc.damage_before || 0,
        inc.damage_after || 0,
        inc.mission_state || 'UNKNOWN',
        inc.recovery_result || 'SUCCESS'
      );
      return id;
    } catch (e) {
      console.warn('DB logRFIncident error:', e.message);
      return null;
    }
  }

  logEvidence(evi) {
    if (!this.db) return null;
    const id = evi.id || `EVI-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    try {
      const stmt = this.db.prepare(`
        INSERT INTO evidence (
          id, timestamp, filename, relative_path,
          confidence, matched_reference, match_similarity,
          label, bbox_json, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        id,
        evi.timestamp || new Date().toISOString(),
        evi.filename || 'face.jpg',
        evi.relative_path || '',
        evi.confidence || 0.0,
        evi.matched_reference ? 1 : 0,
        evi.match_similarity || 0.0,
        evi.label || 'Unknown Subject',
        JSON.stringify(evi.bbox || []),
        evi.notes || ''
      );
      return id;
    } catch (e) {
      console.warn('DB logEvidence error:', e.message);
      return null;
    }
  }

  logProjectileEvent(pe) {
    if (!this.db) return null;
    const id = pe.id || `PROJ-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
    try {
      const stmt = this.db.prepare(`
        INSERT INTO projectile_events (
          id, timestamp, lat, lon, source_zone,
          damage_applied, health_after, threat_level
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        id,
        pe.timestamp || new Date().toISOString(),
        pe.lat || 0,
        pe.lon || 0,
        pe.source_zone || 'RED_ZONE',
        pe.damage_applied || 20.0,
        pe.health_after || 80.0,
        pe.threat_level || 'CRITICAL'
      );
      return id;
    } catch (e) {
      console.warn('DB logProjectileEvent error:', e.message);
      return null;
    }
  }

  saveMissionSummary(ms) {
    if (!this.db) return null;
    const id = ms.id || `MSN-SUM-${Date.now()}`;
    try {
      const stmt = this.db.prepare(`
        INSERT OR REPLACE INTO mission_summaries (
          id, mission_id, start_time, end_time,
          total_duration_sec, final_state, final_damage,
          final_battery, final_health, jamming_count,
          projectile_count, recovery_attempts, result
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        id,
        ms.mission_id || 'MSN-701',
        ms.start_time || new Date().toISOString(),
        ms.end_time || new Date().toISOString(),
        ms.total_duration_sec || 0,
        ms.final_state || 'TERMINATED',
        ms.final_damage !== undefined ? ms.final_damage : 0,
        ms.final_battery !== undefined ? ms.final_battery : 100,
        ms.final_health !== undefined ? ms.final_health : 100,
        ms.jamming_count || 0,
        ms.projectile_count || 0,
        ms.recovery_attempts || 0,
        ms.result || 'COMPLETED'
      );
      return id;
    } catch (e) {
      console.warn('DB saveMissionSummary error:', e.message);
      return null;
    }
  }

  // --- Query Methods ---

  getRecentEvents(limit = 100, category = null) {
    if (!this.db) return [];
    try {
      if (category) {
        const stmt = this.db.prepare('SELECT * FROM events WHERE category = ? ORDER BY timestamp DESC LIMIT ?');
        return stmt.all(category, limit);
      } else {
        const stmt = this.db.prepare('SELECT * FROM events ORDER BY timestamp DESC LIMIT ?');
        return stmt.all(limit);
      }
    } catch (e) {
      console.warn('DB getRecentEvents error:', e.message);
      return [];
    }
  }

  getRFIncidents(limit = 50) {
    if (!this.db) return [];
    try {
      const stmt = this.db.prepare('SELECT * FROM rf_incidents ORDER BY timestamp DESC LIMIT ?');
      return stmt.all(limit);
    } catch (e) {
      return [];
    }
  }

  getEvidenceList(limit = 100) {
    if (!this.db) return [];
    try {
      const stmt = this.db.prepare('SELECT * FROM evidence ORDER BY timestamp DESC LIMIT ?');
      return stmt.all(limit);
    } catch (e) {
      return [];
    }
  }

  getEvidenceById(id) {
    if (!this.db) return null;
    try {
      const stmt = this.db.prepare('SELECT * FROM evidence WHERE id = ?');
      return stmt.get(id);
    } catch (e) {
      return null;
    }
  }

  deleteEvidence(id) {
    if (!this.db) return false;
    try {
      const stmt = this.db.prepare('DELETE FROM evidence WHERE id = ?');
      stmt.run(id);
      return true;
    } catch (e) {
      return false;
    }
  }

  getMissionSummaries(limit = 20) {
    if (!this.db) return [];
    try {
      const stmt = this.db.prepare('SELECT * FROM mission_summaries ORDER BY end_time DESC LIMIT ?');
      return stmt.all(limit);
    } catch (e) {
      return [];
    }
  }

  getRecentMissionSummaries(limit = 20) {
    return this.getMissionSummaries(limit);
  }

  // --- Export Helpers ---

  exportTableJSON(tableName) {
    if (!this.db) return [];
    try {
      const stmt = this.db.prepare(`SELECT * FROM ${tableName} ORDER BY timestamp DESC`);
      return stmt.all();
    } catch (e) {
      return [];
    }
  }

  exportTableCSV(tableName) {
    const rows = this.exportTableJSON(tableName);
    if (!rows || rows.length === 0) return '';
    const headers = Object.keys(rows[0]);
    const csvLines = [headers.join(',')];

    rows.forEach(r => {
      const line = headers.map(h => {
        let val = r[h] !== null && r[h] !== undefined ? String(r[h]) : '';
        if (val.includes(',') || val.includes('"') || val.includes('\n')) {
          val = `"${val.replace(/"/g, '""')}"`;
        }
        return val;
      }).join(',');
      csvLines.push(line);
    });

    return csvLines.join('\n');
  }
}

module.exports = new DatabaseService();
