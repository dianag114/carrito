export const commands = {
  forward: { label: 'Avanzar', icon: 'arrow-up' },
  reverse: { label: 'Retroceder', icon: 'arrow-down' },
  tracksLeft: { label: 'Orugas a la izquierda', icon: 'arrow-left' },
  tracksRight: { label: 'Orugas a la derecha', icon: 'arrow-right' },
  turnLeft90: { label: 'Giro 90° izquierda', icon: 'corner-up-left' },
  turnRight90: { label: 'Giro 90° derecha', icon: 'corner-up-right' },
  spin360: { label: 'Giro de 360°', icon: 'rotate-cw' },
  turretLeft: { label: 'Torreta a la izquierda', icon: 'rotate-ccw' },
  turretRight: { label: 'Torreta a la derecha', icon: 'rotate-cw' },
  dig: { label: 'Excavar', icon: 'shovel' },
  unload: { label: 'Descargar', icon: 'package-open' },
  speed: { label: 'Velocidad', icon: 'gauge' },
  light: { label: 'Luces', icon: 'lightbulb' },
  music: { label: 'Música', icon: 'music' },
  power: { label: 'Encendido', icon: 'power' },
  demo: { label: 'DEMO', icon: 'play' },
  stop: { label: 'Detener', icon: 'octagon' },
};

export const groups = {
  'motion-buttons': ['forward', 'reverse', 'tracksLeft', 'tracksRight'],
  'turn-buttons': ['turnLeft90', 'turnRight90', 'spin360'],
  'extra-buttons': ['turretLeft', 'turretRight', 'dig', 'unload'],
  'accessory-buttons': ['power', 'speed', 'light', 'music', 'demo'],
};

export const sequences = [
  { id: 'ruta', name: 'Ruta corta', steps: [['forward', 460], ['turnRight90', 680], ['forward', 460], ['turnLeft90', 680], ['reverse', 460]] },
  { id: 'pala', name: 'Trabajo de pala', steps: [['turretLeft', 410], ['dig', 630], ['turretRight', 410], ['unload', 630]] },
];
