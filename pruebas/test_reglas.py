"""Pruebas de las reglas automáticas."""
from casaiot_pasarela import reglas


def test_gas_enciende_extractor_y_arma_alarma():
    acc = reglas.evaluar("gas", {"alerta": True}, {})
    assert {(a[0], a[1]) for a in acc} == {("extractor", True), ("alarma", True)}


def test_gas_no_repite_si_ya_estan_activos():
    assert reglas.evaluar("gas", {"alerta": True}, {"extractor": {"on": True}, "alarma": {"on": True}}) == []


def test_fuga_de_agua_cierra_riego():
    assert reglas.evaluar("fuga-agua", {"alerta": True}, {"riego": {"on": True}}) == [("riego", False, "Fuga de agua: cerrar riego")]


def test_intrusion():
    assert reglas.intrusion({"alarma": {"on": True}, "puerta": {"abierto": True}})
    assert not reglas.intrusion({"alarma": {"on": False}, "puerta": {"abierto": True}})


def test_regla_de_gas_en_la_pasarela(db, pasarela, enviados):
    pasarela.procesar("casa/cocina/gas/estado", '{"valor":"Gas detectado","alerta":true}')
    topics = [e[0] for e in enviados]
    assert "casa/cocina/extractor/set" in topics and "casa/exterior/alarma/set" in topics
    assert {o["origen"] for o in db.ordenes()} == {"regla"}
