import {API_BASE,endpoints} from '../../../assets/js/config.js';

export function secureUrl(input, protocol) {
  try {
    const url = new URL(input.trim());
    if (url.protocol === protocol && !url.username && !url.password && !url.hash) return url;
  } catch {
    // The same message covers malformed and insecure URLs.
  }
  throw new Error(`Ingresa una URL ${protocol.slice(0, -1).toUpperCase()} válida y sin credenciales.`);
}

export function createApiClient(baseAddress, token, fetcher = fetch) {
  const base = secureUrl(baseAddress, 'https:');
  if (location.origin !== API_BASE || base.origin !== API_BASE || base.pathname !== '/' || token) throw new Error('Usa el dominio central y la sesión del navegador, sin token manual.');
  if (base.search) throw new Error('La URL de la API debe ir sin parámetros.');
  base.pathname = base.pathname.replace(/\/*$/, '/');

  async function get(path, signal) {
    const headers = { Accept: 'application/json' };
    
    const deadline = AbortSignal.timeout(6500);
    const response = await fetcher(new URL(path, base), {
      method: 'GET',
      headers,
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    const data = await response.json().catch(() => null);
    return { status: response.status, ok: response.ok, data };
  }

  return {
    health: (signal) => get('health', signal),
    vehicles: (signal) => get('api/vehiculos', signal),
    commands: (id, signal) => get(`api/vehiculos/${encodeURIComponent(id)}/comandos`, signal),
    demos: (id, signal) => get(`api/vehiculos/${encodeURIComponent(id)}/demos`, signal),
  };
}

export function healthLabels(result) {
  if (result.ok && result.data?.api === 'disponible') {
    return { api: 'Disponible', db: result.data.rds === 'conectado' ? 'Conectado' : 'Sin verificar' };
  }
  if (result.status === 503 && result.data?.detail === 'No fue posible conectar con la base de datos') {
    return { api: 'Respondió · HTTP 503', db: 'Sin conexión' };
  }
  return { api: `Respondió · HTTP ${result.status}`, db: 'Sin verificar' };
}

export function vehicleEvent(raw, id) {
  try {
    const payload = JSON.parse(raw);
    return String(payload?.id_vehiculo ?? payload?.vehiculo) === String(id) ? payload : null;
  } catch {
    return null;
  }
}

export function watchSocket(address, vehicleId, setStatus, receive) {
  const url = secureUrl(endpoints.monitor(vehicleId), 'wss:');
  if (location.origin !== API_BASE) throw new Error('Se requiere el dominio central');
  let closed = false;
  let socket;
  let retry;
  let timeout;
  let reconnectDelay = 1000;

  function connect() {
    setStatus('Conectando…');
    socket = new WebSocket(url);
    timeout = setTimeout(() => socket.close(), 9000);
    socket.addEventListener('open', () => {
      clearTimeout(timeout);
      reconnectDelay = 1000;
      if (!closed) setStatus('Conectado');
    });
    socket.addEventListener('message', ({ data }) => {
      const event = vehicleEvent(data, vehicleId);
      if (!closed && event) receive(event);
    });
    socket.addEventListener('close', () => {
      clearTimeout(timeout);
      if (closed) return;
      setStatus('Desconectado · reintentando');
      retry = setTimeout(connect, reconnectDelay);
      reconnectDelay = Math.min(16000, reconnectDelay * 2);
    });
  }

  connect();
  return () => {
    closed = true;
    clearTimeout(timeout);
    clearTimeout(retry);
    socket.close();
  };
}
