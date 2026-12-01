/* ==========================================================================
   CasaIoT · Configuración de la casa
   --------------------------------------------------------------------------
   Este es el ÚNICO archivo que deberían tocar para adaptar la página a la
   maqueta real: habitaciones (forma en el plano), dispositivos y escenas.
   Las posiciones también se pueden mover desde la página (Plano → Mover).
   ========================================================================== */

window.CASA = {
  nombre: 'CasaIoT',
  capacidad: 24, // 20 fijos + espacio para los 4 dispositivos sorpresa

  // Conexión por defecto: el broker Mosquitto corre en la misma Raspberry Pi
  // que sirve la página, con WebSockets en el puerto 9001.
  broker: {
    puerto: 9001,
    ruta: '/', // si usan Nginx como proxy: '/mqtt'
  },

  /* Plano: lienzo de 1000 × 680. Cada habitación es un "path" SVG.
     Si la maqueta tiene otra distribución, cambien estas coordenadas. */
  plano: {
    ancho: 1000,
    alto: 680,
    casa: 'M60 50 H940 V450 H60 Z',
    habitaciones: [
      { id: 'sala', nombre: 'Sala', path: 'M60 50 H480 V240 H620 V450 H300 V300 H60 Z', etiqueta: [84, 86] },
      { id: 'cocina', nombre: 'Cocina', path: 'M480 50 H940 V240 H480 Z', etiqueta: [504, 86] },
      { id: 'habitacion', nombre: 'Habitación', path: 'M620 240 H940 V450 H620 Z', etiqueta: [644, 276] },
      { id: 'entrada', nombre: 'Entrada', path: 'M60 300 H300 V450 H60 Z', etiqueta: [84, 336] },
      { id: 'exterior', nombre: 'Exterior', path: 'M0 0 H1000 V680 H0 Z M60 50 V450 H940 V50 Z', etiqueta: [420, 520] },
    ],
  },

  /* Dispositivos fijos (20).
     tipo: 'interruptor' (encender/apagar) · 'abrir' (abrir/cerrar, bloquear) · 'sensor' (solo lectura)
     El topic se arma solo: casa/<habitación>/<id>  → /estado  /set  /online  */
  dispositivos: [
    { id: 'luz-sala', nombre: 'Luz de la sala', hab: 'sala', tipo: 'interruptor', icono: 'bulb', modelo: 'Relé', luz: true, x: 230, y: 175 },
    { id: 'temperatura', nombre: 'Temperatura y humedad', hab: 'sala', tipo: 'sensor', icono: 'thermo', modelo: 'DHT22', unidad: '°C', x: 120, y: 150, demo: { valor: 24.2, humedad: 62 } },
    { id: 'persiana', nombre: 'Persiana', hab: 'sala', tipo: 'abrir', icono: 'blinds', modelo: 'Servomotor', textos: ['Abrir', 'Cerrar', 'Abierta', 'Cerrada'], x: 330, y: 50 },
    { id: 'televisor', nombre: 'Televisor', hab: 'sala', tipo: 'interruptor', icono: 'tv', modelo: 'Enchufe relé', x: 460, y: 418 },
    { id: 'luz-ambiente', nombre: 'Luz ambiente', hab: 'sala', tipo: 'sensor', icono: 'sun', modelo: 'Fotorresistencia', unidad: 'lux', x: 420, y: 110, demo: { valor: 320 } },

    { id: 'luz-cocina', nombre: 'Luz de la cocina', hab: 'cocina', tipo: 'interruptor', icono: 'bulb', modelo: 'Relé', luz: true, x: 700, y: 150 },
    { id: 'gas', nombre: 'Sensor de gas', hab: 'cocina', tipo: 'sensor', icono: 'flame', modelo: 'MQ-2', x: 880, y: 110, demo: { valor: 'Normal', alerta: false } },
    { id: 'fuga-agua', nombre: 'Fuga de agua', hab: 'cocina', tipo: 'sensor', icono: 'drop', modelo: 'Sensor de nivel', x: 545, y: 200, demo: { valor: 'Seco', alerta: false } },
    { id: 'extractor', nombre: 'Extractor', hab: 'cocina', tipo: 'interruptor', icono: 'fan', modelo: 'Relé', gira: true, x: 800, y: 82 },

    { id: 'luz-habitacion', nombre: 'Luz de la habitación', hab: 'habitacion', tipo: 'interruptor', icono: 'bulb', modelo: 'Relé', luz: true, x: 790, y: 330 },
    { id: 'ventilador', nombre: 'Ventilador', hab: 'habitacion', tipo: 'interruptor', icono: 'fan', modelo: 'Relé', gira: true, x: 680, y: 410 },
    { id: 'calidad-aire', nombre: 'Calidad del aire', hab: 'habitacion', tipo: 'sensor', icono: 'air', modelo: 'MQ-135', x: 900, y: 290, demo: { valor: 'Buena', alerta: false } },
    { id: 'enchufe', nombre: 'Enchufe inteligente', hab: 'habitacion', tipo: 'interruptor', icono: 'plug', modelo: 'Relé + medidor', unidad: 'W', x: 900, y: 420 },

    { id: 'puerta', nombre: 'Puerta principal', hab: 'entrada', tipo: 'sensor', icono: 'door', modelo: 'Sensor magnético', x: 196, y: 400, demo: { valor: 'Cerrada', abierto: false } },
    { id: 'cerradura', nombre: 'Cerradura', hab: 'entrada', tipo: 'abrir', icono: 'lock', modelo: 'Servomotor', textos: ['Desbloquear', 'Bloquear', 'Desbloqueada', 'Bloqueada'], x: 250, y: 450 },
    { id: 'movimiento', nombre: 'Movimiento', hab: 'entrada', tipo: 'sensor', icono: 'motion', modelo: 'Sensor PIR', x: 100, y: 398, demo: { valor: 'Sin movimiento', movimiento: false } },
    { id: 'camara', nombre: 'Cámara', hab: 'entrada', tipo: 'interruptor', icono: 'camera', modelo: 'ESP32-CAM', camara: true, x: 278, y: 322 },

    { id: 'luz-exterior', nombre: 'Luz exterior', hab: 'exterior', tipo: 'interruptor', icono: 'bulb', modelo: 'Relé', luz: true, x: 320, y: 505 },
    { id: 'riego', nombre: 'Riego del jardín', hab: 'exterior', tipo: 'interruptor', icono: 'sprout', modelo: 'Electroválvula', x: 700, y: 585 },
    { id: 'alarma', nombre: 'Alarma', hab: 'exterior', tipo: 'interruptor', icono: 'bell', modelo: 'Buzzer', alarma: true, textosOnOff: ['Armada', 'Desarmada'], x: 905, y: 505 },
  ],

  /* Escenas: un toque ejecuta varias órdenes.
     valor true = encender / abrir / desbloquear · false = apagar / cerrar / bloquear */
  escenas: [
    { id: 'llegar', nombre: 'Llegué a casa', desc: 'Desbloquea, prende la sala y desarma la alarma', icono: 'key', acciones: { 'cerradura': true, 'luz-sala': true, 'alarma': false, 'luz-exterior': false } },
    { id: 'salir', nombre: 'Salir de casa', desc: 'Apaga todo, bloquea y arma la alarma', icono: 'walk', acciones: { 'luz-sala': false, 'luz-cocina': false, 'luz-habitacion': false, 'televisor': false, 'ventilador': false, 'persiana': false, 'cerradura': false, 'alarma': true } },
    { id: 'noche', nombre: 'Buenas noches', desc: 'Solo la habitación y la luz de afuera', icono: 'moon', acciones: { 'luz-sala': false, 'luz-cocina': false, 'televisor': false, 'luz-habitacion': true, 'luz-exterior': true, 'persiana': false, 'cerradura': false, 'alarma': true } },
    { id: 'cine', nombre: 'Modo película', desc: 'Sala a oscuras, persiana abajo y TV', icono: 'film', acciones: { 'luz-sala': false, 'persiana': false, 'televisor': true } },
  ],
};
