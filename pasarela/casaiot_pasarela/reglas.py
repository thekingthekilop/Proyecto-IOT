"""Reglas automáticas de la casa. Devuelven las órdenes que se deben enviar (sin efectos secundarios)."""


def evaluar(dispositivo_id, estado, estados):
    """estados: dict id -> último estado conocido. Devuelve lista de (id_destino, valor, motivo)."""
    acciones = []
    if dispositivo_id == "gas" and estado.get("alerta"):
        if not estados.get("extractor", {}).get("on"):
            acciones.append(("extractor", True, "Fuga de gas: encender extractor"))
        if not estados.get("alarma", {}).get("on"):
            acciones.append(("alarma", True, "Fuga de gas: armar alarma"))
    if dispositivo_id == "fuga-agua" and estado.get("alerta"):
        if estados.get("riego", {}).get("on"):
            acciones.append(("riego", False, "Fuga de agua: cerrar riego"))
    return acciones


def intrusion(estados):
    """Alarma armada y puerta abierta o movimiento en la entrada."""
    armada = estados.get("alarma", {}).get("on")
    puerta = estados.get("puerta", {}).get("abierto")
    mov = estados.get("movimiento", {}).get("movimiento")
    return bool(armada and (puerta or mov))
