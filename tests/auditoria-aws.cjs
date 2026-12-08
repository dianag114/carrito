'use strict';

const { randomUUID } = require('node:crypto');
const { request } = require('playwright-core');

const origin = 'https://vehiculoo-iot.duckdns.org';
const timeout = 8000;

class AuditFailure extends Error {}
const safeError = error => error instanceof AuditFailure ? error.message : 'Falló el transporte o el entorno de pruebas';

function requireCheck(condition, label) {
  if (!condition) throw new AuditFailure(label);
}

function httpSession(baseURL, extraHTTPHeaders) {
  const proxyUrl = process.env.https_proxy || process.env.HTTPS_PROXY;
  let proxy;
  if (proxyUrl) {
    const url = new URL(proxyUrl);
    proxy = {
      server: url.origin,
      username: url.username ? decodeURIComponent(url.username) : undefined,
      password: url.password ? decodeURIComponent(url.password) : undefined,
      bypass: process.env.no_proxy || process.env.NO_PROXY,
    };
  }
  return request.newContext({ baseURL, timeout, proxy, extraHTTPHeaders });
}

async function checkHttp(session, method, path, status, data, headers) {
  let response;
  try { response = await session.fetch(path, { method, data, headers, maxRedirects: 0 }); }
  catch { throw new AuditFailure('Falló el transporte HTTP para ' + method + ' ' + path); }
  requireCheck(response.status() === status, method + ' ' + path + ' devolvió ' + response.status());
  if (status >= 400 || status === 204 || status === 205) return null;
  try { return await response.json(); }
  catch { throw new AuditFailure(method + ' ' + path + ' devolvió JSON inválido'); }
}

function catalogIds(items, label) {
  requireCheck(Array.isArray(items) && items.length > 0, label + ' sin comandos');
  const ids = items.map(item => Number(item?.id_comando));
  requireCheck(ids.every(id => Number.isSafeInteger(id) && id > 0), label + ' con ID de comando inválido');
  requireCheck(new Set(ids).size === ids.length, label + ' con ID de comando repetido');
  return ids.sort((a, b) => a - b);
}

function socketUrl(baseURL, type, unit) {
  const url = new URL('/ws/' + type + '/' + unit, baseURL);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url;
}

async function socketCookies(session, url) {
  const host = url.hostname;
  const now = Date.now() / 1000;
  // El almacenamiento de Playwright permanece en memoria y se libera al cerrar la sesión.
  const { cookies } = await session.storageState();
  return cookies.filter(cookie => {
    const domain = cookie.domain.replace(/^\./, '');
    const matchesDomain = host === domain || (cookie.domain.startsWith('.') && host.endsWith('.' + domain));
    const matchesPath = url.pathname === cookie.path ||
      url.pathname.startsWith(cookie.path.endsWith('/') ? cookie.path : cookie.path + '/');
    return matchesDomain && matchesPath && (!cookie.secure || url.protocol === 'wss:') &&
      (cookie.expires === -1 || cookie.expires > now);
  }).sort((a, b) => b.path.length - a.path.length);
}

async function readSocket(session, baseURL, type, unit, WebSocketClient) {
  const url = socketUrl(baseURL, type, unit);
  const cookies = await socketCookies(session, url);
  requireCheck(cookies.some(cookie => cookie.httpOnly && (url.protocol === 'ws:' || cookie.secure)),
    'WSS ' + type + ' sin cookie de sesión aplicable');
  const requestId = randomUUID();
  const socket = new WebSocketClient(url.href, {
    headers: {
      Origin: baseURL,
      Cookie: cookies.map(cookie => cookie.name + '=' + cookie.value).join('; '),
    },
  });
  try {
    return await new Promise((resolve, reject) => {
      const finish = (result, error) => {
        clearTimeout(timer);
        socket.removeEventListener('open', onOpen);
        socket.removeEventListener('message', onMessage);
        socket.removeEventListener('error', onFailure);
        socket.removeEventListener('close', onFailure);
        if (error) reject(error);
        else resolve(result);
      };
      const onFailure = () => finish(null, new AuditFailure('WSS ' + type + ' cerró antes de completar la lectura'));
      const onOpen = () => {
        if (type === 'monitoreo') finish('conexión autenticada');
        else {
          try { socket.send(JSON.stringify({ tipo: 'catalogo', request_id: requestId })); }
          catch { onFailure(); }
        }
      };
      const onMessage = event => {
        let reply;
        try { reply = JSON.parse(event.data); }
        catch { return; }
        if (reply?.request_id !== requestId) return;
        if (!Array.isArray(reply.comandos)) {
          finish(null, new AuditFailure('WSS control no devolvió el catálogo solicitado'));
          return;
        }
        finish(reply.comandos);
      };
      const timer = setTimeout(() => finish(null, new AuditFailure('WSS ' + type + ' excedió el tiempo de espera')), timeout);
      socket.addEventListener('open', onOpen);
      socket.addEventListener('message', onMessage);
      socket.addEventListener('error', onFailure);
      socket.addEventListener('close', onFailure);
    });
  } finally {
    if (socket.readyState <= 1) socket.close();
  }
}

async function auditRole({ baseURL, account, role, report, WebSocketClient }) {
  const session = await httpSession(baseURL, { Origin: baseURL });
  let authenticated = false;
  let csrf;
  try {
    await checkHttp(session, 'POST', '/api/auth/login', 200, account);
    authenticated = true;
    const profile = await checkHttp(session, 'GET', '/api/me', 200);
    csrf = profile?.csrf;
    requireCheck(profile?.rol === role, 'La cuenta no tiene el rol esperado');
    requireCheck(typeof csrf === 'string' && csrf.length > 0, 'La sesión no devolvió CSRF');
    report(role, 'Inicio de sesión y consulta de identidad');
    const units = await checkHttp(session, 'GET', '/api/vehiculos', 200);
    requireCheck(Array.isArray(units), 'Formato inesperado de /api/vehiculos');
    report(role, 'Unidades autorizadas: ' + units.length);
    if (role === 'USUARIO') {
      const preferred = units.find(item => Array.isArray(profile.unidades_control) &&
        profile.unidades_control.some(id => Number(id) === Number(item?.id_vehiculo))) ?? units[0];
      const unit = Number(preferred?.id_vehiculo);
      requireCheck(Number.isSafeInteger(unit) && unit > 0, 'La cuenta no tiene una unidad válida para la auditoría');
      const prefix = '/api/vehiculos/' + unit;
      const [catalog, , history, demos] = await Promise.all([
        checkHttp(session, 'GET', prefix + '/comandos', 200),
        checkHttp(session, 'GET', prefix + '/estado', 200),
        checkHttp(session, 'GET', prefix + '/historial?limite=10', 200),
        checkHttp(session, 'GET', prefix + '/demos', 200),
      ]);
      requireCheck(Array.isArray(history) && Array.isArray(demos), 'Formato inesperado de historial o demos');
      const ids = catalogIds(catalog, 'REST');
      report(role, 'Catálogo REST, estado, historial y demos: ' + ids.length + ' comandos');
      await readSocket(session, baseURL, 'monitoreo', unit, WebSocketClient);
      report(role, 'WSS monitoreo: conexión autenticada');
      if (profile.unidades_control?.some(id => Number(id) === unit)) {
        const wsCatalog = await readSocket(session, baseURL, 'control', unit, WebSocketClient);
        const wsIds = catalogIds(wsCatalog, 'WSS');
        const enabled = catalog.filter(item => Number(item.activo) === 1)
          .map(item => Number(item.id_comando));
        requireCheck(enabled.length > 0 && enabled.every(id => wsIds.includes(id)),
          'El catálogo WSS no incluye todos los comandos activos de REST');
        report(role, 'WSS control: catálogo de solo lectura y comandos activos coincidentes');
      } else {
        report(role, 'WSS control bloqueado: la cuenta no tiene permiso de control');
        return false;
      }
    }
    return true;
  } finally {
    try {
      if (authenticated && csrf) {
        const logout = await session.post('/api/auth/logout', {
          headers: { 'X-CSRF-Token': csrf }, maxRedirects: 0,
        });
        requireCheck([200, 204, 205].includes(logout.status()), 'POST /api/auth/logout devolvió ' + logout.status());
        await checkHttp(session, 'GET', '/api/me', 401);
        report(role, 'Cierre de sesión confirmado por REST');
      }
    } finally {
      await session.dispose();
    }
  }
}

async function audit({ baseURL = origin, accounts = {}, report = console.log, WebSocketClient = WebSocket } = {}) {
  const session = await httpSession(baseURL);
  try {
    const [health, catalog] = await Promise.all([
      checkHttp(session, 'GET', '/health', 200),
      checkHttp(session, 'GET', '/api/catalogo', 200),
      checkHttp(session, 'GET', '/api/me', 401),
      checkHttp(session, 'GET', '/api/vehiculos', 401),
    ]);
    requireCheck(health?.api === 'disponible' && health?.rds === 'conectado', 'FastAPI o RDS no confirmaron disponibilidad');
    requireCheck(Array.isArray(catalog?.modelos) && Array.isArray(catalog?.exhibicion), 'Formato inesperado de catálogo');
    report('Público', 'FastAPI y RDS disponibles. Catálogo válido. Identidad y vehículos requieren sesión');
  } finally {
    await session.dispose();
  }

  let completed = true;
  for (const role of ['ADMINISTRADOR', 'USUARIO']) {
    const account = accounts[role];
    if (!account?.email || !account?.password) {
      report(role, 'Bloqueado: faltan variables protegidas de la cuenta de prueba');
      completed = false;
      continue;
    }
    try {
      completed = (await auditRole({ baseURL, account, role, report, WebSocketClient })) && completed;
    } catch (error) {
      report(role, safeError(error));
      completed = false;
    }
  }
  return completed;
}

if (require.main === module) {
  const account = suffix => ({
    email: process.env['IOT_' + suffix + '_EMAIL'],
    password: process.env['IOT_' + suffix + '_PASSWORD'],
  });
  audit({ accounts: { ADMINISTRADOR: account('ADMIN'), USUARIO: account('USER') } })
    .then(completed => { if (!completed) process.exitCode = 2; })
    .catch(error => {
      // El transporte puede incluir encabezados o cuerpos en sus errores.
      console.error(safeError(error));
      process.exitCode = 1;
    });
}

module.exports = { audit };
