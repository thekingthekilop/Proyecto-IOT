"""Persistencia en SQLite: dispositivos, lecturas, órdenes y auditoría encadenada (inmutable)."""
import hashlib
import json
import sqlite3
import threading
import time

ESQUEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS dispositivo (
    id            TEXT PRIMARY KEY,
    nombre        TEXT NOT NULL,
    habitacion    TEXT NOT NULL,
    tipo          TEXT NOT NULL CHECK (tipo IN ('interruptor', 'abrir', 'sensor')),
    icono         TEXT,
    modelo        TEXT,
    topic_estado  TEXT NOT NULL UNIQUE,
    topic_set     TEXT,
    topic_online  TEXT,
    sorpresa      INTEGER NOT NULL DEFAULT 0,
    en_linea      INTEGER NOT NULL DEFAULT 0,
    ultima_vez    REAL,
    creado        REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS lectura (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    dispositivo_id TEXT NOT NULL REFERENCES dispositivo(id) ON DELETE CASCADE,
    ts             REAL NOT NULL,
    valor_num      REAL,
    valor_txt      TEXT,
    activo         INTEGER,
    alerta         INTEGER NOT NULL DEFAULT 0,
    carga          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_lectura_disp_ts ON lectura (dispositivo_id, ts);

CREATE TABLE IF NOT EXISTS orden (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    dispositivo_id  TEXT NOT NULL REFERENCES dispositivo(id) ON DELETE CASCADE,
    ts_envio        REAL NOT NULL,
    valor           INTEGER NOT NULL,
    origen          TEXT NOT NULL,
    estado          TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'confirmada', 'fallida')),
    ts_cierre       REAL,
    latencia_ms     REAL
);
CREATE INDEX IF NOT EXISTS ix_orden_estado ON orden (estado);

CREATE TABLE IF NOT EXISTS auditoria (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    ts         REAL NOT NULL,
    actor      TEXT NOT NULL,
    accion     TEXT NOT NULL,
    objeto     TEXT,
    detalle    TEXT,
    hash_prev  TEXT NOT NULL,
    hash       TEXT NOT NULL UNIQUE
);

-- La auditoría es de solo inserción: no se puede modificar ni borrar.
CREATE TRIGGER IF NOT EXISTS auditoria_sin_update BEFORE UPDATE ON auditoria
BEGIN SELECT RAISE(ABORT, 'La auditoria es inmutable'); END;
CREATE TRIGGER IF NOT EXISTS auditoria_sin_delete BEFORE DELETE ON auditoria
BEGIN SELECT RAISE(ABORT, 'La auditoria es inmutable'); END;

CREATE TABLE IF NOT EXISTS usuario_api (
    usuario  TEXT PRIMARY KEY,
    hash     TEXT NOT NULL,
    rol      TEXT NOT NULL CHECK (rol IN ('admin', 'consulta'))
);
"""

GENESIS = "0" * 64


def huella(prev, ts, actor, accion, objeto, detalle):
    datos = json.dumps([prev, round(ts, 6), actor, accion, objeto, detalle], ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(datos.encode("utf-8")).hexdigest()


class BaseDatos:
    def __init__(self, ruta=":memory:"):
        self.ruta = ruta
        self._lock = threading.RLock()
        self.con = sqlite3.connect(ruta, check_same_thread=False, isolation_level=None)
        self.con.row_factory = sqlite3.Row
        self.con.executescript(ESQUEMA)

    # ---------- utilidades ----------
    def transaccion(self):
        """Uso: with db.transaccion(): ...  (todo o nada)."""
        return _Transaccion(self)

    def q(self, sql, args=()):
        with self._lock:
            return [dict(r) for r in self.con.execute(sql, args).fetchall()]

    # ---------- auditoría ----------
    def auditar(self, actor, accion, objeto=None, detalle=None, ts=None):
        ts = time.time() if ts is None else ts
        det = detalle if isinstance(detalle, str) or detalle is None else json.dumps(detalle, ensure_ascii=False)
        with self._lock:
            fila = self.con.execute("SELECT hash FROM auditoria ORDER BY id DESC LIMIT 1").fetchone()
            prev = fila["hash"] if fila else GENESIS
            h = huella(prev, ts, actor, accion, objeto, det)
            self.con.execute(
                "INSERT INTO auditoria (ts, actor, accion, objeto, detalle, hash_prev, hash) VALUES (?,?,?,?,?,?,?)",
                (ts, actor, accion, objeto, det, prev, h))
            return h

    def verificar_auditoria(self):
        """Recalcula la cadena. Devuelve (ok, id_del_primer_registro_alterado, total)."""
        prev = GENESIS
        filas = self.q("SELECT * FROM auditoria ORDER BY id")
        for f in filas:
            if f["hash_prev"] != prev or huella(prev, f["ts"], f["actor"], f["accion"], f["objeto"], f["detalle"]) != f["hash"]:
                return False, f["id"], len(filas)
            prev = f["hash"]
        return True, None, len(filas)

    # ---------- dispositivos ----------
    def guardar_dispositivo(self, d):
        with self._lock:
            self.con.execute("""
                INSERT INTO dispositivo (id, nombre, habitacion, tipo, icono, modelo, topic_estado, topic_set, topic_online, sorpresa, creado)
                VALUES (:id, :nombre, :habitacion, :tipo, :icono, :modelo, :topic_estado, :topic_set, :topic_online, :sorpresa, :creado)
                ON CONFLICT(id) DO UPDATE SET nombre=excluded.nombre, habitacion=excluded.habitacion, tipo=excluded.tipo,
                    icono=excluded.icono, modelo=excluded.modelo, topic_estado=excluded.topic_estado,
                    topic_set=excluded.topic_set, topic_online=excluded.topic_online, sorpresa=excluded.sorpresa
            """, dict({"icono": None, "modelo": None, "sorpresa": 0, "creado": time.time()}, **d))

    def dispositivos(self):
        return self.q("SELECT * FROM dispositivo ORDER BY habitacion, nombre")

    def dispositivo(self, id_):
        r = self.q("SELECT * FROM dispositivo WHERE id = ?", (id_,))
        return r[0] if r else None

    def marcar_en_linea(self, id_, en_linea, ts=None):
        with self._lock:
            self.con.execute("UPDATE dispositivo SET en_linea = ?, ultima_vez = ? WHERE id = ?", (1 if en_linea else 0, ts or time.time(), id_))

    # ---------- lecturas ----------
    def guardar_lectura(self, id_, estado, carga, ts=None):
        ts = ts or time.time()
        v = estado.get("valor")
        num = float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
        txt = None if num is not None or v is None else str(v)
        activo = None
        for k in ("on", "abierto", "movimiento"):
            if k in estado:
                activo = 1 if estado[k] else 0
        with self._lock:
            self.con.execute(
                "INSERT INTO lectura (dispositivo_id, ts, valor_num, valor_txt, activo, alerta, carga) VALUES (?,?,?,?,?,?,?)",
                (id_, ts, num, txt, activo, 1 if estado.get("alerta") else 0, carga))
            self.con.execute("UPDATE dispositivo SET en_linea = 1, ultima_vez = ? WHERE id = ?", (ts, id_))

    def lecturas(self, id_, limite=100, desde=None):
        if desde is None:
            return self.q("SELECT * FROM lectura WHERE dispositivo_id = ? ORDER BY ts DESC LIMIT ?", (id_, limite))
        return self.q("SELECT * FROM lectura WHERE dispositivo_id = ? AND ts >= ? ORDER BY ts DESC LIMIT ?", (id_, desde, limite))

    # ---------- órdenes ----------
    def crear_orden(self, id_, valor, origen, ts=None):
        with self._lock:
            cur = self.con.execute("INSERT INTO orden (dispositivo_id, ts_envio, valor, origen) VALUES (?,?,?,?)",
                                   (id_, ts or time.time(), 1 if valor else 0, origen))
            return cur.lastrowid

    def orden_pendiente(self, id_):
        r = self.q("SELECT * FROM orden WHERE dispositivo_id = ? AND estado = 'pendiente' ORDER BY id DESC LIMIT 1", (id_,))
        return r[0] if r else None

    def cerrar_orden(self, orden_id, estado, ts=None):
        ts = ts or time.time()
        with self._lock:
            o = self.con.execute("SELECT ts_envio FROM orden WHERE id = ?", (orden_id,)).fetchone()
            lat = (ts - o["ts_envio"]) * 1000 if o else None
            self.con.execute("UPDATE orden SET estado = ?, ts_cierre = ?, latencia_ms = ? WHERE id = ? AND estado = 'pendiente'",
                             (estado, ts, lat, orden_id))
            return lat

    def ordenes(self, estado=None, limite=100):
        if estado:
            return self.q("SELECT * FROM orden WHERE estado = ? ORDER BY id DESC LIMIT ?", (estado, limite))
        return self.q("SELECT * FROM orden ORDER BY id DESC LIMIT ?", (limite,))

    def ordenes_vencidas(self, timeout, ahora=None):
        ahora = ahora or time.time()
        return self.q("SELECT * FROM orden WHERE estado = 'pendiente' AND ts_envio < ?", (ahora - timeout,))

    # ---------- usuarios API ----------
    def guardar_usuario(self, usuario, hash_, rol):
        with self._lock:
            self.con.execute("INSERT INTO usuario_api (usuario, hash, rol) VALUES (?,?,?) ON CONFLICT(usuario) DO UPDATE SET hash=excluded.hash, rol=excluded.rol",
                             (usuario, hash_, rol))

    def usuario(self, usuario):
        r = self.q("SELECT * FROM usuario_api WHERE usuario = ?", (usuario,))
        return r[0] if r else None

    def metricas(self):
        m = self.q("""SELECT
            (SELECT COUNT(*) FROM dispositivo) AS dispositivos,
            (SELECT COUNT(*) FROM dispositivo WHERE en_linea = 1) AS en_linea,
            (SELECT COUNT(*) FROM lectura) AS lecturas,
            (SELECT COUNT(*) FROM orden) AS ordenes,
            (SELECT COUNT(*) FROM orden WHERE estado = 'confirmada') AS confirmadas,
            (SELECT COUNT(*) FROM orden WHERE estado = 'fallida') AS fallidas,
            (SELECT ROUND(AVG(latencia_ms), 1) FROM orden WHERE estado = 'confirmada') AS latencia_promedio_ms,
            (SELECT COUNT(*) FROM auditoria) AS eventos_auditoria""")[0]
        return m


class _Transaccion:
    def __init__(self, db):
        self.db = db

    def __enter__(self):
        self.db._lock.acquire()
        self.db.con.execute("BEGIN IMMEDIATE")
        return self.db

    def __exit__(self, tipo, valor, tb):
        try:
            self.db.con.execute("ROLLBACK" if tipo else "COMMIT")
        finally:
            self.db._lock.release()
        return False
