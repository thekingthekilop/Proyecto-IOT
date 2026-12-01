"""Contraseñas con PBKDF2-SHA256 y tokens JWT (HS256) con el rol del usuario."""
import base64
import hashlib
import hmac
import os
import time

import jwt

ITERACIONES = 200_000


def hash_clave(clave, sal=None):
    sal = sal or os.urandom(16)
    d = hashlib.pbkdf2_hmac("sha256", clave.encode(), sal, ITERACIONES)
    return f"pbkdf2_sha256${ITERACIONES}${base64.b64encode(sal).decode()}${base64.b64encode(d).decode()}"


def verificar_clave(clave, guardado):
    try:
        _, it, sal, d = guardado.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", clave.encode(), base64.b64decode(sal), int(it))
        return hmac.compare_digest(calc, base64.b64decode(d))
    except (ValueError, TypeError):
        return False


def crear_token(usuario, rol, secreto, horas=8):
    ahora = int(time.time())
    return jwt.encode({"sub": usuario, "rol": rol, "iat": ahora, "exp": ahora + int(horas * 3600)}, secreto, algorithm="HS256")


def leer_token(token, secreto):
    return jwt.decode(token, secreto, algorithms=["HS256"])
