"""API REST de consulta y control. Documentación automática (Swagger/OpenAPI) en /api/docs."""
import os
import time
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import __version__, seguridad

PERMISOS = {
    # acción: roles permitidos  (mínimo privilegio)
    "ver_dispositivos": {"admin", "consulta"},
    "ver_lecturas": {"admin", "consulta"},
    "ver_ordenes": {"admin", "consulta"},
    "enviar_orden": {"admin"},
    "ver_auditoria": {"admin"},
    "verificar_auditoria": {"admin"},
}


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    rol: str
    expira_en_s: int


class OrdenEntrada(BaseModel):
    valor: bool


class OrdenSalida(BaseModel):
    orden_id: int
    dispositivo: str
    valor: bool
    estado: str = "pendiente"


def crear_app(pasarela):
    db, cfg = pasarela.db, pasarela.cfg
    app = FastAPI(title="CasaIoT · API de la pasarela", version=__version__,
                  description="Consulta de dispositivos, lecturas, órdenes y auditoría. Autenticación con JWT (OAuth2 password).",
                  docs_url=None, openapi_url="/api/openapi.json", redoc_url=None)
    # Swagger UI servido localmente: la red CasaIoT no tiene internet
    app.mount("/api/static", StaticFiles(directory=os.path.join(os.path.dirname(__file__), "static")), name="static")

    @app.get("/api/docs", include_in_schema=False)
    def documentacion():
        return get_swagger_ui_html(openapi_url="/api/openapi.json", title="CasaIoT · API",
                                   swagger_js_url="/api/static/swagger-ui-bundle.js", swagger_css_url="/api/static/swagger-ui.css",
                                   swagger_favicon_url="/api/static/swagger-ui.css")
    oauth2 = OAuth2PasswordBearer(tokenUrl="/api/token")

    def usuario_actual(token: str = Depends(oauth2)):
        try:
            datos = seguridad.leer_token(token, cfg.jwt_secreto)
        except Exception:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token inválido o vencido", headers={"WWW-Authenticate": "Bearer"})
        return datos

    def permiso(accion):
        def revisar(u=Depends(usuario_actual)):
            if u.get("rol") not in PERMISOS[accion]:
                db.auditar(u.get("sub", "?"), "acceso_denegado", accion)
                raise HTTPException(status.HTTP_403_FORBIDDEN, f"El rol «{u.get('rol')}» no puede {accion.replace('_', ' ')}")
            return u
        return revisar

    @app.post("/api/token", response_model=Token, tags=["Autenticación"])
    def token(form: OAuth2PasswordRequestForm = Depends()):
        u = db.usuario(form.username)
        if not u or not seguridad.verificar_clave(form.password, u["hash"]):
            db.auditar(form.username, "ingreso_fallido", "api")
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Usuario o contraseña incorrectos")
        db.auditar(form.username, "ingreso", "api")
        return Token(access_token=seguridad.crear_token(u["usuario"], u["rol"], cfg.jwt_secreto, cfg.jwt_horas),
                     rol=u["rol"], expira_en_s=int(cfg.jwt_horas * 3600))

    @app.get("/api/salud", tags=["Sistema"])
    def salud():
        return {"estado": "ok", "version": __version__, "mqtt_conectado": pasarela.conectado, "hora": time.time()}

    @app.get("/api/metricas", tags=["Sistema"])
    def metricas(_u=Depends(permiso("ver_dispositivos"))):
        return db.metricas()

    @app.get("/api/dispositivos", tags=["Dispositivos"])
    def dispositivos(_u=Depends(permiso("ver_dispositivos"))):
        return db.dispositivos()

    @app.get("/api/dispositivos/{dispositivo_id}/lecturas", tags=["Dispositivos"])
    def lecturas(dispositivo_id: str, limite: int = Query(100, ge=1, le=5000), desde: Optional[float] = None,
                 _u=Depends(permiso("ver_lecturas"))):
        if not db.dispositivo(dispositivo_id):
            raise HTTPException(404, "Dispositivo no encontrado")
        return db.lecturas(dispositivo_id, limite, desde)

    @app.post("/api/dispositivos/{dispositivo_id}/orden", response_model=OrdenSalida, status_code=202, tags=["Dispositivos"])
    def orden(dispositivo_id: str, entrada: OrdenEntrada, u=Depends(permiso("enviar_orden"))):
        try:
            oid = pasarela.ordenar(dispositivo_id, entrada.valor, origen="api", actor=u["sub"])
        except KeyError:
            raise HTTPException(404, "Dispositivo no encontrado")
        except ValueError as e:
            raise HTTPException(422, str(e))
        return OrdenSalida(orden_id=oid, dispositivo=dispositivo_id, valor=entrada.valor)

    @app.get("/api/ordenes", tags=["Órdenes"])
    def ordenes(estado: Optional[str] = Query(None, pattern="^(pendiente|confirmada|fallida)$"), limite: int = 100,
                _u=Depends(permiso("ver_ordenes"))):
        return db.ordenes(estado, limite)

    @app.get("/api/auditoria", tags=["Auditoría"])
    def auditoria(limite: int = Query(200, ge=1, le=5000), _u=Depends(permiso("ver_auditoria"))):
        return db.q("SELECT * FROM auditoria ORDER BY id DESC LIMIT ?", (limite,))

    @app.get("/api/auditoria/verificar", tags=["Auditoría"])
    def verificar(_u=Depends(permiso("verificar_auditoria"))):
        ok, roto, total = db.verificar_auditoria()
        return {"integra": ok, "registros": total, "primer_registro_alterado": roto}

    return app
