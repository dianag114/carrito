export const labels = Object.freeze({
  1: 'AVANZAR', 2: 'RETROCEDER', 3: 'GIRAR IZQUIERDA', 4: 'GIRAR DERECHA',
  5: 'SUBIR BRAZO', 6: 'BAJAR BRAZO', 7: 'ABRIR PALA', 8: 'CERRAR PALA', 9: 'DETENER',
  10: 'TORRETA IZQUIERDA', 11: 'TORRETA DERECHA', 12: 'GIRO 90° IZQUIERDA',
  13: 'GIRO 90° DERECHA', 14: 'GIRO 360°', 15: 'EXCAVAR', 16: 'DESCARGAR',
});

export const commandKeys = {
  manual: {
    forward: 1, reverse: 2, tracksLeft: 3, tracksRight: 4, raise: 5, lower: 6, openBucket: 7,
    closeBucket: 8, stop: 9, turretLeft: 10, turretRight: 11, turnLeft90: 12, turnRight90: 13,
    spin360: 14, dig: 15, unload: 16,
  },
  vision: {
    ADELANTE: 1, ATRÁS: 2, ORUGAS_IZQUIERDA: 3, ORUGAS_DERECHA: 4,
    TORRETA_IZQUIERDA: 10, TORRETA_DERECHA: 11, EXCAVAR: 15, DESCARGAR: 16,
  },
  sensor: { forward: 1, reverse: 2, left: 3, right: 4, up: 5, down: 6, stop: 9, cabinLeft: 10, cabinRight: 11 },
  voice: {
    SIM_AVANZAR: 1, SIM_RETROCEDER: 2, SIM_GIRAR_IZQUIERDA: 3, SIM_GIRAR_DERECHA: 4,
    SIM_SUBIR_BRAZO: 5, SIM_BAJAR_BRAZO: 6, SIM_ABRIR_PALA: 7, SIM_CERRAR_PALA: 8, SIM_DETENER: 9,
  },
};
