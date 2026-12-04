/**
 * AEGIS-7 Application Configuration
 * Central configuration module for server, network, and default application constants.
 */

const path = require('path');

const appConfig = {
  appName: 'AEGIS-7',
  subtitle: 'AI-Driven Surveillance, Mission Intelligence and Communication Resilience Demonstrator',
  version: '1.0.0',
  eventTag: 'AeroFusion | NICAT AeroHack 2026',
  
  server: {
    port: process.env.PORT || 3000,
    host: process.env.HOST || 'localhost',
    env: process.env.NODE_ENV || 'development'
  },

  paths: {
    root: path.resolve(__dirname, '..'),
    public: path.resolve(__dirname, '../public'),
    website: path.resolve(__dirname, '../website'),
    data: path.resolve(__dirname, '../data'),
    experiments: path.resolve(__dirname, '../data/experiments'),
    events: path.resolve(__dirname, '../data/events'),
    exports: path.resolve(__dirname, '../data/exports')
  },

  defaults: {
    simSpeed: 1.0,
    telemetryBroadcastIntervalMs: 500,
    detectionConfidenceThreshold: 0.60,
    inferenceIntervalMs: 150
  }
};

module.exports = appConfig;
