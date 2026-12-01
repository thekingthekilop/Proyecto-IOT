/* ==========================================================================
   CasaIoT · Lógica del panel
   Dos formas de trabajar con la misma interfaz:
     - Real: se conecta al broker Mosquitto de la Raspberry Pi (MQTT por WebSocket)
     - Demostración: simula los 20 dispositivos en el navegador
   ========================================================================== */
(function () {
  'use strict';
  const CASA = window.CASA;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const ic = window.icono;
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const num = (v, dec = 1) => Number(v).toLocaleString('es-CO', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
  const hora = (t) => new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const hace = (t) => {
    if (!t) return 'Nunca';
    const s = (Date.now() - t) / 1000;
    if (s < 10) return 'Ahora mismo';
    if (s < 60) return 'Hace menos de un minuto';
    const m = Math.floor(s / 60);
    if (m < 60) return `Hace ${m} min`;
    return `Hace ${Math.floor(m / 60)} h`;
  };
  const local = {
    leer(k, def) { try { const v = localStorage.getItem('casaiot.' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    guardar(k, v) { try { localStorage.setItem('casaiot.' + k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } },
  };
  const sesion = {
    leer(k) { try { return JSON.parse(sessionStorage.getItem('casaiot.' + k)); } catch (e) { return null; } },
    guardar(k, v) { try { sessionStorage.setItem('casaiot.' + k, JSON.stringify(v)); } catch (e) { /* nada */ } },
    borrar(k) { try { sessionStorage.removeItem('casaiot.' + k); } catch (e) { /* nada */ } },
  };
  const NOMBRE_HAB = Object.fromEntries(CASA.plano.habitaciones.map((h) => [h.id, h.nombre]));
  const CAMPOS_REGISTRO = ['id', 'nombre', 'hab', 'tipo', 'icono', 'modelo', 'unidad', 'x', 'y', 'topic', 'topicEstado', 'topicSet', 'topicOnline', 'textos', 'textosOnOff', 'luz', 'gira', 'camara', 'alarma', 'sorpresa'];

  /* ------------------------------------------------------------------ */
  /* Estado                                                              */
  /* ------------------------------------------------------------------ */
  const S = {
    modo: null, usuario: 'Admin', conectado: false, url: '',
    dispositivos: [], porTopic: new Map(),
    pendientes: new Map(), bloqueados: new Set(),
    log: [], vista: 'inicio', filtroHab: 'todas', filtroTipo: 'todos', filtroLog: 'todo', busqueda: '',
    seleccionado: null, sonido: local.leer('sonido', true), silenciadas: new Set(), inicioAlerta: new Map(),
    ubicando: null, // { x, y, hab } mientras se aprueba un dispositivo
    aprobando: null,
  };

  function nuevoDispositivo(cfg) {
    const d = Object.assign({}, cfg);
    if (!d.topic && !d.topicEstado) d.topic = `casa/${d.hab}/${d.id}`;
    d.estado = d.estado || {};
    d.online = d.online == null ? false : d.online;
    d.hist = d.hist || [];
    return d;
  }

  function topics(d) {
    const base = d.topic || (d.topicEstado || '').replace(/\/(estado|state)$/, '');
    return {
      estado: d.topicEstado || base + '/estado',
      set: d.topicSet || base + '/set',
      online: d.topicOnline || base + '/online',
    };
  }

  function indexar() {
    S.porTopic.clear();
    S.dispositivos.forEach((d) => {
      const t = topics(d);
      S.porTopic.set(t.estado, { d, campo: 'estado' });
      S.porTopic.set(t.online, { d, campo: 'online' });
      S.porTopic.set(t.set, { d, campo: 'set' });
    });
  }

  function cargarConfig(registro) {
    const previos = new Map(S.dispositivos.map((d) => [d.id, d]));
    const base = new Map(CASA.dispositivos.map((c) => [c.id, c]));
    let lista;
    if (registro && Array.isArray(registro.dispositivos)) {
      lista = registro.dispositivos.map((r) => Object.assign({}, base.get(r.id) || {}, r));
      S.bloqueados = new Set(registro.bloqueados || []);
    } else {
      const pos = local.leer('posiciones', {});
      lista = CASA.dispositivos.map((c) => Object.assign({}, c, pos[c.id] || {}));
      (local.leer('extras', []) || []).forEach((e) => lista.push(e));
    }
    S.dispositivos = lista.map((c) => {
      const p = previos.get(c.id);
      const d = nuevoDispositivo(c);
      if (p) { d.estado = p.estado; d.online = p.online; d.hist = p.hist; d.visto = p.visto; d.rssi = p.rssi; d.ip = p.ip; }
      return d;
    });
    indexar();
  }

  const porId = (id) => S.dispositivos.find((d) => d.id === id);

  /* Vista derivada de un dispositivo (lo que se muestra) */
  function ver(d) {
    const e = d.estado || {};
    let activo = false, alerta = false, textoEstado = '', textoValor = '';
    if (d.tipo === 'interruptor') {
      activo = !!e.on;
      const t = d.textosOnOff || ['Encendido', 'Apagado'];
      textoEstado = activo ? t[0] : t[1];
      if (d.unidad === 'W') textoValor = `${num(activo ? e.potencia || 0 : 0, 0)} W`;
    } else if (d.tipo === 'abrir') {
      activo = !!e.abierto;
      const t = d.textos || ['Abrir', 'Cerrar', 'Abierto', 'Cerrado'];
      textoEstado = activo ? t[2] : t[3];
    } else {
      alerta = !!e.alerta;
      activo = alerta || !!e.movimiento || !!e.abierto;
      if (typeof e.valor === 'number') {
        textoValor = num(e.valor) + (d.unidad ? ' ' + d.unidad : '');
        textoEstado = textoValor + (e.humedad != null ? `, ${num(e.humedad, 0)} % de humedad` : '');
      } else {
        textoValor = textoEstado = e.valor != null && e.valor !== '' ? String(e.valor) : 'Sin lectura';
      }
    }
    if (!d.online) { activo = false; alerta = false; textoEstado = 'Sin conexión'; }
    let categoria = 'controles';
    if (d.luz) categoria = 'luces';
    else if (d.alarma || d.camara || d.icono === 'lock' || d.icono === 'door' || d.icono === 'motion') categoria = 'seguridad';
    else if (d.tipo === 'sensor') categoria = 'sensores';
    return Object.assign({}, d, { activo, alerta, textoEstado, textoValor, categoria });
  }

  function vistas() { return S.dispositivos.map(ver); }

  function alertas(vs) {
    const lista = vs.filter((v) => v.alerta).map((v) => ({
      clave: v.id, dispositivo: v, titulo: tituloAlerta(v), icono: v.icono,
    }));
    const alarma = vs.find((v) => v.alarma);
    if (alarma && alarma.activo) {
      const puerta = vs.find((v) => v.icono === 'door');
      const mov = vs.find((v) => v.icono === 'motion');
      const motivo = puerta && puerta.estado.abierto ? 'la puerta principal se abrió' : (mov && mov.estado.movimiento ? 'hay movimiento en la entrada' : null);
      if (motivo) lista.push({ clave: 'intrusion', titulo: `Alarma armada y ${motivo}`, icono: 'bell', dispositivo: puerta && puerta.estado.abierto ? puerta : mov });
    }
    return lista;
  }
  function tituloAlerta(v) {
    if (v.icono === 'flame') return `Fuga de gas en ${NOMBRE_HAB[v.hab].toLowerCase() === 'cocina' ? 'la cocina' : NOMBRE_HAB[v.hab]}`;
    if (v.icono === 'drop') return `Fuga de agua en ${NOMBRE_HAB[v.hab] === 'Cocina' ? 'la cocina' : NOMBRE_HAB[v.hab]}`;
    if (v.icono === 'air') return `Mala calidad del aire en ${NOMBRE_HAB[v.hab] === 'Habitación' ? 'la habitación' : NOMBRE_HAB[v.hab]}`;
    return `${v.nombre}: ${v.textoEstado}`;
  }

  /* ------------------------------------------------------------------ */
  /* Registro de actividad                                               */
  /* ------------------------------------------------------------------ */
  function registrar(tipo, texto, icono) {
    // Al conectar llegan de golpe los mensajes retenidos: no llenar la actividad con eso
    if (tipo === 'dispositivo' && S.silencioHasta && Date.now() < S.silencioHasta) return;
    S.log.unshift({ t: Date.now(), tipo, texto, icono: icono || 'activity' });
    if (S.log.length > 300) S.log.length = 300;
    pedirRender();
  }

  /* ------------------------------------------------------------------ */
  /* Mensajes entrantes                                                  */
  /* ------------------------------------------------------------------ */
  function leerCarga(d, txt) {
    txt = String(txt).trim();
    let j = null;
    try { j = JSON.parse(txt); } catch (e) { /* texto plano */ }
    const u = txt.toUpperCase();
    const verdad = ['ON', 'TRUE', 'ENCENDIDO', 'ABIERTO', 'ABIERTA', 'OPEN', 'DESBLOQUEADA'];
    const falso = ['OFF', 'FALSE', 'APAGADO', 'CERRADO', 'CERRADA', 'CLOSED', 'BLOQUEADA'];
    if (j === null || typeof j !== 'object') {
      if (d.tipo !== 'sensor') {
        if (verdad.includes(u) || u === '1') j = { on: true };
        else if (falso.includes(u) || u === '0') j = { on: false };
        else j = {};
      } else {
        const n = parseFloat(txt.replace(',', '.'));
        j = !isNaN(n) && /^-?[\d.,]+$/.test(txt) ? { valor: n } : { valor: txt };
      }
    }
    const o = {};
    const pick = (...k) => { for (const x of k) if (j[x] !== undefined) return j[x]; return undefined; };
    const bool = (v) => (typeof v === 'string' ? verdad.includes(v.toUpperCase()) || v === '1' : !!v);
    if (d.tipo === 'interruptor') {
      const v = pick('on', 'encendido', 'estado', 'state');
      if (v !== undefined) o.on = bool(v);
      const p = pick('potencia', 'w', 'power');
      if (p !== undefined) o.potencia = Number(p);
    } else if (d.tipo === 'abrir') {
      const v = pick('abierto', 'abrir', 'on', 'estado', 'state');
      if (v !== undefined) o.abierto = bool(v);
    } else {
      const v = pick('valor', 'value', 'temperatura', 'temp', 'lectura');
      if (v !== undefined) o.valor = typeof v === 'string' && /^-?[\d.,]+$/.test(v) ? parseFloat(v.replace(',', '.')) : v;
      ['humedad', 'alerta', 'abierto', 'movimiento', 'ppm'].forEach((k) => { if (j[k] !== undefined) o[k] = j[k]; });
      if (j.humidity !== undefined) o.humedad = j.humidity;
    }
    const meta = {};
    if (j.rssi !== undefined) meta.rssi = Number(j.rssi);
    if (j.ip !== undefined) meta.ip = j.ip;
    return { estado: o, meta };
  }

  function recibirEstado(d, txt) {
    const antes = ver(d);
    const { estado, meta } = typeof txt === 'object' ? { estado: txt, meta: {} } : leerCarga(d, txt);
    Object.assign(d.estado, estado);
    if (meta.rssi != null) d.rssi = meta.rssi;
    if (meta.ip) d.ip = meta.ip;
    d.visto = Date.now();
    if (!d.online) { d.online = true; }
    if (typeof d.estado.valor === 'number') {
      d.hist.push({ t: d.visto, v: d.estado.valor });
      if (d.hist.length > 90) d.hist.shift();
    }
    if (d.esperando) { clearTimeout(d.esperando); d.esperando = null; }
    const despues = ver(d);
    if (antes.alerta !== despues.alerta) {
      if (despues.alerta) { S.silenciadas.delete(d.id); registrar('alerta', tituloAlerta(despues), d.icono); }
      else registrar('alerta', `${d.nombre} volvió a la normalidad`, d.icono);
    } else if (d.tipo !== 'sensor' && antes.activo !== despues.activo) {
      registrar('dispositivo', `${d.nombre}: ${despues.textoEstado.toLowerCase()}`, d.icono);
    } else if (d.icono === 'motion' && !antes.estado?.movimiento && d.estado.movimiento) {
      registrar('dispositivo', 'Movimiento detectado en la entrada', 'motion');
    }
    pedirRender();
  }

  function recibirOnline(d, txt) {
    const v = ['1', 'online', 'true', 'en linea', 'conectado'].includes(String(txt).trim().toLowerCase());
    if (v !== d.online) {
      d.online = v;
      if (v) d.visto = Date.now();
      registrar('dispositivo', `${d.nombre} ${v ? 'se conectó' : 'perdió la conexión'}`, v ? 'wifi' : 'wifiOff');
    }
    pedirRender();
  }

  function procesarMensaje(topic, txt) {
    if (topic === 'casa/sistema/registro') {
      if (!txt) return;
      try { cargarConfig(JSON.parse(txt)); pedirRender(); } catch (e) { console.warn('Registro inválido', e); }
      return;
    }
    const hit = S.porTopic.get(topic);
    if (hit) {
      if (hit.campo === 'estado') recibirEstado(hit.d, txt);
      else if (hit.campo === 'online') recibirOnline(hit.d, txt);
      return;
    }
    if (topic.startsWith('casa/descubrir/')) {
      const idDisp = topic.split('/')[2];
      if (!txt) { S.pendientes.delete('a:' + idDisp); pedirRender(); return; }
      if (S.bloqueados.has(idDisp) || S.dispositivos.some((d) => d.idDisp === idDisp)) return;
      let meta = {};
      try { meta = JSON.parse(txt) || {}; } catch (e) { meta = { modelo: txt }; }
      nuevoPendiente({ clave: 'a:' + idDisp, origen: 'anuncio', idDisp, topic, meta, ultimo: null });
      return;
    }
    if (/\/set$/.test(topic) || topic.startsWith('casa/config/') || topic.startsWith('casa/sistema/') || !txt) return;
    // Topic que nadie conoce: posible dispositivo del docente
    const base = topic.replace(/\/(estado|state|status|online)$/, '');
    if (S.bloqueados.has(base)) return;
    if (/\/online$/.test(topic)) return;
    const clave = 't:' + base;
    const p = S.pendientes.get(clave);
    if (p) { p.ultimo = txt; p.visto = Date.now(); pedirRender(); return; }
    nuevoPendiente({ clave, origen: 'topic', topic, idDisp: base, meta: adivinar(topic, txt), ultimo: txt });
  }

  function adivinar(topic, txt) {
    const t = (topic + ' ' + txt).toLowerCase();
    const n = parseFloat(String(txt).replace(',', '.'));
    const meta = { tipo: isNaN(n) && /^(on|off|true|false)$/i.test(String(txt).trim()) ? 'interruptor' : 'sensor' };
    if (/temp/.test(t)) Object.assign(meta, { icono: 'thermo', unidad: '°C' });
    else if (/hum/.test(t)) Object.assign(meta, { icono: 'drop', unidad: '%' });
    else if (/luz|light|led|lamp/.test(t)) Object.assign(meta, { icono: 'bulb', tipo: meta.tipo });
    else if (/sonido|sound|ruido/.test(t)) Object.assign(meta, { icono: 'sound', unidad: 'dB' });
    else if (/gas|humo/.test(t)) Object.assign(meta, { icono: 'flame' });
    else if (/mov|pir/.test(t)) Object.assign(meta, { icono: 'motion' });
    return meta;
  }

  function nuevoPendiente(p) {
    if (S.pendientes.has(p.clave)) { Object.assign(S.pendientes.get(p.clave), p); pedirRender(); return; }
    p.visto = Date.now();
    S.pendientes.set(p.clave, p);
    registrar('dispositivo', `Dispositivo nuevo detectado: ${p.meta.modelo || p.topic}`, 'sparkle');
    tostada(`Se detectó un dispositivo nuevo. Revísalo en Dispositivos.`, 'sparkle', { texto: 'Revisar', accion: () => abrirAprobar(p.clave) });
    pedirRender();
  }

  /* ------------------------------------------------------------------ */
  /* Transporte: MQTT real                                               */
  /* ------------------------------------------------------------------ */
  const Real = {
    cliente: null,
    conectar({ host, puerto, usuario, clave }) {
      return new Promise((resolve, reject) => {
        if (!window.mqtt) { reject(new Error('No se cargó la librería MQTT (vendor/mqtt.min.js).')); return; }
        const seguro = location.protocol === 'https:';
        const url = `${seguro ? 'wss' : 'ws'}://${host}:${puerto}${CASA.broker.ruta || '/'}`;
        S.url = url;
        let listo = false;
        const c = window.mqtt.connect(url, {
          username: usuario, password: clave,
          clientId: 'casaiot-web-' + Math.random().toString(16).slice(2, 8),
          reconnectPeriod: 3000, connectTimeout: 6000, clean: true,
        });
        this.cliente = c;
        const limite = setTimeout(() => {
          if (!listo) { c.end(true); reject(new Error(`No hubo respuesta de ${url}. Revisa que estés conectado a la red CasaIoT y que Mosquitto esté encendido.`)); }
        }, 8000);
        c.on('connect', () => {
          S.conectado = true;
          S.silencioHasta = Date.now() + 2500;
          c.subscribe('#', { qos: 1 });
          setTimeout(() => registrar('sistema', `${S.dispositivos.filter((d) => d.online).length} de ${S.dispositivos.length} dispositivos reportando`, 'wifi'), 2600);
          if (!listo) { listo = true; clearTimeout(limite); resolve(); } else registrar('sistema', 'Conexión con la Raspberry Pi recuperada', 'wifi');
          pedirRender();
        });
        c.on('error', (err) => {
          if (!listo) {
            listo = true; clearTimeout(limite); c.end(true);
            const auth = err && (err.code === 4 || err.code === 5 || /auth/i.test(err.message));
            reject(new Error(auth ? 'Usuario o contraseña incorrectos.' : `No se pudo conectar con ${url}.`));
          }
        });
        c.on('offline', () => { if (S.conectado) { S.conectado = false; registrar('sistema', 'Se perdió la conexión con la Raspberry Pi. Reintentando…', 'wifiOff'); } pedirRender(); });
        c.on('close', () => { S.conectado = false; pedirRender(); });
        c.on('message', (topic, buf) => procesarMensaje(topic, buf.toString()));
      });
    },
    publicar(topic, carga, retener) {
      if (!this.cliente || !S.conectado) { tostada('Sin conexión con la Raspberry Pi: la orden no se envió.', 'wifiOff'); return false; }
      this.cliente.publish(topic, typeof carga === 'string' ? carga : JSON.stringify(carga), { qos: 1, retain: !!retener });
      return true;
    },
    salir() { if (this.cliente) this.cliente.end(true); this.cliente = null; },
  };

  /* ------------------------------------------------------------------ */
  /* Transporte: demostración (simula la casa en el navegador)           */
  /* ------------------------------------------------------------------ */
  const SORPRESAS = [
    { idDisp: 'esp32-7f3a', meta: { modelo: 'DHT11', tipo: 'sensor', unidad: '°C', icono: 'thermo', ip: '192.168.4.41', sugerido: 'Temperatura habitación' }, valor: 22.8 },
    { idDisp: 'esp8266-c21d', meta: { modelo: 'Relé de 1 canal', tipo: 'interruptor', icono: 'bulb', ip: '192.168.4.42', sugerido: 'Lámpara de escritorio' } },
    { topic: 'docente/sensor-sonido', meta: { modelo: 'KY-038', tipo: 'sensor', unidad: 'dB', icono: 'sound' }, valor: 41 },
    { idDisp: 'esp32-0d44', meta: { modelo: 'Humedad del suelo', tipo: 'sensor', unidad: '%', icono: 'sprout', ip: '192.168.4.44', sugerido: 'Humedad del jardín' }, valor: 37 },
  ];
  const Demo = {
    timer: null, n: 0, sorpresas: 0, vivos: new Map(),
    iniciar() {
      S.conectado = true; S.url = 'Simulación en este navegador';
      const ini = { 'luz-sala': { on: true }, 'persiana': { abierto: true }, 'ventilador': { on: true }, 'camara': { on: true }, 'luz-exterior': { on: true }, 'enchufe': { on: true, potencia: 64 } };
      S.dispositivos.forEach((d, i) => {
        d.online = d.id !== 'riego';
        d.ip = d.ip || '192.168.4.' + (11 + i);
        d.rssi = -55 - Math.round(Math.random() * 18);
        d.visto = d.online ? Date.now() : Date.now() - 12 * 60000;
        Object.assign(d.estado, d.tipo === 'interruptor' ? { on: false } : d.tipo === 'abrir' ? { abierto: false } : {}, d.demo || {}, ini[d.id] || {});
        if (d.sorpresa) d.online = true;
        if (typeof d.estado.valor === 'number') for (let k = 0; k < 30; k++) d.hist.push({ t: Date.now() - (30 - k) * 4000, v: +(d.estado.valor + Math.sin(k / 4) * 0.25 + (Math.random() - 0.5) * 0.12).toFixed(2) });
      });
      registrar('sistema', 'Modo demostración: la casa se simula en este navegador', 'sparkle');
      this.timer = setInterval(() => this.paso(), 2000);
      setTimeout(() => { if (this.sorpresas === 0 && S.modo === 'demo') this.sorpresa(); }, 30000);
    },
    paso() {
      this.n++;
      const g = (id) => porId(id);
      const t = g('temperatura');
      if (t && t.online) recibirEstado(t, { valor: +Math.max(21, Math.min(27.5, t.estado.valor + (Math.random() - 0.48) * 0.25)).toFixed(1), humedad: Math.round(Math.max(50, Math.min(72, (t.estado.humedad || 60) + (Math.random() - 0.5) * 1.5))) });
      const lux = g('luz-ambiente');
      if (lux) {
        const objetivo = (g('persiana')?.estado.abierto ? 260 : 35) + (g('luz-sala')?.estado.on ? 170 : 0);
        recibirEstado(lux, { valor: Math.round(lux.estado.valor + (objetivo - lux.estado.valor) * 0.35 + (Math.random() - 0.5) * 8) });
      }
      const ench = g('enchufe');
      if (ench && ench.estado.on) recibirEstado(ench, { on: true, potencia: Math.round(58 + Math.random() * 14) });
      const mov = g('movimiento');
      if (mov && !mov.estado.movimiento && Math.random() < 0.035) this.movimiento();
      S.dispositivos.forEach((d) => {
        if (!d.online) return;
        d.rssi = Math.max(-82, Math.min(-48, (d.rssi || -60) + Math.round((Math.random() - 0.5) * 3)));
        if (d.sorpresa && d.tipo === 'sensor' && typeof d.estado.valor === 'number') recibirEstado(d, { valor: +(d.estado.valor + (Math.random() - 0.5) * (d.unidad === 'dB' ? 4 : 0.4)).toFixed(1) });
        else if (this.n % 5 === 0) d.visto = Date.now();
      });
      // Topics pendientes "del docente" siguen enviando datos
      S.pendientes.forEach((p) => { if (p.origen === 'topic' && p.demoValor != null) { p.demoValor += (Math.random() - 0.5) * 4; p.ultimo = String(Math.round(p.demoValor)); } });
      pedirRender();
    },
    movimiento() {
      const mov = porId('movimiento'); if (!mov) return;
      recibirEstado(mov, { valor: 'Movimiento detectado', movimiento: true });
      setTimeout(() => recibirEstado(mov, { valor: 'Sin movimiento', movimiento: false }), 6000);
    },
    sorpresa() {
      const s = SORPRESAS[this.sorpresas % SORPRESAS.length];
      this.sorpresas++;
      if (s.topic) {
        const sufijo = this.sorpresas > SORPRESAS.length ? '-' + this.sorpresas : '';
        procesarMensaje(s.topic + sufijo, String(s.valor));
        const p = S.pendientes.get('t:' + s.topic + sufijo);
        if (p) { p.meta = Object.assign(adivinar(s.topic, String(s.valor)), s.meta); p.demoValor = s.valor; }
      } else {
        const id = s.idDisp + (this.sorpresas > SORPRESAS.length ? '-' + this.sorpresas : '');
        this.vivos.set(id, s);
        procesarMensaje('casa/descubrir/' + id, JSON.stringify(Object.assign({ id }, s.meta)));
      }
    },
    publicar(topic, carga) {
      const hit = S.porTopic.get(topic);
      if (hit && hit.campo === 'set') {
        const d = hit.d;
        let o = carga; try { o = typeof carga === 'string' ? JSON.parse(carga) : carga; } catch (e) { /* nada */ }
        setTimeout(() => {
          if (!d.online) return;
          if (d.tipo === 'interruptor') recibirEstado(d, { on: !!o.on, potencia: d.unidad === 'W' ? (o.on ? 62 : 0) : undefined });
          else if (d.tipo === 'abrir') recibirEstado(d, { abierto: !!o.abrir });
          this.reglas(d);
        }, 250 + Math.random() * 350);
        return true;
      }
      if (topic === 'casa/sistema/registro') {
        try {
          const r = JSON.parse(carga);
          const pos = {}; const extras = [];
          r.dispositivos.forEach((d) => { if (d.sorpresa) extras.push(d); else pos[d.id] = { x: d.x, y: d.y, hab: d.hab, nombre: d.nombre }; });
          local.guardar('posiciones', pos); local.guardar('extras', extras);
        } catch (e) { /* nada */ }
        return true;
      }
      if (topic.startsWith('casa/descubrir/') && carga === '') { S.pendientes.delete('a:' + topic.split('/')[2]); return true; }
      // Simulaciones publicadas desde Ajustes
      const t = S.porTopic.get(topic);
      if (t && t.campo === 'estado') { recibirEstado(t.d, typeof carga === 'string' ? carga : JSON.stringify(carga)); return true; }
      return true;
    },
    reglas(d) {
      // En la versión final estas reglas las ejecuta la pasarela en Python.
      if (d.id === 'gas' && d.estado.alerta) {
        const ex = porId('extractor'), al = porId('alarma');
        if (ex && !ex.estado.on) { recibirEstado(ex, { on: true }); registrar('comando', 'Regla automática: se prendió el extractor por la fuga de gas', 'fan'); }
        if (al && !al.estado.on) { recibirEstado(al, { on: true }); registrar('comando', 'Regla automática: se armó la alarma', 'bell'); }
      }
    },
    salir() { clearInterval(this.timer); this.timer = null; },
  };

  const T = () => (S.modo === 'demo' ? Demo : Real);

  /* ------------------------------------------------------------------ */
  /* Acciones                                                            */
  /* ------------------------------------------------------------------ */
  function ordenar(d, valor, silencioso) {
    if (!d.online) { tostada(`${d.nombre} está sin conexión.`, 'wifiOff'); return; }
    const carga = d.tipo === 'abrir' ? { abrir: valor } : { on: valor };
    const ok = T().publicar(topics(d).set, JSON.stringify(carga));
    if (!ok) return;
    const previo = Object.assign({}, d.estado);
    if (d.tipo === 'abrir') d.estado.abierto = valor; else d.estado.on = valor;
    clearTimeout(d.esperando);
    d.esperando = setTimeout(() => {
      d.esperando = null;
      d.estado = previo;
      tostada(`${d.nombre} no respondió. Revisa que esté encendido y conectado a CasaIoT.`, 'alert');
      registrar('alerta', `${d.nombre} no confirmó la orden`, 'alert');
      pedirRender();
    }, 5000);
    if (!silencioso) {
      const v = ver(d);
      registrar('comando', `Orden enviada: ${d.nombre}, ${v.textoEstado.toLowerCase()}`, d.icono);
    }
    pedirRender();
  }

  function alternar(id) {
    const d = porId(id); if (!d || d.tipo === 'sensor') return;
    ordenar(d, d.tipo === 'abrir' ? !d.estado.abierto : !d.estado.on);
  }

  function escena(id) {
    const e = CASA.escenas.find((x) => x.id === id); if (!e) return;
    let n = 0;
    Object.entries(e.acciones).forEach(([did, v]) => {
      const d = porId(did);
      if (!d || !d.online) return;
      const actual = d.tipo === 'abrir' ? !!d.estado.abierto : !!d.estado.on;
      if (actual !== v) { ordenar(d, v, true); n++; }
    });
    registrar('comando', `Escena «${e.nombre}»: ${n ? n + ' cambio' + (n > 1 ? 's' : '') : 'todo ya estaba así'}`, e.icono);
    tostada(n ? `${e.nombre}: ${n} dispositivo${n > 1 ? 's' : ''} cambiando.` : `${e.nombre}: la casa ya estaba así.`, e.icono);
  }

  function registroActual() {
    return {
      version: 1, actualizado: new Date().toISOString(),
      dispositivos: S.dispositivos.map((d) => Object.fromEntries(CAMPOS_REGISTRO.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]))),
      bloqueados: [...S.bloqueados],
    };
  }
  let guardarT = null;
  function guardarRegistro() {
    clearTimeout(guardarT);
    guardarT = setTimeout(() => T().publicar('casa/sistema/registro', JSON.stringify(registroActual()), true), 400);
  }

  function mover(id, x, y, hab) {
    const d = porId(id); if (!d) return;
    const cambio = d.hab !== hab;
    d.x = x; d.y = y; d.hab = hab;
    guardarRegistro();
    if (cambio) tostada(`${d.nombre} ahora está en ${NOMBRE_HAB[hab]}.`, 'pin');
    pedirRender();
  }

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */
  let renderPendiente = false;
  function pedirRender() {
    if (renderPendiente) return;
    renderPendiente = true;
    requestAnimationFrame(() => { renderPendiente = false; render(); });
  }

  // Solo reemplaza el HTML si cambió y conserva el foco del teclado
  function poner(el, html) {
    if (!el || el._html === html) return;
    const foco = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.foco : null;
    el.innerHTML = html;
    el._html = html;
    if (foco) { const n = el.querySelector(`[data-foco="${CSS.escape(foco)}"]`); if (n) n.focus(); }
  }

  let planoGrande = null, planoMini = null;

  function render() {
    if (!S.modo) return;
    const vs = vistas();
    const als = alertas(vs);
    const intrusion = als.some((a) => a.clave === 'intrusion');
    const estadoPlano = { dispositivos: vs, seleccionado: S.seleccionado, intrusion, pendientes: S.pendientes.size };
    if (planoMini) planoMini.actualizar(estadoPlano);
    if (planoGrande) planoGrande.actualizar(estadoPlano);

    renderConexion();
    renderAlerta(als);
    const b = $('#badge-pendientes');
    b.hidden = S.pendientes.size === 0; b.textContent = S.pendientes.size;

    if (S.vista === 'inicio') renderInicio(vs, als);
    if (S.vista === 'dispositivos') renderDispositivos(vs);
    if (S.vista === 'actividad') renderActividad();
    if (S.vista === 'ajustes') renderAjustes();
    if (S.vista === 'plano') renderHud(vs, als);
    if (S.seleccionado) renderDetalle();
    sonar(als);
  }

  function renderConexion() {
    const html = S.modo === 'demo'
      ? `<span class="con-punto demo"></span><span><b>Modo demostración</b><small>Datos simulados</small></span>`
      : S.conectado
        ? `<span class="con-punto ok"></span><span><b>Raspberry Pi en línea</b><small>${esc(S.url.replace(/^wss?:\/\//, ''))}</small></span>`
        : `<span class="con-punto mal"></span><span><b>Sin conexión</b><small>Reintentando…</small></span>`;
    poner($('#conexion'), html);
    poner($('#conexion-movil'), html);
  }

  function renderAlerta(als) {
    const el = $('#alerta-global');
    const claves = new Set(als.map((x) => x.clave));
    als.forEach((x) => { if (!S.inicioAlerta.has(x.clave)) S.inicioAlerta.set(x.clave, Date.now()); });
    [...S.inicioAlerta.keys()].forEach((k) => { if (!claves.has(k)) S.inicioAlerta.delete(k); });
    const a = als[0];
    if (!a) { el.hidden = true; poner(el, ''); document.body.classList.remove('hay-alerta'); return; }
    el.hidden = false;
    document.body.classList.add('hay-alerta');
    const silenciada = S.silenciadas.has(a.clave);
    poner(el, `
      <span class="ag-icono">${ic(a.icono)}</span>
      <div class="ag-texto"><b>${esc(a.titulo)}</b><small>${als.length > 1 ? `Y ${als.length - 1} alerta${als.length > 2 ? 's' : ''} más. ` : ''}Desde las ${new Date(S.inicioAlerta.get(a.clave)).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}</small></div>
      <div class="ag-acciones">
        ${a.dispositivo ? `<button class="btn btn-claro btn-chico" data-accion="ver-plano" data-id="${a.dispositivo.id}" data-foco="ag-plano">Ver en el plano</button>` : ''}
        <button class="btn btn-borde btn-chico" data-accion="silenciar" data-clave="${a.clave}" data-foco="ag-sil">${silenciada ? 'Silenciada' : 'Silenciar'}</button>
        ${S.modo === 'demo' && a.dispositivo && a.dispositivo.icono !== 'motion' && a.dispositivo.icono !== 'door' ? `<button class="btn btn-borde btn-chico" data-accion="resolver" data-id="${a.dispositivo.id}" data-foco="ag-res">Marcar resuelta</button>` : ''}
      </div>`);
  }

  function saludo() {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
  }

  function renderInicio(vs, als) {
    $('#saludo').textContent = `${saludo()}, ${S.usuario}`;
    const enLinea = vs.filter((v) => v.online).length;
    const encendidos = vs.filter((v) => v.tipo !== 'sensor' && v.activo).length;
    let frase;
    if (als.length) frase = `Hay ${als.length === 1 ? 'una alerta activa' : als.length + ' alertas activas'}: ${als[0].titulo.toLowerCase()}.`;
    else if (S.pendientes.size) frase = `Todo en orden. Hay ${S.pendientes.size === 1 ? 'un dispositivo nuevo' : S.pendientes.size + ' dispositivos nuevos'} esperando tu aprobación.`;
    else frase = `Todo en orden. ${enLinea} de ${vs.length} dispositivos en línea y ${encendidos} encendido${encendidos === 1 ? '' : 's'}.`;
    $('#resumen-frase').textContent = frase;

    // Datos del héroe
    const t = vs.find((v) => v.icono === 'thermo' && !v.sorpresa);
    const aire = vs.find((v) => v.icono === 'air');
    const lux = vs.find((v) => v.icono === 'sun');
    const alarma = vs.find((v) => v.alarma);
    const cerr = vs.find((v) => v.icono === 'lock');
    const puerta = vs.find((v) => v.icono === 'door');
    const cam = vs.find((v) => v.camara);
    const fila = (v, extra) => v ? `
      <div class="seg-fila ${v.activo ? 'activo' : ''} ${v.alerta ? 'alerta' : ''}">
        <span class="seg-ic">${ic(v.icono === 'lock' && v.estado.abierto ? 'unlock' : v.icono)}</span>
        <button class="seg-txt" data-accion="detalle" data-id="${v.id}" data-foco="seg-${v.id}"><b>${esc(v.nombre)}</b><small>${esc(v.textoEstado)}</small></button>
        ${extra || ''}
      </div>` : '';
    const sw = (v) => v && v.tipo !== 'sensor' ? `<button class="switch-btn ${v.activo ? 'on' : ''} ${v.esperando ? 'espera' : ''}" role="switch" aria-checked="${v.activo}" aria-label="${esc(v.nombre)}" data-accion="alternar" data-id="${v.id}" data-foco="sw-${v.id}" ${v.online ? '' : 'disabled'}><i></i></button>` : '';

    poner($('#heroe-datos'), `
      <div class="panel clima">
        <h2>Clima interior</h2>
        <div class="clima-temp">${t && t.online && typeof t.estado.valor === 'number' ? `${num(t.estado.valor)}<span>°C</span>` : '<span class="nd">Sin lectura</span>'}</div>
        <dl class="clima-datos">
          <div><dt>Humedad</dt><dd>${t && t.estado.humedad != null ? num(t.estado.humedad, 0) + ' %' : '—'}</dd></div>
          <div><dt>Aire</dt><dd class="${aire && aire.alerta ? 'mal' : ''}">${aire ? esc(aire.textoValor) : '—'}</dd></div>
          <div><dt>Luz</dt><dd>${lux ? esc(lux.textoValor) : '—'}</dd></div>
        </dl>
        ${t && t.hist.length > 2 ? `<div class="clima-graf">${grafica(t.hist, 'clima')}</div>` : ''}
      </div>
      <div class="panel seguridad-panel">
        <h2>Seguridad</h2>
        ${fila(alarma, sw(alarma))}
        ${fila(cerr, sw(cerr))}
        ${fila(puerta)}
        ${fila(cam, sw(cam))}
      </div>`);

    // Escenas
    poner($('#escenas'), CASA.escenas.map((e) => `
      <button class="escena-btn" data-accion="escena" data-id="${e.id}" data-foco="esc-${e.id}">
        <span class="escena-ic">${ic(e.icono)}</span>
        <span><b>${esc(e.nombre)}</b><small>${esc(e.desc || '')}</small></span>
      </button>`).join(''));

    // Aviso de pendientes
    const pend = [...S.pendientes.values()];
    poner($('#aviso-pendientes'), pend.length ? `
      <div class="aviso-nuevo">
        <span class="aviso-ic">${ic('sparkle')}</span>
        <div><b>${pend.length === 1 ? 'Hay un dispositivo nuevo en la red' : `Hay ${pend.length} dispositivos nuevos en la red`}</b>
        <small>${esc(pend.map((p) => p.meta.modelo || p.topic).join(', '))}. No se muestran ni se controlan hasta que los apruebes.</small></div>
        <button class="btn btn-primario btn-chico" data-accion="aprobar" data-clave="${esc(pend[0].clave)}" data-foco="av-ap">Revisar y aprobar</button>
      </div>` : '');

    // Filtro de habitaciones
    const habs = CASA.plano.habitaciones;
    poner($('#chips-hab'), [{ id: 'todas', nombre: 'Todas' }].concat(habs).map((h) =>
      `<button class="chip ${S.filtroHab === h.id ? 'activo' : ''}" role="tab" aria-selected="${S.filtroHab === h.id}" data-accion="filtro-hab" data-id="${h.id}" data-foco="fh-${h.id}">${esc(h.nombre)}</button>`).join(''));

    // Habitaciones con sus dispositivos
    poner($('#habitaciones'), habs.filter((h) => S.filtroHab === 'todas' || S.filtroHab === h.id).map((h) => {
      const lista = vs.filter((v) => v.hab === h.id);
      if (!lista.length) return '';
      const enc = lista.filter((v) => v.tipo !== 'sensor' && v.activo).length;
      const ctrl = lista.filter((v) => v.tipo !== 'sensor').length;
      const alerta = lista.some((v) => v.alerta);
      return `
        <section class="habitacion ${alerta ? 'en-alerta' : ''} ${enc ? 'iluminada' : ''}">
          <header class="hab-cabeza">
            <h3>${esc(h.nombre)}</h3>
            <span class="hab-resumen">${ctrl ? `${enc} de ${ctrl} encendidos` : 'Solo sensores'}</span>
            <button class="btn-texto" data-accion="ver-hab" data-id="${h.id}" data-foco="vh-${h.id}">${ic('plan')} Ver en el plano</button>
          </header>
          <div class="baldosas">${lista.map(baldosa).join('')}</div>
        </section>`;
    }).join(''));
  }

  function baldosa(v) {
    const cls = ['baldosa', 'b-' + v.tipo, v.activo ? 'activo' : '', v.alerta ? 'alerta' : '', v.online ? '' : 'fuera', v.esperando ? 'espera' : '', v.sorpresa ? 'nuevo' : ''].join(' ');
    const icono = v.icono === 'lock' && v.estado.abierto ? 'unlock' : v.icono;
    if (v.tipo === 'sensor') {
      return `
        <button class="${cls}" data-accion="detalle" data-id="${v.id}" data-foco="b-${v.id}">
          <span class="b-ic ${v.gira && v.activo ? 'gira' : ''}">${ic(icono)}</span>
          <span class="b-valor">${esc(v.textoValor)}</span>
          <span class="b-nombre">${esc(v.nombre)}</span>
          ${!v.online ? `<span class="b-estado">Sin conexión, ${esc(hace(v.visto).toLowerCase())}</span>` : ''}
        </button>`;
    }
    const t = v.textos || [];
    return `
      <div class="${cls}">
        <button class="b-principal" data-accion="alternar" data-id="${v.id}" data-foco="b-${v.id}" ${v.online ? '' : 'disabled'} aria-pressed="${v.activo}">
          <span class="b-ic ${v.gira && v.activo ? 'gira' : ''}">${ic(icono)}</span>
          <span class="b-nombre">${esc(v.nombre)}</span>
          <span class="b-estado">${v.online ? esc(v.textoEstado) + (v.textoValor && v.activo ? ', ' + esc(v.textoValor) : '') : 'Sin conexión, ' + esc(hace(v.visto).toLowerCase())}</span>
          ${v.tipo === 'interruptor' ? `<span class="switch-btn ${v.activo ? 'on' : ''}" aria-hidden="true"><i></i></span>` : `<span class="b-accion">${esc(v.activo ? t[1] : t[0])}</span>`}
        </button>
        <button class="b-mas" data-accion="detalle" data-id="${v.id}" aria-label="Detalle de ${esc(v.nombre)}" data-foco="bm-${v.id}">${ic('settings')}</button>
      </div>`;
  }

  function grafica(hist, clase) {
    if (hist.length < 2) return '';
    const W = 300, H = 70;
    const vals = hist.map((h) => h.v);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (max - min < 1) { const m = (max + min) / 2; min = m - 0.5; max = m + 0.5; }
    const pts = hist.map((h, i) => [i / (hist.length - 1) * W, H - 6 - (h.v - min) / (max - min) * (H - 14)]);
    const linea = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const ult = pts[pts.length - 1];
    return `<svg class="graf ${clase || ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path d="${linea} L ${W} ${H} L 0 ${H} Z" class="graf-area"/><path d="${linea}" class="graf-linea"/>
      <circle cx="${ult[0]}" cy="${ult[1]}" r="3.5" class="graf-punto"/></svg>`;
  }

  function senal(rssi) {
    if (rssi == null) return { barras: 0, texto: '—' };
    const b = rssi > -60 ? 4 : rssi > -67 ? 3 : rssi > -75 ? 2 : 1;
    return { barras: b, texto: `${rssi} dBm` };
  }
  function barras(rssi, online) {
    const s = senal(online ? rssi : null);
    return `<span class="barras b${s.barras}" title="${s.texto}"><i></i><i></i><i></i><i></i></span>`;
  }

  function renderDispositivos(vs) {
    const cap = CASA.capacidad;
    const fijos = vs.filter((v) => !v.sorpresa).length;
    const sorp = vs.filter((v) => v.sorpresa).length;
    const pend = S.pendientes.size;
    const libres = Math.max(0, cap - fijos - sorp);
    $('#capacidad-frase').textContent = `${fijos + sorp} de ${cap} espacios en uso. ${libres ? `Quedan ${libres} para dispositivos nuevos.` : 'La casa está llena.'}`;
    const celdas = [];
    for (let i = 0; i < cap; i++) celdas.push(i < fijos ? 'fijo' : i < fijos + sorp ? 'sorpresa' : i < fijos + sorp + pend ? 'pendiente' : 'libre');
    poner($('#capacidad'), `
      <div class="cap-celdas">${celdas.map((c) => `<i class="cap-${c}"></i>`).join('')}</div>
      <div class="cap-leyenda"><span><i class="cap-fijo"></i>Fijos (${fijos})</span><span><i class="cap-sorpresa"></i>Aprobados nuevos (${sorp})</span><span><i class="cap-pendiente"></i>Esperando aprobación (${pend})</span><span><i class="cap-libre"></i>Libres (${libres})</span></div>`);

    poner($('#lista-pendientes'), [...S.pendientes.values()].map((p) => `
      <article class="pendiente">
        <span class="pend-ic">${ic(p.meta.icono || 'sparkle')}</span>
        <div class="pend-info">
          <b>${esc(p.meta.sugerido || p.meta.modelo || 'Dispositivo sin nombre')}</b>
          <small>${p.origen === 'anuncio' ? 'Se anunció en la red' : 'Publica en un topic que no está registrado'}. Visto ${esc(hace(p.visto).toLowerCase())}.</small>
          <dl class="pend-datos">
            ${p.meta.modelo ? `<div><dt>Modelo</dt><dd>${esc(p.meta.modelo)}</dd></div>` : ''}
            ${p.meta.ip ? `<div><dt>IP</dt><dd>${esc(p.meta.ip)}</dd></div>` : ''}
            <div><dt>Topic</dt><dd><code>${esc(p.topic)}</code></dd></div>
            ${p.ultimo != null ? `<div><dt>Último dato</dt><dd><code>${esc(String(p.ultimo).slice(0, 60))}</code></dd></div>` : ''}
          </dl>
        </div>
        <div class="pend-acciones">
          <button class="btn btn-primario" data-accion="aprobar" data-clave="${esc(p.clave)}" data-foco="pa-${esc(p.clave)}">Revisar y aprobar</button>
          <button class="btn btn-fantasma" data-accion="ignorar" data-clave="${esc(p.clave)}" data-foco="pi-${esc(p.clave)}">Ignorar</button>
        </div>
      </article>`).join(''));

    const q = S.busqueda.trim().toLowerCase();
    const filas = vs.filter((v) => {
      if (S.filtroTipo === 'sensor' && v.tipo !== 'sensor') return false;
      if (S.filtroTipo === 'interruptor' && v.tipo === 'sensor') return false;
      if (S.filtroTipo === 'fuera' && v.online) return false;
      if (!q) return true;
      return (v.nombre + ' ' + NOMBRE_HAB[v.hab] + ' ' + topics(v).estado + ' ' + (v.modelo || '')).toLowerCase().includes(q);
    });
    poner($('#tabla'), `
      <thead><tr><th>Dispositivo</th><th>Habitación</th><th>Estado</th><th>Señal</th><th>IP</th><th>Topic</th><th>Última lectura</th><th><span class="sr">Acciones</span></th></tr></thead>
      <tbody>${filas.length ? filas.map((v) => `
        <tr class="${v.online ? '' : 'fuera'} ${v.alerta ? 'alerta' : ''}">
          <td class="t-nombre"><span class="t-ic ${v.activo ? 'activo' : ''}">${ic(v.icono)}</span><span><b>${esc(v.nombre)}</b><small>${esc(v.modelo || '')}${v.sorpresa ? ' <em class="etq-nuevo">Nuevo</em>' : ''}</small></span></td>
          <td data-t="Habitación">${esc(NOMBRE_HAB[v.hab])}</td>
          <td data-t="Estado"><span class="t-estado ${v.online ? (v.alerta ? 'mal' : 'ok') : 'off'}"></span>${esc(v.textoEstado)}</td>
          <td data-t="Señal">${barras(v.rssi, v.online)}</td>
          <td data-t="IP">${esc(v.ip || '—')}</td>
          <td data-t="Topic"><code>${esc(topics(v).estado)}</code></td>
          <td data-t="Última lectura">${esc(hace(v.visto))}</td>
          <td class="t-acc"><button class="btn btn-fantasma btn-chico" data-accion="detalle" data-id="${v.id}" data-foco="td-${v.id}">Ver</button></td>
        </tr>`).join('') : `<tr><td colspan="8" class="vacio">Ningún dispositivo coincide con «${esc(S.busqueda)}». Prueba con el nombre de la habitación.</td></tr>`}</tbody>`);
  }

  function renderActividad() {
    const lista = S.log.filter((l) => S.filtroLog === 'todo' || l.tipo === S.filtroLog);
    poner($('#log'), lista.length ? lista.slice(0, 150).map((l) => `
      <li class="evento ev-${l.tipo}">
        <time>${hora(l.t)}</time>
        <span class="ev-ic">${ic(l.icono)}</span>
        <span class="ev-txt">${esc(l.texto)}</span>
      </li>`).join('') : `<li class="vacio">Aún no hay eventos de este tipo. Cuando un dispositivo cambie o envíes una orden, aparecerá aquí.</li>`);
  }

  function renderAjustes() {
    $('#aj-sonido').checked = S.sonido;
    poner($('#datos-conexion'), `
      <div><dt>Modo</dt><dd>${S.modo === 'demo' ? 'Demostración (sin Raspberry Pi)' : 'Real, conectado al broker'}</dd></div>
      <div><dt>Dirección</dt><dd><code>${esc(S.url)}</code></dd></div>
      <div><dt>Estado</dt><dd>${S.conectado ? 'Conectado' : 'Desconectado'}</dd></div>
      <div><dt>Usuario</dt><dd>${esc(S.usuario)}</dd></div>
      <div><dt>Dispositivos</dt><dd>${S.dispositivos.filter((d) => d.online).length} en línea de ${S.dispositivos.length}</dd></div>`);
  }

  function renderHud(vs, als) {
    const t = vs.find((v) => v.icono === 'thermo' && !v.sorpresa);
    const ahora = new Date();
    poner($('#hud'), `
      <div class="hud-reloj">${ahora.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?([ap])\.?\s?m\.?/i, (m, x) => `<small>${x.toLowerCase()}. m.</small>`)}</div>
      <div class="hud-fecha">${(() => { const f = ahora.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }); return f.charAt(0).toUpperCase() + f.slice(1); })()}</div>
      <div class="hud-datos">
        <span>${ic('thermo')}${t && typeof t.estado.valor === 'number' ? num(t.estado.valor) + ' °C' : '—'}</span>
        <span>${ic('wifi')}${vs.filter((v) => v.online).length} de ${vs.length} en línea</span>
        <span>${ic('bulb')}${vs.filter((v) => v.tipo !== 'sensor' && v.activo).length} encendidos</span>
      </div>
      ${als.length ? `<div class="hud-alerta">${ic('alert')}${esc(als[0].titulo)}</div>` : ''}`);
  }

  /* ---------- Detalle ---------- */
  function abrirDetalle(id) {
    S.seleccionado = id;
    $('#detalle').hidden = false; $('#velo').hidden = false;
    $('#detalle')._html = null;
    requestAnimationFrame(() => document.body.classList.add('detalle-abierto'));
    render();
    setTimeout(() => { const b = $('#detalle .det-cerrar'); if (b) b.focus(); }, 60);
  }
  function cerrarDetalle() {
    const id = S.seleccionado;
    S.seleccionado = null;
    document.body.classList.remove('detalle-abierto');
    setTimeout(() => { if (!S.seleccionado) { $('#detalle').hidden = true; $('#velo').hidden = true; } }, 260);
    pedirRender();
    const b = document.querySelector(`[data-id="${id}"][data-accion="detalle"], [data-id="${id}"][data-accion="alternar"]`); if (b) b.focus();
  }

  function renderDetalle() {
    const d = porId(S.seleccionado); if (!d) { cerrarDetalle(); return; }
    const v = ver(d);
    const tp = topics(d);
    const s = senal(v.online ? v.rssi : null);
    const t = v.textos || [];
    let control = '';
    if (v.tipo === 'interruptor') {
      control = `<button class="det-control ${v.activo ? 'on' : ''} ${v.esperando ? 'espera' : ''}" data-accion="alternar" data-id="${v.id}" data-foco="det-ctrl" ${v.online ? '' : 'disabled'}>
        <span class="switch-btn grande ${v.activo ? 'on' : ''}"><i></i></span><span>${v.activo ? 'Apagar' : 'Encender'}</span></button>`;
    } else if (v.tipo === 'abrir') {
      control = `<div class="det-dos">
        <button class="btn ${v.activo ? 'btn-primario' : ''}" data-accion="poner" data-id="${v.id}" data-v="1" data-foco="det-a" ${v.online ? '' : 'disabled'}>${esc(t[0])}</button>
        <button class="btn ${!v.activo ? 'btn-primario' : ''}" data-accion="poner" data-id="${v.id}" data-v="0" data-foco="det-c" ${v.online ? '' : 'disabled'}>${esc(t[1])}</button></div>`;
    }
    const opciones = CASA.plano.habitaciones.map((h) => `<option value="${h.id}" ${h.id === v.hab ? 'selected' : ''}>${esc(h.nombre)}</option>`).join('');
    poner($('#detalle'), `
      <header class="det-cabeza">
        <span class="det-ic ${v.activo ? 'activo' : ''} ${v.alerta ? 'alerta' : ''} ${v.gira && v.activo ? 'gira' : ''}">${ic(v.icono === 'lock' && v.estado.abierto ? 'unlock' : v.icono)}</span>
        <div><h2 id="det-nombre">${esc(v.nombre)}</h2><p>${esc(NOMBRE_HAB[v.hab])}, ${esc(v.modelo || 'modelo desconocido')}</p></div>
        <button class="btn-icono det-cerrar" data-accion="cerrar-detalle" aria-label="Cerrar">${ic('x')}</button>
      </header>
      <div class="det-cuerpo">
        <div class="det-estado ${v.alerta ? 'alerta' : ''}">
          <span class="det-grande">${esc(v.tipo === 'sensor' ? v.textoValor : v.textoEstado)}</span>
          ${v.tipo === 'sensor' && v.estado.humedad != null ? `<span class="det-sub">${num(v.estado.humedad, 0)} % de humedad</span>` : ''}
          ${v.unidad === 'W' && v.activo ? `<span class="det-sub">Consumo: ${esc(v.textoValor)}</span>` : ''}
          ${v.esperando ? '<span class="det-sub">Esperando confirmación del dispositivo…</span>' : ''}
        </div>
        ${control}
        ${d.hist.length > 2 ? `<figure class="det-graf"><figcaption>Últimas lecturas</figcaption>${grafica(d.hist)}</figure>` : ''}
        <dl class="datos">
          <div><dt>Conexión</dt><dd>${v.online ? 'En línea' : 'Sin conexión'}</dd></div>
          <div><dt>Señal Wi-Fi</dt><dd>${barras(v.rssi, v.online)} ${esc(s.texto)}</dd></div>
          <div><dt>Dirección IP</dt><dd>${esc(v.ip || '—')}</dd></div>
          <div><dt>Última lectura</dt><dd>${esc(hace(v.visto))}</dd></div>
          <div><dt>Topic de estado</dt><dd><code>${esc(tp.estado)}</code></dd></div>
          ${v.tipo !== 'sensor' ? `<div><dt>Topic de órdenes</dt><dd><code>${esc(tp.set)}</code></dd></div>` : ''}
        </dl>
        <details class="det-editar">
          <summary>Editar nombre y habitación</summary>
          <form data-form="editar" data-id="${v.id}">
            <label class="campo"><span>Nombre</span><input name="nombre" value="${esc(v.nombre)}" required maxlength="40"></label>
            <label class="campo"><span>Habitación</span><select name="hab">${opciones}</select></label>
            <button class="btn btn-primario" type="submit">Guardar cambios</button>
          </form>
        </details>
        <div class="det-pie">
          <button class="btn" data-accion="ver-plano" data-id="${v.id}" data-foco="det-plano">${ic('pin')} Ver en el plano</button>
          ${v.sorpresa ? `<button class="btn btn-peligro" data-accion="eliminar" data-id="${v.id}" data-foco="det-del">${ic('trash')} Quitar de la casa</button>` : ''}
        </div>
      </div>`);
  }

  /* ---------- Aprobar dispositivo nuevo ---------- */
  function abrirAprobar(clave, conservar) {
    const p = S.pendientes.get(clave); if (!p) return;
    if (S.dispositivos.length >= CASA.capacidad) { tostada(`La casa ya tiene ${CASA.capacidad} dispositivos. Quita uno para aprobar este.`, 'alert'); return; }
    if (!conservar || !S.aprobando || S.aprobando.clave !== clave) {
      S.aprobando = {
        clave, nombre: p.meta.sugerido || p.meta.nombre || '', hab: p.meta.hab || 'habitacion',
        tipo: p.meta.tipo || 'sensor', icono: p.meta.icono || 'chip', unidad: p.meta.unidad || '',
        topicSet: p.origen === 'topic' ? p.topic.replace(/\/(estado|state)$/, '') + '/set' : '', x: null, y: null,
      };
    }
    const a = S.aprobando;
    const iconos = ['chip', 'bulb', 'thermo', 'drop', 'sprout', 'sound', 'motion', 'plug', 'fan', 'flame', 'air', 'door', 'lock', 'camera', 'bell', 'sun', 'tv'];
    const f = $('#form-aprobar');
    f.innerHTML = `
      <header class="modal-cabeza">
        <span class="pend-ic">${ic(a.icono)}</span>
        <div><h2 id="ap-titulo">Aprobar dispositivo nuevo</h2><p>${esc(p.meta.modelo || 'Modelo desconocido')}${p.meta.ip ? ', ' + esc(p.meta.ip) : ''}</p></div>
        <button class="btn-icono" type="button" data-accion="cerrar-aprobar" aria-label="Cerrar">${ic('x')}</button>
      </header>
      <div class="modal-cuerpo">
        <p class="nota">Publica en <code>${esc(p.topic)}</code>${p.ultimo != null ? `, último dato <code>${esc(String(p.ultimo).slice(0, 40))}</code>` : ''}. Dale un nombre y dile a la casa dónde está.</p>
        <label class="campo"><span>Nombre</span><input name="nombre" value="${esc(a.nombre)}" placeholder="Por ejemplo: Lámpara del escritorio" required maxlength="40"></label>
        <div class="fila-campos">
          <label class="campo"><span>Habitación</span><select name="hab">${CASA.plano.habitaciones.map((h) => `<option value="${h.id}" ${h.id === a.hab ? 'selected' : ''}>${esc(h.nombre)}</option>`).join('')}</select></label>
          <label class="campo"><span>Qué hace</span><select name="tipo">
            <option value="sensor" ${a.tipo === 'sensor' ? 'selected' : ''}>Mide algo (sensor)</option>
            <option value="interruptor" ${a.tipo === 'interruptor' ? 'selected' : ''}>Se prende y apaga</option>
            <option value="abrir" ${a.tipo === 'abrir' ? 'selected' : ''}>Se abre y cierra</option>
          </select></label>
        </div>
        <div class="fila-campos">
          <label class="campo"><span>Unidad</span><input name="unidad" value="${esc(a.unidad)}" placeholder="°C, %, dB…" maxlength="6"></label>
          ${p.origen === 'topic' ? `<label class="campo"><span>Topic de órdenes</span><input name="topicSet" value="${esc(a.topicSet)}"></label>` : ''}
        </div>
        <fieldset class="iconos-sel"><legend>Ícono</legend>${iconos.map((n) => `<label><input type="radio" name="icono" value="${n}" ${n === a.icono ? 'checked' : ''}><span>${ic(n)}</span></label>`).join('')}</fieldset>
        <div class="ubicar ${a.x != null ? 'hecho' : ''}">
          <span>${ic('pin')}</span>
          <p>${a.x != null ? `Ubicado en el plano, en ${esc(NOMBRE_HAB[a.hab])}.` : 'Si no lo ubicas, aparecerá en el centro de la habitación.'}</p>
          <button class="btn btn-chico" type="button" data-accion="ubicar">${a.x != null ? 'Cambiar ubicación' : 'Ubicar en el plano'}</button>
        </div>
      </div>
      <footer class="modal-pie">
        <button class="btn btn-fantasma" type="button" data-accion="cerrar-aprobar">Cancelar</button>
        <button class="btn btn-primario" type="submit" value="aprobar">${ic('check')} Aprobar y agregar</button>
      </footer>`;
    const m = $('#modal-aprobar');
    if (!m.open) { if (m.showModal) m.showModal(); else m.setAttribute('open', ''); }
  }

  function leerFormAprobar() {
    const f = $('#form-aprobar');
    const fd = new FormData(f);
    Object.assign(S.aprobando, {
      nombre: (fd.get('nombre') || '').trim(), hab: fd.get('hab'), tipo: fd.get('tipo'),
      unidad: (fd.get('unidad') || '').trim(), icono: fd.get('icono') || 'chip',
      topicSet: fd.get('topicSet') != null ? fd.get('topicSet').trim() : S.aprobando.topicSet,
    });
  }

  function cerrarModal() { const m = $('#modal-aprobar'); if (m.open) { if (m.close) m.close(); else m.removeAttribute('open'); } }

  function centroHab(hab) {
    const p = planoGrande && planoGrande.svg.querySelector(`.hab[data-hab="${hab}"]`);
    if (p) { const b = p.getBBox(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2 + 30) }; }
    return hab === 'exterior' ? { x: 500, y: 600 } : { x: 500, y: 250 };
  }

  function aprobar() {
    leerFormAprobar();
    const a = S.aprobando, p = S.pendientes.get(a.clave);
    if (!p || !a.nombre) return;
    let id = slug(a.nombre) || 'dispositivo'; let k = 2;
    while (porId(id)) id = slug(a.nombre) + '-' + k++;
    const pos = a.x != null ? { x: a.x, y: a.y } : centroHab(a.hab);
    const d = nuevoDispositivo({
      id, nombre: a.nombre, hab: a.hab, tipo: a.tipo, icono: a.icono, unidad: a.unidad || undefined,
      modelo: p.meta.modelo || 'Desconocido', x: pos.x, y: pos.y, sorpresa: true, idDisp: p.idDisp,
      textos: a.tipo === 'abrir' ? ['Abrir', 'Cerrar', 'Abierto', 'Cerrado'] : undefined,
      luz: a.icono === 'bulb' || undefined,
    });
    if (p.origen === 'anuncio') {
      d.topic = `casa/${a.hab}/${id}`;
      T().publicar(`casa/config/${p.idDisp}`, JSON.stringify({ id, nombre: a.nombre, topic: d.topic }), true);
      T().publicar(`casa/descubrir/${p.idDisp}`, '', true);
    } else {
      d.topic = undefined;
      d.topicEstado = p.topic;
      d.topicSet = a.topicSet || p.topic + '/set';
      d.topicOnline = p.topic.replace(/\/(estado|state)$/, '') + '/online';
    }
    d.online = true; d.visto = Date.now(); d.ip = p.meta.ip;
    if (d.tipo === 'interruptor') d.estado.on = false;
    if (d.tipo === 'abrir') d.estado.abierto = false;
    S.dispositivos.push(d);
    indexar();
    if (p.ultimo != null) recibirEstado(d, p.ultimo);
    if (S.modo === 'demo') {
      const s = Demo.vivos.get(p.idDisp) || SORPRESAS.find((x) => x.topic === p.topic);
      if (s && s.valor != null && d.tipo === 'sensor') recibirEstado(d, { valor: s.valor });
      d.rssi = -62;
    }
    S.pendientes.delete(a.clave);
    S.aprobando = null;
    guardarRegistro();
    registrar('dispositivo', `Aprobado: ${d.nombre} en ${NOMBRE_HAB[d.hab]}`, 'check');
    tostada(`${d.nombre} quedó agregado en ${NOMBRE_HAB[d.hab]}.`, 'check', { texto: 'Ver en el plano', accion: () => verEnPlano(d.id) });
    cerrarModal();
    pedirRender();
  }

  function ignorar(clave) {
    const p = S.pendientes.get(clave); if (!p) return;
    S.bloqueados.add(p.idDisp);
    S.pendientes.delete(clave);
    if (p.origen === 'anuncio') T().publicar(`casa/descubrir/${p.idDisp}`, '', true);
    guardarRegistro();
    registrar('dispositivo', `Ignorado: ${p.meta.modelo || p.topic}`, 'x');
    pedirRender();
  }

  /* ---------- Navegación ---------- */
  function irA(vista) {
    if (!['inicio', 'plano', 'dispositivos', 'actividad', 'ajustes'].includes(vista)) vista = 'inicio';
    S.vista = vista;
    $$('.vista').forEach((v) => { v.hidden = v.dataset.vista !== vista; });
    $$('.nav-link').forEach((b) => b.setAttribute('aria-current', b.dataset.vista === vista ? 'page' : 'false'));
    if (location.hash !== '#' + vista) history.replaceState(null, '', '#' + vista);
    if (vista === 'plano' && !planoGrande) iniciarPlanoGrande();
    $('#principal').scrollTop = 0; window.scrollTo(0, 0);
    // Forzar render de la vista nueva
    $$('#v-' + vista + ' [id]').forEach((el) => { el._html = null; });
    pedirRender();
  }

  function verEnPlano(id) {
    cerrarModal();
    if (S.seleccionado) cerrarDetalle();
    irA('plano');
    const d = porId(id);
    setTimeout(() => {
      if (d && planoGrande) {
        planoGrande.enfocar(d.x, d.y);
        const mk = planoGrande.svg.querySelector(`.mk[data-id="${id}"]`);
        if (mk) { mk.classList.add('resaltar'); setTimeout(() => mk.classList.remove('resaltar'), 2400); }
      }
    }, 50);
  }

  function iniciarPlanoGrande() {
    planoGrande = window.crearPlano($('#plano-grande'), {
      alTocar: (id) => abrirDetalle(id),
      alMover: mover,
      alTocarPendiente: () => { const p = [...S.pendientes.values()][0]; if (p) abrirAprobar(p.clave); },
      alUbicar: (x, y, hab) => {
        if (!S.aprobando) return;
        S.aprobando.x = x; S.aprobando.y = y; S.aprobando.hab = hab;
        planoGrande.setUbicar(false);
        $('#aviso-ubicar').hidden = true;
        tostada(`Ubicado en ${NOMBRE_HAB[hab]}.`, 'pin');
        setTimeout(() => abrirAprobar(S.aprobando.clave, true), 350);
      },
    });
    $$('#capas .chip').forEach((c) => planoGrande.setCapa(c.dataset.capa, c.classList.contains('activo')));
  }

  /* ---------- Pantalla completa ---------- */
  function pantallaCompleta() {
    const el = $('#escena');
    const activo = document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains('pseudo-full');
    if (activo) {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (document.webkitFullscreenElement) document.webkitExitFullscreen();
      document.body.classList.remove('pseudo-full');
    } else {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        try { const r = req.call(el); if (r && r.catch) r.catch(() => { document.body.classList.add('pseudo-full'); actualizarBotonFull(); }); }
        catch (e) { document.body.classList.add('pseudo-full'); }
      } else document.body.classList.add('pseudo-full');
    }
    setTimeout(actualizarBotonFull, 120);
  }
  function actualizarBotonFull() {
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains('pseudo-full'));
    document.body.classList.toggle('en-full', on);
    const b = $('#btn-full');
    b.innerHTML = ic(on ? 'shrink' : 'expand') + `<span class="solo-ancho">${on ? 'Salir de pantalla completa' : 'Pantalla completa'}</span>`;
    b.title = on ? 'Salir de pantalla completa' : 'Pantalla completa';
    if (planoGrande) planoGrande.centrar();
    pedirRender();
  }

  /* ---------- Sonido de alerta ---------- */
  let audio = null, ultimoPitido = 0;
  function prepararAudio() { try { if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { audio = null; } }
  function sonar(als) {
    const activa = als.find((a) => !S.silenciadas.has(a.clave));
    if (!activa || !S.sonido || !audio) return;
    const ahora = Date.now();
    if (ahora - ultimoPitido < 1800) return;
    ultimoPitido = ahora;
    [0, 0.22].forEach((t0) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audio.currentTime + t0);
      g.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t0 + 0.16);
      o.connect(g).connect(audio.destination); o.start(audio.currentTime + t0); o.stop(audio.currentTime + t0 + 0.18);
    });
  }

  /* ---------- Tostadas ---------- */
  function tostada(texto, icono, accion) {
    const el = document.createElement('div');
    el.className = 'tostada';
    el.innerHTML = `${ic(icono || 'check')}<span>${esc(texto)}</span>${accion ? `<button class="btn-texto">${esc(accion.texto)}</button>` : ''}`;
    if (accion) el.querySelector('button').onclick = () => { accion.accion(); el.remove(); };
    $('#tostadas').appendChild(el);
    setTimeout(() => el.classList.add('sale'), 4200);
    setTimeout(() => el.remove(), 4600);
  }

  /* ------------------------------------------------------------------ */
  /* Eventos                                                             */
  /* ------------------------------------------------------------------ */
  document.addEventListener('click', (e) => {
    const nav = e.target.closest('.nav-link');
    if (nav) { irA(nav.dataset.vista); return; }
    const ir = e.target.closest('[data-ir]');
    if (ir) { irA(ir.dataset.ir); return; }
    const b = e.target.closest('[data-accion]');
    if (!b) return;
    const id = b.dataset.id, clave = b.dataset.clave;
    switch (b.dataset.accion) {
      case 'alternar': alternar(id); break;
      case 'poner': { const d = porId(id); if (d) ordenar(d, b.dataset.v === '1'); break; }
      case 'detalle': abrirDetalle(id); break;
      case 'cerrar-detalle': cerrarDetalle(); break;
      case 'escena': escena(id); break;
      case 'filtro-hab': S.filtroHab = id; pedirRender(); break;
      case 'ver-hab': {
        irA('plano');
        const h = CASA.plano.habitaciones.find((x) => x.id === id);
        setTimeout(() => { if (h && planoGrande) { const c = centroHab(id); planoGrande.enfocar(c.x, c.y - 30); } }, 50);
        break;
      }
      case 'ver-plano': verEnPlano(id); break;
      case 'silenciar': S.silenciadas.add(clave); pedirRender(); break;
      case 'resolver': {
        const d = porId(id);
        if (d) recibirEstado(d, { valor: d.icono === 'flame' ? 'Normal' : d.icono === 'drop' ? 'Seco' : 'Buena', alerta: false });
        break;
      }
      case 'aprobar': abrirAprobar(clave); break;
      case 'ignorar': ignorar(clave); break;
      case 'cerrar-aprobar': cerrarModal(); S.aprobando = null; break;
      case 'ubicar': {
        leerFormAprobar();
        cerrarModal();
        irA('plano');
        setTimeout(() => {
          planoGrande.centrar(); planoGrande.setMover(false); setMoverBtn(false); planoGrande.setUbicar(true);
          const av = $('#aviso-ubicar');
          av.innerHTML = `${ic('pin')}<span>Toca el plano donde está <b>${esc(S.aprobando.nombre || 'el dispositivo')}</b>. La habitación se elige sola.</span><button class="btn btn-chico btn-borde" data-accion="cancelar-ubicar">Cancelar</button>`;
          av.hidden = false;
        }, 60);
        break;
      }
      case 'cancelar-ubicar':
        planoGrande.setUbicar(false); $('#aviso-ubicar').hidden = true;
        if (S.aprobando) abrirAprobar(S.aprobando.clave, true);
        break;
      case 'eliminar': {
        const d = porId(id);
        if (d && confirm(`¿Quitar ${d.nombre} de la casa? Dejará de mostrarse y liberará un espacio.`)) {
          S.dispositivos = S.dispositivos.filter((x) => x.id !== id);
          if (d.idDisp) S.bloqueados.delete(d.idDisp);
          indexar(); guardarRegistro(); cerrarDetalle();
          registrar('dispositivo', `Quitado de la casa: ${d.nombre}`, 'trash');
        }
        break;
      }
      default: break;
    }
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id === 'form-aprobar') { e.preventDefault(); aprobar(); return; }
    if (e.target.dataset.form === 'editar') {
      e.preventDefault();
      const d = porId(e.target.dataset.id); if (!d) return;
      const fd = new FormData(e.target);
      const nombre = fd.get('nombre').trim(), hab = fd.get('hab');
      if (nombre) d.nombre = nombre;
      if (hab !== d.hab) { d.hab = hab; const c = centroHab(hab); d.x = c.x; d.y = c.y; }
      guardarRegistro();
      registrar('dispositivo', `Editado: ${d.nombre} en ${NOMBRE_HAB[d.hab]}`, 'settings');
      tostada('Cambios guardados.', 'check');
      $('#detalle')._html = null;
      pedirRender();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (S.seleccionado) cerrarDetalle();
      else if (planoGrande && $('#aviso-ubicar') && !$('#aviso-ubicar').hidden) $('[data-accion="cancelar-ubicar"]').click();
      else if (document.body.classList.contains('pseudo-full')) pantallaCompleta();
    }
  });

  $('#velo').addEventListener('click', cerrarDetalle);
  $('#modal-aprobar').addEventListener('cancel', () => { S.aprobando = null; });
  $('#buscar').addEventListener('input', (e) => { S.busqueda = e.target.value; pedirRender(); });
  $('#chips-tipo').addEventListener('click', (e) => {
    const c = e.target.closest('.chip'); if (!c) return;
    S.filtroTipo = c.dataset.tipo;
    $$('#chips-tipo .chip').forEach((x) => x.classList.toggle('activo', x === c));
    pedirRender();
  });
  $('#chips-log').addEventListener('click', (e) => {
    const c = e.target.closest('.chip'); if (!c) return;
    S.filtroLog = c.dataset.log;
    $$('#chips-log .chip').forEach((x) => x.classList.toggle('activo', x === c));
    pedirRender();
  });
  $('#capas').addEventListener('click', (e) => {
    const c = e.target.closest('.chip'); if (!c) return;
    c.classList.toggle('activo');
    c.setAttribute('aria-pressed', c.classList.contains('activo'));
    if (planoGrande) planoGrande.setCapa(c.dataset.capa, c.classList.contains('activo'));
  });
  function setMoverBtn(v) { const b = $('#btn-mover'); b.setAttribute('aria-pressed', v); b.classList.toggle('activo', v); }
  $('#btn-mover').addEventListener('click', () => {
    const v = $('#btn-mover').getAttribute('aria-pressed') !== 'true';
    setMoverBtn(v); planoGrande.setMover(v);
    tostada(v ? 'Arrastra los dispositivos para ubicarlos como en la maqueta.' : 'Posiciones guardadas.', v ? 'move' : 'check');
  });
  $('#btn-zoom-mas').addEventListener('click', () => planoGrande.zoom(1 / 1.3));
  $('#btn-zoom-menos').addEventListener('click', () => planoGrande.zoom(1.3));
  $('#btn-centrar').addEventListener('click', () => planoGrande.centrar());
  $('#btn-full').addEventListener('click', pantallaCompleta);
  document.addEventListener('fullscreenchange', actualizarBotonFull);
  document.addEventListener('webkitfullscreenchange', actualizarBotonFull);

  $('#aj-sonido').addEventListener('change', (e) => { S.sonido = e.target.checked; local.guardar('sonido', S.sonido); if (S.sonido) prepararAudio(); });

  // Simulaciones (Ajustes)
  $('#sim-sorpresa').addEventListener('click', () => {
    if (S.modo === 'demo') { Demo.sorpresa(); return; }
    const id = 'prueba-' + Math.random().toString(16).slice(2, 6);
    Real.publicar('casa/descubrir/' + id, JSON.stringify({ id, modelo: 'Dispositivo de prueba', tipo: 'sensor', unidad: '°C', icono: 'thermo' }), true);
  });
  $('#sim-gas').addEventListener('click', () => {
    const d = porId('gas'); if (!d) return;
    const fuga = !d.estado.alerta;
    T().publicar(topics(d).estado, JSON.stringify(fuga ? { valor: 'Gas detectado', alerta: true } : { valor: 'Normal', alerta: false }));
    if (S.modo === 'demo') Demo.reglas(d);
    if (fuga) prepararAudio();
  });
  $('#sim-mov').addEventListener('click', () => {
    if (S.modo === 'demo') { Demo.movimiento(); return; }
    const d = porId('movimiento'); if (!d) return;
    Real.publicar(topics(d).estado, JSON.stringify({ valor: 'Movimiento detectado', movimiento: true }));
    setTimeout(() => Real.publicar(topics(d).estado, JSON.stringify({ valor: 'Sin movimiento', movimiento: false })), 6000);
  });
  $('#sim-puerta').addEventListener('click', () => {
    const d = porId('puerta'); if (!d) return;
    const abrir = !d.estado.abierto;
    T().publicar(topics(d).estado, JSON.stringify({ valor: abrir ? 'Abierta' : 'Cerrada', abierto: abrir }));
  });
  $('#aj-descargar').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(registroActual(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'registro-casaiot.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#aj-restablecer').addEventListener('click', () => {
    if (!confirm('¿Volver a poner los dispositivos fijos en su posición original del plano?')) return;
    const base = new Map(CASA.dispositivos.map((c) => [c.id, c]));
    S.dispositivos.forEach((d) => { const c = base.get(d.id); if (c) { d.x = c.x; d.y = c.y; d.hab = c.hab; } });
    guardarRegistro(); tostada('Posiciones restablecidas.', 'check'); pedirRender();
  });

  /* ------------------------------------------------------------------ */
  /* Ingreso                                                             */
  /* ------------------------------------------------------------------ */
  function mostrarApp() {
    $('#ingreso').hidden = true;
    $('#app').hidden = false;
    document.body.classList.add('dentro');
    document.body.classList.toggle('es-demo', S.modo === 'demo');
    planoMini = window.crearPlano($('#mini-plano'), { mini: true, alTocar: (id) => abrirDetalle(id) });
    irA((location.hash || '#inicio').slice(1));
    setInterval(pedirRender, 1000);
  }

  function entrarDemo() {
    S.modo = 'demo'; S.usuario = 'Admin';
    cargarConfig(null);
    Demo.iniciar();
    sesion.guardar('sesion', { modo: 'demo' });
    mostrarApp();
  }

  async function entrarReal(datos, auto) {
    const err = $('#ingreso-error');
    const btn = $('#btn-ingresar');
    err.hidden = true; btn.disabled = true; btn.textContent = 'Conectando…';
    S.modo = 'real'; S.usuario = datos.usuario.charAt(0).toUpperCase() + datos.usuario.slice(1);
    cargarConfig(null);
    try {
      await Real.conectar(datos);
      local.guardar('conexion', { host: datos.host, puerto: datos.puerto, usuario: datos.usuario });
      sesion.guardar('sesion', Object.assign({ modo: 'real' }, datos));
      registrar('sistema', `Conectado a la Raspberry Pi (${S.url})`, 'wifi');
      mostrarApp();
    } catch (ex) {
      S.modo = null;
      sesion.borrar('sesion');
      err.textContent = ex.message; err.hidden = false;
      if (auto) err.textContent = 'La sesión anterior no pudo reconectarse. ' + ex.message;
    } finally {
      btn.disabled = false; btn.textContent = 'Ingresar';
    }
  }

  $('#form-ingreso').addEventListener('submit', (e) => {
    e.preventDefault();
    prepararAudio();
    entrarReal({
      host: $('#in-host').value.trim() || location.hostname || '192.168.4.1',
      puerto: parseInt($('#in-puerto').value, 10) || CASA.broker.puerto,
      usuario: $('#in-usuario').value.trim(), clave: $('#in-clave').value,
    });
  });
  $('#btn-demo').addEventListener('click', () => { prepararAudio(); entrarDemo(); });
  $('#btn-salir').addEventListener('click', () => {
    sesion.borrar('sesion');
    T().salir();
    location.hash = '';
    location.reload();
  });
  window.addEventListener('hashchange', () => { if (S.modo) irA(location.hash.slice(1)); });

  // Arranque
  $$('[data-ic]').forEach((el) => { el.outerHTML = ic(el.dataset.ic); });
  window.dibujarPlanoIngreso($('#ingreso-plano'));
  const previa = local.leer('conexion', null);
  if (previa) {
    if (previa.host) $('#in-host').value = previa.host;
    if (previa.puerto) $('#in-puerto').value = previa.puerto;
    if (previa.usuario) $('#in-usuario').value = previa.usuario;
  }
  $('#in-host').placeholder = location.hostname || '192.168.4.1';
  const ses = sesion.leer('sesion');
  if (ses && ses.modo === 'demo') entrarDemo();
  else if (ses && ses.modo === 'real') entrarReal(ses, true);
  else if (/[?&]demo\b/.test(location.search)) entrarDemo();
})();
