#!/usr/bin/env python3
"""
CasaIoT · Simulador de dispositivos
-----------------------------------
Hace de cuenta que los 20 dispositivos de la maqueta están conectados al
broker. Sirve para probar la página en la Raspberry Pi antes de tener el
hardware listo (o para ensayar la sustentación).

Lee la lista de dispositivos de web/js/config.js, así siempre coincide.

Uso:
    pip install paho-mqtt            (en la Pi: sudo apt install python3-paho-mqtt)
    python3 simulador.py --clave TU_CLAVE_ADMIN
    python3 simulador.py --clave X --sorpresa     # además anuncia un dispositivo nuevo
    python3 simulador.py --clave X --sin riego    # deja el riego desconectado

Órdenes mientras corre (escribe y pulsa Enter):
    gas        alterna una fuga de gas
    mov        simula movimiento en la entrada
    puerta     abre o cierra la puerta principal
    sorpresa   anuncia un dispositivo nuevo
    salir
"""
import argparse
import json
import pathlib
import random
import re
import sys
import threading
import time

try:
    import paho.mqtt.client as mqtt
except ImportError:
    sys.exit("Falta paho-mqtt. Instálalo con: pip install paho-mqtt")

RAIZ = pathlib.Path(__file__).resolve().parent.parent
CONFIG = RAIZ / "web" / "js" / "config.js"

VALORES = {
    "temperatura": {"valor": 24.0, "humedad": 62},
    "luz-ambiente": {"valor": 320},
    "gas": {"valor": "Normal", "alerta": False},
    "fuga-agua": {"valor": "Seco", "alerta": False},
    "calidad-aire": {"valor": "Buena", "alerta": False},
    "puerta": {"valor": "Cerrada", "abierto": False},
    "movimiento": {"valor": "Sin movimiento", "movimiento": False},
}


def leer_dispositivos():
    texto = CONFIG.read_text(encoding="utf-8")
    patron = r"\{ id: '([^']+)', nombre: '([^']+)', hab: '([^']+)', tipo: '([^']+)'"
    return [{"id": i, "nombre": n, "hab": h, "tipo": t} for i, n, h, t in re.findall(patron, texto)]


class Simulador:
    def __init__(self, args):
        self.args = args
        self.disp = leer_dispositivos()
        self.estado = {}
        for d in self.disp:
            d["base"] = f"casa/{d['hab']}/{d['id']}"
            if d["tipo"] == "interruptor":
                self.estado[d["id"]] = {"on": d["id"] in ("luz-sala", "ventilador", "camara", "luz-exterior")}
            elif d["tipo"] == "abrir":
                self.estado[d["id"]] = {"abierto": d["id"] == "persiana"}
            else:
                self.estado[d["id"]] = dict(VALORES.get(d["id"], {"valor": 0}))
        self.sorpresas = {}  # id anunciado -> topic asignado por la página
        try:
            self.c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="casaiot-simulador")
        except AttributeError:  # paho-mqtt 1.x
            self.c = mqtt.Client(client_id="casaiot-simulador")
        self.c.username_pw_set(args.usuario, args.clave)
        self.c.on_connect = self.al_conectar
        self.c.on_message = self.al_mensaje

    # ---------------- MQTT ----------------
    def al_conectar(self, c, *_):
        print(f"Conectado a {self.args.host}:{self.args.puerto}. Simulando {len(self.disp)} dispositivos.")
        c.subscribe("casa/+/+/set")
        c.subscribe("casa/config/#")
        for d in self.disp:
            online = d["id"] not in self.args.sin
            c.publish(d["base"] + "/online", "1" if online else "0", qos=1, retain=True)
            if online:
                self.publicar(d)
        if self.args.sorpresa:
            self.anunciar()

    def al_mensaje(self, c, _u, msg):
        topic, carga = msg.topic, msg.payload.decode(errors="replace")
        if topic.startswith("casa/config/"):
            ida = topic.split("/")[2]
            if ida in self.sorpresas and carga:
                cfg = json.loads(carga)
                self.sorpresas[ida] = cfg["topic"]
                print(f"La página aprobó {ida}: ahora publica en {cfg['topic']}")
                c.publish(cfg["topic"] + "/online", "1", qos=1, retain=True)
            return
        for d in self.disp:
            if topic == d["base"] + "/set" and d["id"] not in self.args.sin:
                try:
                    orden = json.loads(carga)
                except ValueError:
                    orden = {"on": carga.strip().upper() in ("ON", "1", "TRUE")}
                time.sleep(0.2)
                if d["tipo"] == "abrir":
                    self.estado[d["id"]]["abierto"] = bool(orden.get("abrir", orden.get("on")))
                else:
                    self.estado[d["id"]]["on"] = bool(orden.get("on"))
                print(f"Orden recibida: {d['nombre']} -> {self.estado[d['id']]}")
                self.publicar(d)
                self.reglas(d)

    def publicar(self, d):
        carga = dict(self.estado[d["id"]])
        if d["id"] == "enchufe":
            carga["potencia"] = random.randint(58, 72) if carga.get("on") else 0
        carga["rssi"] = random.randint(-75, -52)
        self.c.publish(d["base"] + "/estado", json.dumps(carga), qos=1, retain=True)

    def reglas(self, d):
        # Ejemplo de regla que en la versión final hace la pasarela
        if d["id"] == "gas" and self.estado["gas"].get("alerta"):
            for i in ("extractor", "alarma"):
                self.estado[i]["on"] = True
                self.publicar(self.por_id(i))

    def por_id(self, i):
        return next(d for d in self.disp if d["id"] == i)

    # ---------------- Simulaciones ----------------
    def anunciar(self):
        ida = "esp32-" + "".join(random.choice("0123456789abcdef") for _ in range(4))
        self.sorpresas[ida] = None
        info = {"id": ida, "modelo": "DHT11 (simulado)", "tipo": "sensor", "unidad": "°C", "icono": "thermo",
                "ip": f"192.168.4.{random.randint(40, 90)}", "sugerido": "Temperatura de prueba"}
        self.c.publish("casa/descubrir/" + ida, json.dumps(info), qos=1, retain=True)
        print(f"Dispositivo sorpresa anunciado: {ida}. Apruébalo desde la página.")

    def ciclo(self):
        t = 0
        while True:
            time.sleep(2)
            t += 1
            temp = self.estado.get("temperatura")
            if temp:
                temp["valor"] = round(min(27.5, max(21.0, temp["valor"] + random.uniform(-0.15, 0.17))), 1)
                temp["humedad"] = int(min(72, max(50, temp["humedad"] + random.choice((-1, 0, 0, 1)))))
                self.publicar(self.por_id("temperatura"))
            lux = self.estado.get("luz-ambiente")
            if lux:
                objetivo = (260 if self.estado["persiana"]["abierto"] else 35) + (170 if self.estado["luz-sala"]["on"] else 0)
                lux["valor"] = int(lux["valor"] + (objetivo - lux["valor"]) * 0.35 + random.uniform(-6, 6))
                self.publicar(self.por_id("luz-ambiente"))
            if t % 3 == 0 and self.estado.get("enchufe", {}).get("on"):
                self.publicar(self.por_id("enchufe"))
            for ida, topic in self.sorpresas.items():
                if topic:
                    self.c.publish(topic + "/estado", json.dumps({"valor": round(random.uniform(21, 24), 1)}), qos=1, retain=True)

    def consola(self):
        if not sys.stdin or not sys.stdin.isatty():
            # Sin teclado (Docker o servicio): sigue simulando hasta que lo detengan
            try:
                threading.Event().wait()
            except KeyboardInterrupt:
                pass
            self.apagar()
        for linea in sys.stdin:
            cmd = linea.strip().lower()
            if cmd == "gas":
                g = self.estado["gas"]
                g["alerta"] = not g["alerta"]
                g["valor"] = "Gas detectado" if g["alerta"] else "Normal"
                self.publicar(self.por_id("gas"))
                self.reglas(self.por_id("gas"))
            elif cmd == "mov":
                m = self.estado["movimiento"]
                m.update(valor="Movimiento detectado", movimiento=True)
                self.publicar(self.por_id("movimiento"))
                threading.Timer(6, lambda: (m.update(valor="Sin movimiento", movimiento=False), self.publicar(self.por_id("movimiento")))).start()
            elif cmd == "puerta":
                p = self.estado["puerta"]
                p["abierto"] = not p["abierto"]
                p["valor"] = "Abierta" if p["abierto"] else "Cerrada"
                self.publicar(self.por_id("puerta"))
            elif cmd == "sorpresa":
                self.anunciar()
            elif cmd in ("salir", "exit", "q"):
                break
            elif cmd:
                print("Órdenes: gas, mov, puerta, sorpresa, salir")
        self.apagar()

    def apagar(self):
        for d in self.disp:
            self.c.publish(d["base"] + "/online", "0", qos=1, retain=True)
        time.sleep(0.5)
        self.c.disconnect()
        print("Simulador detenido: todos los dispositivos quedaron sin conexión.")
        sys.exit(0)

    def correr(self):
        self.c.connect(self.args.host, self.args.puerto, keepalive=30)
        self.c.loop_start()
        threading.Thread(target=self.ciclo, daemon=True).start()
        try:
            self.consola()
        except KeyboardInterrupt:
            self.apagar()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Simula los dispositivos de CasaIoT")
    ap.add_argument("--host", default="localhost")
    ap.add_argument("--puerto", type=int, default=1883)
    ap.add_argument("--usuario", default="admin")
    ap.add_argument("--clave", required=True)
    ap.add_argument("--sorpresa", action="store_true", help="anuncia un dispositivo nuevo al arrancar")
    ap.add_argument("--sin", nargs="*", default=["riego"], help="ids que arrancan desconectados")
    Simulador(ap.parse_args()).correr()
