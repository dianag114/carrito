import {test} from "node:test";
import assert from "node:assert/strict";
import {wrap, calibrate, orientation, worldUp, calibrateCabin, cabinOrientation} from "../assets/js/orientation-engine.js";
import {ShakeEngine, verticalAcceleration, calibrateBucket, bucketSample} from "../assets/js/shake-engine.js";
import {CommandController} from "../assets/js/command-controller.js";
import {secureUrl} from "../assets/js/api-client.js";

const upright = {alpha: 359, beta: 90, gamma: 0};
const poses = (frames, overrides = {}) => frames.map((frame, i) => ({...upright, ...overrides, ...frame, time: 100 * i}));
const neutral = calibrate(poses([{}, {}, {}, {}, {}]));
test("calibra cruzando 359/0 y rechaza deriva", () => {
  const samples = poses([359, 0, 359, 0, 0].map(alpha => ({alpha})));
  assert.ok(Math.abs(wrap(calibrate(samples).alpha + 90)) < 1);
  samples[3].beta = 102;
  assert.equal(calibrate(samples), null);
  assert.equal(calibrate(poses([{}, {}, {}, {}, {}], {beta: 10})), null);
});
test("distingue neutral, umbral, histéresis y conflicto", () => {
  const pose = (beta, alpha, active) => orientation({...upright, beta, alpha}, neutral, null, active).key;
  assert.equal(pose(83, 0), "stop");
  assert.equal(pose(82, 0), "forward");
  assert.equal(pose(84, 0, "forward"), "forward");
  assert.equal(pose(74, 22), "conflict");
  assert.equal(pose(66, 13), "forward");
});
test("separa el giro horizontal de la inclinación lateral cerca de la vertical", () => {
  // Son lecturas Z-X-Y del navegador para inclinar la pantalla ±24° sobre su normal.
  const right = {alpha: 269, beta: 66, gamma: 90};
  const left = {alpha: 89, beta: 66, gamma: -90};
  const classified = sample => orientation(sample, neutral, null, "stop");
  assert.equal(classified(right).key, "right");
  assert.equal(classified(left).key, "left");
  assert.equal(classified({...upright, alpha: 339}).key, "cabinRight");
  assert.equal(classified({...upright, alpha: 19}).key, "cabinLeft");
  assert.ok(Math.abs(classified(right).filtered.alpha) < 0.01);
  assert.ok(Math.abs(classified(right).filtered.beta) < 0.01);
});
test("la orientación parcial permite inclinar aunque falte alpha", () => {
  const partial = calibrate(poses([{}, {}, {}, {}, {}], {alpha: null}));
  assert.equal(partial.alpha, null);
  assert.equal(orientation({...upright, alpha: null, beta: 75}, partial, null).key, "forward");
  assert.equal(orientation({...upright, alpha: 15}, partial, null).key, "stop");
});
test("la cabina distingue ambos lados con la pantalla frente al usuario", () => {
  const reference = calibrateCabin(poses([{}, {}, {}, {}, {}], {alpha: null}));
  assert.equal(cabinOrientation({...upright, alpha: null, beta: 30, gamma: -90}, reference, null).key, "cabinLeft");
  assert.equal(cabinOrientation({...upright, alpha: null, beta: 30, gamma: 90}, reference, null).key, "cabinRight");
  assert.equal(cabinOrientation({...upright, alpha: 200}, reference, null).key, "stop");
  assert.equal(cabinOrientation({...upright, beta: 0}, reference, null).key, "conflict");
  assert.equal(calibrateCabin(poses([{}, {}, {}, {}, {}], {beta: 0, gamma: 0})), null);
  for (const side of [-1, 1]) {
    const horizontal = {alpha: null, beta: 0, gamma: side * 90};
    const centered = calibrateCabin(poses([{}, {}, {}, {}, {}], horizontal));
    assert.equal(cabinOrientation({...horizontal, beta: side * 18}, centered, null).key, "cabinLeft");
    assert.equal(cabinOrientation({...horizontal, beta: -side * 18}, centered, null).key, "cabinRight");
    assert.equal(cabinOrientation(horizontal, centered, {alpha: 22}, "cabinRight").key, "stop");
  }
});
test("la inclinación frontal pronunciada sigue siendo avance en modo orugas", () => {
  const source = {...upright, beta: 36};
  const driveNeutral = calibrate(poses([{}, {}, {}, {}, {}], source));
  assert.ok(driveNeutral);
  assert.equal(orientation({...source, beta: 21}, driveNeutral, null).key, "forward");
  assert.equal(orientation({...source, beta: 51}, driveNeutral, null).key, "reverse");
});
test("proyecta el eje vertical según la orientación", () => {
  assert.ok(Math.abs(verticalAcceleration({x: 0, y: 7, z: 0}, {beta: 90, gamma: 0}) - 7) < 1e-8);
});
test("reconoce sacudidas en ambas direcciones sin duplicar el frenado", () => {
  for (const [value, key] of [[6, "up"], [-6, "down"]]) {
    const shake = new ShakeEngine();
    assert.equal(shake.update(value, 0).busy, true);
    assert.equal(shake.update(value * 0.7, 15).busy, true);
    assert.equal(shake.update(-value, 20).key, undefined);
    assert.equal(shake.update(-Math.sign(value) * 2.6, 45).key, key);
    assert.equal(shake.update(value, 200).key, undefined);
    assert.equal(shake.update(-value, 900).busy, false);
    assert.equal(shake.update(0, 920).busy, false);
    assert.equal(shake.update(0, 1050).busy, false);
    assert.equal(shake.update(value, 1075).busy, true);
  }
});
test("un pico inicial o la frenada de un solo cuadro no invierten la sacudida", () => {
  for (const direction of [1, -1]) {
    const shake = new ShakeEngine();
    shake.update(-direction * 4, 0);
    assert.equal(shake.update(direction * 5, 20).key, undefined);
    assert.equal(shake.update(direction * 5, 42).key, undefined);
    assert.equal(shake.update(-direction * 2.8, 74).key, direction > 0 ? "up" : "down");
  }
  const spike = new ShakeEngine();
  spike.update(4, 0);
  assert.equal(spike.update(-2.8, 45).key, undefined);
  assert.deepEqual(spike.update(0, 160), {busy: false});
});
const zero = {x: 0, y: 0, z: 0};
const stillFrames = (gravity, linear = null) => Array.from({length: 5}, (_, i) => ({gravity, linear, time: i * 70}));
test("una sacudida hacia arriba se conserva cuando cambia la orientación durante el frenado", () => {
  const shake = new ShakeEngine();
  const reference = calibrateBucket(stillFrames(null, zero), upright);
  const initial = bucketSample({linear: {x: 4, y: 4, z: 0}}, upright, reference);
  assert.equal(shake.update(initial.vertical, 0, {length: initial.length}).busy, true);
  assert.equal(shake.update(initial.vertical, 32, {length: initial.length}).busy, true);
  const raised = {alpha: 10, beta: 155, gamma: 0};
  const axis = worldUp(raised);
  const brake = Object.fromEntries(Object.entries(axis).map(([key, value]) => [key, -2.7 * value]));
  const end = bucketSample({linear: brake}, raised, reference);
  assert.equal(shake.update(end.vertical, 85, {length: end.length}).key, "up");
});
test("estima aceleración vertical con la gravedad aunque el navegador devuelva aceleración lineal en cero", () => {
  const tilted = {...upright, beta: 68};
  const gravityVector = (degrees, magnitude) => Object.fromEntries(
    Object.entries(worldUp(degrees)).map(([axis, value]) => [axis, value * magnitude])
  );
  for (const sign of [-1, 1]) {
    const calibration = calibrateBucket(stillFrames(gravityVector(upright, sign * 9.8)), upright);
    assert.equal(calibration.polarity, sign);
    const resting = bucketSample({linear: zero, gravity: gravityVector(tilted, sign * 9.8)}, tilted, calibration);
    const moving = bucketSample({linear: zero, gravity: gravityVector(tilted, sign * 15.8)}, tilted, calibration);
    assert.ok(Math.abs(resting.vertical) < 1e-8);
    assert.ok(Math.abs(moving.vertical - 6) < 1e-8);
  }
  assert.equal(new ShakeEngine().update(5, 0, {length: 12}).busy, false);
});
test("la pala calibra de lado y sigue leyendo sacudidas aunque no lleguen eventos de orientación", () => {
  const reference = calibrateBucket(stillFrames({x: -9.8, y: 0, z: 0}), null);
  assert.ok(reference);
  assert.ok(Math.abs(bucketSample({gravity: {x: -14.8, y: 0, z: 0}}, null, reference).vertical - 5) < 1e-8);
  assert.ok(Math.abs(bucketSample({gravity: {x: -4.8, y: 0, z: 0}}, null, reference).vertical + 5) < 1e-8);
  assert.ok(Math.abs(bucketSample({gravity: {x: 0, y: 9.8, z: 0}}, null, reference).vertical) < 1e-8);
  assert.equal(calibrateBucket(stillFrames({x: 4, y: 0, z: 0}), null), null);
});
test("una sacudida incompleta expira", () => {
  const shake = new ShakeEngine();
  shake.update(6, 0);
  shake.update(5, 30);
  assert.equal(shake.update(-6, 401).expired, true);
});
test("espera estabilidad y no reenvía el mismo movimiento", async () => {
  const sent = [];
  const controller = new CommandController({send: async key => sent.push(key), onState() {}, stability: 250});
  controller.start();
  await controller.update("forward", 0);
  await controller.update("forward", 249);
  assert.deepEqual(sent, []);
  await controller.update("forward", 250);
  await controller.update("forward", 500);
  assert.deepEqual(sent, ["forward"]);
});
test("liberar durante REST invalida la respuesta y emite un STOP sin cola de movimientos", async () => {
  const sent = [];
  let finish, isCurrent;
  const controller = new CommandController({
    send(key, current) {
      sent.push(key);
      if (key === "forward") {
        isCurrent = current;
        return new Promise(resolve => { finish = resolve; });
      }
    },
    onState() {}, stability: 250
  });
  controller.start();
  const moving = controller.update("forward", 0, true);
  controller.stop("Liberado");
  assert.equal(isCurrent(), false);
  assert.equal(controller.start(), false);
  await controller.update("left", 500, true);
  finish();
  await moving;
  assert.deepEqual(sent, ["forward", "stop"]);
});
test("rechaza transporte inseguro en la integración", () => {
  assert.throws(() => secureUrl("ws://example.com/socket", "wss:"));
  assert.equal(secureUrl("wss://example.com/socket", "wss:").pathname, "/socket");
});

test("neutral y conflicto desarman sin repetir movimientos o STOP", async () => {
  const sent = [];
  const controller = new CommandController({send: async key => sent.push(key), onState() {}, stability: 250});
  controller.start();
  await controller.update("left", 0, true);
  await controller.update("stop", 300);
  await controller.update("left", 900, true);
  assert.deepEqual(sent, ["left", "stop"]);
  controller.start();
  await controller.update("conflict", 1000);
  assert.equal(controller.armed, false);
  controller.stop("Ya desarmado");
  assert.deepEqual(sent, ["left", "stop", "stop"]);
});

test("soltar en reposo emite un STOP único por habilitación", () => {
  const sent = [];
  const controller = new CommandController({send: async key => sent.push(key), onState() {}, stability: 250});
  controller.start();
  controller.stop("Soltó el control en neutral");
  controller.stop("Perdió la captura del puntero");
  assert.deepEqual(sent, ["stop"]);
  assert.equal(controller.armed, false);
});
