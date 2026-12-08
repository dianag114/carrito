import test from "node:test";
import assert from "node:assert/strict";
import {ApiClient} from "../assets/js/api-client.js";
import {remote, gestures} from "../assets/js/config.js";
import {calibrate, orientation} from "../assets/js/orientation-engine.js";
import {connectSocket} from "../assets/js/ws-client.js";

test("envía IDs reales de catálogo y detiene por la ruta propia de EC2", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({url, options});
    return Response.json([{id_comando: 12, nombre: "AVANZAR", activo: 1},
      {id_comando: 42, nombre: "Inactivo", activo: 0}]);
  });
  const client = new ApiClient({...remote, https: "https://api.example.test", vehicleId: 3,
    codes: {forward: 12}}, "test-token");
  assert.deepEqual([...await client.catalog()], [[12, "AVANZAR"]]);
  await client.send("forward");
  await client.send("stop");
  assert.deepEqual(requests.map(row => row.url.pathname), [
    "/api/vehiculos/3/comandos", "/api/v1/vehiculos/3/mover", "/api/v1/vehiculos/3/detener"
  ]);
  assert.deepEqual(JSON.parse(requests[1].options.body), {id_comando: 12, origen: "MANUAL"});
  assert.equal(requests[1].options.headers.get("Authorization"), "Bearer test-token");
  assert.equal(requests[1].options.credentials, "include");
  assert.equal(requests[2].options.body, undefined);
});

test("muestra la causa del 403 de login", async t => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({detail: "Origen no autorizado"}, {status: 403}));
  const client = new ApiClient({...remote, https: "https://api.example.test", vehicleId: 3});
  await assert.rejects(client.login("test@example.test", "example"), /403 · Origen no autorizado/);
});

test("el mapeo sensorial cubre las seis direcciones, dos sacudidas y neutral", () => {
  const upright = {alpha: 0, beta: 90, gamma: 0};
  const neutral = calibrate(Array.from({length: 5}, (_, i) => ({...upright, time: i * 100})));
  const cases = [
    [{beta: 70}, "forward"], [{beta: 110}, "reverse"],
    [{alpha: 90, beta: 66, gamma: -90}, "left"], [{alpha: 270, beta: 66, gamma: 90}, "right"],
    [{alpha: 20}, "cabinLeft"], [{alpha: 340}, "cabinRight"], [{}, "stop"]
  ];
  for (const [offset, key] of cases) {
    assert.equal(orientation({...upright, ...offset}, neutral, null, "stop").key, key);
  }
  assert.deepEqual(gestures.map(row => row[0]), [...cases.slice(0, 6).map(row => row[1]), "up", "down", "stop"]);
});

test("rechaza el ID inválido y una respuesta HTTPS exitosa con JSON malformado", async t => {
  const config = {...remote, https: "https://api.example.test"};
  assert.throws(() => new ApiClient({...config, vehicleId: -1}), /ID de vehículo válido/);
  t.mock.method(globalThis, "fetch", async () => new Response("página de error", {status: 200}));
  const client = new ApiClient({...config, vehicleId: 3});
  await assert.rejects(client.catalog(), /respuesta inválida/);
});

test("WSS espera la autenticación y reporta una sola caída", () => {
  const calls = [];
  const socket = new EventTarget();
  socket.readyState = 0;
  socket.send = payload => calls.push(JSON.parse(payload));
  socket.close = () => { socket.readyState = 3; socket.dispatchEvent(new Event("close")); };
  const config = {
    wss: "wss://demo.example.test/ws/{vehicleId}", vehicleId: 3,
    wsAuthMessage: {kind: "session"}, wsTokenField: "token",
    wsReadyField: "kind", wsReadyValue: "accepted"
  };
  const message = data => socket.dispatchEvent(new MessageEvent("message", {data: JSON.stringify(data)}));
  connectSocket(config, "session-demo", {
    ready: () => calls.push("ready"),
    message: data => calls.push(data.kind),
    down: () => calls.push("down")
  }, {
    open: url => {
      assert.equal(url.pathname, "/ws/3");
      return socket;
    }
  });
  socket.readyState = 1;
  socket.dispatchEvent(new Event("open"));
  message({kind: "premature"});
  message({kind: "accepted"});
  message({kind: "motion"});
  socket.dispatchEvent(new Event("error"));
  message({kind: "late"});
  assert.deepEqual(calls, [{kind: "session", token: "session-demo"}, "ready", "motion", "down"]);
});
