# Instalar CasaIoT en la Raspberry Pi 3

Probado con Raspberry Pi OS (Bookworm). La Pi 3 solo tiene Wi-Fi de 2,4 GHz, que es justo lo que usan los ESP32.

Mientras instalan, conecten la Pi a internet **por cable de red**: cuando el Wi-Fi pase a ser la red CasaIoT ya no lo podrá usar para internet.

## 1. Paquetes

```bash
sudo apt update
sudo apt install -y mosquitto mosquitto-clients nginx python3-paho-mqtt python3-venv
```

## 2. Red Wi-Fi propia "CasaIoT"

La Pi queda en `192.168.4.1` y le reparte IP a los ESP32, al computador y al celular.

```bash
sudo nmcli con add type wifi ifname wlan0 con-name CasaIoT autoconnect yes ssid CasaIoT \
  802-11-wireless.mode ap 802-11-wireless.band bg \
  ipv4.method shared ipv4.addresses 192.168.4.1/24 \
  wifi-sec.key-mgmt wpa-psk wifi-sec.psk "CAMBIEN-ESTA-CLAVE"
sudo nmcli con up CasaIoT
```

## 3. Mosquitto (broker MQTT)

Desde la carpeta del proyecto:

```bash
sudo cp raspberry/mosquitto/casaiot.conf /etc/mosquitto/conf.d/
sudo cp raspberry/mosquitto/acl /etc/mosquitto/acl

# Usuarios: admin (la página), pasarela, invitado y uno por dispositivo
sudo mosquitto_passwd -c /etc/mosquitto/passwd admin
sudo mosquitto_passwd /etc/mosquitto/passwd pasarela
sudo mosquitto_passwd /etc/mosquitto/passwd invitado
sudo mosquitto_passwd /etc/mosquitto/passwd luz-sala      # repetir con cada id de config.js

sudo chown mosquitto:mosquitto /etc/mosquitto/passwd /etc/mosquitto/acl
sudo chmod 0700 /etc/mosquitto/passwd /etc/mosquitto/acl
sudo systemctl restart mosquitto
sudo systemctl enable mosquitto
```

Si no arranca: `sudo journalctl -u mosquitto -n 30`.

## 4. La página

```bash
sudo mkdir -p /var/www/casaiot
sudo cp -r web/* /var/www/casaiot/
sudo cp raspberry/nginx-casaiot /etc/nginx/sites-available/casaiot
sudo ln -sf /etc/nginx/sites-available/casaiot /etc/nginx/sites-enabled/casaiot
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

## 5. La pasarela (base de datos y API)

```bash
sudo useradd --system casaiot
sudo mkdir -p /opt/casaiot && sudo cp -r pasarela web /opt/casaiot/
sudo python3 -m venv /opt/casaiot/venv
sudo /opt/casaiot/venv/bin/pip install -r /opt/casaiot/pasarela/requirements.txt
sudo tee /opt/casaiot/.env.pasarela >/dev/null <<'FIN'
MQTT_USUARIO=pasarela
MQTT_CLAVE=CLAVE_DE_PASARELA
DB_RUTA=/opt/casaiot/casaiot.db
CONFIG_JS=/opt/casaiot/web/js/config.js
JWT_SECRETO=una-cadena-larga-de-al-menos-32-caracteres
API_ADMIN_CLAVE=CLAVE_API_ADMIN
API_CONSULTA_CLAVE=CLAVE_API_CONSULTA
FIN
sudo chown -R casaiot /opt/casaiot && sudo chmod 600 /opt/casaiot/.env.pasarela
sudo cp raspberry/casaiot-pasarela.service /etc/systemd/system/
sudo systemctl enable --now casaiot-pasarela
curl http://localhost:8000/api/salud
```

La documentación de la API queda en `http://192.168.4.1/api/docs`.

**Opcional, MQTT cifrado (TLS):** `sh raspberry/generar_certificados.sh`, copiar `ca.crt`, `servidor.crt` y `servidor.key` a `/etc/mosquitto/certs/`, copiar `raspberry/mosquitto/casaiot-tls.conf` a `/etc/mosquitto/conf.d/` y reiniciar Mosquitto. Los dispositivos usan el puerto 8883 con `ca.crt`.

## 6. Probar

1. Conecten el celular o el computador a la red **CasaIoT**.
2. Abran `http://192.168.4.1`.
3. Ingresen con el usuario `admin` y su clave.
4. Sin hardware todavía, corran el simulador en la Pi:

```bash
python3 herramientas/simulador.py --clave CLAVE_DE_ADMIN --sorpresa
```

En la página deben aparecer los 20 dispositivos y un dispositivo nuevo para aprobar. En la consola del simulador pueden escribir `gas`, `mov`, `puerta` o `sorpresa`.

Para ver todo lo que pasa por el broker:

```bash
mosquitto_sub -h localhost -u admin -P CLAVE -t '#' -v
```

## 7. En el celular como app

En Chrome (Android): menú ⋮ → **Agregar a la pantalla principal**. En iPhone: Compartir → **Agregar a inicio**. Abre a pantalla completa con el ícono de CasaIoT.

## Problemas comunes

| Síntoma | Causa probable |
|---|---|
| "No hubo respuesta de ws://…:9001" | No están en la red CasaIoT, o Mosquitto no tiene el listener 9001. |
| "Usuario o contraseña incorrectos" | Revisar `/etc/mosquitto/passwd` y reiniciar Mosquitto. |
| Un dispositivo "no respondió" | El ESP32 no publica su estado después de la orden, o su usuario no tiene permiso en el `acl`. |
| La Pi no aparece en el hotspot del celular | Usen un nombre de red sin tildes, espacios ni ñ, banda 2,4 GHz y seguridad WPA2. |
| Un ESP32 se conecta pero no aparece | Su topic no coincide con `casa/<habitación>/<id>` de `config.js`; la página lo mostrará como dispositivo nuevo. |
