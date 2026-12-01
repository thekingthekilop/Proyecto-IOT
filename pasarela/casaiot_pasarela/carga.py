"""Interpreta las cargas MQTT igual que la página (JSON, ON/OFF, 1/0, números o texto)."""
import json

VERDAD = {"ON", "TRUE", "ENCENDIDO", "ABIERTO", "ABIERTA", "OPEN", "DESBLOQUEADA", "1"}
FALSO = {"OFF", "FALSE", "APAGADO", "CERRADO", "CERRADA", "CLOSED", "BLOQUEADA", "0"}


def _bool(v):
    if isinstance(v, str):
        return v.strip().upper() in VERDAD
    return bool(v)


def leer(tipo, texto):
    """Devuelve un dict normalizado: on / abierto / valor / humedad / alerta / movimiento / rssi / ip."""
    texto = (texto or "").strip()
    try:
        j = json.loads(texto)
    except ValueError:
        j = None
    if not isinstance(j, dict):
        u = texto.upper()
        if tipo != "sensor":
            j = {"on": True} if u in VERDAD else {"on": False} if u in FALSO else {}
        else:
            try:
                j = {"valor": float(texto.replace(",", "."))}
            except ValueError:
                j = {"valor": texto} if texto else {}
    o = {}
    if tipo == "interruptor":
        for k in ("on", "encendido", "estado", "state"):
            if k in j:
                o["on"] = _bool(j[k]); break
        for k in ("potencia", "w", "power"):
            if k in j:
                o["potencia"] = float(j[k]); break
    elif tipo == "abrir":
        for k in ("abierto", "abrir", "on", "estado", "state"):
            if k in j:
                o["abierto"] = _bool(j[k]); break
    else:
        for k in ("valor", "value", "temperatura", "temp", "lectura"):
            if k in j:
                v = j[k]
                if isinstance(v, str):
                    try:
                        v = float(v.replace(",", "."))
                    except ValueError:
                        pass
                o["valor"] = v; break
        for k in ("humedad", "alerta", "abierto", "movimiento", "ppm"):
            if k in j:
                o[k] = j[k]
    for k in ("rssi", "ip"):
        if k in j:
            o[k] = j[k]
    return o


def en_linea(texto):
    return (texto or "").strip().lower() in ("1", "online", "true", "en linea", "conectado")
