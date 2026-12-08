export function createUI(document = globalThis.document) {
const byId = id => document.getElementById(id);
function write(id, text) {
  const element = byId(id);
  if (element.textContent !== text) element.textContent = text;
}

function log(message) {
  const row = document.createElement("li");
  row.textContent = new Date().toLocaleTimeString() + " · " + message;
  const list = byId("log");
  list.prepend(row);
  while (list.children.length > 40) list.lastElementChild.remove();
}

const fields = [
  ["α · Giro Z", "alpha", "°"], ["β · Inclinación X", "beta", "°"], ["γ · Inclinación Y", "gamma", "°"],
  ["Aceleración X", "x", " m/s²"], ["Aceleración Y", "y", " m/s²"], ["Aceleración Z", "z", " m/s²"],
  ["Con gravedad X", "gx", " m/s²"], ["Con gravedad Y", "gy", " m/s²"], ["Con gravedad Z", "gz", " m/s²"]
];

function icon(name) {
  const element = document.createElement("i");
  element.dataset.lucide = name;
  element.setAttribute("aria-hidden", "true");
  return element;
}

function initReadings() {
  for (const [name, key] of fields) {
    const group = document.createElement("div");
    const caption = document.createElement("dt");
    const reading = document.createElement("dd");
    caption.textContent = name;
    reading.id = "reading-" + key;
    reading.textContent = "—";
    group.append(caption, reading);
    byId("readings").append(group);
  }
}

function showReadings(sample, motion, filtered) {
  const gravity = motion?.gravity;
  const values = {...sample, ...motion?.linear, gx: gravity?.x, gy: gravity?.y, gz: gravity?.z};
  for (const [, key, unit] of fields) {
    const value = values[key];
    write("reading-" + key, Number.isFinite(value) ? value.toFixed(1) + unit : "—");
  }
  byId("dial").style.transform = "rotate(" + (filtered?.alpha ?? 0) + "deg)";
  byId("phone").style.transform = "rotateX(" + (filtered?.beta ?? 0) + "deg) rotateY(" + (filtered?.gamma ?? 0) + "deg)";
}

return { byId, icon, write, log, initReadings, showReadings };
}
