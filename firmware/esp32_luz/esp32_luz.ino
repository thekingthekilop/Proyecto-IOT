/*
  CasaIoT · Ejemplo para un dispositivo real: Luz de la sala (ESP32 + relé)
  -------------------------------------------------------------------------
  Copien este archivo para cada interruptor y cambien solo la sección CONFIGURAR.
  Librería necesaria: PubSubClient (Nick O'Leary) desde el Administrador de librerías.

  Contrato con la página:
    casa/sala/luz-sala/set      <- la página manda {"on":true} o {"on":false}
    casa/sala/luz-sala/estado   -> el ESP32 responde {"on":true,"rssi":-60,"ip":"..."}
    casa/sala/luz-sala/online   -> "1" al conectar, "0" automático si se cae (último deseo)
*/
#include <WiFi.h>
#include <PubSubClient.h>

// ---------------- CONFIGURAR ----------------
const char* WIFI_RED   = "CasaIoT";
const char* WIFI_CLAVE = "clave-de-la-red";
const char* BROKER     = "192.168.4.1";   // la Raspberry Pi
const char* ID         = "luz-sala";       // = usuario MQTT = id en config.js
const char* CLAVE_MQTT = "clave-luz-sala";
const char* BASE       = "casa/sala/luz-sala";
const int   PIN_RELE   = 26;
const bool  RELE_INVERTIDO = true;         // muchos módulos relé se activan con LOW
// --------------------------------------------

WiFiClient red;
PubSubClient mqtt(red);
bool encendido = false;
unsigned long ultimoReporte = 0;
String tSet, tEstado, tOnline;

void aplicar(bool on) {
  encendido = on;
  digitalWrite(PIN_RELE, (on ^ RELE_INVERTIDO) ? HIGH : LOW);
}

void reportar() {
  String carga = String("{\"on\":") + (encendido ? "true" : "false") +
                 ",\"rssi\":" + WiFi.RSSI() +
                 ",\"ip\":\"" + WiFi.localIP().toString() + "\"}";
  mqtt.publish(tEstado.c_str(), carga.c_str(), true);
  ultimoReporte = millis();
}

void alRecibir(char* topic, byte* datos, unsigned int largo) {
  String txt;
  for (unsigned int i = 0; i < largo; i++) txt += (char)datos[i];
  txt.toLowerCase();
  // Acepta {"on":true}, ON, 1
  bool on = txt.indexOf("true") >= 0 || txt == "on" || txt == "1";
  aplicar(on);
  reportar();  // la página espera esta confirmación (5 s)
}

void conectarWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_RED, WIFI_CLAVE);
  while (WiFi.status() != WL_CONNECTED) { delay(400); Serial.print("."); }
  Serial.printf("\nWi-Fi listo: %s\n", WiFi.localIP().toString().c_str());
}

void conectarMqtt() {
  while (!mqtt.connected()) {
    // último deseo: si el ESP32 se apaga, el broker publica "0" en /online
    if (mqtt.connect(ID, ID, CLAVE_MQTT, tOnline.c_str(), 1, true, "0")) {
      mqtt.publish(tOnline.c_str(), "1", true);
      mqtt.subscribe(tSet.c_str(), 1);
      reportar();
      Serial.println("MQTT conectado");
    } else {
      Serial.printf("MQTT falló (%d), reintento en 3 s\n", mqtt.state());
      delay(3000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_RELE, OUTPUT);
  aplicar(false);
  tSet = String(BASE) + "/set";
  tEstado = String(BASE) + "/estado";
  tOnline = String(BASE) + "/online";
  conectarWifi();
  mqtt.setServer(BROKER, 1883);
  mqtt.setCallback(alRecibir);
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) conectarWifi();
  if (!mqtt.connected()) conectarMqtt();
  mqtt.loop();
  if (millis() - ultimoReporte > 30000) reportar();  // latido cada 30 s (señal y última lectura)
}
