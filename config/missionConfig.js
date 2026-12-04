/**
 * AEGIS-7 Mission Configuration & Default Flight Plans
 * Defines pre-configured flight routes, waypoint coordinates, and aerospace geofence zones.
 */

const missionConfig = {
  // Default Home Base Location (Islamabad Test Facility)
  homeBase: {
    id: 'WP-0',
    name: 'Home Base (HQ)',
    lat: 33.6844,
    lon: 73.0479,
    altMeters: 0.0,
    radiusMeters: 15.0
  },

  // Standard Perimeter Patrol Waypoints
  defaultWaypoints: [
    {
      id: 'WP-1',
      name: 'North Outpost Alpha',
      lat: 33.6920,
      lon: 73.0495,
      altMeters: 45.0,
      radiusMeters: 20.0
    },
    {
      id: 'WP-2',
      name: 'East Surveillance Bravo',
      lat: 33.6910,
      lon: 73.0600,
      altMeters: 45.0,
      radiusMeters: 20.0
    },
    {
      id: 'WP-3',
      name: 'South Ridge Charlie',
      lat: 33.6820,
      lon: 73.0580,
      altMeters: 45.0,
      radiusMeters: 20.0
    },
    {
      id: 'WP-4',
      name: 'West Checkpoint Delta',
      lat: 33.6800,
      lon: 73.0450,
      altMeters: 45.0,
      radiusMeters: 20.0
    }
  ],

  // Aerospace Geofence Zones (Simulated Environment)
  geofenceZones: [
    {
      id: 'ZONE-SAFE-01',
      name: 'Base Safe Airspace',
      type: 'SAFE',
      centerLat: 33.6844,
      centerLon: 73.0479,
      radiusMeters: 450,
      color: '#22C55E'
    },
    {
      id: 'ZONE-CAUTION-01',
      name: 'Buffer Caution Corridor',
      type: 'CAUTION',
      centerLat: 33.6870,
      centerLon: 73.0530,
      radiusMeters: 900,
      color: '#F5A623'
    },
    {
      id: 'ZONE-RESTRICTED-01',
      name: 'No-Fly Civilian Enclave',
      type: 'RESTRICTED',
      centerLat: 33.6950,
      centerLon: 73.0400,
      radiusMeters: 400,
      color: '#EF4444'
    },
    {
      id: 'ZONE-RED-01',
      name: 'Hostile Jamming & EW Red Zone',
      type: 'RED',
      centerLat: 33.6940,
      centerLon: 73.0620,
      radiusMeters: 450,
      color: '#EF4444',
      affectedFrequency: '5.8 GHz'
    }
  ],

  // Pre-configured Flight Plans
  routes: {
    PERIMETER_PATROL: {
      id: 'PERIMETER_PATROL',
      name: 'Standard Perimeter Patrol',
      description: 'Full perimeter sweep connecting Alpha, Bravo, Charlie, and Delta waypoints.',
      loop: true
    },
    EAST_RECON: {
      id: 'EAST_RECON',
      name: 'Eastern Sector Reconnaissance',
      description: 'Dedicated surveillance pass over East Bravo and South Charlie corridors.',
      loop: false
    },
    BASE_SURVEILLANCE: {
      id: 'BASE_SURVEILLANCE',
      name: 'Base Tight Orbital Surveillance',
      description: 'Close-proximity tactical orbit around central base perimeter.',
      loop: true
    }
  }
};

module.exports = missionConfig;
