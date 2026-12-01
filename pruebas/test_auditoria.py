"""Pruebas unitarias: la auditoría es encadenada (SHA-256) e inmutable."""
import sqlite3

import pytest


def test_cadena_integra(db):
    for i in range(20):
        db.auditar("admin", "prueba", f"obj{i}", {"n": i})
    ok, roto, total = db.verificar_auditoria()
    assert ok and roto is None and total == 20


def test_no_se_puede_modificar_ni_borrar(db):
    db.auditar("admin", "orden_enviada", "luz-sala")
    with pytest.raises(sqlite3.DatabaseError, match="inmutable"):
        db.con.execute("UPDATE auditoria SET actor = 'otro'")
    with pytest.raises(sqlite3.DatabaseError, match="inmutable"):
        db.con.execute("DELETE FROM auditoria")


def test_detecta_alteracion_aunque_quiten_los_triggers(db):
    for i in range(5):
        db.auditar("admin", "prueba", f"obj{i}")
    db.con.execute("DROP TRIGGER auditoria_sin_update")
    db.con.execute("UPDATE auditoria SET actor = 'atacante' WHERE id = 3")
    ok, roto, _ = db.verificar_auditoria()
    assert not ok and roto == 3


def test_cada_registro_apunta_al_anterior(db):
    a = db.auditar("admin", "uno")
    db.auditar("admin", "dos")
    filas = db.q("SELECT hash, hash_prev FROM auditoria ORDER BY id")
    assert filas[1]["hash_prev"] == a == filas[0]["hash"]
