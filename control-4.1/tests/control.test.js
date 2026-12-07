import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directionAt } from '../assets/js/joystick.js';
import { createController } from '../assets/js/controller.js';
import { advancePose, motionTarget } from '../assets/js/simulator.js';
import { createApiClient, healthLabels, secureUrl, vehicleEvent } from '../assets/js/connection.js';

test('joystick has a dead zone and selects one cardinal direction', () => {
  assert.equal(directionAt(.15, -.13), null);
  assert.equal(directionAt(.29, -.64), 'forward');
  assert.equal(directionAt(.29, .64), 'reverse');
  assert.equal(directionAt(-.64, -.29), 'tracksLeft');
  assert.equal(directionAt(.64, .29), 'tracksRight');
});

test('held direction is deduplicated, while direction change and STOP interrupt it', () => {
  const output = [];
  const controller = createController({
    apply: (command) => output.push(command),
    halt: () => output.push('halt'),
    onCommand: () => {},
    onDemo: () => {},
  });
  assert.equal(controller.run('forward', { hold: true }), true);
  assert.equal(controller.run('forward', { hold: true }), false);
  assert.equal(controller.run('tracksRight', { hold: true }), true);
  controller.stop();
  assert.deepEqual(output, ['halt', 'forward', 'halt', 'tracksRight', 'halt']);
});

test('DETENER cancels the remaining DEMO steps and permits manual commands', async () => {
  const output = [];
  const statuses = [];
  const controller = createController({
    apply: (command) => output.push(command),
    halt: () => {},
    onCommand: () => {},
    onDemo: (status) => statuses.push(status),
  });
  const sequence = { steps: [['forward', 15], ['tracksRight', 15]] };
  assert.equal(controller.startDemo(sequence), true);
  assert.equal(controller.startDemo(sequence), false);
  assert.equal(controller.run('reverse'), false);
  controller.stop();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(output, ['forward']);
  assert.deepEqual(statuses, ['started', 'step', 'cancelled']);
  assert.equal(controller.run('reverse'), true);
});

test('DEMO applies each movement in order and finishes with STOP', async () => {
  const output = [];
  let resolveCompleted;
  const completed = new Promise((resolve) => { resolveCompleted = resolve; });
  const controller = createController({
    apply: () => {},
    halt: () => {},
    onCommand: (command) => output.push(command),
    onDemo: (status) => { if (status === 'completed') resolveCompleted(); },
  });
  controller.startDemo({ steps: [['dig', 5], ['unload', 5]] });
  await completed;
  assert.deepEqual(output, ['dig', 'unload', 'stop']);
});

test('track rotation moves the chassis and turret rotation only moves the turret', () => {
  const pose = { x: 260, y: 114, heading: 0, turret: 0 };
  advancePose(pose, 'tracksLeft', .4, 1);
  assert.ok(pose.heading < 0);
  assert.equal(pose.turret, 0);
  const heading = pose.heading;
  advancePose(pose, 'turretRight', .4, 1);
  assert.equal(pose.heading, heading);
  assert.ok(pose.turret > 0);
  assert.equal(motionTarget({ heading: 0 }, 'turnLeft90').heading, -Math.PI / 2);
  assert.equal(motionTarget({ heading: 0 }, 'turnRight90').heading, Math.PI / 2);
  assert.equal(motionTarget({ heading: 0 }, 'spin360').heading, 2 * Math.PI);
});

test('verified read requests remain under the configured HTTPS API prefix', async () => {
  const requests = [];
  const client = createApiClient('https://api.example/test', 'session-test', async (url, options) => {
    requests.push(url.href);
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer session-test');
    return Response.json([]);
  });
  await client.health();
  await client.vehicles();
  await client.commands(2);
  await client.demos(2);
  assert.deepEqual(requests, ['health', 'api/vehiculos', 'api/vehiculos/2/comandos', 'api/vehiculos/2/demos']
    .map((path) => `https://api.example/test/${path}`));
  assert.throws(() => secureUrl('http://api.example', 'https:'));
  assert.throws(() => secureUrl('wss://someone:password@api.example/ws', 'wss:'));
});

test('RDS requires its own evidence and socket messages match the selected vehicle', () => {
  assert.equal(healthLabels({ ok: true, status: 200, data: { api: 'disponible' } }).db, 'Sin verificar');
  assert.equal(healthLabels({ ok: true, status: 200, data: { api: 'disponible', rds: 'conectado' } }).db, 'Conectado');
  assert.equal(healthLabels({ ok: false, status: 503, data: { detail: 'No fue posible conectar con la base de datos' } }).db, 'Sin conexión');
  assert.equal(healthLabels({ ok: false, status: 503, data: {} }).db, 'Sin verificar');
  assert.equal(vehicleEvent('{"vehiculo":2,"comando":"AVANZAR"}', '2').comando, 'AVANZAR');
  assert.equal(vehicleEvent('{"vehiculo":3,"comando":"AVANZAR"}', '2'), null);
  assert.equal(vehicleEvent('{', '2'), null);
});
