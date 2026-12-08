# Vehículo IoT

Plataforma estática de las prácticas 4.1 a 5.4. El acceso 4.3 usa la sesión de FastAPI. El tablero conserva una sola instancia del gemelo y del monitoreo 4.2, y monta cada práctica original dentro de un Shadow DOM.

| Práctica | Código incorporado |
| --- | --- |
| 4.1 Control | `control-4.1/`, joystick, mandos y secuencias originales |
| 4.2 Monitoreo | `assets/js/operations.js`, historial REST y eventos WSS |
| 4.3 Administración | `index.html`, `dashboard.html` y `assets/js/resources.js` |
| 5.1 Visión | `practica-5.1/` de `56f1cc9`, MediaPipe y recursos locales |
| 5.2 Sensores | `practica-5.2/` de `ed3e904`, motores de orientación y aceleración |
| 5.3 Voz | `practica-5.3/` de `b6e23e4`, micrófono, Ruki e intérprete local |
| 5.4 Gemelo | `assets/js/twin-*`, geometría de `bd51589`, Three.js y OrbitControls |

El encabezado visible del gemelo usa «5.3 Gemelo digital» por requerimiento visual. El modelo 5.4 conserva las medidas en metros. Las velocidades y los límites de `twin-motion.js` son parámetros de simulación y estimación.

## Integración y publicación

- Vercel aloja el acceso público. «Ingresar» comprueba la disponibilidad de `/plataforma/` y abre el formulario original en AWS. Las credenciales, la sesión y WSS comparten el origen de FastAPI. El catálogo de invitados sigue disponible en Vercel.
- En el servidor EC2, ejecuta `sudo bash deploy/plataforma-ec2.sh <commit>` desde un checkout actualizado. El script sirve la revisión bajo `https://vehiculoo-iot.duckdns.org/plataforma/` y conserva las rutas `/api/`, `/health` y `/ws/`. Comprueba Nginx, HTTPS y los recursos publicados antes de conservar la versión. El navegador utiliza la sesión HttpOnly y el CSRF que devuelve `GET /api/me`.
- El modo REAL permite consultar el catálogo por WSS desde AWS. El envío requiere `REAL_DEVICE_VERIFIED` en `assets/js/config.js`, que se entrega deshabilitado. Antes de activarlo, verifica en el servicio de EC2 que el canal del ESP8266 autentica al dispositivo por unidad, que el servidor comprueba el rol y el permiso vigente en cada orden, que el control es exclusivo entre clientes y que el firmware detiene el movimiento al perder el enlace. Prueba la parada y la confirmación física con la unidad supervisada. `conectado` en REST informa un estado registrado y no sustituye estas comprobaciones.
- Tras esa verificación, el cliente exige el modo REAL informado por FastAPI, permiso de la unidad, un catálogo coincidente, el estado conectado y el armado manual desde el dominio de AWS. La reconexión recupera el catálogo y exige armar de nuevo. El candado del navegador abarca pestañas del mismo origen.
- El cliente marca como pose estimada los cambios procedentes de registros `ESP8266_ACK`. El historial físico se consulta por REST. Los eventos locales caducan y se mantienen fuera de RDS.
- El catálogo de invitados utiliza exclusivamente el listado público. La prueba local habilita avance, retroceso, giros de orugas y detención durante dos minutos.
- La edición de unidades y demostraciones usa rutas que figuran en OpenAPI. El repositorio público del backend original contiene la versión de `/status` y `/ws`. Los permisos y nuevas operaciones administrativas deben integrarse en el código del servicio desplegado, que usa otro contrato.
- La interpretación integrada usa el motor local original. Gemini y Groq requieren configurar el backend de la práctica 5.3 con las claves en el servidor.

## Pruebas

```sh
for practice in practica-5.1 practica-5.2 practica-5.3; do
  (cd "$practice" && npm test) || exit 1
done
```

Para revisar la interfaz estática en local, ejecuta `python -m http.server 3000` desde la raíz y abre `http://localhost:3000/`. El catálogo y la sesión requieren las rutas de FastAPI o las reescrituras HTTP del despliegue. La cámara y los sensores requieren HTTPS o localhost y permiso del navegador.

Para repetir la auditoría de sesión, permisos y ciclo de vida de los paneles, instala `playwright-core` en un directorio de pruebas y ejecuta `node tests/auditoria-browser.cjs` con ese paquete en `NODE_PATH`. Usa `CHROMIUM_PATH` si Chromium está en otra ubicación. La prueba intercepta todas las solicitudes y los canales WSS de la plataforma. Usa cookies, datos y respuestas de prueba.

La auditoría de AWS consulta el servicio real y acepta las variables protegidas `IOT_ADMIN_EMAIL`, `IOT_ADMIN_PASSWORD`, `IOT_USER_EMAIL` e `IOT_USER_PASSWORD`. Con Node.js 24 y `playwright-core` en `NODE_PATH`, ejecuta `node tests/auditoria-aws.cjs`. La sesión se conserva en memoria y se cierra al terminar. El único mensaje de control WSS es una consulta de catálogo. El script devuelve 0 si completa la auditoría, 2 si queda una comprobación de rol pendiente y 1 si falla la comprobación pública.
