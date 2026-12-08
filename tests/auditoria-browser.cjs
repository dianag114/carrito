const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const origin = 'https://vehiculoo-iot.duckdns.org';
const platform = origin + '/plataforma/';
const publicOrigin = 'https://carrito-zeta-nine.vercel.app';
const root = path.resolve(__dirname, '..');
const formats = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.wasm': 'application/wasm',
};
const commands = Array.from({ length: 9 }, (_, index) => ({
  id_comando: 101 + index, codigo: index + 1, activo: true, nombre: 'Comando ' + (index + 1),
}));

async function fixture(browser, role, { allowPhysical = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1050 } });
  const page = await context.newPage();
  const unit = { id_vehiculo: 1, nombre: 'Unidad de prueba', modelo: '970 TOP', activo: false };
  const state = { online: true, revoked: false, authorized: true, history: [], orders: [], sockets: {} };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const pathname = url.pathname;
    const respond = (json, status = 200, headers = {}) => route.fulfill({ json, status, headers });
    if (pathname === '/health') return respond({ api: 'disponible', rds: 'conectado' });
    if (pathname === '/api/catalogo') return respond({ modelos: [], exhibicion: [unit] });
    if (pathname === '/api/auth/login') {
      return respond({}, 200, { 'set-cookie': 'fixture=active; HttpOnly; Secure; SameSite=Strict; Path=/' });
    }
    if (pathname.startsWith('/api/')) {
      const cookie = (await request.allHeaders()).cookie ?? '';
      if (state.revoked || !cookie.includes('fixture=active')) return respond({ detail: 'Sesión expirada' }, 401);
      if (pathname === '/api/auth/logout') {
        return route.fulfill({status: 204, headers: { 'set-cookie': 'fixture=; Max-Age=0; HttpOnly; Secure; Path=/' } });
      }
      if (pathname === '/api/me') return respond({
        rol: role, nombre: 'Cuenta de prueba', csrf: 'fixture',
        control_habilitado: state.authorized, unidades_control: state.authorized ? [1] : [],
      });
      if (pathname === '/api/control/modo') return respond({ modo: 'REAL' });
      if (pathname === '/api/vehiculos') return respond(state.authorized ? [unit] : []);
      if (pathname === '/api/demos/8/movimientos') {
        return respond([{ id_comando: 101, orden: 1, duracion_ms: 250, pausa_ms: 100 }]);
      }
      if (pathname !== '/api/vehiculos/1' && !pathname.startsWith('/api/vehiculos/1/')) {
        return respond({ detail: 'Sin permiso' }, 403);
      }
      if (!state.authorized) return respond({ detail: 'Sin permiso' }, 403);
      if (pathname === '/api/vehiculos/1' && request.method() === 'PUT') {
        assert.equal(role, 'ADMINISTRADOR');
        assert.equal((await request.allHeaders())['x-csrf-token'], 'fixture');
        Object.assign(unit, request.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      if (pathname === '/api/vehiculos/1') return respond(unit);
      if (pathname.endsWith('/demos')) return respond([{ id_demo: 8, nombre: 'Demo de prueba', activo: false }]);
      if (pathname.endsWith('/estado')) return respond({ conectado: Number(state.online) });
      if (pathname.endsWith('/comandos')) return respond(commands);
      if (pathname.endsWith('/historial')) return respond(state.history);
      return respond({ detail: 'Ruta fuera de la prueba' }, 404);
    }
    if (!pathname.startsWith('/plataforma/')) return route.fulfill({ status: 404 });
    const file = path.join(root, pathname.slice('/plataforma/'.length) || 'index.html');
    try {
      let body = await fs.readFile(file);
      if (allowPhysical && pathname === '/plataforma/assets/js/config.js') {
        body = body.toString().replace('export const REAL_DEVICE_VERIFIED = false;', 'export const REAL_DEVICE_VERIFIED = true;');
      }
      return await route.fulfill({ body, contentType: formats[path.extname(file)] });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });

  await context.routeWebSocket('wss://vehiculoo-iot.duckdns.org/ws/**', socket => {
    if (socket.url().includes('/monitoreo/')) {
      state.sockets.monitor = socket;
      state.monitorCount = (state.monitorCount ?? 0) + 1;
      return;
    }
    state.sockets.control = socket;
    state.controlCount = (state.controlCount ?? 0) + 1;
    socket.onMessage(raw => {
      const order = JSON.parse(raw);
      const reply = payload => socket.send(JSON.stringify({ request_id: order.request_id, ...payload }));
      if (order.tipo === 'catalogo') reply({ comandos: commands });
      if (order.tipo === 'orden') {
        assert.equal(order.csrf, 'fixture');
        assert.equal(typeof order.clave, 'string');
        state.orders.push(order);
        reply({ id: state.orders.length, estado: 'ACEPTADO' });
      }
      if (order.tipo === 'estado') reply(state.online ? { estado: 'CONFIRMADO', confirmado: true } :
        { estado: 'EXPIRADO', confirmado: false });
    });
  });

  return { context, page, state, unit, errors };
}

const value = (page, id, expected) =>
  page.waitForFunction(({ id, expected }) => document.getElementById(id)?.textContent === expected, { id, expected });
const monitorEvent = (state, tipo = 'historial_actualizado') =>
  state.sockets.monitor.send(JSON.stringify({ tipo, id_vehiculo: 1 }));
const ack = id => ({ id_historial: id, codigo: 1, comando: 'AVANZAR', origen: 'ESP8266_ACK' });

async function login(page) {
  await page.goto(platform);
  const buttons = await page.locator('#login button').allTextContents();
  assert.deepEqual(buttons.map(text => text.trim()), ['Ingresar', 'Continuar como invitado']);
  await page.getByLabel('Correo electrónico').fill('fixture@example.invalid');
  await page.getByLabel('Contraseña').fill('fixture-only');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForURL('**/dashboard.html');
  await value(page, 'connected', 'Conectado según backend');
}

async function launcher(browser) {
  const { context, page, errors } = await fixture(browser, 'USUARIO');
  let published = false;
  let statusRequests = 0;
  const unexpectedRequests = [];
  await context.route(publicOrigin + '/**', async route => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === '/acceso-disponible') {
      statusRequests += 1;
      assert.equal(request.method(), 'HEAD');
      assert.equal(request.postData(), null);
      assert.equal((await request.allHeaders()).cookie, undefined);
      return route.fulfill({ status: published ? 200 : 404 });
    }
    if (pathname.startsWith('/api/')) unexpectedRequests.push(pathname);
    const file = path.join(root, pathname === '/' ? 'index.html' : pathname.slice(1));
    try {
      return await route.fulfill({ body: await fs.readFile(file), contentType: formats[path.extname(file)] });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
  await page.goto(publicOrigin);
  const submit = page.getByRole('button', { name: 'Ingresar' });
  assert.equal(await page.getByLabel('Contraseña').isVisible(), false);
  await submit.click();
  await value(page, 'message', 'El acceso con cuenta no está disponible por el momento.');
  assert.equal(page.url(), publicOrigin + '/');
  published = true;
  await submit.click();
  await page.waitForURL(platform);
  await page.getByLabel('Contraseña').waitFor();
  assert.equal(statusRequests, 2);
  assert.deepEqual(unexpectedRequests, []);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Vercel fixture: formulario sólo en AWS y validación sin credenciales de /plataforma/.');
}

async function admin(browser) {
  const { context, page, unit, errors } = await fixture(browser, 'ADMINISTRADOR');
  await login(page);
  assert.equal(await page.locator('#admin').isVisible(), true);
  await page.reload();
  await value(page, 'monitored-unit', unit.nombre);
  assert.equal(await page.locator('select#mode option[value=real]').isDisabled(), true);
  await page.locator('#inventory-editor summary').click();
  await page.locator('#unit-form input[name=nombre]').fill('Nombre guardado');
  await page.getByRole('button', { name: 'Guardar unidad' }).click();
  await value(page, 'monitored-unit', 'Nombre guardado');
  assert.equal(unit.activo, false);
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await page.waitForURL('**/index.html');
  assert.equal((await context.cookies()).some(cookie => cookie.name === 'fixture'), false);
  await page.goto(platform + 'dashboard.html');
  await page.waitForURL('**/index.html');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('ADMINISTRADOR fixture: sesión persistente, PUT conservó inactivo, logout 204 cerró la sesión.');
}

async function operator(browser) {
  const { context, page, state, errors } = await fixture(browser, 'USUARIO', { allowPhysical: true });
  await login(page);
  assert.equal(await page.locator('#admin').isVisible(), false);
  assert.equal(await page.evaluate(async () => (await fetch('/api/vehiculos/2')).status), 403);
  assert.equal(await page.locator('#monitor').evaluate(el => el.open), false);
  await page.waitForFunction(() => document.getElementById('socket').textContent === 'Conectado');
  await page.getByRole('button', { name: 'Reproducir en DEMO' }).click();
  await value(page, 'demo-result', 'Demostración finalizada.');
  await value(page, 'summary-requested', 'AVANZAR');
  assert.deepEqual(state.orders, []);
  assert.equal(await page.locator('#history tr').count(), 0);
  assert.equal(await page.locator('#local-log tr').count(), 1);
  await page.locator('select#mode').selectOption('real');
  const arm = page.locator('#context #arm');
  const movement = page.locator('#panel-manual').getByRole('button', { name: 'Avanzar', exact: true });
  await page.waitForFunction(() => document.getElementById('control-wss').textContent.includes('9 comandos'));
  await arm.click();
  await value(page, 'mode-label', 'REAL · habilitado');
  await movement.evaluate(button => { button.click(); button.click(); });
  await value(page, 'control-wss', 'CONFIRMADO');
  assert.equal(await page.locator('#reported').innerText(), '—');
  assert.equal(state.orders.filter(order => order.id_comando === 101).length, 1);

  state.history = [ack(5)];
  monitorEvent(state);
  await value(page, 'reported', 'AVANZAR · ESP8266_ACK');
  await value(page, 'summary-confirmed', 'AVANZAR');
  monitorEvent(state);
  const panelUrl = page.url();
  const canvas = await page.locator('#scene canvas').elementHandle();
  await page.getByRole('button', { name: 'Gestos', exact: true }).click();
  await value(page, 'mode-label', 'REAL · desarmado');
  assert.equal(page.url(), panelUrl);
  assert.equal(await canvas.evaluate(el => el === document.querySelector('#scene canvas')), true);
  await page.locator('#monitor summary').click();
  assert.equal(await page.locator('#history tr').first().isVisible(), true);
  assert.deepEqual(state.orders.map(order => order.id_comando), [101, 109]);
  assert.equal(new Set(state.orders.map(order => order.clave)).size, 2);
  assert.equal(await page.locator('#history tr').count(), 1);
  assert.equal(state.monitorCount, 1);
  assert.equal(state.controlCount, 1);
  await page.getByRole('button', { name: 'Giroscopio', exact: true }).click();
  assert.equal(await page.locator('#panel-sensor').getByRole('button', { name: 'Simular en escritorio' }).isDisabled(), true);
  await page.getByRole('button', { name: 'Voz', exact: true }).click();
  const voice = page.locator('#panel-voice');
  await voice.locator('#arm').click();
  await voice.getByText('Probar con texto', { exact: true }).click();
  await voice.locator('#test-phrase').fill('Avanzar');
  await voice.getByRole('button', { name: 'Interpretar', exact: true }).click();
  assert.equal(await voice.locator('#confirm').isDisabled(), true);
  assert.match(await voice.locator('#control-message').innerText(), /La prueba de texto no envía órdenes/);
  assert.equal(state.orders.length, 2);
  state.sockets.control.close({ code: 1001, reason: 'Cierre de prueba' });
  await value(page, 'control-wss', 'Desconectado');
  assert.equal(await arm.isDisabled(), true);
  await page.waitForFunction(() => document.getElementById('control-wss').textContent.includes('9 comandos'));
  assert.equal(state.controlCount, 2);
  assert.equal(state.monitorCount, 1);
  assert.equal(await page.locator('#mode-label').innerText(), 'REAL · desarmado');
  assert.equal(state.orders.length, 2);

  state.online = false;
  state.history = [ack(6), ack(5)];
  await page.evaluate(() => { document.getElementById('reported').textContent = 'SIN NUEVO MOVIMIENTO'; });
  monitorEvent(state);
  await value(page, 'connected', 'Desconectado según backend');
  assert.equal(await arm.isDisabled(), true);
  assert.equal(await page.locator('#reported').innerText(), 'SIN NUEVO MOVIMIENTO');
  assert.equal(state.orders.length, 2);

  state.authorized = false;
  monitorEvent(state);
  await value(page, 'unit-result', '');
  await value(page, 'monitored-unit', '—');
  assert.equal(await page.locator('#history tr').count(), 0);
  assert.equal(await page.locator('#user-demos').innerText(), '');
  assert.equal(await page.locator('select#mode option[value=real]').isDisabled(), true);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('USUARIO fixture: nueve comandos, prioridad y deduplicación, ACK, dispositivo desconectado, revocación.');
}

async function guest(browser) {
  const { context, page, state, errors } = await fixture(browser, 'USUARIO');
  await page.addInitScript(() => {
    window.fixtureStreams = [];
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints);
      window.fixtureStreams.push(stream);
      return stream;
    };
  });
  await page.goto(platform + 'dashboard.html?guest=1');
  await value(page, 'monitored-unit', 'Unidad de prueba');
  const twin = await page.locator('#scene canvas').elementHandle();
  const monitor = await page.locator('#monitor').elementHandle();
  assert.equal(await page.locator('#admin').isVisible(), false);
  const manual = page.locator('#panel-manual');
  await manual.getByRole('button', { name: 'Avanzar', exact: true }).click();
  await value(page, 'reported', 'AVANZAR · DEMO');
  await value(page, 'summary-requested', 'AVANZAR');
  await page.locator('#monitor summary').click();
  assert.equal(await page.locator('#local-log tr').first().isVisible(), true);
  await page.getByRole('button', { name: 'Giroscopio', exact: true }).click();
  const sensor = page.locator('#panel-sensor');
  await sensor.getByRole('button', { name: 'Simular en escritorio' }).click();
  await sensor.locator('#sim-actions').getByRole('button', { name: 'Retroceder', exact: true }).click();
  await value(page, 'reported', 'RETROCEDER · DEMO');
  await page.getByRole('button', { name: 'Gestos', exact: true }).click();
  const vision = page.locator('#panel-vision');
  await vision.getByRole('button', { name: 'Iniciar cámara' }).click();
  await vision.getByText('Detección local activa').waitFor();
  await page.getByRole('button', { name: 'Voz', exact: true }).click();
  const voice = page.locator('#panel-voice');
  await voice.locator('#record').click();
  await page.waitForFunction(() => window.fixtureStreams
    .some(stream => stream.getAudioTracks().some(track => track.readyState === 'live')));
  await page.getByRole('button', { name: 'Joystick', exact: true }).click();
  await page.waitForFunction(() => window.fixtureStreams
    .every(stream => stream.getTracks().every(track => track.readyState === 'ended')));
  await page.getByRole('button', { name: 'Voz', exact: true }).click();
  await voice.locator('#arm').click();
  await voice.getByText('Probar con texto', { exact: true }).click();
  await voice.locator('#test-phrase').fill('Avanzar');
  await voice.getByRole('button', { name: 'Interpretar', exact: true }).click();
  await voice.locator('#confirm').click();
  await value(page, 'reported', 'AVANZAR · DEMO');
  assert.equal(await twin.evaluate(node => node === document.querySelector('#scene canvas')), true);
  assert.equal(await monitor.evaluate(node => node === document.querySelector('#monitor')), true);
  assert.equal(await page.locator('#scene canvas:visible').count(), 1);
  assert.equal(state.monitorCount, undefined);
  assert.equal(state.controlCount, undefined);
  assert.equal(await page.locator('#history tr').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('INVITADO fixture: joystick, sensor de escritorio, MediaPipe, micrófono, voz por texto, un gemelo, 390 px.');
}

async function expiry(browser) {
  const { context, page, state, errors } = await fixture(browser, 'USUARIO');
  await login(page);
  await page.locator('select#mode').selectOption('real');
  await value(page, 'control-wss', 'Catálogo WSS · 9 comandos · solo consulta');
  assert.equal(await page.locator('#arm').isDisabled(), true);
  assert.equal(await page.locator('#context #stop').isDisabled(), true);
  assert.deepEqual(state.orders, []);
  state.revoked = true;
  await page.waitForFunction(() => document.getElementById('socket').textContent === 'Conectado');
  monitorEvent(state);
  await page.waitForURL('**/index.html?sesion=expirada');
  assert.match(await page.locator('#message').innerText(), /Tu sesión terminó/);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('USUARIO fixture: control físico desarmado por defecto, expiración REST 401 y salida del tablero.');
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: [
      '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    ],
  });
  try {
    await launcher(browser);
    await admin(browser);
    await operator(browser);
    await expiry(browser);
    await guest(browser);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
