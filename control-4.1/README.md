# Práctica 4.1 · Control de excavadora IoT

[Aplicación en GitHub Pages](https://dianag114.github.io/carrito/control-4.1/) ·
[Código fuente](https://github.com/dianag114/carrito/tree/main/control-4.1) ·
[Evidencias en PDF](assets/evidencias/practica-4-1.pdf) ·
[Documento editable](assets/evidencias/practica-4-1.docx)

Panel responsivo con joystick, botones, secuencias DEMO y una excavadora virtual. El proyecto conserva `index.html` y `assets/` en la raíz de la aplicación. GitHub Pages lo sirve desde la carpeta `control-4.1/` del repositorio.

## Ejecución local

```sh
python -m http.server 8041
```

Abre <http://localhost:8041/> desde la raíz de la aplicación. El navegador carga módulos ES nativos. Ejecuta `npm test` con Node.js 20 o posterior para probar la lógica.

## Mandos

| Entrada | Acción |
| --- | --- |
| Joystick arriba / abajo | Avanzar / retroceder |
| Joystick izquierda / derecha | Girar las orugas y el chasis |
| Soltar el joystick, pulsar **DETENER** o presionar Escape | Detener el movimiento y cancelar la DEMO |
| Giros programados | 90° a la izquierda, 90° a la derecha y 360° en sentido horario |
| Torreta | Girar la cabina a izquierda o derecha de forma independiente |
| Pala | Excavar o descargar |
| Accesorios | Encender o apagar, alternar velocidad 50 % / 100 %, luces y música |
| DEMO | Ejecutar la secuencia elegida en el selector |

El joystick tiene zona neutral y solo actúa cuando cambia de dirección. Admite ratón, entrada táctil y las teclas de flecha al enfocarlo. La excavadora virtual inicia encendida al 100 %. La aplicación usa un botón de encendido conmutado para las dos acciones del mando físico e interpreta «Uninstall» de su diagrama como «Descargar».

## Organización

```text
index.html
assets/
├── css/          Bootstrap 5 local y estilos propios
├── evidencias/   Capturas y resultados de las pruebas
├── favicon/      Icono original del control
├── fonts/        Manrope y Space Grotesk
├── images/       Ilustración de la excavadora
├── js/
│   ├── app.js           Interfaz y flujo de conexión
│   ├── config.js        Mandos y DEMO de simulación
│   ├── connection.js    Consultas REST y recepción WSS
│   ├── controller.js    Operación única, secuencias y DETENER
│   ├── joystick.js      Puntero, teclado y zona neutral
│   ├── simulator.js     Animación y funciones virtuales
│   └── lucide.min.js    Iconos de interfaz
└── licenses/     Licencias de las dependencias incluidas
tests/            Pruebas de lógica
```

El flujo local sigue **mando → controlador → simulador → estado de la interfaz**. El flujo de consulta sigue **navegador → FastAPI por HTTPS** y **FastAPI → navegador por WSS**. El diagnóstico `/health` de FastAPI comprueba RDS con una consulta acotada.

## Conexión a AWS

Desde **Conexión**, ingresa la URL HTTPS del servicio y el token de sesión si tu API lo requiere. Selecciona un vehículo del catálogo, ingresa su URL WSS publicada y pulsa **Conectar WSS**. El cliente usa HTTPS y WSS, conserva el token REST solo en memoria y muestra únicamente eventos del vehículo seleccionado. WSS reintenta de forma gradual y la salud de la API se comprueba cada 30 segundos después de concluir la consulta anterior. El estado de RDS se presenta a partir del diagnóstico seguro. El origen que debe autorizar FastAPI para las consultas del navegador es `https://dianag114.github.io`.

| Operación | Ruta confirmada en el código de la API |
| --- | --- |
| Diagnóstico de API y RDS | `GET /health` |
| Obtener vehículos | `GET /api/vehiculos` |
| Consultar comandos | `GET /api/vehiculos/{id_vehiculo}/comandos` |
| Consultar DEMO | `GET /api/vehiculos/{id_vehiculo}/demos` |
| Escuchar eventos | `/ws/{id_vehiculo}` en FastAPI. La ruta WSS pública depende de Nginx. |

La revisión del [backend de la práctica](https://github.com/dianag114/vehiculo_iot/tree/main/app) identificó rutas de catálogo e historial. Para habilitar los mandos en AWS se requiere confirmar en el servicio desplegado los métodos, rutas y cuerpos de movimiento, DETENER, inicio y cancelación de DEMO, y el evento que publica cada operación. La URL HTTPS y el WSS públicos quedan pendientes de verificación. En el modo de consulta AWS, el formulario permite comprobar conectividad y catálogos con los mandos bloqueados. El simulador funciona desde la misma página en **Volver a simulación**.

La actividad diferencia el comando solicitado, la contestación HTTP y el evento WSS. El registro de un evento acredita recepción del mensaje en el navegador. La operación del vehículo físico pertenece a otra etapa.

## Pruebas

- **Movimiento.** En simulación, pulsa cada mando y observa el nombre del comando y el cambio de la excavadora virtual.
- **Cambio y detención.** Arrastra el joystick arriba, cambia a la derecha y suéltalo. Comprueba Avanzar, Orugas a la derecha y Detener. Repite con teclado y pantalla táctil.
- **DEMO.** Ejecuta Ruta corta y usa DETENER durante uno de los pasos. Ejecuta Trabajo de pala hasta que aparezca «DEMO finalizada».
- **Conectividad.** Con un despliegue AWS disponible, consulta la salud, conecta WSS para el vehículo y prueba pérdida y recuperación de cada conexión. Comprueba por separado API, WSS y RDS.
- **Validación independiente.** Una vez habilitados los métodos reales de escritura, abre en Postman una segunda sesión WSS del mismo vehículo. Acciona un movimiento desde la página y coteja el vehículo, comando y marca temporal del evento. Repite la secuencia con cambio de dirección, DETENER e inicio, pasos y finalización o cancelación de DEMO.
- **Diseño.** Comprueba foco visible, controles táctiles, ausencia de desplazamiento horizontal y favicon en la ruta publicada.

## Publicación

GitHub Pages toma la raíz de la rama `main` del repositorio `dianag114/carrito`. Los recursos de la práctica usan rutas relativas para que funcionen desde `/carrito/control-4.1/`. Al actualizar el sitio, verifica la compilación de Pages y comprueba que respondan el HTML, los módulos JavaScript, los estilos y el favicon.
