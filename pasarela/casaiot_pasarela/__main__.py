"""Arranque: python -m casaiot_pasarela"""
import logging
import os

import uvicorn

from .api import crear_app
from .config import Config
from .db import BaseDatos
from .seguridad import hash_clave
from .servicio import Pasarela


def main():
    logging.basicConfig(level=os.environ.get("LOG_NIVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    cfg = Config()
    db = BaseDatos(cfg.db_ruta)
    if cfg.admin_clave:
        db.guardar_usuario("admin", hash_clave(cfg.admin_clave), "admin")
    if cfg.consulta_clave:
        db.guardar_usuario("consulta", hash_clave(cfg.consulta_clave), "consulta")
    p = Pasarela(cfg, db)
    n = p.cargar_inicial()
    logging.getLogger("casaiot").info("%s dispositivos cargados desde %s", n, cfg.config_js)
    p.iniciar_mqtt()
    try:
        uvicorn.run(crear_app(p), host="0.0.0.0", port=cfg.api_puerto, log_level="info")
    finally:
        p.detener()


if __name__ == "__main__":
    main()
