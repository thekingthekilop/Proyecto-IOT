"""Servicio MQTT de la pasarela: escucha casa/#, guarda todo en SQLite, rastrea órdenes y aplica reglas."""
import json
import logging
import ssl
import threading
import time

from . import carga, registro, reglas

log = logging.getLogger("casaiot.pasarela")


def coincide(tipo, estado, valor):
    if tipo == "interruptor":
        return "on" in estado and bool(estado["on"]) == bool(valor)
    if tipo == "abrir":
        return "abierto" in estado and bool(estado["abierto"]) == bool(valor)
    return False


class Pasarela:
    def __init__(self, cfg, db, publicador=None):
        self.cfg, self.db = cfg, db
        self.por_topic, self.tipos, self.estados = {}, {}, {}
        self.desconocidos, self._propias = set(), set()
        self._intrusion = False
        self.conectado = False
        self.cliente = None
        self._publicador = publicador  # para pruebas: función (topic, carga, retener)
        self._parar = threading.Event()

    # ------------------------------------------------------------------
    def cargar_inicial(self):
        devs = registro.desde_config_js(self.cfg.config_js)
        with self.db.transaccion():
            for d in devs:
                self.db.guardar_dispositivo(d)
            self.db.auditar("pasarela", "arranque", None, {"dispositivos": len(devs)})
        self.indexar()
        return len(devs)

    def indexar(self):
        self.por_topic.clear()
        for d in self.db.dispositivos():
            self.tipos[d["id"]] = d["tipo"]
            self.por_topic[d["topic_estado"]] = (d["id"], "estado")
            if d["topic_set"]:
                self.por_topic[d["topic_set"]] = (d["id"], "set")
            if d["topic_online"]:
                self.por_topic[d["topic_online"]] = (d["id"], "online")

    # ------------------------------------------------------------------
    def procesar(self, topic, texto, ts=None):
        """Núcleo de la pasarela. No depende de MQTT, así se puede probar directamente."""
        ts = ts or time.time()
        if topic == "casa/sistema/registro":
            if texto:
                self.aplicar_registro(texto)
            return
        if topic.startswith("casa/sistema/"):
            return
        if topic.startswith("casa/descubrir/"):
            if texto:
                self.db.auditar("dispositivo", "dispositivo_detectado", topic.split("/")[2], texto[:500], ts)
            return
        if topic.startswith("casa/config/"):
            if texto:
                self.db.auditar("admin", "dispositivo_aprobado", topic.split("/")[2], texto[:500], ts)
            return
        hit = self.por_topic.get(topic)
        if not hit:
            if texto and not topic.endswith("/set") and topic not in self.desconocidos:
                self.desconocidos.add(topic)
                self.db.auditar("desconocido", "topic_desconocido", topic, texto[:200], ts)
            return
        id_, campo = hit
        if campo == "online":
            self._online(id_, texto, ts)
        elif campo == "set":
            self._orden_vista(topic, id_, texto, ts)
        else:
            self._estado(id_, texto, ts)

    def _online(self, id_, texto, ts):
        v = carga.en_linea(texto)
        antes = self.db.dispositivo(id_)
        self.db.marcar_en_linea(id_, v, ts)
        if antes and bool(antes["en_linea"]) != v:
            self.db.auditar("dispositivo", "conectado" if v else "desconectado", id_, None, ts)

    def _orden_vista(self, topic, id_, texto, ts):
        if (topic, texto) in self._propias:  # es el eco de una orden que envió la propia pasarela
            self._propias.discard((topic, texto))
            return
        try:
            j = json.loads(texto)
            valor = bool(j.get("abrir", j.get("on")))
        except (ValueError, AttributeError):
            valor = carga.leer("interruptor", texto).get("on", False)
        with self.db.transaccion():
            oid = self.db.crear_orden(id_, valor, "web", ts)
            self.db.auditar("admin", "orden_enviada", id_, {"orden": oid, "valor": valor, "origen": "web"}, ts)

    def _estado(self, id_, texto, ts):
        tipo = self.tipos[id_]
        est = carga.leer(tipo, texto)
        antes = self.estados.get(id_, {})
        with self.db.transaccion():
            self.db.guardar_lectura(id_, est, texto, ts)
            o = self.db.orden_pendiente(id_)
            if o and coincide(tipo, est, o["valor"]):
                lat = self.db.cerrar_orden(o["id"], "confirmada", ts)
                self.db.auditar("dispositivo", "orden_confirmada", id_, {"orden": o["id"], "latencia_ms": round(lat or 0, 1)}, ts)
            if est.get("alerta") and not antes.get("alerta"):
                self.db.auditar("dispositivo", "alerta", id_, texto[:200], ts)
        self.estados[id_] = dict(antes, **est)
        if self.cfg.reglas_activas:
            for destino, valor, motivo in reglas.evaluar(id_, est, self.estados):
                if destino in self.tipos:
                    self.ordenar(destino, valor, origen="regla", actor="pasarela", motivo=motivo)
                    self.estados.setdefault(destino, {})["on"] = valor
        intr = reglas.intrusion(self.estados)
        if intr and not self._intrusion:
            self.db.auditar("pasarela", "intrusion", "alarma", None, ts)
            self.publicar("casa/sistema/alerta", json.dumps({"tipo": "intrusion", "ts": ts}), False)
        self._intrusion = intr

    def aplicar_registro(self, texto):
        try:
            devs = registro.desde_registro(texto)
        except (ValueError, KeyError) as e:
            log.warning("Registro inválido: %s", e)
            return
        with self.db.transaccion():
            for d in devs:
                self.db.guardar_dispositivo(d)
            self.db.auditar("admin", "registro_actualizado", None, {"dispositivos": len(devs)})
        self.indexar()

    # ------------------------------------------------------------------
    def ordenar(self, id_, valor, origen="api", actor="admin", motivo=None):
        d = self.db.dispositivo(id_)
        if not d:
            raise KeyError(id_)
        if d["tipo"] == "sensor":
            raise ValueError("Un sensor no recibe órdenes")
        c = json.dumps({"abrir": bool(valor)} if d["tipo"] == "abrir" else {"on": bool(valor)})
        with self.db.transaccion():
            oid = self.db.crear_orden(id_, valor, origen)
            self.db.auditar(actor, "orden_enviada", id_, {"orden": oid, "valor": bool(valor), "origen": origen, "motivo": motivo})
        self._propias.add((d["topic_set"], c))
        self.publicar(d["topic_set"], c, False)
        return oid

    def vencer_ordenes(self, ahora=None):
        n = 0
        for o in self.db.ordenes_vencidas(self.cfg.timeout_orden, ahora):
            with self.db.transaccion():
                self.db.cerrar_orden(o["id"], "fallida", ahora)
                self.db.auditar("pasarela", "orden_fallida", o["dispositivo_id"], {"orden": o["id"], "motivo": "sin confirmación"})
            n += 1
        return n

    # ------------------------------------------------------------------
    def publicar(self, topic, carga_, retener=False):
        if self._publicador:
            return self._publicador(topic, carga_, retener)
        if self.cliente is not None:
            self.cliente.publish(topic, carga_, qos=1, retain=retener)

    def iniciar_mqtt(self):
        import paho.mqtt.client as mqtt
        c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="casaiot-pasarela")
        c.username_pw_set(self.cfg.mqtt_usuario, self.cfg.mqtt_clave)
        c.will_set("casa/sistema/pasarela/online", "0", qos=1, retain=True)
        if self.cfg.mqtt_tls:
            c.tls_set(ca_certs=self.cfg.mqtt_ca or None, tls_version=ssl.PROTOCOL_TLS_CLIENT)

        def al_conectar(cl, _u, _f, rc, _p=None):
            if rc == 0:
                self.conectado = True
                cl.subscribe("casa/#", qos=1)
                cl.publish("casa/sistema/pasarela/online", "1", qos=1, retain=True)
                self.db.auditar("pasarela", "conexion_mqtt", f"{self.cfg.mqtt_host}:{self.cfg.mqtt_puerto}")
                log.info("Conectada al broker %s:%s", self.cfg.mqtt_host, self.cfg.mqtt_puerto)
            else:
                log.error("El broker rechazó la conexión: %s", rc)

        def al_desconectar(_cl, _u, _f, rc, _p=None):
            self.conectado = False
            log.warning("Desconectada del broker (%s). Reintentando…", rc)

        def al_mensaje(_cl, _u, msg):
            try:
                self.procesar(msg.topic, msg.payload.decode("utf-8", "replace"))
            except Exception:  # un mensaje malo no debe tumbar la pasarela
                log.exception("Error procesando %s", msg.topic)

        c.on_connect, c.on_disconnect, c.on_message = al_conectar, al_desconectar, al_mensaje
        c.reconnect_delay_set(1, 10)
        c.connect_async(self.cfg.mqtt_host, self.cfg.mqtt_puerto, keepalive=30)
        c.loop_start()
        self.cliente = c
        threading.Thread(target=self._vigilante, daemon=True).start()

    def _vigilante(self):
        while not self._parar.wait(1.0):
            try:
                self.vencer_ordenes()
            except Exception:
                log.exception("Error revisando órdenes vencidas")

    def detener(self):
        self._parar.set()
        if self.cliente is not None:
            self.cliente.publish("casa/sistema/pasarela/online", "0", qos=1, retain=True)
            self.cliente.loop_stop()
            self.cliente.disconnect()
