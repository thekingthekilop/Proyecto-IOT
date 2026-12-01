"""Pruebas de integración con un Mosquitto real usando la MISMA configuración y ACL de la Raspberry Pi.
Se saltan solas si Mosquitto no está instalado (sudo apt install mosquitto)."""
import os
import shutil
import socket
import subprocess
import tempfile
import threading
import time

import pytest

paho = pytest.importorskip("paho.mqtt.client")
MOSQ = shutil.which("mosquitto") or "/usr/sbin/mosquitto"
PASSWD = shutil.which("mosquitto_passwd") or "/usr/bin/mosquitto_passwd"
pytestmark = pytest.mark.skipif(not os.path.exists(MOSQ), reason="Mosquitto no está instalado")

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
USUARIOS = {"admin": "admin-123", "pasarela": "pasarela-123", "invitado": "invitado-123", "luz-sala": "luz-123"}


def puerto_libre():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


@pytest.fixture(scope="module")
def broker():
    d = tempfile.mkdtemp()
    puerto = puerto_libre()
    pw = os.path.join(d, "passwd")
    open(pw, "w").close()
    for u, c in USUARIOS.items():
        subprocess.run([PASSWD, "-b", pw, u, c], check=True, capture_output=True)
    shutil.copy(os.path.join(RAIZ, "raspberry", "mosquitto", "acl"), os.path.join(d, "acl"))
    os.chmod(pw, 0o600); os.chmod(os.path.join(d, "acl"), 0o600)
    conf = os.path.join(d, "m.conf")
    with open(conf, "w") as f:
        f.write(f"per_listener_settings false\nallow_anonymous false\npassword_file {pw}\nacl_file {d}/acl\n"
                f"listener {puerto} 127.0.0.1\n" + ("user root\n" if os.geteuid() == 0 else ""))
    proc = subprocess.Popen([MOSQ, "-c", conf], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(50):
        try:
            socket.create_connection(("127.0.0.1", puerto), 0.2).close(); break
        except OSError:
            time.sleep(0.1)
    yield {"puerto": puerto}
    proc.terminate(); proc.wait(5); shutil.rmtree(d, ignore_errors=True)


def cliente(broker, usuario, clave=None, will=None):
    c = paho.Client(paho.CallbackAPIVersion.VERSION2, client_id=f"{usuario}-{time.time_ns()}")
    c.username_pw_set(usuario, clave if clave is not None else USUARIOS[usuario])
    if will:
        c.will_set(*will, qos=1, retain=True)
    listo = threading.Event(); rc_ = {}
    c.on_connect = lambda cl, u, f, rc, p=None: (rc_.update(rc=rc), listo.set())
    c.connect("127.0.0.1", broker["puerto"], 30)
    c.loop_start()
    listo.wait(3)
    c.rc = rc_.get("rc")
    return c


def escuchar(broker, topic):
    recibidos = []
    c = cliente(broker, "admin")
    c.on_message = lambda cl, u, m: recibidos.append((m.topic, m.payload.decode()))
    c.subscribe(topic, qos=1)
    time.sleep(0.3)
    return c, recibidos


def test_sin_credenciales_se_rechaza(broker):
    c = cliente(broker, "admin", clave="clave-mala")
    assert c.rc is not None and c.rc != 0
    c.loop_stop()


def test_acl_cada_dispositivo_solo_en_su_topic(broker):
    esc, rec = escuchar(broker, "casa/#")
    dev = cliente(broker, "luz-sala")
    dev.publish("casa/cocina/gas/estado", '{"valor":"falso","alerta":true}', qos=1)  # no es suyo
    dev.publish("casa/sala/luz-sala/estado", '{"on":true}', qos=1)  # sí es suyo
    time.sleep(0.8)
    topics = [t for t, _ in rec]
    assert "casa/sala/luz-sala/estado" in topics
    assert "casa/cocina/gas/estado" not in topics
    for c in (dev, esc):
        c.loop_stop(); c.disconnect()


def test_acl_invitado_solo_puede_anunciarse(broker):
    esc, rec = escuchar(broker, "#")
    inv = cliente(broker, "invitado")
    inv.publish("casa/sala/luz-sala/set", '{"on":true}', qos=1)
    inv.publish("casa/descubrir/docente-1", '{"modelo":"DHT11"}', qos=1)
    time.sleep(0.8)
    topics = [t for t, _ in rec]
    assert "casa/descubrir/docente-1" in topics and "casa/sala/luz-sala/set" not in topics
    inv.publish("casa/descubrir/docente-1", "", qos=1, retain=True)
    for c in (inv, esc):
        c.loop_stop(); c.disconnect()


def test_flujo_completo_web_pasarela_dispositivo(broker, cfg, db):
    from casaiot_pasarela.servicio import Pasarela
    cfg.mqtt_host, cfg.mqtt_puerto, cfg.mqtt_usuario, cfg.mqtt_clave = "127.0.0.1", broker["puerto"], "pasarela", USUARIOS["pasarela"]
    p = Pasarela(cfg, db); p.cargar_inicial(); p.iniciar_mqtt()
    for _ in range(30):
        if p.conectado: break
        time.sleep(0.1)
    # dispositivo real simulado: responde a su /set con su /estado
    dev = cliente(broker, "luz-sala", will=("casa/sala/luz-sala/online", "0"))
    dev.publish("casa/sala/luz-sala/online", "1", qos=1, retain=True)
    dev.on_message = lambda cl, u, m: cl.publish("casa/sala/luz-sala/estado", m.payload.decode(), qos=1, retain=True)
    dev.subscribe("casa/sala/luz-sala/set", qos=1)
    web = cliente(broker, "admin")
    time.sleep(0.4)
    web.publish("casa/sala/luz-sala/set", '{"on":true}', qos=1)  # lo que hace la página
    for _ in range(30):
        os_ = db.ordenes()
        if os_ and os_[0]["estado"] == "confirmada": break
        time.sleep(0.1)
    o = db.ordenes()[0]
    assert o["estado"] == "confirmada" and o["origen"] == "web" and o["latencia_ms"] < 1000
    assert db.dispositivo("luz-sala")["en_linea"] == 1
    # el dispositivo se cae sin avisar: el broker publica su último deseo y la pasarela lo registra
    dev._sock.close() if getattr(dev, "_sock", None) else None
    dev.loop_stop()
    for _ in range(80):
        if db.dispositivo("luz-sala")["en_linea"] == 0: break
        time.sleep(0.25)
    assert db.dispositivo("luz-sala")["en_linea"] == 0
    assert db.verificar_auditoria()[0]
    web.loop_stop(); web.disconnect(); p.detener()
