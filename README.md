# CasaIoT · Plataforma de la casa inteligente

Proyecto IoT de UNIMINUTO: Emiro Nicolás Oviedo, Fabián Andrés Arce Gordillo y Dylan Andrés Restrepo Marulanda.

Repositorio: https://github.com/thekingthekilop/Proyecto-IOT

Una Raspberry Pi 3 crea la red Wi-Fi **CasaIoT**, corre el broker **Mosquitto**, la **pasarela** en Python (SQLite + API REST) y sirve la página web. Los dispositivos (ESP32/ESP8266) hablan con el broker por MQTT y la página se conecta al mismo broker por WebSocket. No necesita internet.

```
ESP32 / ESP8266 ──MQTT :1883──► Mosquitto (broker, ACL por rol) ◄──WebSocket :9001── Página web (PC o celular)
                                     ▲
                                     └──MQTT── Pasarela Python ──► SQLite (lecturas, órdenes, auditoría)
                                                     └──► API REST con JWT  (/api/docs, Swagger)
```

## Arranque rápido

**Con Docker (cualquier computador):**
```bash
cp .env.example .env          # cambien las claves
docker compose up -d --build  # Mosquitto + pasarela + página
docker compose --profile demo up -d   # opcional: simulador de los 20 dispositivos
```
Página: http://localhost · API y Swagger: http://localhost/api/docs

**En la Raspberry Pi:** ver `raspberry/INSTALAR.md`.

**Pruebas:**
```bash
pip install -r pasarela/requirements.txt pytest httpx
python -m pytest pruebas -v        # 43 pruebas: unitarias, API/roles e integración con Mosquitto real
python pruebas/carga/prueba_carga.py --clave CLAVE_ADMIN --db pasarela/casaiot.db   # carga con 24 dispositivos
```

## Qué hay en cada carpeta

| Carpeta | Contenido |
|---|---|
| `web/` | La página. Se copia tal cual a la Raspberry Pi (`/var/www/casaiot`). |
| `pasarela/` | Servicio Python: guarda todo en SQLite, confirma órdenes, aplica reglas, auditoría encadenada y API REST con JWT. |
| `pruebas/` | Pruebas con pytest (unitarias, API, integración con Mosquitto) y `carga/prueba_carga.py`. |
| `docker-compose.yml`, `.env.example` | Entorno completo reproducible en contenedores. |
| `.github/workflows/ci.yml` | Integración continua: corre las pruebas y construye los contenedores en cada push. |
| `docs/` | `openapi.json` de la API y evidencias de las pruebas. |
| `web/js/config.js` | **El archivo que deben editar**: habitaciones, los 20 dispositivos, posiciones en el plano y escenas. |
| `raspberry/` | Configuración de Mosquitto (normal y TLS), Nginx, servicio systemd, certificados y la guía `INSTALAR.md`. |
| `herramientas/simulador.py` | Simula los 20 dispositivos para probar sin hardware. |
| `firmware/esp32_luz/` | Ejemplo real de ESP32 con relé que cumple el contrato MQTT. |

## Secciones de la página

- **Inicio**: estado general, plano en miniatura en vivo, clima interior, seguridad, escenas y las habitaciones con sus controles.
- **Plano**: la casa dibujada; las habitaciones se iluminan cuando su luz está prendida, el ventilador gira, la puerta se abre, la cámara muestra su cono de visión y la alarma marca el perímetro. Tiene zoom, capas, **Mover** (para ubicar los dispositivos como en la maqueta) y **Pantalla completa** con reloj y resumen, pensada para proyectar en la sustentación.
- **Dispositivos**: capacidad (24 espacios), dispositivos nuevos por aprobar, tabla con señal, IP y topic.
- **Actividad**: historial de órdenes, alertas y conexiones.
- **Ajustes**: conexión, sonido de alertas, simulaciones para la demostración y descarga del registro.

Para mostrarla sin la Raspberry Pi: abrir `web/index.html?demo` o usar el botón **Probar en modo demostración**.

## Contrato MQTT (lo que todos deben respetar)

Cada dispositivo tiene un topic base `casa/<habitación>/<id>`. Ejemplo: `casa/sala/luz-sala`.

| Topic | Quién publica | Carga | Retenido |
|---|---|---|---|
| `…/estado` | Dispositivo | JSON, ver abajo | Sí |
| `…/set` | Página | `{"on":true}` (interruptor) o `{"abrir":true}` (abrir/cerrar) | No |
| `…/online` | Dispositivo (y su último deseo) | `"1"` o `"0"` | Sí |
| `casa/descubrir/<idDispositivo>` | Dispositivo nuevo | `{"id","modelo","tipo","unidad","ip"}` | Sí |
| `casa/config/<idDispositivo>` | Página al aprobar | `{"id","nombre","topic"}` → el dispositivo pasa a usar ese topic | Sí |
| `casa/sistema/registro` | Página | Lista de dispositivos con nombre, habitación y posición | Sí |

Cargas de `…/estado` que entiende la página:

- Interruptor: `{"on":true}`, opcional `"potencia":62` (W), también acepta `ON`/`OFF`/`1`/`0`.
- Abrir/cerrar: `{"abierto":true}`.
- Sensor numérico: `{"valor":24.3}`, opcional `"humedad":61`. También acepta un número suelto: `24.3`.
- Sensor de estado: `{"valor":"Gas detectado","alerta":true}`, `{"valor":"Abierta","abierto":true}`, `{"valor":"Movimiento detectado","movimiento":true}`.
- Cualquiera puede agregar `"rssi":-60` y `"ip":"192.168.4.12"` para que se vean en el detalle.

Después de recibir una orden en `/set`, el dispositivo **debe publicar su nuevo estado**. Si no lo hace en 5 segundos, la página muestra que no respondió y devuelve el control a como estaba.

## Dispositivos sorpresa del docente

La página los detecta de dos formas:

1. **Se anuncian** en `casa/descubrir/<id>` (nuestros propios ESP32 nuevos).
2. **Publican en cualquier topic que no esté registrado** (por ejemplo `externo/sensor1`). La página lo muestra como pendiente con el último dato recibido.

En ambos casos queda **Esperando aprobación**: no se muestra ni se controla hasta que el Admin le pone nombre, habitación, tipo e ícono, y lo ubica tocando el plano (la habitación se elige sola). Para que el docente pueda conectarse, se le entrega el usuario MQTT `invitado` (ver `raspberry/mosquitto/acl`).

## Pasarela (Python)

- Suscrita a `casa/#`; guarda cada lectura en SQLite y marca conexión/desconexión (último deseo de cada dispositivo).
- **Flujo transaccional:** cada orden queda `pendiente`, pasa a `confirmada` cuando el dispositivo publica el estado pedido (con su latencia) o a `fallida` si no responde en 5 s. Cada paso se guarda en una transacción (todo o nada).
- **Reglas:** fuga de gas → extractor y alarma; fuga de agua → cerrar riego; alarma armada + puerta/movimiento → `casa/sistema/alerta`.
- **Auditoría inmutable:** cada evento se encadena con SHA-256 al anterior; la base no permite modificarlos ni borrarlos y `/api/auditoria/verificar` detecta cualquier alteración.
- **API REST** (`/api/docs`): login OAuth2/JWT, roles `admin` (todo) y `consulta` (solo lectura).

| Ruta | admin | consulta |
|---|:-:|:-:|
| `POST /api/token` | ✅ | ✅ |
| `GET /api/dispositivos`, `/lecturas`, `/ordenes`, `/metricas` | ✅ | ✅ |
| `POST /api/dispositivos/{id}/orden` | ✅ | ❌ 403 |
| `GET /api/auditoria`, `/api/auditoria/verificar` | ✅ | ❌ 403 |

## Resultados de las pruebas

- `pytest`: 43 pruebas aprobadas (ver `docs/evidencias/pytest_salida.txt`).
- Carga (24 dispositivos, 60 s a 2 msg/s): 2 880 mensajes, 0 % de pérdida, latencia a la base p95 3,3 ms; 120/120 órdenes confirmadas, p95 1,4 ms; estrés a 480 msg/s: 0 % de pérdida, p95 3,4 ms (`docs/evidencias/resultados_carga.json`). Medido en el equipo de desarrollo; en la Raspberry Pi 3 se espera más latencia.
