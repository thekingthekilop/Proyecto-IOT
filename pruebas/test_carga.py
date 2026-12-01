"""Pruebas unitarias: interpretación de cargas MQTT."""
from casaiot_pasarela import carga


def test_interruptor_json():
    assert carga.leer("interruptor", '{"on": true, "rssi": -61}') == {"on": True, "rssi": -61}


def test_interruptor_texto_plano():
    assert carga.leer("interruptor", "ON") == {"on": True}
    assert carga.leer("interruptor", "0") == {"on": False}


def test_potencia_del_enchufe():
    assert carga.leer("interruptor", '{"on":true,"potencia":"62"}')["potencia"] == 62.0


def test_abrir_cerrar():
    assert carga.leer("abrir", '{"abierto": false}') == {"abierto": False}
    assert carga.leer("abrir", '{"abrir": true}') == {"abierto": True}


def test_sensor_numerico_y_coma_decimal():
    assert carga.leer("sensor", "24,3") == {"valor": 24.3}
    assert carga.leer("sensor", '{"valor": "22.5", "humedad": 61}') == {"valor": 22.5, "humedad": 61}


def test_sensor_de_estado_con_alerta():
    assert carga.leer("sensor", '{"valor":"Gas detectado","alerta":true}') == {"valor": "Gas detectado", "alerta": True}


def test_carga_vacia_no_rompe():
    assert carga.leer("sensor", "") == {}
    assert carga.leer("interruptor", "basura") == {}


def test_en_linea():
    assert carga.en_linea("1") and carga.en_linea("online")
    assert not carga.en_linea("0")
