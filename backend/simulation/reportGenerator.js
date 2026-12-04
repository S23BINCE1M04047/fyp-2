/**
 * AEGIS-7 Research Report & Data Export Generator
 * Formats experimental trial measurements into structured CSV records, JSON payloads,
 * and executive printable HTML research dossiers.
 */

const fs = require('fs');
const path = require('path');
const appConfig = require('../../config/appConfig');

class ReportGenerator {
  /**
   * Convert time-series trial data to comma-separated values (CSV)
   * @param {object} trialData - Complete trial record
   * @returns {string} Formatted CSV text
   */
  generateCSV(trialData) {
    const headers = [
      'ElapsedSec',
      'Timestamp',
      'State',
      'Latitude',
      'Longitude',
      'AltitudeMeters',
      'SpeedMps',
      'RFState',
      'RFSignalPct',
      'RFPacketLossPct',
      'RFLatencyMs',
      'BatterySoCPct',
      'BatteryVoltageV',
      'CurrentDrawA',
      'SystemHealthPct'
    ];

    const rows = (trialData.telemetryLog || []).map(entry => [
      entry.elapsedSec !== undefined ? entry.elapsedSec.toFixed(1) : '0.0',
      `"${entry.timestamp || ''}"`,
      `"${entry.state || 'IDLE'}"`,
      entry.lat ? entry.lat.toFixed(6) : '0.000000',
      entry.lon ? entry.lon.toFixed(6) : '0.000000',
      entry.alt ? entry.alt.toFixed(1) : '0.0',
      entry.speed ? entry.speed.toFixed(1) : '0.0',
      `"${entry.rfState || 'CONNECTED'}"`,
      entry.rfSignal !== undefined ? entry.rfSignal : 100,
      entry.rfLoss !== undefined ? entry.rfLoss : 0,
      entry.rfLatency !== undefined ? entry.rfLatency : 12,
      entry.batterySoC !== undefined ? entry.batterySoC.toFixed(1) : 100.0,
      entry.voltage !== undefined ? entry.voltage.toFixed(2) : 22.2,
      entry.current !== undefined ? entry.current.toFixed(1) : 1.2,
      entry.systemHealth !== undefined ? entry.systemHealth : 100
    ]);

    return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  }

  /**
   * Generate a comprehensive, self-contained printable HTML research dossier
   * @param {object} trialData - Complete trial record
   * @returns {string} Standalone HTML document
   */
  generateHTMLReport(trialData) {
    const m = trialData.summaryMetrics || {};
    const sc = trialData.scenario || {};

    const tableRows = (trialData.telemetryLog || []).filter((_, idx) => idx % 2 === 0).map(t => `
      <tr>
        <td style="font-family: monospace;">${t.elapsedSec ? t.elapsedSec.toFixed(1) : '0.0'}s</td>
        <td><span class="badge ${t.state === 'RETURN_HOME' || t.state === 'LOW_BATTERY' ? 'warn' : t.state === 'DAMAGE_DETECTED' || t.state === 'EMERGENCY' ? 'crit' : 'ok'}">${t.state}</span></td>
        <td style="font-family: monospace;">${t.lat ? t.lat.toFixed(5) : '0'}°, ${t.lon ? t.lon.toFixed(5) : '0'}°</td>
        <td>${t.alt ? t.alt.toFixed(1) : '0'} m</td>
        <td>${t.speed ? t.speed.toFixed(1) : '0'} m/s</td>
        <td>${t.rfSignal !== undefined ? t.rfSignal : 100}% (${t.rfLoss !== undefined ? t.rfLoss : 0}% loss)</td>
        <td>${t.batterySoC !== undefined ? t.batterySoC.toFixed(1) : 100}% (${t.voltage !== undefined ? t.voltage.toFixed(2) : 22.2}V)</td>
        <td>${t.systemHealth !== undefined ? t.systemHealth : 100}%</td>
      </tr>
    `).join('');

    const eventList = (trialData.eventsLog || []).map(e => `
      <li style="margin-bottom: 6px;">
        <strong style="color: #20C5E8;">[t=${e.elapsedSec ? e.elapsedSec.toFixed(1) : '0.0'}s]</strong>
        <span style="color: #F5A623; font-weight: 600;">${e.type || 'EVENT'}:</span>
        ${e.note || e.description || e.message || ''}
      </li>
    `).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>AEGIS-7 Research Evaluation Report | ${trialData.id || 'TRIAL'}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #080D17; color: #E1E7EF; margin: 0; padding: 30px; line-height: 1.5; }
    .report-card { max-width: 960px; margin: 0 auto; background: #111B2B; border: 1px solid #20C5E8; border-radius: 8px; padding: 32px; box-shadow: 0 8px 32px rgba(0,0,0,0.4); }
    .header { border-bottom: 2px solid #20C5E8; padding-bottom: 20px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: flex-start; }
    h1 { margin: 0; font-size: 26px; color: #20C5E8; text-transform: uppercase; letter-spacing: 1px; }
    .sub { color: #8A9BB2; font-size: 13px; margin-top: 4px; }
    .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 24px; }
    .meta-box { background: #080D17; padding: 12px; border-radius: 6px; border: 1px solid #1C2B3F; }
    .meta-label { font-size: 10px; color: #8A9BB2; text-transform: uppercase; font-weight: 700; display: block; margin-bottom: 4px; }
    .meta-value { font-size: 16px; font-weight: 700; color: #20C5E8; font-family: monospace; }
    .badge { padding: 3px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; font-family: monospace; text-transform: uppercase; }
    .badge.ok { background: rgba(34, 197, 94, 0.2); color: #22C55E; }
    .badge.warn { background: rgba(245, 166, 35, 0.2); color: #F5A623; }
    .badge.crit { background: rgba(239, 68, 68, 0.2); color: #EF4444; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 14px; }
    th { background: #080D17; color: #8A9BB2; text-align: left; padding: 10px; border-bottom: 1px solid #20C5E8; font-size: 11px; text-transform: uppercase; }
    td { padding: 8px 10px; border-bottom: 1px solid #1C2B3F; }
    .section-title { font-size: 15px; font-weight: 700; color: #20C5E8; text-transform: uppercase; margin-top: 28px; margin-bottom: 10px; border-left: 3px solid #20C5E8; padding-left: 8px; }
    @media print {
      body { background: #FFFFFF; color: #000000; padding: 0; }
      .report-card { border: none; box-shadow: none; padding: 0; }
      th { color: #000; border-bottom: 2px solid #000; }
      td { border-bottom: 1px solid #ddd; }
      .meta-box { border: 1px solid #ccc; background: #f9f9f9; }
      .meta-value { color: #000; }
      h1 { color: #000; }
    }
  </style>
</head>
<body>
  <div class="report-card">
    <div class="header">
      <div>
        <h1>AEGIS-7 Research Evaluation Report</h1>
        <div class="sub">${appConfig.subtitle}</div>
        <div class="sub">Event: <strong>${appConfig.eventTag}</strong> | Platform: v${appConfig.version}</div>
      </div>
      <div style="text-align: right;">
        <span class="badge ok">${trialData.status || 'COMPLETED'}</span>
        <div class="sub" style="margin-top: 8px;">Run ID: <strong style="color: #20C5E8; font-family: monospace;">${trialData.id}</strong></div>
        <div class="sub">Date: ${trialData.timestamp ? new Date(trialData.timestamp).toLocaleDateString() : new Date().toLocaleDateString()}</div>
      </div>
    </div>

    <!-- Executive Metrics Grid -->
    <div class="section-title">1. Executive Performance Metrics</div>
    <div class="meta-grid">
      <div class="meta-box">
        <span class="meta-label">Scenario Code</span>
        <span class="meta-value" style="font-size: 14px;">${sc.code || sc.id || 'BENCHMARK'}</span>
      </div>
      <div class="meta-box">
        <span class="meta-label">Completion Rate</span>
        <span class="meta-value">${m.completionRatePct !== undefined ? m.completionRatePct : 100}%</span>
      </div>
      <div class="meta-box">
        <span class="meta-label">Failsafe Actions</span>
        <span class="meta-value">${m.failsafesTriggered !== undefined ? m.failsafesTriggered : 0}</span>
      </div>
      <div class="meta-box">
        <span class="meta-label">Mean Recovery Time</span>
        <span class="meta-value">${m.meanTimeToRecoverySec ? m.meanTimeToRecoverySec.toFixed(1) + 's' : 'N/A'}</span>
      </div>
      <div class="meta-box">
        <span class="meta-label">Final Flight State</span>
        <span class="meta-value" style="font-size: 14px;">${trialData.finalState || 'COMPLETE'}</span>
      </div>
      <div class="meta-box">
        <span class="meta-label">Energy Consumed</span>
        <span class="meta-value">${m.energyConsumedWh ? m.energyConsumedWh.toFixed(1) : 0.0} Wh</span>
      </div>
      <div class="meta-box">
        <span class="meta-label">RF Packet Loss Avg</span>
        <span class="meta-value">${m.avgPacketLossPct ? m.avgPacketLossPct.toFixed(1) + '%' : '0.0%'}</span>
      </div>
      <div class="meta-box">
        <span class="meta-label">Final Subsystem Health</span>
        <span class="meta-value">${m.finalHealthPct !== undefined ? m.finalHealthPct + '%' : '100%'}</span>
      </div>
    </div>

    <!-- Scenario Description -->
    <div class="section-title">2. Experimental Scenario Specifications</div>
    <div style="background: #080D17; padding: 14px; border-radius: 6px; border: 1px solid #1C2B3F; font-size: 13px;">
      <strong style="color: #20C5E8;">${sc.name || 'Autonomous Mission Trial'}:</strong>
      <p style="margin: 6px 0 0 0; color: #A0B2C6;">${sc.description || 'Standard surveillance flight evaluation.'}</p>
    </div>

    <!-- Planned Events Execution Log -->
    <div class="section-title">3. Trial Execution Timeline & Incident Logs</div>
    <div style="background: #080D17; padding: 14px; border-radius: 6px; border: 1px solid #1C2B3F; font-size: 12px; font-family: monospace;">
      <ul style="margin: 0; padding-left: 20px;">
        ${eventList || '<li>No anomalous incidents logged during trial.</li>'}
      </ul>
    </div>

    <!-- Sampled Telemetry Stream -->
    <div class="section-title">4. Sampled Flight Telemetry Matrix</div>
    <table>
      <thead>
        <tr>
          <th>Time</th>
          <th>State</th>
          <th>Coordinates</th>
          <th>Alt</th>
          <th>Speed</th>
          <th>RF Link</th>
          <th>Battery</th>
          <th>Health</th>
        </tr>
      </thead>
      <tbody>
        ${tableRows || '<tr><td colspan="8" style="text-align: center;">No telemetry logged</td></tr>'}
      </tbody>
    </table>

    <div style="margin-top: 32px; border-top: 1px solid #1C2B3F; padding-top: 14px; display: flex; justify-content: space-between; font-size: 11px; color: #8A9BB2;">
      <span>AEGIS-7 Aerospace Autonomous Simulation Engine</span>
      <span>Validated locally without external API dependencies</span>
    </div>
  </div>
</body>
</html>`;
  }

  /**
   * Save trial data persistently in exports folder
   */
  exportTrialFiles(trialData) {
    const exportsDir = appConfig.paths.exports;
    if (!fs.existsSync(exportsDir)) {
      fs.mkdirSync(exportsDir, { recursive: true });
    }

    const baseName = `AEGIS7_${trialData.id || 'TRIAL_' + Date.now()}`;
    const csvPath = path.join(exportsDir, `${baseName}.csv`);
    const jsonPath = path.join(exportsDir, `${baseName}.json`);
    const htmlPath = path.join(exportsDir, `${baseName}.html`);

    fs.writeFileSync(csvPath, this.generateCSV(trialData), 'utf8');
    fs.writeFileSync(jsonPath, JSON.stringify(trialData, null, 2), 'utf8');
    fs.writeFileSync(htmlPath, this.generateHTMLReport(trialData), 'utf8');

    return { csvPath, jsonPath, htmlPath, baseName };
  }
}

module.exports = new ReportGenerator();
