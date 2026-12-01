"""Lista de dispositivos: desde el registro retenido (casa/sistema/registro) o, al arrancar, desde web/js/config.js."""
import json
import os
import re

PATRON = re.compile(r"\{ id: '([^']+)', nombre: '([^']+)', hab: '([^']+)', tipo: '([^']+)', icono: '([^']+)', modelo: '([^']+)'")


def _topics(d):
    base = d.get("topic") or (d.get("topicEstado") or "").rsplit("/", 1)[0]
    return {
        "topic_estado": d.get("topicEstado") or base + "/estado",
        "topic_set": d.get("topicSet") or base + "/set",
        "topic_online": d.get("topicOnline") or base + "/online",
    }


def normalizar(d):
    if not d.get("topic") and not d.get("topicEstado"):
        d["topic"] = f"casa/{d['hab']}/{d['id']}"
    r = {"id": d["id"], "nombre": d["nombre"], "habitacion": d["hab"], "tipo": d["tipo"],
         "icono": d.get("icono"), "modelo": d.get("modelo"), "sorpresa": 1 if d.get("sorpresa") else 0}
    r.update(_topics(d))
    return r


def desde_config_js(ruta):
    if not os.path.exists(ruta):
        return []
    texto = open(ruta, encoding="utf-8").read()
    return [normalizar({"id": i, "nombre": n, "hab": h, "tipo": t, "icono": ic, "modelo": m})
            for i, n, h, t, ic, m in PATRON.findall(texto)]


def desde_registro(texto):
    datos = json.loads(texto)
    return [normalizar(d) for d in datos.get("dispositivos", [])]
