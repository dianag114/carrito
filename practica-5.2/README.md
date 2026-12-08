# Práctica 5.2 · Electrónica sensorial para IoT

Diana Laura González Rivera · Ingeniería en Sistemas Computacionales

Aplicación web independiente para controlar una excavadora virtual con el giroscopio y el acelerómetro del teléfono. Usa HTML5, CSS3, Bootstrap 5 y módulos JavaScript. Los sensores se procesan en el navegador. La app inicia desarmada en modo local.

- [Código fuente en GitHub](https://github.com/dianag114/practica_5.2)
- [Aplicación HTTPS en Vercel](https://practica52-liart.vercel.app/)

GitHub Pages requiere habilitar **Deploy from a branch** con `main` y `/ (root)` en **Settings → Pages** del repositorio. La integración de GitHub disponible para la publicación devolvió HTTP 403 al activar Pages.

## Prueba local

1. Desde la raíz del repositorio ejecuta `python3 -m http.server 5500` y abre `http://localhost:5500/`. En Windows puedes usar `py`. Desde un teléfono, abre la URL pública HTTPS en Safari o Chrome. Concede el permiso de movimiento cuando el navegador lo solicite.
2. Pulsa **Activar sensores**. En **Control del teléfono**, deja **Orugas · Vertical** para avanzar, retroceder y girar las orugas. Para girar la cabina elige **Cabina · De lado**, apunta la pantalla hacia ti y, desde reposo, inclina el teléfono de lado en la dirección deseada. Para sacudir hacia arriba o abajo, elige **Pala · Sacudidas** y deja quieto el celular, vertical o de lado, hasta que aparezca la lectura de **Aceleración vertical**.
3. Deja quieto el teléfono al elegir la función. Cuando indique **Listo**, mantén presionado **Mantener para habilitar** y haz el movimiento. Suelta entre movimientos. En el teclado puedes mantener Espacio o Enter con el foco en la habilitación. Esc activa **DETENER**.
4. En computadora pulsa **Simular en escritorio**. Cada botón de la simulación ejecuta una acción breve y termina en **DETENER**.

| Movimiento del teléfono | Acción | Lectura relativa |
| --- | --- | --- |
| Alejar de ti el borde superior o acercarlo | Avanzar o retroceder | Inclinación frontal |
| Inclinar el borde superior a la izquierda o derecha | Girar las orugas hacia ese lado | Inclinación lateral |
| Inclinar el celular de lado hacia la izquierda o derecha con la pantalla frente a ti | Girar la cabina hacia ese lado | Rotación en el plano de la pantalla |
| Elevar el teléfono hacia arriba y sacudir por encima del hombro | Subir la pala | Impulso vertical hacia arriba |
| Sacudir el teléfono hacia abajo | Bajar la pala | Impulso vertical hacia abajo |
| Dejar de girar o sacudir, soltar la habilitación o regresar a neutral | Detener | Reposo, liberación del control u orientación calibrada |

El panel muestra α, β y γ tal como los entrega el navegador. Orugas compara las inclinaciones con el cero calibrado en vertical. Cabina mide el giro en el plano de la pantalla. Requiere un giro de 50° al comenzar vertical o de 12° si ya sostienes el celular de lado. La histéresis es de 2.5° y la confirmación de 160 ms. En Cabina, 380 ms sin cambios apreciables en la inclinación detienen el movimiento y guardan un nuevo cero antes de la siguiente pulsación.

La sacudida usa un impulso vertical de 3.1 m/s² con aceleración lineal o 3.7 m/s² con gravedad calibrada. El detector confirma la dirección en dos lecturas y asigna el movimiento según el impulso inicial. El frenado de al menos 1.7 m/s² debe llegar entre 30 y 400 ms. El movimiento de pala termina tras 160 ms de reposo o un máximo de 500 ms. El siguiente impulso requiere una pausa de 800 ms con al menos 120 ms de reposo. Si el navegador entrega ceros de aceleración lineal, el detector puede usar aceleración con gravedad. Las sacudidas rectas también pueden reconocerse con el acelerómetro mientras el teléfono mantiene su ángulo.

El control se desarma al perder la orientación, detectar un conflicto, liberar la habilitación o cambiar de pestaña. Cambiar la función guarda un cero nuevo y exige una pulsación nueva. La pérdida de aceleración interrumpe un pulso de sacudida y desarma el control remoto.

## Estructura

```text
practica-5-2-sensores-iot/
├── index.html
├── assets/
│   ├── css/
│   ├── js/
│   ├── favicon/
│   ├── fonts/
│   ├── images/
│   └── licenses/
├── tests/
├── package.json
├── vercel.json
└── README.md
```

| Módulo | Responsabilidad |
| --- | --- |
| `sensor-manager.js` | Permisos, lecturas de orientación y movimiento, marcas monotónicas y retiro de listeners. |
| `orientation-engine.js` | Calibración, normalización circular de α, filtrado y gestos de inclinación y giro. |
| `shake-engine.js` | Proyección vertical, clasificación del impulso y el frenado, y bloqueo. |
| `command-controller.js` | Arbitraje, estabilidad, envío por transición, invalidación de respuestas tardías y STOP. |
| `api-client.js` y `ws-client.js` | Adaptadores HTTPS y WSS con tiempo de espera y validación. |
| `app.js`, `ui.js` y `simulator.js` | Coordinación de la sesión, lecturas, consola y vista de la excavadora virtual. |

## Integración con AWS

Para realizar la prueba remota con la excavadora física desconectada, revisa en Swagger desplegado el origen HTTPS, el ID del vehículo, el catálogo y el contrato de WSS. `assets/js/config.js` conserva las rutas documentadas en la versión anterior de la práctica. Comprueba que coincidan con tu instancia antes de enviar comandos.

| Función | Contrato documentado previamente |
| --- | --- |
| Inicio de sesión | `POST /api/auth/login` con `email` y `password` |
| Sesión | `GET /api/me` |
| Vehículo | `GET /api/vehiculos/{id}` |
| Catálogo e historial | `GET /api/vehiculos/{id}/comandos` y `GET /api/vehiculos/{id}/historial` |
| Movimiento | `POST /api/v1/vehiculos/{id}/mover` con `id_comando` y `origen` |
| Detener | `POST /api/v1/vehiculos/{id}/detener` |
| Diagnóstico opcional de RDS | `GET /api/diagnostico/rds` |
| Eventos | URL WSS y formato de autenticación confirmados por el backend |

Carga el catálogo y elige los ocho IDs reales. Para usar WSS introduce la URL verificada y el mensaje de sesión solo si el servidor lo exige. El marcador literal `{token}` permite usar un token temporal de la sesión en el campo documentado. Conecta también un cliente independiente como Postman. Para cada gesto y STOP, compara la solicitud, el estado HTTP y el evento por vehículo, código, identificador y hora, cuando existan esos campos. Un evento WSS acredita el registro del backend. La ejecución del dispositivo requiere validación independiente.

El panel desarma el control ante caída de WSS o de la red, intenta STOP si el canal REST permite la solicitud y requiere una nueva habilitación tras reconectar. El origen exacto del sitio debe estar autorizado en CORS y en las validaciones del servidor. Las claves privilegiadas deben permanecer en AWS. Un diagnóstico sin confirmar se muestra como **Sin verificar**.

Para integrar luego con CONTROL, importa los motores de orientación y sacudidas y entrega su resultado al árbitro junto a las fuentes de joystick y visión. Usa una única fuente activa, desarma al cambiar de fuente y valida el watchdog y la temporización en el dispositivo antes de una futura conexión física.

## Verificación

`npm test` ejecuta las pruebas unitarias con Node.js 20 o posterior. El simulador y el flujo de sensores se comprobaron en Chromium con muestras sintéticas, incluido el cruce de α, ambos impulsos, el frenado, la liberación de la habilitación, el cambio de orientación, la pérdida de datos y la denegación de permiso. Quedan pendientes la validación en un teléfono físico y la confirmación de REST, WSS y RDS contra la instancia desplegada.

## Créditos

Bootstrap 5.3.8, Lucide, Manrope y Space Grotesk se distribuyen con sus licencias en `assets/licenses/`. La imagen de portada se generó para la práctica.

[DeviceOrientationEvent](https://developer.mozilla.org/es/docs/Web/API/DeviceOrientationEvent) · [DeviceMotionEvent](https://developer.mozilla.org/es/docs/Web/API/DeviceMotionEvent)
