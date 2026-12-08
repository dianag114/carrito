import {secureUrl} from "./api-client.js";

export function connectSocket(config, token, handlers, {
  open = url => new WebSocket(url), schedule = setTimeout, cancel = clearTimeout
} = {}) {
  const url = secureUrl(config.wss.replaceAll("{vehicleId}", encodeURIComponent(config.vehicleId)), "wss:");
  if (config.wsTokenField && !token) throw new Error("La sesión WSS requiere un token temporal.");
  const socket = open(url);
  let ready = false;
  let closed = false;
  const timer = schedule(() => finish("Tiempo de conexión o autenticación agotado"), 5000);

  function finish(reason) {
    if (closed) return;
    closed = true;
    cancel(timer);
    if (socket.readyState < 2) socket.close();
    if (reason) handlers.down(reason);
  }

  function confirm() {
    ready = true;
    cancel(timer);
    handlers.ready();
  }

  socket.addEventListener("open", () => {
    if (closed) return;
    if (!config.wsReadyField) return confirm();
    if (config.wsAuthMessage) {
      const message = {...config.wsAuthMessage};
      if (config.wsTokenField) message[config.wsTokenField] = token;
      try {
        socket.send(JSON.stringify(message));
      } catch {
        finish("No se pudo autenticar la sesión WSS");
      }
    }
  });
  socket.addEventListener("message", event => {
    if (closed || typeof event.data !== "string") return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!message || typeof message !== "object") return;
    if (!ready) {
      if (Object.hasOwn(message, config.wsReadyField) && String(message[config.wsReadyField]) === config.wsReadyValue) confirm();
      return;
    }
    handlers.message(message);
  });
  socket.addEventListener("error", () => finish("Falló el transporte WSS"));
  socket.addEventListener("close", event => finish("WSS cerrado (" + event.code + ")"));

  return {close: () => finish()};
}
