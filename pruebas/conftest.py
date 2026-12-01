import os
import sys

import pytest

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(RAIZ, "pasarela"))

from casaiot_pasarela.config import Config  # noqa: E402
from casaiot_pasarela.db import BaseDatos  # noqa: E402
from casaiot_pasarela.servicio import Pasarela  # noqa: E402

CONFIG_JS = os.path.join(RAIZ, "web", "js", "config.js")


@pytest.fixture
def cfg():
    c = Config()
    c.config_js = CONFIG_JS
    c.jwt_secreto = "secreto-de-pruebas-casaiot-0123456789-abcdef"
    c.timeout_orden = 5
    return c


@pytest.fixture
def db():
    return BaseDatos(":memory:")


@pytest.fixture
def enviados():
    return []


@pytest.fixture
def pasarela(cfg, db, enviados):
    p = Pasarela(cfg, db, publicador=lambda t, c, r: enviados.append((t, c, r)))
    p.cargar_inicial()
    return p
