#!/bin/sh
# Genera una autoridad certificadora propia y el certificado del broker para cifrar MQTT con TLS.
# Uso: sh raspberry/generar_certificados.sh   (crea raspberry/certs/)
set -e
D="$(dirname "$0")/certs"; mkdir -p "$D"; cd "$D"
openssl req -x509 -newkey rsa:2048 -nodes -days 825 -keyout ca.key -out ca.crt -subj "/CN=CasaIoT CA"
openssl req -newkey rsa:2048 -nodes -keyout servidor.key -out servidor.csr -subj "/CN=casaiot.local"
printf "subjectAltName=DNS:casaiot.local,DNS:localhost,IP:192.168.4.1,IP:127.0.0.1\n" > san.ext
openssl x509 -req -in servidor.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -out servidor.crt -extfile san.ext
chmod 600 *.key
echo "Listo: copien ca.crt a los dispositivos y servidor.crt/servidor.key a /etc/mosquitto/certs/"
