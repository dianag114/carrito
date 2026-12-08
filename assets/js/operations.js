import { api } from './api-client.js';
import { API_BASE } from './config.js';
import { monitorChannel, controlChannel } from './ws-client.js';
import { commandKeys, labels } from './command-catalog.js';
import { mountPractice } from './practices.js';
import { mountResources } from './resources.js';

const $ = id => document.getElementById(id);
const sameOrigin = location.origin === API_BASE;
const guest = new URLSearchParams(location.search).get('guest') === '1';
const guestCodes = new Set([1, 2, 3, 4, 9]);
const mounted = new Map();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let user, selected, twin, closeMonitor, monitorTimer, reconnectTimer, guestTimer;
let guestEnd = 0;
let method = 'manual';
let mode = 'demo';
let epoch = 0;
let connectionEpoch = 0;
let refreshing;
let refreshQueued = false;
let historicId = null;
let localLog = [];
let channel, commands = new Map(), activeOrder, stopOrder;
let armed = false;
let deviceReady = false;
let serverAllowsReal = false;
let lastSend = -Infinity;
let releaseLock;
let heldMotion;
let physicalDeadline;
let physicalNeedsStop = false;
let transition = false;

const telemetry = {
  method, mode, requested: '—', result: '—', confirmed: '—',
  unit: '—', api: '—', rds: '—', wss: '—',
};
const cells = {
  requested: 'requested', result: 'control-wss', confirmed: 'last',
  unit: 'monitored-unit', api: 'api-status', rds: 'db-status', wss: 'socket',
};

function update(values) {
  Object.assign(telemetry, values);
  for (const [key, id] of Object.entries(cells)) $(id).textContent = telemetry[key];
  mounted.get(method)?.update?.({ ...telemetry });
}

const notice = message => { $('notice').textContent = message; };
const resources = mountResources({ selected: () => selected, user: () => user, refresh: loadUnits });

function rows(target, items, fields) {
  $(target).replaceChildren(...items.map(item => {
    const row = document.createElement('tr');
    for (const key of fields) {
      const cell = row.insertCell();
      cell.textContent = item[key] ?? '—';
    }
    return row;
  }));
}

function eligible() {
  return sameOrigin && serverAllowsReal && selected && user?.rol === 'USUARIO' &&
    user.control_habilitado === true && user.unidades_control?.some(id => Number(id) === Number(selected.id_vehiculo));
}

function ready() {
  return eligible() && deviceReady && channel?.isReady() && commands.has(9) && !document.hidden;
}

function refreshControls() {
  $('mode').querySelector('[value=real]').disabled = !eligible();
  $('arm').hidden = mode !== 'real' || !eligible();
  $('arm').disabled = transition || (!armed && !ready()) || Boolean(stopOrder);
  $('arm').textContent = armed ? 'Deshabilitar órdenes reales' : 'Habilitar órdenes reales';
  $('mode-label').textContent = mode === 'demo' ? 'DEMO local' : armed ? 'REAL · habilitado' : 'REAL · desarmado';
  $('local-log-area').hidden = mode !== 'demo' || !localLog.length;
  $('stop').disabled = !selected;
}

function disarm() {
  armed = false;
  const unlock = releaseLock;
  releaseLock = undefined;
  if (unlock) {
    if (stopOrder) void stopOrder.finally(unlock);
    else unlock();
  }
  refreshControls();
}

async function health() {
  try {
    const report = await api.health();
    update({
      api: report.api === 'disponible' ? 'Disponible' : 'Sin verificar',
      rds: report.rds === 'conectado' ? 'Conectado' : 'Sin verificar',
    });
  } catch {
    update({ api: 'No disponible', rds: 'Sin verificar' });
  }
}

async function refreshMonitor(generation = epoch) {
  if (generation !== epoch || guest || !selected) return;
  if (refreshing === generation) {
    refreshQueued = true;
    return;
  }
  refreshing = generation;
  const id = selected.id_vehiculo;
  try {
    const [state, history] = await Promise.all([api.state(id), api.history(id)]);
    if (generation !== epoch) return;
    deviceReady = Number(state.conectado) === 1;
    if (!deviceReady && armed) emergencyStop();
    $('connected').textContent = deviceReady ? 'Conectado según backend' : 'Desconectado según backend';
    $('updated').textContent = state.fecha_actualizacion || 'Fecha sin reportar';
    rows('history', history.slice(0, 10), ['codigo', 'comando', 'fecha_hora', 'origen']);
    $('empty').textContent = history.length ? '' : 'Sin movimientos registrados';
    const acknowledgments = history
      .filter(item => item.origen === 'ESP8266_ACK' && Number.isSafeInteger(Number(item.id_historial)))
      .sort((a, b) => Number(a.id_historial) - Number(b.id_historial));
    const latest = acknowledgments.at(-1);
    if (latest) {
      update({ confirmed: latest.comando ?? labels[latest.codigo] });
      const id = Number(latest.id_historial);
      if (historicId !== null && id > historicId && mode === 'real' && Number(latest.codigo) <= 9) {
        $('reported').textContent = (latest.comando ?? labels[latest.codigo]) + ' · ESP8266_ACK';
        twin?.move(Number(latest.codigo), Number(latest.codigo) === 9 ? 0 : 200);
      }
      historicId = Math.max(historicId ?? 0, id);
    } else if (historicId === null) {
      historicId = 0;
    }
    refreshControls();
  } catch (error) {
    if (generation !== epoch) return;
    deviceReady = false;
    if (armed) emergencyStop();
    $('connected').textContent = 'Sin verificar';
    $('empty').textContent = error.message;
    if ([401, 403].includes(error.status)) {
      rows('history', [], []);
      update({ confirmed: '—' });
      closeMonitor?.();
      clearInterval(monitorTimer);
    }
    refreshControls();
  } finally {
    if (refreshing === generation) refreshing = undefined;
    if (generation === epoch && refreshQueued) {
      refreshQueued = false;
      void refreshMonitor(generation);
    }
  }
}

function monitor(generation) {
  if (generation !== epoch || !selected || guest || !sameOrigin) return;
  let delay = 1000;
  const connect = () => {
    closeMonitor = monitorChannel(selected.id_vehiculo, event => {
      if (generation !== epoch) return;
      if (event.tipo === 'conexion' || event.tipo === 'historial_actualizado') void refreshMonitor(generation);
      if (event.tipo === 'latido') update({ wss: 'Conectado' });
    }, state => {
      if (generation !== epoch) return;
      update({ wss: state });
      if (state === 'Conectado') delay = 1000;
      if (state === 'Desconectado') {
        reconnectTimer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15000);
      }
    });
  };
  connect();
}

function closeControl() {
  connectionEpoch += 1;
  clearTimeout(physicalDeadline);
  physicalNeedsStop = false;
  disarm();
  channel?.close();
  channel = undefined;
  commands = new Map();
}

async function connectControl() {
  if (mode !== 'real' || !eligible()) return;
  const current = ++connectionEpoch;
  const id = selected.id_vehiculo;
  try {
    const rest = await api.commands(id);
    if (current !== connectionEpoch) return;
    const socket = controlChannel(id, status => {
      if (channel !== socket) return;
      update({ result: status });
      if (status !== 'Conectado') {
        disarm();
        return;
      }
      socket.catalog().then(result => {
        if (channel !== socket) return;
        const remoteIds = new Set(result.comandos.map(item => Number(item.id_comando)));
        commands = new Map(rest.filter(item => Boolean(Number(item.activo)) && remoteIds.has(Number(item.id_comando)))
          .map(item => [Number(item.codigo), Number(item.id_comando)]));
        update({ result: 'Catálogo WSS · ' + commands.size + ' comandos' });
        refreshControls();
      }).catch(error => update({ result: error.message }));
    });
    channel = socket;
  } catch (error) {
    update({ result: error.message });
  }
}

async function sendPhysical(code, socket, commandId, csrf) {
  const current = connectionEpoch;
  const report = text => {
    if (current === connectionEpoch && socket === channel && (code === 9 || !stopOrder)) update({ result: text });
  };
  report('Solicitud WSS · ' + labels[code]);
  try {
    let result = await socket.order(commandId, csrf);
    const id = result.id;
    report(result.estado ?? 'Respuesta WSS recibida');
    for (let attempt = 0; id && ['ACEPTADO', 'ENVIADO'].includes(result.estado) && attempt < 15; attempt++) {
      await pause(220);
      if (current !== connectionEpoch || (code !== 9 && stopOrder)) return false;
      result = await socket.status(id);
      report(result.estado);
    }
    if (result.estado === 'CONFIRMADO' && result.confirmado === true) {
      if (current === connectionEpoch) void refreshMonitor();
      return true;
    }
    report('Sin confirmación del dispositivo · ' + (result.estado ?? 'sin estado'));
  } catch (error) {
    report(error.message);
  }
  return false;
}

function issueStop(force = false) {
  clearTimeout(physicalDeadline);
  if (stopOrder) return stopOrder;
  if ((!physicalNeedsStop && !force) || !armed || !channel?.isReady() || !commands.has(9)) return Promise.resolve(false);
  update({ requested: labels[9] });
  const connection = connectionEpoch;
  physicalNeedsStop = false;
  stopOrder = sendPhysical(9, channel, commands.get(9), user.csrf).then(confirmed => {
    if (!confirmed && connection === connectionEpoch) physicalNeedsStop = true;
    return confirmed;
  }).finally(() => {
    stopOrder = undefined;
    refreshControls();
  });
  return stopOrder;
}

function stopLocal() {
  clearInterval(heldMotion);
  heldMotion = undefined;
  twin?.stop();
}

function recordDemo(code, options = {}) {
  const duration = Math.max(120, Math.min(2500, options.duration ?? 420));
  update({ requested: labels[code], result: 'Evento de simulación local' });
  $('reported').textContent = labels[code] + ' · DEMO';
  twin?.move(code, duration, options.speed);
  if (options.hold && code <= 4) {
    heldMotion = setInterval(() => {
      if (!demoAllowed(code)) return stopLocal();
      twin?.move(code, duration, options.speed);
    }, duration - 35);
  }
  localLog = [{ comando: labels[code], hora: new Date().toLocaleTimeString('es-MX'), origen: method }, ...localLog].slice(0, 10);
  rows('local-log', localLog, ['comando', 'hora', 'origen']);
  refreshControls();
}

function demoAllowed(code) {
  return mode === 'demo' && Boolean(selected) && (!guest || (Date.now() < guestEnd && guestCodes.has(code)));
}

function requestStop(log = true) {
  stopLocal();
  if (mode === 'real') return issueStop(log);
  if (log && demoAllowed(9) && telemetry.requested !== labels[9]) recordDemo(9);
  return Promise.resolve(true);
}

function emergencyStop() {
  const result = requestStop(false);
  disarm();
  return result;
}

function dispatch(origin, key, options) {
  if (origin !== method || transition || document.hidden) return false;
  const code = commandKeys[origin][key];
  if (!code) return false;
  if (code === 9) {
    if (mode === 'demo' && !demoAllowed(code)) return false;
    void requestStop();
    return true;
  }
  stopLocal();
  if (demoAllowed(code)) {
    recordDemo(code, options);
    return true;
  }
  if (mode === 'demo') {
    update({ result: 'Esta orden no está disponible en la prueba de invitado.' });
    return false;
  }
  if (code > 9) {
    update({ result: 'Movimiento disponible en DEMO.' });
    return false;
  }
  if (!armed || !ready() || !commands.has(code) || activeOrder || stopOrder || performance.now() - lastSend < 350) {
    update({ result: 'Orden bloqueada. Verifica la habilitación y el catálogo.' });
    return false;
  }
  lastSend = performance.now();
  physicalNeedsStop = true;
  update({ requested: labels[code] });
  const connection = connectionEpoch;
  clearTimeout(physicalDeadline);
  physicalDeadline = setTimeout(() => {
    if (connection === connectionEpoch && armed) void issueStop();
  }, 750);
  activeOrder = sendPhysical(code, channel, commands.get(code), user.csrf).then(confirmed => {
    if (!confirmed && connection === connectionEpoch && armed) void emergencyStop();
  }).finally(() => { activeOrder = undefined; });
  return true;
}

function createBridge(name) {
  return {
    active: () => method === name && !transition,
    demo: () => demoAllowed(9),
    dispatch: (key, options) => dispatch(name, key, options),
    canPropose(key) {
      const code = commandKeys[name][key];
      return mode === 'demo' ? demoAllowed(code) : code <= 9 && commands.has(code);
    },
    stop: log => { if (method === name && !transition) void requestStop(log); },
    resetView: () => twin?.resetView(),
    status: () => ({ ...telemetry }),
    settings: () => $('context').scrollIntoView({ block: 'start' }),
  };
}

async function showMethod(next) {
  if (method !== next) {
    transition = true;
    void emergencyStop();
    mounted.get(method)?.deactivate();
    transition = false;
  }
  method = next;
  telemetry.method = next;
  $('practice-error').hidden = true;
  for (const tab of document.querySelectorAll('[data-method]')) {
    const active = tab.dataset.method === next;
    tab.setAttribute('aria-pressed', String(active));
    $('panel-' + tab.dataset.method).hidden = !active;
  }
  const panel = $('panel-' + next);
  if (!mounted.has(next) && !panel.dataset.loading) {
    panel.dataset.loading = 'true';
    try {
      const app = await mountPractice(next, panel, createBridge(next));
      mounted.set(next, app);
    } catch (error) {
      console.error(error);
      if (method === next) {
        $('practice-error').textContent = 'El panel no pudo cargarse: ' + error.message;
        $('practice-error').hidden = false;
      }
    } finally {
      delete panel.dataset.loading;
    }
  }
  update({});
}

async function selectUnit(unit) {
  const previous = ++epoch;
  transition = true;
  await emergencyStop();
  if (previous !== epoch) return;
  mounted.get(method)?.deactivate();
  closeControl();
  closeMonitor?.();
  clearInterval(monitorTimer);
  clearTimeout(reconnectTimer);
  selected = unit;
  historicId = null;
  localLog = [];
  deviceReady = false;
  refreshQueued = false;
  mode = $('mode').value = 'demo';
  update({ mode, unit: unit?.nombre ?? '—', requested: '—', confirmed: '—', result: '—',
    wss: guest ? 'DEMO local' : sameOrigin ? 'Conectando' : 'Disponible desde el servidor operativo' });
  $('connected').textContent = guest ? 'Simulación' : 'Sin verificar';
  $('updated').textContent = 'Sin consulta';
  $('reported').textContent = '—';
  $('empty').textContent = guest ? 'Sin historial físico en la exhibición' : 'Sin registros consultados';
  rows('history', [], []);
  rows('local-log', [], []);
  twin?.resetPose();
  transition = false;
  refreshControls();
  if (unit && !guest) {
    void refreshMonitor();
    monitor(epoch);
    monitorTimer = setInterval(() => { void refreshMonitor(); void health(); }, 12000);
    void resources.demos();
  }
}

async function loadUnits() {
  const data = await api.vehicles();
  const id = selected?.id_vehiculo;
  putUnits(data);
  if (user.rol === 'ADMINISTRADOR') rows('inventory', data, ['id_vehiculo', 'nombre', 'modelo', 'microcontrolador']);
  const unit = data.find(item => item.id_vehiculo === id) ?? data[0];
  if (unit) $('unit').value = unit.id_vehiculo;
  await selectUnit(unit);
}

let units = [];
function putUnits(data) {
  units = data;
  $('unit').replaceChildren(...data.map(unit => new Option(unit.nombre, unit.id_vehiculo)));
  $('unit').disabled = !data.length;
  $('mode').disabled = !data.length || guest;
}

async function init() {
  void showMethod('manual');
  void health();
  if (guest) {
    $('identity').textContent = 'INVITADO · exhibición virtual';
    $('catalog-area').hidden = false;
    guestEnd = Date.now() + 120000;
    try {
      const saved = Number(sessionStorage.getItem('vehiculo-iot:guest-end'));
      if (saved > 0) guestEnd = Math.min(guestEnd, saved);
      else sessionStorage.setItem('vehiculo-iot:guest-end', String(guestEnd));
    } catch { /* La prueba todavía caduca durante esta vista. */ }
    const catalog = await api.catalog().catch(() => null);
    const exhibition = catalog?.exhibicion?.length ? catalog.exhibicion : [{ id_vehiculo: 'local', nombre: 'Excavadora virtual 970 TOP' }];
    $('catalog').replaceChildren(...(catalog?.modelos ?? []).map(model => {
      const article = document.createElement('article');
      const title = document.createElement('h3');
      const description = document.createElement('p');
      title.textContent = model.nombre;
      description.textContent = model.descripcion ?? '';
      article.append(title, description);
      return article;
    }));
    if (!catalog) $('catalog').textContent = 'Catálogo temporalmente no disponible.';
    putUnits(exhibition);
    await selectUnit(exhibition[0]);
    notice('Exhibición virtual · 2 minutos de prueba');
    guestTimer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((guestEnd - Date.now()) / 1000));
      $('clock').textContent = 'DEMO local · ' + remaining + ' s';
      if (remaining) return;
      stopLocal();
      mounted.get(method)?.deactivate();
      clearInterval(guestTimer);
      notice('La prueba local ha finalizado.');
    }, 1000);
    return;
  }
  try {
    user = await api.me();
    if (!['ADMINISTRADOR', 'USUARIO'].includes(user.rol)) throw new Error('Rol sin acceso al tablero.');
    $('identity').textContent = user.nombre + ' · ' + user.rol;
    $('logout').hidden = false;
    $('admin').hidden = user.rol !== 'ADMINISTRADOR';
    $('demos-area').hidden = false;
    $('demos-title').textContent = user.rol === 'ADMINISTRADOR' ? 'Demostraciones comerciales' : 'Mis demostraciones';
    const configuration = await api.mode().catch(() => null);
    serverAllowsReal = configuration?.modo === 'REAL';
    await loadUnits();
    notice(eligible() ? 'Selecciona REAL para consultar el catálogo de control.' :
      'Simulación local disponible para las unidades de tu cuenta.');
  } catch (error) {
    if (error.status === 401) return location.replace('./index.html');
    notice(error.message);
    $('identity').textContent = 'Sesión no disponible';
  }
}

for (const tab of document.querySelectorAll('[data-method]')) {
  tab.onclick = () => { void showMethod(tab.dataset.method); };
}
$('unit').onchange = () => { void selectUnit(units.find(unit => String(unit.id_vehiculo) === $('unit').value)); };
$('mode').onchange = async () => {
  const next = $('mode').value;
  transition = true;
  await emergencyStop();
  mounted.get(method)?.deactivate();
  closeControl();
  mode = eligible() && next === 'real' ? 'real' : 'demo';
  $('mode').value = mode;
  transition = false;
  update({ mode, requested: '—', result: '—' });
  twin?.resetPose();
  refreshControls();
  void connectControl();
};
$('arm').onclick = () => {
  if (armed) return void emergencyStop();
  if (!ready()) return;
  if (!navigator.locks) {
    notice('El navegador no permite reservar el control de esta unidad.');
    return;
  }
  const id = selected.id_vehiculo;
  const current = connectionEpoch;
  void navigator.locks.request('vehiculo-iot-control-' + id, { ifAvailable: true }, lock => {
    if (!lock) return notice('Otra pestaña tiene el control de esta unidad.');
    if (current !== connectionEpoch || !ready() || armed || transition) return;
    return new Promise(resolve => {
      releaseLock = resolve;
      armed = true;
      refreshControls();
    });
  });
};
$('stop').onclick = () => {
  void requestStop();
  transition = true;
  mounted.get(method)?.deactivate();
  transition = false;
  disarm();
};
$('reset-pose').onclick = () => twin?.resetView();
$('logout').onclick = async () => {
  transition = true;
  await emergencyStop();
  mounted.get(method)?.deactivate();
  closeControl();
  try {
    await api.logout();
    location.assign('./index.html');
  } catch (error) {
    transition = false;
    notice(error.message);
  }
};

function suspend() {
  void emergencyStop();
  transition = true;
  mounted.get(method)?.deactivate();
  transition = false;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); });
window.addEventListener('blur', () => {
  if (armed || heldMotion) suspend();
});
window.addEventListener('offline', suspend);
window.addEventListener('pagehide', event => {
  suspend();
  if (event.persisted) return;
  clearTimeout(reconnectTimer);
  clearInterval(monitorTimer);
  clearInterval(guestTimer);
  closeMonitor?.();
  twin?.dispose();
});

import('./twin-motion.js').then(module => {
  twin = module.mountTwin($('scene'));
  $('fallback').hidden = true;
}).catch(error => {
  console.error(error);
  $('pose').textContent = 'Referencia estática · WebGL no disponible';
});
void init();
