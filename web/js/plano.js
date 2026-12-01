/* ==========================================================================
   CasaIoT · Plano interactivo (SVG)
   Dibuja la casa, ilumina las habitaciones cuando una luz está encendida y
   permite acercar, mover dispositivos y ubicar los nuevos.
   ========================================================================== */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  let contador = 0;

  // Muros (x1, y1, x2, y2). Los huecos son las puertas.
  const MUROS_EXT = [
    [60, 50, 300, 50], [360, 50, 940, 50], [940, 50, 940, 450],
    [940, 450, 210, 450], [140, 450, 60, 450], [60, 450, 60, 50],
  ];
  const MUROS_INT = [
    [480, 50, 480, 120], [480, 180, 480, 240],
    [480, 240, 540, 240], [600, 240, 940, 240],
    [620, 240, 620, 330], [620, 390, 620, 450],
    [60, 300, 180, 300], [240, 300, 300, 300], [300, 300, 300, 450],
  ];
  const VENTANAS = [[640, 50, 760, 50], [940, 300, 940, 380], [60, 120, 60, 200], [380, 450, 560, 450]];

  function corto(n) {
    return n.replace(' de la ', ' ').replace(' del ', ' ').replace(' y humedad', '').replace(' inteligente', '').replace(' principal', '');
  }

  window.crearPlano = function (contenedor, op) {
    op = op || {};
    const uid = 'p' + (++contador);
    const C = window.CASA.plano;
    const W = C.ancho, H = C.alto;
    const vb = { x: 0, y: 0, w: W, h: H };
    let modoMover = false, modoUbicar = false;
    let firmaMarcadores = '';

    const clips = C.habitaciones.map((h) =>
      `<clipPath id="${uid}-clip-${h.id}"><path d="${h.path}" clip-rule="evenodd"/></clipPath>`).join('');

    contenedor.innerHTML = `
<svg class="plano ${op.mini ? 'plano-mini' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Plano de la casa con sus dispositivos">
  <defs>
    <pattern id="${uid}-cuad" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" class="cuad"/></pattern>
    <pattern id="${uid}-pasto" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(-12)"><path d="M3 14l2-6M10 16l1-5M14 9l2-5" class="pasto"/></pattern>
    <radialGradient id="${uid}-lamp"><stop offset="0" stop-color="#FFD08A" stop-opacity=".62"/><stop offset=".45" stop-color="#FFB85C" stop-opacity=".22"/><stop offset="1" stop-color="#FFB85C" stop-opacity="0"/></radialGradient>
    <radialGradient id="${uid}-tv"><stop offset="0" stop-color="#8FB4FF" stop-opacity=".55"/><stop offset="1" stop-color="#8FB4FF" stop-opacity="0"/></radialGradient>
    <radialGradient id="${uid}-cono" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(278 322) scale(190)"><stop offset="0" stop-color="#9BD7FF" stop-opacity=".35"/><stop offset="1" stop-color="#9BD7FF" stop-opacity="0"/></radialGradient>
    ${clips}
  </defs>
  <g class="mundo">
    <rect x="-2000" y="-2000" width="${W + 4000}" height="${H + 4000}" class="fondo"/>
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#${uid}-cuad)"/>
    <path d="M0 470 H1000 V680 H0 Z" fill="url(#${uid}-pasto)" class="jardin"/>
    <path d="M150 450 C 150 520, 190 560, 175 680 L 225 680 C 240 560, 205 520, 205 450 Z" class="camino"/>
    <g class="arboles">
      <circle cx="80" cy="560" r="34"/><circle cx="120" cy="610" r="24"/>
      <circle cx="880" cy="620" r="40"/><circle cx="560" cy="640" r="22"/><circle cx="975" cy="300" r="28"/>
    </g>
    <g class="habs">${C.habitaciones.filter((h) => h.id !== 'exterior').map((h) =>
      `<path d="${h.path}" class="hab" data-hab="${h.id}"/>`).join('')}</g>
    <g class="brillos"></g>
    <g class="muebles">
      <rect x="380" y="292" width="150" height="40" rx="12"/><rect x="380" y="292" width="150" height="14" rx="7"/>
      <rect x="400" y="350" width="110" height="46" rx="6" class="tapete"/>
      <circle cx="320" cy="150" r="34"/><circle cx="320" cy="104" r="9"/><circle cx="320" cy="196" r="9"/><circle cx="274" cy="150" r="9"/><circle cx="366" cy="150" r="9"/>
      <rect x="430" y="436" width="62" height="8" rx="3"/>
      <path d="M902 58 H932 V232 H902 Z"/><rect x="640" y="168" width="150" height="40" rx="8"/>
      <rect x="760" y="300" width="150" height="120" rx="12"/><rect x="772" y="308" width="56" height="30" rx="8"/><rect x="842" y="308" width="56" height="30" rx="8"/>
      <rect x="628" y="250" width="70" height="38" rx="6"/>
      <rect x="140" y="424" width="70" height="18" rx="4" class="tapete"/>
    </g>
    <g class="seguridad">
      <path d="M278 322 L110 452 L236 456 Z" fill="url(#${uid}-cono)" class="cono"/>
      <rect x="44" y="34" width="912" height="432" rx="18" class="perimetro"/>
    </g>
    <g class="muros">
      ${MUROS_EXT.map((m) => `<line x1="${m[0]}" y1="${m[1]}" x2="${m[2]}" y2="${m[3]}" class="muro-ext"/>`).join('')}
      ${MUROS_INT.map((m) => `<line x1="${m[0]}" y1="${m[1]}" x2="${m[2]}" y2="${m[3]}" class="muro-int"/>`).join('')}
      ${VENTANAS.map((m) => `<line x1="${m[0]}" y1="${m[1]}" x2="${m[2]}" y2="${m[3]}" class="ventana"/>`).join('')}
      <g class="persiana"><rect x="300" y="44" width="60" height="12" rx="2"/><path d="M308 44v12M318 44v12M328 44v12M338 44v12M348 44v12" class="lamas"/></g>
      <path d="M140 450 A70 70 0 0 1 210 450" class="arco-puerta" transform="rotate(0)"/>
      <line x1="140" y1="450" x2="210" y2="450" class="hoja-puerta"/>
    </g>
    <g class="ondas"></g>
    <g class="etiquetas">${C.habitaciones.map((h) =>
      `<g class="etq" data-hab="${h.id}" transform="translate(${h.etiqueta[0]} ${h.etiqueta[1]})"><text class="etq-nombre">${h.nombre}</text><text class="etq-sub" y="22"></text></g>`).join('')}</g>
    <g class="marcadores"></g>
    <g class="pendiente-mk" hidden transform="translate(975 30)"><circle r="22" class="pend-halo"/><circle r="15" class="pend-fondo"/><text y="6" class="pend-txt">?</text></g>
    <g class="pin-ubicar" hidden><path d="M0 0 C -12 -16, -16 -24, -16 -32 A16 16 0 1 1 16 -32 C 16 -24, 12 -16, 0 0 Z"/><circle cy="-32" r="6"/></g>
  </g>
</svg>`;

    const svg = contenedor.querySelector('svg');
    const g = (sel) => svg.querySelector(sel);
    const brillos = g('.brillos'), marcadores = g('.marcadores'), ondas = g('.ondas');
    const habPaths = {};
    svg.querySelectorAll('.hab').forEach((p) => { habPaths[p.dataset.hab] = p; });

    function aplicarVB() { svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); }

    function aSvg(cx, cy, m) {
      const pt = new DOMPoint(cx, cy).matrixTransform((m || svg.getScreenCTM()).inverse());
      return { x: pt.x, y: pt.y };
    }

    function habEn(x, y) {
      const pt = new DOMPoint(x, y);
      for (const id in habPaths) {
        try { if (habPaths[id].isPointInFill(pt)) return id; } catch (e) { /* navegador antiguo */ }
      }
      // respaldo: caja simple
      for (const h of C.habitaciones) {
        if (h.id === 'exterior') continue;
        const p = habPaths[h.id]; if (!p) continue;
        const b = p.getBBox();
        if (x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) return h.id;
      }
      return 'exterior';
    }

    function limitar() {
      vb.w = Math.max(240, Math.min(W, vb.w));
      vb.h = vb.w * H / W;
      const mx = vb.w * 0.35, my = vb.h * 0.35;
      vb.x = Math.max(-mx, Math.min(W - vb.w + mx, vb.x));
      vb.y = Math.max(-my, Math.min(H - vb.h + my, vb.y));
      if (vb.w >= W) { vb.x = 0; vb.y = 0; }
    }

    function zoomEn(f, px, py) {
      const nw = vb.w * f;
      if (px == null) { px = vb.x + vb.w / 2; py = vb.y + vb.h / 2; }
      vb.x = px - (px - vb.x) * (nw / vb.w);
      vb.y = py - (py - vb.y) * (nw / vb.w);
      vb.w = nw;
      limitar(); aplicarVB();
    }

    /* ---------- Interacción (solo el plano grande) ---------- */
    if (!op.mini) {
      svg.addEventListener('wheel', (e) => {
        e.preventDefault();
        const p = aSvg(e.clientX, e.clientY);
        zoomEn(e.deltaY > 0 ? 1.12 : 1 / 1.12, p.x, p.y);
      }, { passive: false });
    }

    const punteros = new Map();
    let gesto = null;

    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      svg.setPointerCapture(e.pointerId);
      const mk = e.target.closest('.mk');
      const m = svg.getScreenCTM();
      if (punteros.size === 2 && !op.mini) {
        const [a, b] = [...punteros.values()];
        gesto = { tipo: 'pinza', d0: Math.hypot(a.x - b.x, a.y - b.y), w0: vb.w, vb0: { ...vb }, m };
        return;
      }
      gesto = {
        tipo: modoMover && mk ? 'arrastrar' : 'mover-vista',
        mk, m, x0: e.clientX, y0: e.clientY, vb0: { ...vb }, movido: false,
        pend: e.target.closest('.pendiente-mk'),
      };
      if (gesto.tipo === 'arrastrar') mk.classList.add('arrastrando');
    });

    svg.addEventListener('pointermove', (e) => {
      if (!punteros.has(e.pointerId) || !gesto) return;
      punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (gesto.tipo === 'pinza' && punteros.size === 2) {
        const [a, b] = [...punteros.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = aSvg((a.x + b.x) / 2, (a.y + b.y) / 2, gesto.m);
        Object.assign(vb, gesto.vb0);
        zoomEn(gesto.d0 / d, mid.x, mid.y);
        return;
      }
      const dx = e.clientX - gesto.x0, dy = e.clientY - gesto.y0;
      if (Math.hypot(dx, dy) > 6) gesto.movido = true;
      if (!gesto.movido) return;
      if (gesto.tipo === 'arrastrar') {
        const p = aSvg(e.clientX, e.clientY);
        const x = Math.round(Math.max(10, Math.min(W - 10, p.x)));
        const y = Math.round(Math.max(10, Math.min(H - 10, p.y)));
        gesto.mk.setAttribute('transform', `translate(${x} ${y})`);
        gesto.pos = { x, y };
      } else if (!op.mini && vb.w < W) {
        const p0 = aSvg(gesto.x0, gesto.y0, gesto.m), p1 = aSvg(e.clientX, e.clientY, gesto.m);
        vb.x = gesto.vb0.x - (p1.x - p0.x);
        vb.y = gesto.vb0.y - (p1.y - p0.y);
        limitar(); aplicarVB();
      }
    });

    function fin(e) {
      punteros.delete(e.pointerId);
      if (!gesto) return;
      const gs = gesto;
      if (punteros.size === 0) gesto = null;
      if (gs.tipo === 'pinza') { gesto = null; return; }
      if (gs.tipo === 'arrastrar') {
        gs.mk.classList.remove('arrastrando');
        if (gs.pos && op.alMover) op.alMover(gs.mk.dataset.id, gs.pos.x, gs.pos.y, habEn(gs.pos.x, gs.pos.y));
        return;
      }
      if (gs.movido || e.type === 'pointercancel') return;
      // Toque simple
      if (modoUbicar) {
        const p = aSvg(e.clientX, e.clientY);
        const x = Math.round(p.x), y = Math.round(p.y);
        mostrarPin(x, y);
        if (op.alUbicar) op.alUbicar(x, y, habEn(x, y));
        return;
      }
      if (gs.pend && op.alTocarPendiente) { op.alTocarPendiente(); return; }
      if (gs.mk && op.alTocar) op.alTocar(gs.mk.dataset.id);
    }
    svg.addEventListener('pointerup', fin);
    svg.addEventListener('pointercancel', fin);

    // Teclado: los marcadores son enfocables
    svg.addEventListener('keydown', (e) => {
      const mk = e.target.closest && e.target.closest('.mk');
      if (mk && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); op.alTocar && op.alTocar(mk.dataset.id); }
    });

    function mostrarPin(x, y) {
      const pin = g('.pin-ubicar');
      if (x == null) { pin.setAttribute('hidden', ''); return; }
      pin.removeAttribute('hidden');
      pin.setAttribute('transform', `translate(${x} ${y})`);
    }

    /* ---------- Dibujo de marcadores ---------- */
    function construirMarcadores(devs) {
      const ic = window.ICONOS;
      marcadores.innerHTML = devs.map((d) => `
        <g class="mk" data-id="${d.id}" data-cat="${d.categoria}" transform="translate(${d.x} ${d.y})" tabindex="${op.mini ? -1 : 0}" role="button" aria-label="${d.nombre}">
          <circle class="mk-halo" r="27"/>
          <circle class="mk-fondo" r="17"/>
          <g class="mk-ic" transform="translate(-9 -9) scale(.75)"><g class="mk-rot"><path d="${ic[d.icono] || ic.chip}"/></g></g>
          <text class="mk-nombre" y="36">${corto(d.nombre)}</text>
          <title>${d.nombre}</title>
        </g>`).join('');
      brillos.innerHTML = devs.filter((d) => d.luz || d.icono === 'tv').map((d) => {
        const r = d.hab === 'exterior' ? 190 : 300;
        const grad = d.icono === 'tv' ? 'tv' : 'lamp';
        const rr = d.icono === 'tv' ? 130 : r;
        return `<circle class="brillo" data-id="${d.id}" cx="${d.x}" cy="${d.y}" r="${rr}" fill="url(#${uid}-${grad})" clip-path="url(#${uid}-clip-${d.hab})"/>`;
      }).join('');
      ondas.innerHTML = devs.filter((d) => d.icono === 'motion').map((d) =>
        `<g class="onda" data-id="${d.id}" transform="translate(${d.x} ${d.y})"><circle r="20"/><circle r="20" class="o2"/></g>`).join('');
    }

    function actualizar(estado) {
      const devs = estado.dispositivos;
      const firma = devs.map((d) => d.id + ':' + d.x + ',' + d.y + d.hab + d.icono).join('|');
      if (firma !== firmaMarcadores) { construirMarcadores(devs); firmaMarcadores = firma; }

      const porHab = {};
      devs.forEach((d) => {
        const mk = marcadores.querySelector(`.mk[data-id="${d.id}"]`);
        if (mk) {
          mk.classList.toggle('on', d.activo && d.tipo !== 'sensor');
          mk.classList.toggle('ok', d.tipo === 'sensor' && d.online && !d.alerta);
          mk.classList.toggle('alerta', !!d.alerta);
          mk.classList.toggle('off', !d.online);
          mk.classList.toggle('gira', !!(d.gira && d.activo));
          mk.classList.toggle('espera', !!d.esperando);
          mk.classList.toggle('sel', estado.seleccionado === d.id);
          if (d.icono === 'lock') {
            mk.querySelector('.mk-ic path').setAttribute('d', window.ICONOS[d.estado.abierto ? 'unlock' : 'lock']);
          }
        }
        const br = brillos.querySelector(`.brillo[data-id="${d.id}"]`);
        if (br) br.classList.toggle('encendido', d.activo);
        (porHab[d.hab] = porHab[d.hab] || []).push(d);
      });

      // Habitaciones
      C.habitaciones.forEach((h) => {
        const lista = porHab[h.id] || [];
        const alerta = lista.some((d) => d.alerta);
        if (habPaths[h.id]) habPaths[h.id].classList.toggle('en-alerta', alerta);
        const etq = svg.querySelector(`.etq[data-hab="${h.id}"]`);
        if (!etq) return;
        etq.classList.toggle('en-alerta', alerta);
        const temp = lista.find((d) => d.icono === 'thermo' && d.online && typeof d.estado.valor === 'number');
        const encendidos = lista.filter((d) => d.tipo !== 'sensor' && d.activo).length;
        let sub = encendidos ? `${encendidos} encendido${encendidos > 1 ? 's' : ''}` : 'Todo apagado';
        if (alerta) sub = lista.find((d) => d.alerta).textoEstado;
        else if (temp) sub = `${temp.textoValor}, ${sub.toLowerCase()}`;
        etq.querySelector('.etq-sub').textContent = sub;
      });

      // Detalles de ambiente
      const por = (icono) => devs.find((d) => d.icono === icono);
      const puerta = por('door'), pers = por('blinds'), alarma = devs.find((d) => d.alarma), cam = devs.find((d) => d.camara), mov = por('motion');
      svg.classList.toggle('puerta-abierta', !!(puerta && puerta.estado.abierto));
      g('.hoja-puerta').setAttribute('transform', puerta && puerta.estado.abierto ? 'rotate(70 140 450)' : '');
      svg.classList.toggle('persiana-abierta', !!(pers && pers.estado.abierto));
      svg.classList.toggle('alarma-armada', !!(alarma && alarma.activo));
      svg.classList.toggle('alarma-disparada', !!estado.intrusion);
      svg.classList.toggle('camara-on', !!(cam && cam.activo));
      if (mov) { const o = ondas.querySelector('.onda'); if (o) o.classList.toggle('activa', !!mov.estado.movimiento); }

      const pend = g('.pendiente-mk');
      if (estado.pendientes > 0 && !op.mini) pend.removeAttribute('hidden'); else pend.setAttribute('hidden', '');
    }

    return {
      svg,
      actualizar,
      habEn,
      zoom(f) { zoomEn(f); },
      centrar() { vb.x = 0; vb.y = 0; vb.w = W; vb.h = H; aplicarVB(); },
      enfocar(x, y) { vb.w = W * 0.55; vb.x = x - vb.w / 2; vb.y = y - vb.w * H / W / 2; limitar(); aplicarVB(); },
      setMover(v) { modoMover = v; svg.classList.toggle('modo-mover', v); },
      setUbicar(v) { modoUbicar = v; svg.classList.toggle('modo-ubicar', v); if (!v) mostrarPin(null); },
      setCapa(nombre, v) { svg.classList.toggle('sin-' + nombre, !v); },
    };
  };

  /* Plano decorativo para la pantalla de ingreso */
  window.dibujarPlanoIngreso = function (svg) {
    const C = window.CASA.plano;
    svg.innerHTML = `
      <defs><radialGradient id="i-lamp"><stop offset="0" stop-color="#FFD08A" stop-opacity=".75"/><stop offset=".5" stop-color="#FFB85C" stop-opacity=".22"/><stop offset="1" stop-color="#FFB85C" stop-opacity="0"/></radialGradient>
      <clipPath id="i-casa"><path d="${C.casa}"/></clipPath></defs>
      <g clip-path="url(#i-casa)"><circle cx="230" cy="175" r="260" class="i-luz" fill="url(#i-lamp)"/><circle cx="790" cy="340" r="200" class="i-luz i-luz2" fill="url(#i-lamp)"/></g>
      ${C.habitaciones.filter((h) => h.id !== 'exterior').map((h) => `<path d="${h.path}" class="i-hab"/>`).join('')}
      ${MUROS_EXT.concat(MUROS_INT).map((m) => `<line x1="${m[0]}" y1="${m[1]}" x2="${m[2]}" y2="${m[3]}" class="i-muro"/>`).join('')}
`;
  };
})();
