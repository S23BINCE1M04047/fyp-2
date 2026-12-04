/**
 * AEGIS-7 Data Formatters
 * Utility functions for rendering flight telemetry, timestamps, and metric units.
 */

/**
 * Format ISO timestamp or Date object into C2 digital clock format (HH:MM:SS)
 * @param {Date|string|number} [date=new Date()]
 * @returns {string} Formatted time string
 */
export function formatTime(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toTimeString().split(' ')[0];
}

/**
 * Format high-precision timestamp with milliseconds (HH:MM:SS.mmm)
 * @param {Date|string|number} [date=new Date()]
 * @returns {string} Formatted timestamp with milliseconds
 */
export function formatPreciseTime(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const time = d.toTimeString().split(' ')[0];
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${time}.${ms}`;
}

/**
 * Format seconds duration into HH:MM:SS
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = String(Math.floor(s / 3600)).padStart(2, '0');
  const mins = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

/**
 * Format percentage value
 * @param {number} value (0 - 100 or 0 - 1)
 * @param {boolean} isDecimal
 * @returns {string}
 */
export function formatPercent(value, isDecimal = false) {
  const pct = isDecimal ? value * 100 : value;
  return `${Math.round(pct)}%`;
}

/**
 * Format altitude in meters
 * @param {number} alt
 * @returns {string}
 */
export function formatAltitude(alt) {
  return `${alt.toFixed(1)} m`;
}

/**
 * Format ground speed in m/s and km/h
 * @param {number} speedMps
 * @returns {string}
 */
export function formatSpeed(speedMps) {
  const kmh = (speedMps * 3.6).toFixed(1);
  return `${speedMps.toFixed(1)} m/s (${kmh} km/h)`;
}

/**
 * Format heading in degrees with cardinal direction
 * @param {number} headingDeg (0 - 360)
 * @returns {string}
 */
export function formatHeading(headingDeg) {
  const deg = (Math.round(headingDeg) % 360 + 360) % 360;
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const index = Math.round(deg / 45) % 8;
  return `${deg}° ${directions[index]}`;
}

/**
 * Sanitize string for safe innerHTML injection
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
