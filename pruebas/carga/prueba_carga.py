#!/usr/bin/env python3
"""
CasaIoT · Prueba de carga y estrés
----------------------------------
Simula 24 dispositivos conectados a la vez (20 fijos + 4 sorpresa), cada uno con su propia
conexión MQTT, y mide contra la pasarela real (su base SQLite):

  Fase 1 - Telemetría sostenida: cada dispositivo publica su estado a una tasa fija.
  Fase 2 - Órdenes: el "admin" envía órdenes y los dispositivos confirman (ida y vuelta).
  Fase 3 - Estrés: ráfaga a 10 veces la tasa normal.

Resultado: mensajes perdidos, latencia publicación→base de datos (p50/p95/máx) y latencia de órdenes.

Uso (con Mosquitto y la pasarela corriendo):
  python3 prueba_carga.py --clave CLAVE_ADMIN --db ../../pasarela/casaiot.db
"""
import argparse
import json
import os
import re
import sqlite3
import statistics
import threading
import time

import paho.mqtt.client as mqtt

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PATRON = r"\{ id: '([^']+)', nombre: '([^']+)', hab: '([^']+)', tipo: '([^']+)'"
EXTRA = [("sorpresa-1", "habitacion", "sensor"), ("sorpresa-2", "sala", "sensor"),
         ("sorpresa-3", "cocina", "interruptor"), ("sorpresa-4", "exterior", "sensor")]


def percentil(xs, p):
    if not xs:
        return None
    xs = sorted(xs)
    k = (len(xs) - 1) * p / 100
    f = int(k)
    return xs[f] + (xs[min(f + 1, len(xs) - 1)] - xs[f]) * (k - f)


def resumen(xs):
    return {"n": len(xs), "promedio_ms": round(statistics.mean(xs), 2) if xs else None,
            "p50_ms": round(percentil(xs, 50), 2) if xs else None, "p95_ms": round(percentil(xs, 95), 2) if xs else None,
            "max_ms": round(max(xs), 2) if xs else None}


class Dispositivo:
    def __init__(self, a, id_, hab, tipo):
        self.id, self.hab, self.tipo = id_, hab, tipo
        self.base = f"casa/{hab}/{id_}"
        self.c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"carga-{id_}")
        self.c.username_pw_set(a.usuario, a.clave)
        self.c.on_message = self.orden
        self.c.connect(a.host, a.puerto, 30)
        self.c.subscribe(self.base + "/set", qos=1)
        self.c.loop_start()
        self.enviados = 0

    def orden(self, c, _u, m):
        j = json.loads(m.payload)
        c.publish(self.base + "/estado", json.dumps({"on": j.get("on", j.get("abrir")), "abierto": j.get("abrir"), "t": time.time()}), qos=1)

    def telemetria(self, tasa, duracion, fase):
        fin = time.time() + duracion
        paso = 1.0 / tasa
        sig = time.time()
        while time.time() < fin:
            carga = {"t": time.time(), "fase": fase}
            if self.tipo == "sensor":
                carga["valor"] = round(20 + (self.enviados % 50) / 10, 1)
            else:
                carga["on"] = self.enviados % 2 == 0
            self.c.publish(self.base + "/estado", json.dumps(carga), qos=1)
            self.enviados += 1
            sig += paso
            time.sleep(max(0, sig - time.time()))


def fase_telemetria(devs, tasa, duracion, nombre):
    for d in devs:
        d.enviados = 0
    hilos = [threading.Thread(target=d.telemetria, args=(tasa, duracion, nombre)) for d in devs]
    t0 = time.time()
    [h.start() for h in hilos]
    [h.join() for h in hilos]
    return sum(d.enviados for d in devs), t0


def medir_lecturas(db, nombre, t0):
    con = sqlite3.connect(db)
    filas = con.execute("SELECT ts, carga FROM lectura WHERE ts >= ? AND carga LIKE ?", (t0 - 1, f'%"fase": "{nombre}"%')).fetchall()
    con.close()
    lat = [(ts - json.loads(c)["t"]) * 1000 for ts, c in filas]
    return len(filas), lat


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="localhost")
    ap.add_argument("--puerto", type=int, default=1883)
    ap.add_argument("--usuario", default="admin")
    ap.add_argument("--clave", required=True)
    ap.add_argument("--db", required=True, help="ruta del SQLite de la pasarela")
    ap.add_argument("--tasa", type=float, default=2.0, help="mensajes por segundo por dispositivo")
    ap.add_argument("--duracion", type=float, default=60)
    ap.add_argument("--ordenes", type=int, default=120)
    ap.add_argument("--salida", default=os.path.join(os.path.dirname(__file__), "resultados"))
    a = ap.parse_args()

    texto = open(os.path.join(RAIZ, "web", "js", "config.js"), encoding="utf-8").read()
    base = [(i, h, t) for i, _n, h, t in re.findall(PATRON, texto)]
    todos = base + EXTRA

    # Registro con los 4 sorpresa ya aprobados (como lo publica la página)
    adm = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="carga-admin")
    adm.username_pw_set(a.usuario, a.clave)
    adm.connect(a.host, a.puerto, 30); adm.loop_start()
    reg = {"version": 1, "dispositivos": [{"id": i, "nombre": i, "hab": h, "tipo": t, "sorpresa": (i, h, t) in EXTRA} for i, h, t in todos]}
    adm.publish("casa/sistema/registro", json.dumps(reg), qos=1, retain=True).wait_for_publish()
    time.sleep(1.5)

    devs = [Dispositivo(a, i, h, t) for i, h, t in todos]
    time.sleep(1.0)
    r = {"fecha": time.strftime("%Y-%m-%d %H:%M:%S"), "dispositivos_conectados": len(devs),
         "parametros": {"tasa_por_dispositivo": a.tasa, "duracion_s": a.duracion, "ordenes": a.ordenes}}

    print(f"Fase 1: {len(devs)} dispositivos a {a.tasa} msg/s durante {a.duracion} s…", flush=True)
    env, t0 = fase_telemetria(devs, a.tasa, a.duracion, "sostenida")
    time.sleep(2)
    rec, lat = medir_lecturas(a.db, "sostenida", t0)
    r["telemetria_sostenida"] = {"enviados": env, "guardados": rec, "perdida_pct": round(100 * (env - rec) / env, 3),
                                 "mensajes_por_s": round(env / a.duracion, 1), "latencia_a_base_de_datos": resumen(lat)}
    print(json.dumps(r["telemetria_sostenida"], ensure_ascii=False), flush=True)

    print(f"Fase 2: {a.ordenes} órdenes con confirmación…", flush=True)
    con = sqlite3.connect(a.db)
    id_ini = con.execute("SELECT COALESCE(MAX(id), 0) FROM orden").fetchone()[0]
    con.close()
    inter = [d for d in devs if d.tipo != "sensor"]
    for k in range(a.ordenes):
        d = inter[k % len(inter)]
        carga = {"abrir": k % 2 == 0} if d.tipo == "abrir" else {"on": k % 2 == 0}
        adm.publish(d.base + "/set", json.dumps(carga), qos=1)
        time.sleep(0.15)
    time.sleep(6.5)  # deja vencer las que no se confirmen (timeout de 5 s)
    con = sqlite3.connect(a.db)
    o = con.execute("SELECT estado, latencia_ms FROM orden WHERE id > ?", (id_ini,)).fetchall()
    con.close()
    conf = [x[1] for x in o if x[0] == "confirmada"]
    r["ordenes"] = {"enviadas": a.ordenes, "registradas": len(o), "confirmadas": len(conf),
                    "fallidas": sum(1 for x in o if x[0] == "fallida"), "pendientes": sum(1 for x in o if x[0] == "pendiente"),
                    "latencia_ida_y_vuelta": resumen(conf)}
    print(json.dumps(r["ordenes"], ensure_ascii=False), flush=True)

    tasa_e = a.tasa * 10
    dur_e = 15
    print(f"Fase 3: estrés a {tasa_e} msg/s por dispositivo durante {dur_e} s…", flush=True)
    env, t0 = fase_telemetria(devs, tasa_e, dur_e, "estres")
    time.sleep(4)
    rec, lat = medir_lecturas(a.db, "estres", t0)
    r["estres"] = {"enviados": env, "guardados": rec, "perdida_pct": round(100 * (env - rec) / env, 3),
                   "mensajes_por_s": round(env / dur_e, 1), "latencia_a_base_de_datos": resumen(lat)}
    print(json.dumps(r["estres"], ensure_ascii=False), flush=True)

    for d in devs:
        d.c.loop_stop(); d.c.disconnect()
    os.makedirs(a.salida, exist_ok=True)
    ruta = os.path.join(a.salida, "resultados_carga.json")
    json.dump(r, open(ruta, "w"), ensure_ascii=False, indent=2)
    print("Resultados guardados en", ruta)


if __name__ == "__main__":
    main()
