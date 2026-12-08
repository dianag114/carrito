import { commands, groups, sequences } from './config.js';
import { createJoystick } from './joystick.js';
import { createController } from './controller.js';
import { createSimulator, createMusic, motionDuration } from './simulator.js';
import { createApiClient, healthLabels, secureUrl, watchSocket } from './connection.js';

import {API_BASE, endpoints} from '../../../assets/js/config.js';
import {api as centralApi} from '../../../assets/js/api-client.js';
import {controlChannel} from '../../../assets/js/ws-client.js';

import { practiceDOM } from '../../../assets/js/practice-dom.js';

export function mount(root = globalThis.document, bridge = null) {
const { document, window, icons } = practiceDOM(root, bridge);
let control;
const element = (id) => document.getElementById(id);
const show = (id, text) => { element(id).textContent = text; };
const dialog = element('settings-dialog');
const buttons = new Map();
const simulator = bridge ? { stop() {}, reset: bridge.resetView, setAccessories() {} } : createSimulator(element('simulator'));
const music = createMusic();
const accessories = { power: true, speed: 1, light: false, music: false };
const displayTime = new Intl.DateTimeFormat('es-MX', { timeStyle: 'medium' });
const initialFeedback = 'Elige un movimiento para probar el control.';
let readOnly = false;
let closeSocket;
let restRequest;
let catalogRequest;
let healthTimer;
let api;
let vehicles = [];

function feedback(text, error = false, id = 'feedback') {
  show(id, text);
  element(id).dataset.error = error;
}

function populateOptions(select, options, fallback) {
  select.replaceChildren(...(options.length
    ? options.map(({ value, label }) => new Option(label, value))
    : [new Option(fallback, '')]));
}

function renderControls() {
  const demo = controller.isDemoRunning();
  const motorDisabled = demo || !accessories.power || readOnly;
  const sequenceAvailable = availableSequence();
  for (const [command, button] of buttons) {
    button.disabled = readOnly || (command === 'power' ? false : motorDisabled);
    if (!bridge || button.disabled) continue;
    if (command === 'demo') button.disabled = !sequenceAvailable;
    else if (['speed', 'light', 'music'].includes(command)) button.disabled = !bridge.demo();
    else if (command !== 'power') button.disabled = !bridge.canPropose(command);
  }
  for (const command of ['power', 'light', 'music']) {
    buttons.get(command).setAttribute('aria-pressed', String(accessories[command]));
  }
  buttons.get('power').lastElementChild.textContent = accessories.power ? 'Encendido' : 'Apagado';
  buttons.get('speed').lastElementChild.textContent = `Velocidad ${accessories.speed * 100}%`;
  element('start-demo').disabled = motorDisabled || !sequenceAvailable;
  element('demo-list').disabled = demo || readOnly;
  element('cancel-demo').disabled = !demo || readOnly;
  element('stop').disabled = readOnly;
  element('reset-sim').disabled = readOnly;
  const availableDirections = !bridge || groups['motion-buttons'].some(command => bridge.canPropose(command));
  joystick.enable(!motorDisabled && availableDirections);
}

function noteCommand(command) {
  show('requested', commands[command].label);
  show('http-result', bridge ? bridge.status().result : 'Simulación local');
  feedback(`${commands[command].label} · ${displayTime.format(new Date())}`);
  renderControls();
}

function apply(command, options) {
  if (command === 'power') {
    accessories.power = !accessories.power;
    if (!accessories.power) bridge?.stop();
    if (!accessories.power) {
      accessories.music = false;
      music.stop();
    }
  } else if (command === 'speed') {
    accessories.speed = accessories.speed === 1 ? .5 : 1;
  } else if (command === 'light') {
    accessories.light = !accessories.light;
  } else if (command === 'music') {
    if (accessories.music) {
      music.stop();
      accessories.music = false;
    } else {
      accessories.music = music.start();
      if (!accessories.music) {
        feedback('Este navegador no ofrece reproducción de audio.', true);
        return false;
      }
    }
  } else {
    if (bridge) return bridge.dispatch(command, { ...options, speed: accessories.speed });
    simulator.run(command, { ...options, speed: accessories.speed });
  }
  if (bridge) bridge.setLights(accessories.power && accessories.light);
  else simulator.setAccessories(accessories);
  return true;
}

function changeDemo(status, sequence, index) {
  const labels = {
    started: 'DEMO en ejecución',
    cancelled: 'DEMO cancelada',
    completed: 'DEMO finalizada',
  };
  show('demo-status', status === 'step' ? `${sequence.name} · Paso ${index} de ${sequence.steps.length}` : labels[status]);
  renderControls();
}

const controller = createController({ apply, halt: simulator.stop, onCommand: noteCommand, onDemo: changeDemo });
const joystick = createJoystick(element('joystick'), element('knob'), (command) => {
  if (command) {
    show('stick-state', commands[command].label);
    controller.run(command, { hold: true });
  } else {
    stopLocal();
  }
});

function stopLocal() {
  if (readOnly) return;
  joystick.reset(false);
  show('stick-state', 'Neutral');
  controller.stop();
  bridge?.stop();
}

function availableSequence() {
  const sequence = sequences.find(({ id }) => id === element('demo-list').value);
  if (!sequence || (bridge && (!bridge.demo() || !sequence.steps.every(([command]) => bridge.canPropose(command))))) return null;
  return sequence;
}

function startDemo() {
  if (readOnly || !accessories.power) return;
  const sequence = availableSequence();
  if (!sequence) return;
  joystick.reset(false);
  show('stick-state', 'Neutral');
  controller.startDemo(sequence);
}

function handleButton(command) {
  if (command === 'demo') {
    startDemo();
    return;
  }
  if (command === 'power' && controller.isDemoRunning()) stopLocal();
  joystick.reset(false);
  show('stick-state', 'Neutral');
  controller.run(command, { duration: motionDuration[command] });
}

for (const [id, list] of Object.entries(groups)) {
  for (const command of list) {
    const { icon, label } = commands[command];
    const button = document.createElement('button');
    const iconElement = document.createElement('i');
    const caption = document.createElement('span');
    button.type = 'button';
    button.className = 'control-button';
    button.dataset.command = command;
    iconElement.dataset.lucide = icon;
    caption.textContent = label;
    button.append(iconElement, caption);
    button.addEventListener('click', () => handleButton(command));
    element(id).append(button);
    buttons.set(command, button);
  }
}

function loadLocalDemoList() {
  populateOptions(element('demo-list'), sequences.map(({ id, name }) => ({ value: id, label: name })));
}

function resetConnection() {
  restRequest?.abort();
  clearTimeout(healthTimer);
  catalogRequest?.abort();
  closeSocket?.();
  control?.close(); control = null;
  closeSocket = null;
  show('ws-state', 'Desconectado');
  show('ws-result', '—');
}

function setMode(isRemote) {
  if (isRemote && !readOnly) {
    stopLocal();
    music.stop();
    accessories.music = false;
  }
  readOnly = isRemote;
  element('mode').dataset.remote = isRemote;
  element('mode').lastElementChild.textContent = isRemote ? 'AWS · Solo consulta' : 'Simulación local';
  show('requested', '—');
  show('http-result', '—');
  show('demo-status', isRemote ? 'Ejecución pendiente de validar con AWS.' : 'Sin DEMO en ejecución');
  show('demo-context', isRemote ? 'Catálogo DEMO del vehículo seleccionado.' : 'Secuencias de práctica para la excavadora virtual.');
  feedback(isRemote ? 'Consulta AWS activa. Las órdenes físicas requieren validación del dispositivo; el simulador local permanece separado.' : initialFeedback);
  renderControls();
}

function renderHealth(result, fallback) {
  const labels = result ? healthLabels(result) : {
    api: fallback ? `Respondió · HTTP ${fallback.status}` : 'Sin respuesta HTTPS',
    db: 'Sin verificar',
  };
  show('api-state', labels.api);
  show('db-state', labels.db);
  show('http-result', result ? `Consulta /health · HTTP ${result.status}` : 'Consulta /health sin respuesta');
}

function scheduleHealth(client, signal) {
  healthTimer = setTimeout(async () => {
    show('api-state', 'Consultando…');
    try {
      const result = await client.health(signal);
      if (!signal.aborted) renderHealth(result);
    } catch {
      if (!signal.aborted) renderHealth(null);
    }
    if (!signal.aborted) scheduleHealth(client, signal);
  }, 30000);
}

async function loadVehicle() {
  catalogRequest?.abort();
  closeSocket?.();
  closeSocket = null;
  show('ws-state', 'Desconectado');
  show('ws-result', '—');
  const chosen = vehicles.find(({ id }) => id === element('vehicle-select').value);
  element('connect-ws').disabled = !chosen;
  if (!chosen) return;
  show('vehicle', `${chosen.name} · ID ${chosen.id}`);
  populateOptions(element('demo-list'), [], 'Consultando DEMO…');

  const request = new AbortController();
  catalogRequest = request;
  const [commandsResult, demosResult] = await Promise.allSettled([
    api.commands(chosen.id, request.signal),
    api.demos(chosen.id, request.signal),
  ]);
  if (request.signal.aborted) return;
  const catalog = commandsResult.value?.data;
  const demos = demosResult.value?.data;
  const options = Array.isArray(demos) ? demos
    .filter((demo) => demo?.id_demo != null && demo.nombre)
    .map((demo) => ({ value: String(demo.id_demo), label: demo.nombre })) : [];
  populateOptions(element('demo-list'), options, Array.isArray(demos) ? 'Sin secuencias DEMO' : 'Catálogo DEMO sin verificar');
  const commandMessage = Array.isArray(catalog) ? `${catalog.length} comandos del catálogo` : 'Catálogo de comandos sin verificar';
  feedback(`Vehículo ${chosen.id}. ${commandMessage}. Usa su URL WSS para escuchar los eventos.`, false, 'remote-feedback');
}

element('settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (bridge) return;
  try {
    api = createApiClient(element('api-url').value, element('token').value.trim());
  } catch (error) {
    feedback(error.message, true, 'remote-feedback');
    return;
  }
  element('token').value = '';
  resetConnection();
  setMode(true);
  vehicles = [];
  show('api-state', 'Consultando…');
  show('db-state', 'Sin verificar');
  show('vehicle', 'Consultando catálogo AWS');
  populateOptions(element('demo-list'), [], 'Pendiente de consulta');
  populateOptions(element('vehicle-select'), [], 'Consultando…');
  element('vehicle-select').disabled = true;
  element('connect-ws').disabled = true;
  feedback('Consultando salud de la API y catálogo…', false, 'remote-feedback');
  const request = new AbortController();
  restRequest = request;
  const [health, catalog] = await Promise.allSettled([api.health(request.signal), api.vehicles(request.signal)]);
  if (request.signal.aborted) return;

  renderHealth(health.value, catalog.value);
  scheduleHealth(api, request.signal);
  const data = catalog.value?.data;
  vehicles = Array.isArray(data) ? data
    .filter((vehicle) => /^\d+$/.test(String(vehicle?.id_vehiculo)))
    .map((vehicle) => ({ id: String(vehicle.id_vehiculo), name: vehicle.nombre ?? `Vehículo ${vehicle.id_vehiculo}` })) : [];
  populateOptions(element('vehicle-select'), vehicles.map(({ id, name }) => ({ value: id, label: `${name} · ID ${id}` })), 'Sin vehículos disponibles');
  element('vehicle-select').disabled = !vehicles.length;
  if (vehicles.length) {
    loadVehicle();
  } else {
    show('vehicle', 'Sin vehículo validado en AWS');
    feedback('No se pudo cargar el catálogo de vehículos. Revisa la URL, los permisos del navegador y el acceso a la API.', true, 'remote-feedback');
  }
});

element('connect-ws').addEventListener('click', () => {
  if (bridge) return;
  const id = element('vehicle-select').value;
  if (!id) return;
  try {
    const url = secureUrl(element('ws-url').value, 'wss:');
    closeSocket?.();
    show('ws-result', '—');
    closeSocket = watchSocket(url.href, id, (status) => show('ws-state', status), (event) => {
      const command = event.comando ?? event.datos?.comando ?? event.tipo ?? 'Evento';
      const time = new Date(event.timestamp ?? event.datos?.timestamp ?? Date.now());
      const stamp = Number.isNaN(time.getTime()) ? '' : ` · ${displayTime.format(time)}`;
      show('ws-result', `${String(command).slice(0, 90)}${stamp}`);
    });
    feedback('Escuchando los eventos del vehículo seleccionado.', false, 'remote-feedback');
    centralApi.me().then(user=>{
      if(!readOnly || element('vehicle-select').value!==id || !user.unidades_control?.includes(Number(id)))return;
      control?.close();
      const channel=controlChannel(id, status=>{
        if(control!==channel)return;
        if(status==='Conectado')channel.catalog().then(result=>{
          if(control===channel)feedback('Control WSS: '+result.comandos.length+' comandos autorizados. Movimiento físico aún no habilitado en esta interfaz.',false,'remote-feedback');
        }).catch(error=>feedback(error.message,true,'remote-feedback'));
      });
      control=channel;
    }).catch(error=>feedback(error.message,true,'remote-feedback'));
  } catch (error) {
    feedback(error.message, true, 'remote-feedback');
  }
});

element('return-local').addEventListener('click', () => {
  resetConnection();
  api = null;
  vehicles = [];
  element('token').value = '';
  show('vehicle', 'Excavadora de práctica');
  show('api-state', 'Sin verificar');
  show('db-state', 'Sin verificar');
  element('vehicle-select').disabled = true;
  populateOptions(element('vehicle-select'), [], 'Primero consulta el catálogo');
  element('connect-ws').disabled = true;
  feedback('Usa los datos del servicio AWS de la práctica.', false, 'remote-feedback');
  loadLocalDemoList();
  setMode(false);
  dialog.close();
});

element('vehicle-select').addEventListener('change', loadVehicle);
element('open-settings').addEventListener('click', () => {
  if (!readOnly) stopLocal();
  if (bridge) bridge.settings();
  else dialog.showModal();
});
element('close-settings').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => { element('token').value = ''; });
element('stop').addEventListener('click', stopLocal);
element('cancel-demo').addEventListener('click', stopLocal);
element('start-demo').addEventListener('click', startDemo);
element('demo-list').addEventListener('change', renderControls);
element('reset-sim').addEventListener('click', () => {
  stopLocal();
  simulator.reset();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !dialog.open && !event.repeat) stopLocal();
});
window.addEventListener('blur', () => {
  if (!readOnly) stopLocal();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !readOnly) stopLocal();
});

element('extra-wrap').hidden = false;
if (bridge) {
  for (const [key, label, icon] of [
    ['raise', 'Subir brazo', 'chevrons-up'], ['lower', 'Bajar brazo', 'chevrons-down'],
    ['openBucket', 'Abrir pala', 'move-up-right'], ['closeBucket', 'Cerrar pala', 'move-down-left'],
  ]) {
    commands[key] = { label, icon };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'control-button';
    const mark = document.createElement('i');
    mark.dataset.lucide = icon;
    button.append(mark, document.createElement('span'));
    button.lastElementChild.textContent = label;
    button.onclick = () => controller.run(key, { duration: 400 });
    element('extra-buttons').append(button);
    buttons.set(key, button);
  }
}
loadLocalDemoList();
renderControls();
icons();
element('api-url').value=API_BASE;
element('ws-url').value=endpoints.monitor(1);
element('token').disabled=true;
if(!bridge && location.origin===API_BASE){
 centralApi.me().then(()=>element('settings-form').requestSubmit()).catch(()=>feedback('Inicia sesión en el panel para consultar AWS.',true,'remote-feedback'));
}
window.addEventListener('pagehide',resetConnection);


return {
  deactivate() {
    if (dialog.open) dialog.close();
    stopLocal();
    music.stop();
    accessories.music = false;
    accessories.light = false;
    bridge?.setLights(false);
    renderControls();
  },
  update(status) {
    element('mode').lastElementChild.textContent = status.mode === 'real' ? 'Control real' : 'Simulación local';
    renderControls();
    show('vehicle', status.unit);
    show('api-state', status.api);
    show('db-state', status.rds);
    show('ws-state', status.wss);
    if (status.method === 'manual') {
      show('http-result', status.result);
      show('ws-result', status.confirmed);
    }
  },
};
}

if (!new URL(import.meta.url).searchParams.has("embedded")) mount();
