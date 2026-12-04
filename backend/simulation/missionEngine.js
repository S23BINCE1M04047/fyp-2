/**
 * AEGIS-7 Mission Navigation & Waypoint Management Engine
 * Calculates flight paths, bearing angles, waypoint arrival thresholds, and autonomous patrol loops.
 */

const { EventEmitter } = require('events');
const missionConfig = require('../../config/missionConfig');

class MissionEngine extends EventEmitter {
  constructor() {
    super();
    this.missionId = 'MSN-701-PATROL';
    this.missionName = 'Operation Sentinel Perimeter';
    this.activeRouteId = 'PERIMETER_PATROL';
    this.loopRoute = true;

    this.homeBase = { ...missionConfig.homeBase };
    this.waypoints = JSON.parse(JSON.stringify(missionConfig.defaultWaypoints));
    this.geofenceZones = JSON.parse(JSON.stringify(missionConfig.geofenceZones));

    this.currentWaypointIndex = 0; // 0 index corresponds to waypoints[0]
    this.completedCount = 0;
    this.missionStartTime = null;
    this.elapsedSeconds = 0;
    this.elapsedTimer = null;
  }

  startTimer() {
    if (this.elapsedTimer) return;
    this.missionStartTime = new Date();
    this.elapsedTimer = setInterval(() => {
      this.elapsedSeconds++;
    }, 1000);
    if (this.elapsedTimer.unref) this.elapsedTimer.unref();
  }

  stopTimer() {
    if (this.elapsedTimer) {
      clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }
  }

  resetTimer() {
    this.stopTimer();
    this.missionStartTime = null;
    this.elapsedSeconds = 0;
  }

  /**
   * Get target waypoint object
   * @returns {object}
   */
  getTargetWaypoint() {
    if (this.waypoints.length === 0) {
      return this.homeBase;
    }
    const idx = Math.min(this.currentWaypointIndex, this.waypoints.length - 1);
    return this.waypoints[idx] || this.homeBase;
  }

  /**
   * Advance to the next waypoint in the patrol sequence
   * @returns {{ reachedEnd: boolean, nextWaypoint: object }}
   */
  advanceWaypoint() {
    this.completedCount++;
    if (this.currentWaypointIndex < this.waypoints.length - 1) {
      this.currentWaypointIndex++;
      const nextWp = this.waypoints[this.currentWaypointIndex];
      this.emit('waypoint:change', { index: this.currentWaypointIndex, waypoint: nextWp });
      return { reachedEnd: false, nextWaypoint: nextWp };
    } else {
      // Reached the end of route
      if (this.loopRoute && this.waypoints.length > 0) {
        this.currentWaypointIndex = 0; // Loop back to start
        const nextWp = this.waypoints[0];
        this.emit('waypoint:change', { index: 0, waypoint: nextWp, looped: true });
        return { reachedEnd: false, nextWaypoint: nextWp, looped: true };
      } else {
        this.emit('route:completed', { totalWaypoints: this.waypoints.length });
        return { reachedEnd: true, nextWaypoint: this.homeBase };
      }
    }
  }

  /**
   * Check if current coordinates are within arrival radius of target waypoint
   * @param {number} currentLat
   * @param {number} currentLon
   * @returns {boolean}
   */
  checkWaypointArrival(currentLat, currentLon) {
    const target = this.getTargetWaypoint();
    if (!target) return false;

    const dist = this.calculateDistanceMeters(currentLat, currentLon, target.lat, target.lon);
    const radius = target.radiusMeters || 20.0;

    if (dist <= radius) {
      const arrivedWp = target;
      this.emit('waypoint:reached', {
        waypoint: arrivedWp,
        distanceMeters: Math.round(dist),
        index: this.currentWaypointIndex
      });
      this.advanceWaypoint();
      return true;
    }
    return false;
  }

  /**
   * Add a new custom waypoint to the patrol plan
   * @param {object} wp - Waypoint details
   */
  addWaypoint(wp) {
    const newId = wp.id || `WP-${this.waypoints.length + 1}`;
    const newWp = {
      id: newId,
      name: wp.name || `Waypoint ${newId}`,
      lat: Number(wp.lat),
      lon: Number(wp.lon),
      altMeters: Number(wp.altMeters || 45.0),
      radiusMeters: Number(wp.radiusMeters || 20.0)
    };

    this.waypoints.push(newWp);
    this.emit('waypoints:update', this.waypoints);
    return newWp;
  }

  /**
   * Remove a waypoint by its unique ID
   * @param {string} wpId
   * @returns {boolean}
   */
  removeWaypoint(wpId) {
    const initialLen = this.waypoints.length;
    this.waypoints = this.waypoints.filter(w => w.id !== wpId);
    if (this.currentWaypointIndex >= this.waypoints.length) {
      this.currentWaypointIndex = Math.max(0, this.waypoints.length - 1);
    }
    const removed = this.waypoints.length < initialLen;
    if (removed) {
      this.emit('waypoints:update', this.waypoints);
    }
    return removed;
  }

  /**
   * Select a predefined route profile
   * @param {string} routeId
   */
  setRoute(routeId) {
    this.activeRouteId = routeId;
    switch (routeId) {
      case 'EAST_RECON':
        this.waypoints = [
          { ...missionConfig.defaultWaypoints[1] }, // East Bravo
          { ...missionConfig.defaultWaypoints[2] }  // South Charlie
        ];
        this.loopRoute = false;
        break;

      case 'BASE_SURVEILLANCE':
        this.waypoints = [
          { id: 'WP-ORBIT-1', name: 'Inner Orbit Alpha', lat: 33.6870, lon: 73.0480, altMeters: 30.0, radiusMeters: 15.0 },
          { id: 'WP-ORBIT-2', name: 'Inner Orbit Bravo', lat: 33.6840, lon: 73.0510, altMeters: 30.0, radiusMeters: 15.0 },
          { id: 'WP-ORBIT-3', name: 'Inner Orbit Charlie', lat: 33.6820, lon: 73.0470, altMeters: 30.0, radiusMeters: 15.0 }
        ];
        this.loopRoute = true;
        break;

      case 'PERIMETER_PATROL':
      default:
        this.waypoints = JSON.parse(JSON.stringify(missionConfig.defaultWaypoints));
        this.loopRoute = true;
        break;
    }

    this.currentWaypointIndex = 0;
    this.emit('waypoints:update', this.waypoints);
  }

  /**
   * Calculate distance in meters using Haversine formula
   */
  calculateDistanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000; // Earth radius in meters
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }

  calculateDistance(lat1, lon1, lat2, lon2) {
    return this.calculateDistanceMeters(lat1, lon1, lat2, lon2);
  }

  /**
   * Calculate true forward bearing in degrees from point 1 to point 2
   */
  calculateBearingDeg(lat1, lon1, lat2, lon2) {
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const lambda1 = (lon1 * Math.PI) / 180;
    const lambda2 = (lon2 * Math.PI) / 180;

    const y = Math.sin(lambda2 - lambda1) * Math.cos(phi2);
    const x =
      Math.cos(phi1) * Math.sin(phi2) -
      Math.sin(phi1) * Math.cos(phi2) * Math.cos(lambda2 - lambda1);
    const theta = Math.atan2(y, x);

    return (Math.round((theta * 180) / Math.PI) + 360) % 360;
  }

  /**
   * Adjust routes to avoid hazardous airspace (e.g. Hostile Red Jamming Zone)
   */
  avoidHazardousZone(zoneId, zoneCenterLat, zoneCenterLon, radiusMeters = 450) {
    if (!this.avoidZones) this.avoidZones = new Set();
    this.avoidZones.add(zoneId);

    const safeDistanceM = radiusMeters + 150; // 150m buffer outside boundary
    let modified = false;

    this.waypoints.forEach((wp) => {
      const dist = this.calculateDistanceMeters(wp.lat, wp.lon, zoneCenterLat, zoneCenterLon);
      if (dist <= radiusMeters + 80) {
        // Calculate outward angle from zone center to waypoint
        const dLat = (wp.lat - zoneCenterLat) * 111000.0;
        const dLon = (wp.lon - zoneCenterLon) * 111000.0 * Math.cos((zoneCenterLat * Math.PI) / 180);
        let angle = Math.atan2(dLon, dLat);
        if (Math.abs(dLat) < 1 && Math.abs(dLon) < 1) angle = Math.PI / 4;

        const deltaLatM = safeDistanceM * Math.cos(angle);
        const deltaLonM = safeDistanceM * Math.sin(angle);

        wp.lat = Number((zoneCenterLat + (deltaLatM / 111000.0)).toFixed(5));
        wp.lon = Number((zoneCenterLon + (deltaLonM / (111000.0 * Math.cos((zoneCenterLat * Math.PI) / 180)))).toFixed(5));
        if (!wp.name.includes('(Avoidance)')) {
          wp.name = `${wp.name} (Avoidance)`;
        }
        modified = true;
      }
    });

    if (modified) {
      this.emit('waypoints:update', this.waypoints);
      this.emit('route:hazard_avoided', { zoneId, waypoints: this.waypoints });
    }

    return modified;
  }

  /**
   * Return complete mission summary object
   */
  getMissionInfo() {
    return {
      missionId: this.missionId,
      missionName: this.missionName,
      activeRouteId: this.activeRouteId,
      loopRoute: this.loopRoute,
      elapsedSeconds: this.elapsedSeconds,
      homeBase: this.homeBase,
      currentWaypointIndex: this.currentWaypointIndex,
      targetWaypoint: this.getTargetWaypoint(),
      completedCount: this.completedCount,
      totalWaypoints: this.waypoints.length,
      waypoints: this.waypoints,
      geofenceZones: this.geofenceZones
    };
  }

  reset() {
    this.resetTimer();
    this.currentWaypointIndex = 0;
    this.completedCount = 0;
    this.setRoute('PERIMETER_PATROL');
  }
}

module.exports = MissionEngine;
