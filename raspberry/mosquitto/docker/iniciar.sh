#!/bin/sh
# Crea los usuarios del broker a partir de las variables del archivo .env y arranca Mosquitto.
set -e
C=/mosquitto/config
: > $C/passwd
mosquitto_passwd -b $C/passwd admin "$ADMIN_CLAVE"
mosquitto_passwd -b $C/passwd pasarela "$PASARELA_CLAVE"
mosquitto_passwd -b $C/passwd invitado "$INVITADO_CLAVE"
# Dispositivos: DISPOSITIVOS="luz-sala:clave1 gas:clave2 ..."
for par in $DISPOSITIVOS; do
  mosquitto_passwd -b $C/passwd "${par%%:*}" "${par#*:}"
done
cp $C/acl.origen $C/acl
chown mosquitto:mosquitto $C/passwd $C/acl
chmod 0700 $C/passwd $C/acl
exec mosquitto -c $C/mosquitto.conf
