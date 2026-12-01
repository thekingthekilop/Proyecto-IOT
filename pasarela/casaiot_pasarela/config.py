"""Configuración por variables de entorno (ver .env.example)."""
import os
import secrets
from dataclasses import dataclass, field


def _env(nombre, defecto=None):
    v = os.environ.get(nombre)
    return v if v not in (None, "") else defecto


@dataclass
class Config:
    mqtt_host: str = field(default_factory=lambda: _env("MQTT_HOST", "localhost"))
    mqtt_puerto: int = field(default_factory=lambda: int(_env("MQTT_PUERTO", "1883")))
    mqtt_usuario: str = field(default_factory=lambda: _env("MQTT_USUARIO", "pasarela"))
    mqtt_clave: str = field(default_factory=lambda: _env("MQTT_CLAVE", ""))
    mqtt_tls: bool = field(default_factory=lambda: _env("MQTT_TLS", "0") == "1")
    mqtt_ca: str = field(default_factory=lambda: _env("MQTT_CA", ""))
    db_ruta: str = field(default_factory=lambda: _env("DB_RUTA", "casaiot.db"))
    config_js: str = field(default_factory=lambda: _env("CONFIG_JS", os.path.join(os.path.dirname(__file__), "..", "..", "web", "js", "config.js")))
    timeout_orden: float = field(default_factory=lambda: float(_env("TIMEOUT_ORDEN", "5")))
    api_puerto: int = field(default_factory=lambda: int(_env("API_PUERTO", "8000")))
    jwt_secreto: str = field(default_factory=lambda: _env("JWT_SECRETO") or secrets.token_urlsafe(32))
    jwt_horas: float = field(default_factory=lambda: float(_env("JWT_HORAS", "8")))
    admin_clave: str = field(default_factory=lambda: _env("API_ADMIN_CLAVE", ""))
    consulta_clave: str = field(default_factory=lambda: _env("API_CONSULTA_CLAVE", ""))
    reglas_activas: bool = field(default_factory=lambda: _env("REGLAS", "1") == "1")
