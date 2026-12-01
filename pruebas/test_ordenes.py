"""Pruebas del flujo transaccional: orden → confirmación del dispositivo → registro; o vence y queda fallida."""
import time

import pytest


def test_carga_los_20_dispositivos(db, pasarela):
    assert len(db.dispositivos()) == 20


def test_orden_desde_la_web_y_confirmacion(db, pasarela):
    t0 = time.time()
    pasarela.procesar("casa/sala/luz-sala/set", '{"on":true}', t0)
    o = db.ordenes()[0]
    assert o["estado"] == "pendiente" and o["origen"] == "web"
    pasarela.procesar("casa/sala/luz-sala/estado", '{"on":true,"rssi":-60}', t0 + 0.12)
    o = db.ordenes()[0]
    assert o["estado"] == "confirmada"
    assert o["latencia_ms"] == pytest.approx(120, abs=1)
    assert db.lecturas("luz-sala")[0]["activo"] == 1
    acciones = [a["accion"] for a in db.q("SELECT accion FROM auditoria ORDER BY id")]
    assert acciones[-2:] == ["orden_enviada", "orden_confirmada"]


def test_estado_distinto_no_confirma(db, pasarela):
    t0 = time.time()
    pasarela.procesar("casa/sala/luz-sala/set", '{"on":true}', t0)
    pasarela.procesar("casa/sala/luz-sala/estado", '{"on":false}', t0 + 0.1)
    assert db.ordenes()[0]["estado"] == "pendiente"


def test_orden_sin_respuesta_queda_fallida(db, pasarela):
    t0 = time.time() - 10
    pasarela.procesar("casa/cocina/extractor/set", '{"on":true}', t0)
    assert pasarela.vencer_ordenes() == 1
    o = db.ordenes()[0]
    assert o["estado"] == "fallida"
    assert db.q("SELECT accion FROM auditoria ORDER BY id DESC LIMIT 1")[0]["accion"] == "orden_fallida"


def test_orden_por_api_publica_y_no_se_duplica_con_el_eco(db, pasarela, enviados):
    oid = pasarela.ordenar("cerradura", True, origen="api", actor="admin")
    assert enviados[-1][0] == "casa/entrada/cerradura/set" and '"abrir": true' in enviados[-1][1]
    pasarela.procesar(enviados[-1][0], enviados[-1][1])  # llega el eco del broker
    assert len(db.ordenes()) == 1 and db.ordenes()[0]["id"] == oid


def test_un_sensor_no_recibe_ordenes(pasarela):
    with pytest.raises(ValueError):
        pasarela.ordenar("temperatura", True)


def test_transaccion_hace_rollback_si_algo_falla(db, pasarela):
    antes = len(db.ordenes())
    with pytest.raises(RuntimeError):
        with db.transaccion():
            db.crear_orden("luz-sala", True, "web")
            raise RuntimeError("falla a mitad de la transacción")
    assert len(db.ordenes()) == antes


def test_lectura_de_sensor_numerico(db, pasarela):
    pasarela.procesar("casa/sala/temperatura/estado", '{"valor":24.6,"humedad":60}')
    l = db.lecturas("temperatura")[0]
    assert l["valor_num"] == 24.6 and db.dispositivo("temperatura")["en_linea"] == 1


def test_topic_desconocido_se_audita_una_vez(db, pasarela):
    pasarela.procesar("externo/sensor1", "23.5")
    pasarela.procesar("externo/sensor1", "23.6")
    assert len(db.q("SELECT * FROM auditoria WHERE accion = 'topic_desconocido'")) == 1


def test_registro_de_la_pagina_agrega_dispositivo_aprobado(db, pasarela):
    import json
    reg = {"dispositivos": [{"id": "temp-habitacion", "nombre": "Temperatura habitación", "hab": "habitacion", "tipo": "sensor",
                             "icono": "thermo", "topic": "casa/habitacion/temp-habitacion", "sorpresa": True}]}
    pasarela.procesar("casa/sistema/registro", json.dumps(reg))
    assert db.dispositivo("temp-habitacion")["sorpresa"] == 1
    pasarela.procesar("casa/habitacion/temp-habitacion/estado", "22.8")
    assert db.lecturas("temp-habitacion")[0]["valor_num"] == 22.8
