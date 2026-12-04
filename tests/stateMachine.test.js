/**
 * AEGIS-7 Finite State Machine (FSM) Unit Tests
 * Verifies transition graph integrity, valid transitions, invalid transition rejections, and audit history.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { StateMachine, STATES, TRANSITIONS_GRAPH } = require('../backend/simulation/stateMachine');

test('State Machine: All 16 mission states are defined', () => {
  const expectedStates = [
    'IDLE', 'INITIALIZING', 'READY', 'MISSION_ACTIVE', 'SURVEILLANCE',
    'CAUTION', 'COMMUNICATION_DEGRADED', 'COMMUNICATION_LOST', 'RECOVERY',
    'RETURN_HOME', 'LOW_BATTERY', 'DAMAGE_DETECTED', 'EMERGENCY',
    'SIMULATED_SHUTDOWN', 'MISSION_COMPLETE', 'ERROR'
  ];

  expectedStates.forEach(st => {
    assert.ok(STATES[st], `Missing state definition: ${st}`);
    assert.ok(TRANSITIONS_GRAPH[st], `Missing transition rules for state: ${st}`);
  });
});

test('State Machine: Valid transition path IDLE -> READY -> MISSION_ACTIVE', () => {
  const fsm = new StateMachine(STATES.IDLE);
  assert.strictEqual(fsm.getState(), STATES.IDLE);

  // Transition 1: IDLE -> READY
  const r1 = fsm.transitionTo(STATES.READY, 'Pre-flight check');
  assert.strictEqual(r1.success, true);
  assert.strictEqual(fsm.getState(), STATES.READY);

  // Transition 2: READY -> MISSION_ACTIVE
  const r2 = fsm.transitionTo(STATES.MISSION_ACTIVE, 'Takeoff commanded');
  assert.strictEqual(r2.success, true);
  assert.strictEqual(fsm.getState(), STATES.MISSION_ACTIVE);

  // Transition 3: MISSION_ACTIVE -> SURVEILLANCE
  const r3 = fsm.transitionTo(STATES.SURVEILLANCE, 'Target area reached');
  assert.strictEqual(r3.success, true);
  assert.strictEqual(fsm.getState(), STATES.SURVEILLANCE);
});

test('State Machine: Rejects invalid transitions without mutating state', () => {
  const fsm = new StateMachine(STATES.IDLE);

  // Illegal transition: IDLE cannot jump directly to SIMULATED_SHUTDOWN or RECOVERY
  const res = fsm.transitionTo(STATES.SIMULATED_SHUTDOWN, 'Illegal shutdown attempt');
  assert.strictEqual(res.success, false);
  assert.ok(res.error.includes('Invalid state transition'));
  assert.strictEqual(fsm.getState(), STATES.IDLE, 'State was incorrectly altered after rejected transition');
});

test('State Machine: Rejects unknown state names', () => {
  const fsm = new StateMachine(STATES.IDLE);
  const res = fsm.transitionTo('NON_EXISTENT_STATE');
  assert.strictEqual(res.success, false);
  assert.ok(res.error.includes('Unknown state'));
  assert.strictEqual(fsm.getState(), STATES.IDLE);
});

test('State Machine: Emits transition events and records audit history', () => {
  const fsm = new StateMachine(STATES.IDLE);
  let eventFired = false;

  fsm.on('transition', (rec) => {
    eventFired = true;
    assert.strictEqual(rec.from, STATES.IDLE);
    assert.strictEqual(rec.to, STATES.READY);
  });

  fsm.transitionTo(STATES.READY, 'Audit test transition');
  assert.strictEqual(eventFired, true);

  const history = fsm.getHistory();
  assert.ok(history.length >= 2); // Initial configuration + transition to READY
  const lastRecord = history[history.length - 1];
  assert.strictEqual(lastRecord.to, STATES.READY);
  assert.strictEqual(lastRecord.reason, 'Audit test transition');
});
