"""Pruebas de la API: JWT, control de acceso por roles (RBAC) y flujo de órdenes."""
import pytest
from fastapi.testclient import TestClient

from casaiot_pasarela.api import crear_app
from casaiot_pasarela.seguridad import hash_clave


@pytest.fixture
def cliente(db, pasarela):
    db.guardar_usuario("admin", hash_clave("clave-admin"), "admin")
    db.guardar_usuario("docente", hash_clave("clave-consulta"), "consulta")
    return TestClient(crear_app(pasarela))


def token(cliente, u, c):
    r = cliente.post("/api/token", data={"username": u, "password": c})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def test_salud_sin_token(cliente):
    assert cliente.get("/api/salud").json()["estado"] == "ok"


def test_sin_token_401(cliente):
    assert cliente.get("/api/dispositivos").status_code == 401


def test_clave_incorrecta_401_y_queda_auditado(cliente, db):
    assert cliente.post("/api/token", data={"username": "admin", "password": "mala"}).status_code == 401
    assert db.q("SELECT accion FROM auditoria ORDER BY id DESC LIMIT 1")[0]["accion"] == "ingreso_fallido"


def test_token_alterado_401(cliente):
    h = token(cliente, "admin", "clave-admin")
    h["Authorization"] = h["Authorization"][:-3] + "abc"
    assert cliente.get("/api/dispositivos", headers=h).status_code == 401


def test_consulta_puede_leer(cliente):
    h = token(cliente, "docente", "clave-consulta")
    r = cliente.get("/api/dispositivos", headers=h)
    assert r.status_code == 200 and len(r.json()) == 20


@pytest.mark.parametrize("metodo,ruta", [
    ("post", "/api/dispositivos/luz-sala/orden"),
    ("get", "/api/auditoria"),
    ("get", "/api/auditoria/verificar"),
])
def test_consulta_no_puede_controlar_ni_ver_auditoria(cliente, metodo, ruta):
    h = token(cliente, "docente", "clave-consulta")
    r = getattr(cliente, metodo)(ruta, headers=h, **({"json": {"valor": True}} if metodo == "post" else {}))
    assert r.status_code == 403


def test_admin_envia_orden_y_se_confirma(cliente, pasarela, enviados, db):
    h = token(cliente, "admin", "clave-admin")
    r = cliente.post("/api/dispositivos/luz-sala/orden", headers=h, json={"valor": True})
    assert r.status_code == 202
    oid = r.json()["orden_id"]
    assert enviados[-1][0] == "casa/sala/luz-sala/set"
    pasarela.procesar("casa/sala/luz-sala/estado", '{"on":true}')
    o = [x for x in cliente.get("/api/ordenes", headers=h).json() if x["id"] == oid][0]
    assert o["estado"] == "confirmada"


def test_orden_a_dispositivo_inexistente_404(cliente):
    h = token(cliente, "admin", "clave-admin")
    assert cliente.post("/api/dispositivos/no-existe/orden", headers=h, json={"valor": True}).status_code == 404


def test_verificar_auditoria(cliente):
    h = token(cliente, "admin", "clave-admin")
    r = cliente.get("/api/auditoria/verificar", headers=h).json()
    assert r["integra"] is True and r["registros"] > 0


def test_openapi_disponible(cliente):
    spec = cliente.get("/api/openapi.json").json()
    assert "/api/dispositivos/{dispositivo_id}/orden" in spec["paths"]
