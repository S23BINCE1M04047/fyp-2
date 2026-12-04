/**
 * AEGIS-7 Aerospace Geofence & Zone Detection Engine
 * High-precision mathematical boundary detection for Safe, Caution, and Hostile Red Zones.
 * Emits zone transition events, triggers hostile projectile events in Red Zones,
 * and synchronizes state machine warnings.
 */

const { EventEmitter } = require('events');
const missionConfig = require('../../config/missionConfig');
let dbService = null;
try {
  dbService = require('../database/dbService');
} catch (e) {
  // DB service loading fallback
}

class ZoneEngine extends EventEmitter {
  constructor(stateMachine = null, damageEngine = null, customZones = null) {
    super();
    this.stateMachine = stateMachine;
    this.damageEngine = damageEngine;
    this.zones = customZones ? [...customZones] : JSON.parse(JSON.stringify(missionConfig.geofenceZones || []));
    
    // Set of currently active zone IDs where drone resides
    this.activeZoneIds = new Set();
    this.dronePosition = null;
  }

  /**
   * Calculate great-circle distance between two GPS coordinates using Haversine formula
   */
  calculateDistanceMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000.0; // Earth radius in meters
    const dLat = ((lat2 - lat1) * Math.PI) / 180.0;
    const dLon = ((lon2 - lon1) * Math.PI) / 180.0;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180.0) * Math.cos((lat2 * Math.PI) / 180.0) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Evaluate drone position against all geofence zones
   * @param {number} lat - Drone latitude
   * @param {number} lon - Drone longitude
   * @param {number} [alt=45.0] - Drone altitude AGL
   * @returns {object} { activeZones: Array, insideRed: boolean, insideCaution: boolean }
   */
  checkDronePosition(lat, lon, alt = 45.0) {
    this.dronePosition = { lat, lon, alt };
    const currentActiveZones = [];
    const currentlyInsideIds = new Set();

    this.zones.forEach(zone => {
      const dist = this.calculateDistanceMeters(lat, lon, zone.centerLat, zone.centerLon);
      const isInside = dist <= zone.radiusMeters;

      if (isInside) {
        currentlyInsideIds.add(zone.id);
        currentActiveZones.push({ ...zone, distanceToCenterMeters: Math.round(dist) });

        // Trigger Entry Event if newly entered
        if (!this.activeZoneIds.has(zone.id)) {
          this.activeZoneIds.add(zone.id);
          this.handleZoneEntry(zone, dist, lat, lon);
        }
      }
    });

    // Check for zone exits
    for (const oldZoneId of this.activeZoneIds) {
      if (!currentlyInsideIds.has(oldZoneId)) {
        this.activeZoneIds.delete(oldZoneId);
        const exitedZone = this.zones.find(z => z.id === oldZoneId);
        if (exitedZone) {
          this.handleZoneExit(exitedZone, lat, lon);
        }
      }
    }

    const insideRed = currentActiveZones.some(z => z.type === 'RESTRICTED' || z.type === 'RED_ZONE' || z.type === 'RED');
    const insideCaution = currentActiveZones.some(z => z.type === 'CAUTION');
    const insideSafe = currentActiveZones.some(z => z.type === 'SAFE');

    return {
      activeZones: currentActiveZones,
      insideRed,
      insideCaution,
      insideSafe
    };
  }

  handleZoneEntry(zone, dist, lat, lon) {
    const isRed = zone.type === 'RESTRICTED' || zone.type === 'RED_ZONE' || zone.type === 'RED';
    const isCaution = zone.type === 'CAUTION';
    const severity = isRed ? 'CRITICAL' : (isCaution ? 'WARNING' : 'INFO');

    const eventPayload = {
      zoneId: zone.id,
      name: zone.name,
      type: zone.type,
      distanceMeters: Math.round(dist),
      lat,
      lon,
      timestamp: new Date().toISOString()
    };

    this.emit('zone:enter', eventPayload);

    // Database logging
    if (dbService && typeof dbService.logEvent === 'function') {
      dbService.logEvent({
        type: 'ZONE_ENTRY',
        category: 'ZONE',
        severity,
        lat,
        lon,
        state: this.stateMachine ? this.stateMachine.getState() : 'UNKNOWN',
        details: eventPayload
      });
    }

    // State machine updates and simulated threat actions
    if (this.stateMachine) {
      if (isRed) {
        // Hostile Projectile Simulation Trigger in Red Zone
        if (this.damageEngine && typeof this.damageEngine.applyProjectileImpact === 'function') {
          this.damageEngine.applyProjectileImpact(zone.id, 20.0);
        }
      }
    }
  }

  handleZoneExit(zone, lat, lon) {
    const eventPayload = {
      zoneId: zone.id,
      name: zone.name,
      type: zone.type,
      lat,
      lon,
      timestamp: new Date().toISOString()
    };

    this.emit('zone:exit', eventPayload);

    if (dbService && typeof dbService.logEvent === 'function') {
      dbService.logEvent({
        type: 'ZONE_EXIT',
        category: 'ZONE',
        severity: 'INFO',
        lat,
        lon,
        state: this.stateMachine ? this.stateMachine.getState() : 'UNKNOWN',
        details: eventPayload
      });
    }

    // State machine restoration if exited danger zone
    if (this.stateMachine) {
      const currentState = this.stateMachine.getState();
      const stillInRed = [...this.activeZoneIds].some(id => {
        const z = this.zones.find(x => x.id === id);
        return z && (z.type === 'RESTRICTED' || z.type === 'RED_ZONE' || z.type === 'RED');
      });

      if (!stillInRed && currentState === 'RED_ZONE') {
        if (this.stateMachine.canTransitionTo('RESUMING_PATROL')) {
          this.stateMachine.transitionTo('RESUMING_PATROL', `Exited hostile red zone [${zone.name}]; resuming safe navigation`);
        } else if (this.stateMachine.canTransitionTo('AUTO_PATROL')) {
          this.stateMachine.transitionTo('AUTO_PATROL', `Exited hostile zone [${zone.name}]`);
        }
      }
    }
  }

  getZones() {
    return [...this.zones];
  }

  getActiveZones() {
    return this.zones.filter(z => this.activeZoneIds.has(z.id));
  }

  isInsideRedZone(lat, lon) {
    return this.zones.some(z => {
      if (z.type !== 'RESTRICTED' && z.type !== 'RED_ZONE' && z.type !== 'RED') return false;
      const d = this.calculateDistanceMeters(lat, lon, z.centerLat, z.centerLon);
      return d <= z.radiusMeters;
    });
  }

  isInsideCautionZone(lat, lon) {
    return this.zones.some(z => {
      if (z.type !== 'CAUTION') return false;
      const d = this.calculateDistanceMeters(lat, lon, z.centerLat, z.centerLon);
      return d <= z.radiusMeters;
    });
  }

  reset() {
    this.activeZoneIds.clear();
    this.dronePosition = null;
  }
}

module.exports = ZoneEngine;
