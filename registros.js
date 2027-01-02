'use strict';
/* Planes de abonado · FG Agro — sección Registros (1.6): registro de fertilización y de riego, plan de abonado anual
   (RD 1051/2022 de nutrición sostenible) y productos para pedidos, para un intervalo de meses.
   Usa lo que define app.js (db, ui, CALC, FERT, PDF, ALM, NUBE, cfg, ixProd, analDePlan…): se llama solo cuando la app ya ha arrancado. */
const TIPOS_REG = [
  ['fert', 'Registro de fertilización', 'Cada aporte de fertilizante: fecha, producto, tipo, riqueza, dosis y UF, con el acumulado y lo recomendado por el plan (cuaderno de explotación).'],
  ['riego', 'Registro de riego', 'Días, nº de riegos, horas y m³/ha de cada mes, con el acumulado y la necesidad calculada.'],
  ['rd', 'Plan de abonado RD 1051', 'El plan oficial de cada unidad de producción, como el modelo del RD 1051/2022: un documento por cliente, con sus planes como hojas de cultivo, recintos SIGPAC, suelo, lluvia y riego, necesidades, productos, verificación de límites, medidas y firmas.'],
  ['plan', 'Plan de abonado anual (técnico)', 'El plan de la campaña: analíticas, balance de N, necesidades, reparto mensual, fertilizantes, forma de aplicación y medidas (RD 1051/2022).'],
  ['r6', 'Registro 6 · Balance de N', 'Modelo oficial del Registro 6 de la Orden de nitratos de 30/11/2026: un PDF por cliente (código REA) con el balance de cada hoja, estimado y, si ya hay producción real, cerrado.'],
  ['r1', 'Registro 1 · Alertas de lluvia', 'Lluvias de más de 15 mm/día y cómo se ajustaron riego y abonado (punto 11 del anexo I). Apunta abajo las lluvias de la zona; sale un PDF por cliente con las del intervalo.'],
  ['r2', 'Registro 2 · Declaración CU', 'Declaración responsable de mantenimiento de la instalación de riego y del coeficiente de uniformidad, rellenada con el titular, NIF y REA, para firmar.'],
  ['r5b', 'Registro 5-B · Estiércol', 'Recepción de estiércoles: fecha, documento, tipo y cantidad, transportista, origen (REGA), recinto de destino y E3 del balance. Los datos se apuntan en Analíticas › estiércol › «Recepción».'],
  ['pedidos', 'Productos para pedidos', 'Un PDF por cliente con la cantidad de cada producto: por finca, cada sector (plan) con el subtotal de la finca, y el total del cliente. Por defecto, el mes siguiente (desde el día 15).']
];
const POR_CAMP = ['plan', 'rd', 'r6', 'r2'];            // se eligen por campaña
const POR_CLIENTE = ['rd', 'r6', 'r1', 'r2', 'r5b'];     // un PDF por cliente
const TEXTO_APLICACION = 'Fertirrigación por riego localizado (goteo), con equipo de inyección en el cabezal de riego y depósitos separados según la compatibilidad de los productos.';
const TEXTO_MEDIDAS = 'Aplicación localizada y fraccionada a lo largo de la campaña según las necesidades del cultivo; fertilizantes disueltos en el agua de riego, sin aplicación sobre la superficie del suelo; dosis ajustadas al balance de nitrógeno y a las analíticas de suelo y agua; uso preferente de formas nítricas frente a la urea y las formas amoniacales.';

function rangosDias(dias) {
  if (!dias.length) return '–';
  const out = []; let a = dias[0], b = dias[0];
  for (const d of dias.slice(1).concat([null])) { if (d === b + 1) { b = d; continue; } out.push(a === b ? String(a) : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`); a = b = d; }
  return out.join(', ');
}
function fechaLinea(cal, periodo, riegos, i) {
  const mm = String(i + 1).padStart(2, '0'), f = (d) => `${String(d).padStart(2, '0')}/${mm}`;
  const dias = cal.dias;
  if (!dias.length) return `${f(1)}–${f(cal.total)}`;
  const p = CALC.norm(periodo || '');
  let sel = dias;
  if (/inicio|principio/.test(p)) sel = [dias[0]];
  else if (/mitad|medi/.test(p)) sel = [dias.reduce((a, d) => (Math.abs(d - 15) < Math.abs(a - 15) ? d : a), dias[0])];
  else if (/final|fin de/.test(p)) sel = [dias[dias.length - 1]];
  else if (/(1|primera).*quincena/.test(p)) sel = dias.filter((d) => d <= 15);
  else if (/(2|segunda).*quincena/.test(p)) sel = dias.filter((d) => d > 15);
  if (!sel.length) sel = dias;
  if ((+riegos || 0) <= 1 && sel.length > 1) sel = [sel[0]];
  return sel.length === 1 ? f(sel[0]) : `${f(sel[0])}–${f(sel[sel.length - 1])}`;
}
function tipoProducto(pr) {
  if (!pr) return '–';
  if (pr.tanque !== 'E') return 'Mineral';
  return { organico: 'Orgánico', micro: 'Corrector de carencias', bio: 'Bioestimulante' }[pr.familia] || 'Especial';
}
function mesesIntervalo(r) {
  const out = []; let c = +r.desdeC, i = +r.desdeM; const hc = +r.hastaC, hi = +r.hastaM;
  for (let n = 0; n < 60 && (c < hc || (c === hc && i <= hi)); n++) { out.push({ camp: String(c), i }); i++; if (i > 11) { i = 0; c++; } }
  return out;
}
const etiquetaMes = (x) => `${CALC.MESES[x.i]} ${x.camp}`;
const textoIntervalo = (ms) => (ms.length ? (ms.length === 1 ? etiquetaMes(ms[0]) : `${etiquetaMes(ms[0])} – ${etiquetaMes(ms[ms.length - 1])}`) : '');
const resumenRecintos = (p) => { const n = (p.sigpac || []).length; return n ? plural(n, 'recinto', 'recintos') : (p.recintos ? 'Ver debajo' : '–'); };
const cabPlan = (p, camps) => [['Titular', p.titular || p.cliente], ['Hoja de cultivo', p.nombre], ['Finca', p.finca], ['Recintos SIGPAC', resumenRecintos(p)], ['Superficie', `${fmt(p.superficie, 2)} ha`],
  ['Cultivo', p.cultivo || p.tipoCultivo], ['Nº de árboles', fmt(p.arboles, 0)], ['Zona vulnerable', CALC.zvTxt(p)], ['Sistema de riego', 'Localizado (goteo)'], ['Campaña', camps]];

function datosRegFert(p, meses) {
  const ix = ixProd(), sup = +p.superficie || 0, out = [];
  let tot = [0, 0, 0];
  const acumCamp = {}, usados = new Map();
  for (const x of meses) {
    const camp = p.campanas && p.campanas[x.camp]; if (!camp) continue;
    if (!acumCamp[x.camp]) { acumCamp[x.camp] = [0, 0, 0]; for (let k = 0; k < x.i; k++) { const u = FERT.mes(p, camp, k, ix).uf; for (let j = 0; j < 3; j++) acumCamp[x.camp][j] += +u[j] || 0; } }
    const m = FERT.mes(p, camp, x.i, ix), cal = FERT.calendario(p, camp, x.camp, x.i);
    const rep = db.repartos.find((r) => r.id === p.reparto) || null;
    const nc = CALC.necesidades(p, camp, analDePlan(p), cfg(), rep);
    const lineas = m.lineas.filter((l) => l.w > 0).map((l) => {
      const pr = l.prod; usados.set(pr ? pr.id : l.nombre, pr || { nombre: l.nombre, riq: null });
      const riq = pr ? `${fmt(pr.riq.n, pr.riq.n % 1 ? 1 : 0)}-${fmt(pr.riq.p2o5, pr.riq.p2o5 % 1 ? 1 : 0)}-${fmt(pr.riq.k2o, pr.riq.k2o % 1 ? 1 : 0)}` : '–';
      return { fecha: fechaLinea(cal, l.periodo, l.riegos, x.i), producto: pr ? pr.nombre : l.nombre, tipo: tipoProducto(pr), trat: FERT.tratamiento(pr), riqueza: riq, dosis: `${fmt(l.w, 1)} ${l.liquido ? 'L' : 'kg'}/ha`, total: `${fmt(l.w * sup, 1)} ${l.liquido ? 'L' : 'kg'}`, uf: [l.uf.n, l.uf.p2o5, l.uf.k2o] };
    });
    const uf = [0, 1, 2].map((j) => +m.uf[j] || 0);
    for (let j = 0; j < 3; j++) { acumCamp[x.camp][j] += uf[j]; tot[j] += uf[j]; }
    if (lineas.length) out.push({ etiqueta: etiquetaMes(x), lineas, uf, acum: acumCamp[x.camp].slice(), obj: nc.mensual ? nc.mensual[x.i].slice(0, 3) : null });
  }
  const ultima = [...meses].reverse().find((x) => p.campanas && p.campanas[x.camp]);
  const b = ultima ? CALC.balanceN(p, p.campanas[ultima.camp], analDePlan(p), 'estimado', cfg()) : null;
  const camps = [...new Set(meses.map((x) => x.camp))].join(', ');
  return { cab: cabPlan(p, camps), recintos: CALC.recintosTxt(p), meses: out, valores: [...usados.values()].sort((a, c) => a.nombre.localeCompare(c.nombre, 'es')).map((x) => ({ nombre: x.nombre, v: x.riq ? FERT.valorAgro(x) : null })), estiercoles: estiercolesFert(p, meses), tot, permitido: b ? b.aporte : null, planton: !!(b && b.planton), campanas: camps };
}
/* Estiércoles y enmiendas orgánicas con fecha de aplicación en el intervalo (los de años anteriores ya se anotaron en su día) */
function estiercolesFert(p, meses) {
  const claves = clavesMes(meses), out = [];
  // Todas las campañas: el estiércol de octubre puede estar apuntado en la campaña siguiente. Solo el de año 1.
  for (const camp of Object.values(p.campanas || {})) {
    if (!(camp.estiercoles || []).length) continue;
    const b = CALC.balanceN(p, camp, analDePlan(p), 'estimado', cfg());
    camp.estiercoles.forEach((e, i) => {
      const be = b.est[i]; if (!be || be.anio > 1 || !(+e.dosis > 0) || !e.fecha || !claves.has(String(e.fecha).slice(0, 7))) return;
      out.push({ iso: e.fecha, fecha: fechaEs(e.fecha), nombre: be.tipo || be.nombre, origen: [e.ganadero, e.rega && 'REGA ' + e.rega, e.operador].filter(Boolean).join(' · '), dosis: +e.dosis, total: +e.dosis * (+p.superficie || 0), n: be.nTotal, p2o5: be.p2o5, k2o: be.k2o });
    });
  }
  return out.sort((a, c) => a.iso.localeCompare(c.iso));
}
function datosRegRiego(p, meses) {
  const agR = anal(p.analAgua), agOk = agR && !agR.plantilla ? agR : null, conN = !!agOk && CALC.num(agOk.v && agOk.v.no3) != null, conP = !!agOk && CALC.num(agOk.v && agOk.v.p) != null;
  const filas = []; let acum = 0; const tot = { n: 0, m3ha: 0, m3finca: 0, nec: 0, n_: conN ? 0 : null, p_: conP ? 0 : null };
  for (const x of meses) {
    const camp = p.campanas && p.campanas[x.camp]; if (!camp) continue;
    const f = CALC.riego(p, camp, cfg()).filas[x.i], cal = FERT.calendario(p, camp, x.camp, x.i);
    acum += f.vApl || 0; tot.n += f.n || 0; tot.m3ha += f.vApl || 0; tot.m3finca += f.vFinca || 0; tot.nec += f.vTeo || 0;
    const ap = CALC.aportesAgua(agOk, f.vApl || 0); if (conN) tot.n_ += ap[0]; if (conP) tot.p_ += ap[1];
    filas.push({ mes: etiquetaMes(x), porRiego: f.n ? (f.vApl || 0) / f.n : null, nAgua: conN ? ap[0] : null, pAgua: conP ? ap[1] : null, dias: rangosDias(cal.dias), n: f.n || 0, h: f.h ? `${hhmm(f.h)} h` : '–', m3ha: f.vApl, m3finca: f.vFinca, acum, nec: f.vTeo });
  }
  const ag = anal(p.analAgua);
  return { cab: cabPlan(p, [...new Set(meses.map((x) => x.camp))].join(', ')).slice(0, 9), recintos: CALC.recintosTxt(p), filas, tot,
    sistema: `goteo, ${fmt(p.emisores, 0)} emisores por árbol de ${fmt(p.caudal, 1)} L/h, ${p.lineas || 1} línea${(p.lineas || 1) > 1 ? 's' : ''}`,
    agua: ag && !ag.plantilla ? `Analítica de agua: ${ag.nombre || ''} ${fechaEs(ag.fecha)}${ag.ref ? ' (ref. ' + ag.ref + ')' : ''}. N nítrico: ${conN ? fmt(agOk.v.no3 * 0.226, 2) + ' mg/L' : 'sin dato'}; P₂O₅ soluble: ${conP ? fmt(agOk.v.p * 2.2914, 2) + ' mg/L' : 'sin dato'}` : 'Sin analítica de agua de esta finca: N y P₂O₅ del agua sin dato' };
}
function datosPlanAnual(p, campKey) {
  const camp = p.campanas && p.campanas[campKey]; if (!camp) return null;
  const ix = ixProd(), A = analDePlan(p), b = CALC.balanceN(p, camp, A, 'estimado', cfg());
  const rep = db.repartos.find((r) => r.id === p.reparto) || null;
  const nc = CALC.necesidades(p, camp, A, cfg(), rep);
  const s = A.suelo && !A.suelo.plantilla ? A.suelo : null, w = A.agua && !A.agua.plantilla ? A.agua : null;
  const sv = (s && s.v) || {}, wv = (w && w.v) || {};
  const r = CALC.riego(p, camp, cfg());
  const uf12 = CALC.MESES.map((_, k) => FERT.mes(p, camp, k, ix).uf);
  const productos = [];
  CALC.MESES.forEach((mm, k) => { for (const l of FERT.mes(p, camp, k, ix).lineas) if (l.w > 0) productos.push([mm, l.prod ? l.prod.nombre : l.nombre, tipoProducto(l.prod), l.periodo || '', `${fmt(l.w, 1)} ${l.liquido ? 'L' : 'kg'}/ha`, fmt(l.uf.n, 1), fmt(l.uf.p2o5, 1), fmt(l.uf.k2o, 1)]); });
  const cab = cabPlan(p, campKey);
  cab.splice(1, 0, ['Unidad de producción', titularDe(p).up || `UP-01 – Explotación de ${p.titular || p.cliente}`]);
  cab.splice(8, 0, ['Año de plantación', p.anioPlantacion || '–']);
  const conf = db.config.planAnual || {};
  return {
    cab, sigpac: p.sigpac || [], recintos: CALC.recintosTxt(p),
    suelo: [['Analítica de suelo', s ? (s.origen === 'cartografia' ? `Cartografía de suelos (IMIDA)${s.ref ? ' · ' + s.ref : ''}` : `${fechaEs(s.fecha)}${s.ref ? ' · ' + s.ref : ''}`) : 'Sin analítica'], ['Materia orgánica', sv.mo != null ? `${fmt(sv.mo, 2)} %` : '–'], ['Nitratos (NO₃)', sv.no3 != null ? `${fmt(sv.no3, 0)} mg/kg` : '–'], ['Fósforo (P)', sv.p != null ? `${fmt(sv.p, 0)} mg/kg` : '–'], ['Potasio (K)', sv.k != null ? `${fmt(sv.k, 0)} mg/kg` : '–'], ['Textura', sv.textura || '–']],
    agua: [['Analítica de agua', w ? `${fechaEs(w.fecha)}${w.ref ? ' · ' + w.ref : ''}` : 'Sin analítica'], ['Nitratos (NO₃)', wv.no3 != null ? `${fmt(wv.no3, 1)} mg/L` : '–'], ['Fósforo (P₂O₅)', wv.p != null ? `${fmt(wv.p * 2.2914, 2)} mg/L` : '–']],
    balance: [['E1. N mineral del suelo', fmt(b.E1, 1)], ['E2. Mineralización de la materia orgánica', fmt(b.E2, 1)], ['E3. Estiércoles y enmiendas', fmt(b.E3, 1)], ['E4. Agua de riego', fmt(b.E4, 1)], ['Total entradas', fmt(b.entradas, 1)], b.planton ? [`Plantón (año ${b.planton.anio}) sin producción`, '–'] : [`S1. Extracciones (${fmt(b.prod, 1)} t/ha × ${fmt(b.coef, 2)} kg N/t)`, fmt(b.S1, 1)], ['Aporte de N mineral permitido', b.planton ? `< ${fmt(b.aporte, 0)}` : fmt(b.aporte, 1)], ['N previsto en el plan', fmt(b.nAplicado, 1)], ...(p.vulnerable ? [['N orgánico total (límite 170 kg N/ha)', fmt(b.nOrgTotal, 1)]] : [])],
    necesidades: NUT_TXT.map((nu, j) => [nu, fmt(nc.teor[j], 1), fmt(nc.estiercol[j], 1), fmt(nc.agua[j], 1), fmt(nc.factor[j], 2), fmt(nc.objetivo[j], 1)]),
    reparto: CALC.MESES.map((mm, k) => ({ mes: mm, obj: nc.mensual ? nc.mensual[k] : [0, 0, 0], plan: uf12[k] })),
    productos,
    aplicacion: conf.aplicacion || TEXTO_APLICACION, medidas: conf.medidas || TEXTO_MEDIDAS,
    riego: `${fmt(r.totApl, 0)} m³/ha previstos en la campaña (${r.filas.reduce((t, f) => t + (f.n || 0), 0)} riegos), riego localizado por goteo; la necesidad se calcula con la ETo de la zona y el Kc del cultivo.`
  };
}
/* Productos para pedidos de UN cliente: por finca, cada plan es un sector, con subtotal por finca y total del cliente */
function datosPedidosCliente(cliente, planes, meses) {
  const ix = ixProd();
  // Nombre corto del sector: sin las palabras que se repiten en todos los planes del cliente
  const pal = planes.map((p) => p.nombre.split(/\s+/));
  let comun = 0; while (pal.length > 1 && pal.every((w) => w.length > comun + 1 && CALC.norm(w[comun]) === CALC.norm(pal[0][comun]))) comun++;
  const corto = (k) => pal[k].slice(comun).join(' ') || planes[k].nombre;
  const fincas = new Map();
  planes.forEach((p, k) => {
    const fk = p.finca || 'Sin finca';
    if (!fincas.has(fk)) fincas.set(fk, { finca: fk, sectores: [], prods: new Map(), sup: 0 });
    const f = fincas.get(fk), s = f.sectores.length, sup = +p.superficie || 0;
    f.sectores.push({ nombre: corto(k), plan: p.nombre, sup, cultivo: p.cultivo || p.tipoCultivo || '' }); f.sup += sup;
    for (const x of meses) {
      if (bajaEn(p, x.camp, x.i)) continue;
      const camp = p.campanas && p.campanas[x.camp]; if (!camp) continue;
      for (const l of FERT.mes(p, camp, x.i, ix).lineas) {
        const v = l.w * sup; if (!(v > 0)) continue;
        const nom = l.prod ? l.prod.nombre : l.nombre, u = l.liquido ? 'L' : 'kg', key = nom + '|' + u;
        const t = f.prods.get(key) || { nombre: nom, u, porSector: [], subtotal: 0 };
        t.porSector[s] = (t.porSector[s] || 0) + v; t.subtotal += v; f.prods.set(key, t);
      }
    }
  });
  /* 1.18.5: cada cantidad se redondea al decimal que se imprime y los subtotales y el total suman lo ya redondeado:
     así la hoja cuadra sumándola a mano. Lo que no llega a 0,1 se pide como 0,1 (si no, saldría 0,0) */
  const r1 = (v) => Math.round((v + 1e-9) * 10) / 10, suma = (l) => r1(l.reduce((t, v) => t + v, 0));
  for (const f of fincas.values()) for (const t of f.prods.values()) { t.porSector = f.sectores.map((_, s) => (t.porSector[s] > 0 ? Math.max(0.1, r1(t.porSector[s])) : 0)); t.subtotal = suma(t.porSector); }
  const ord = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
  const lista = [...fincas.values()].sort((a, b) => a.finca.localeCompare(b.finca, 'es')).map((f) => ({ finca: f.finca, sup: f.sup, sectores: f.sectores, productos: [...f.prods.values()].sort(ord) }));
  const tot = new Map();
  lista.forEach((f, fi) => { for (const t of f.productos) { const key = t.nombre + '|' + t.u; const x = tot.get(key) || { nombre: t.nombre, u: t.u, porFinca: lista.map(() => 0), total: 0 }; x.porFinca[fi] += t.subtotal; x.total = suma(x.porFinca); tot.set(key, x); } });
  return { cliente, fincas: lista, total: [...tot.values()].sort(ord), nPlanes: planes.length };
}
/* Mes por defecto del pedido: el siguiente a partir del día 15; antes, el mes en curso */
function mesPedidoDefecto(hoy = new Date()) {
  let m = hoy.getMonth(), a = hoy.getFullYear();
  if (hoy.getDate() >= 15) { m++; if (m > 11) { m = 0; a++; } }
  return { m, c: String(a) };
}

/* ---------- Pantalla ---------- */
function faltasHtml(planes, campKey) {
  if (!planes.length) return '';
  const porCli = planes.reduce((m, p) => { const k = claveTitular(p); (m.get(k) || m.set(k, []).get(k)).push(p); return m; }, new Map());
  const filas = [...porCli.entries()].map(([cli, ps]) => [cli, faltasRD(cli, ps, campKey)]).filter(([, f]) => f.length);
  if (!filas.length) return '<p class="small" style="margin-top:8px"><span class="chip v">Datos completos</span></p>';
  return `<div class="aviso" style="display:block;margin-top:8px"><b>Faltan datos</b> (el PDF sale igual, con esos huecos en blanco):<ul style="margin:4px 0 0 18px;padding:0">${filas.map(([cli, f]) => `<li><b>${esc(cli)}</b>: ${esc(f.join('; '))}</li>`).join('')}</ul></div>`;
}
let regResultados = [];
function renderRegistros(v) {
  const hoy = new Date(), cs = campanas();
  if (!ui.reg) {
    const c = cs.includes(String(hoy.getFullYear())) ? String(hoy.getFullYear()) : (cs.slice(-1)[0] || String(hoy.getFullYear()));
    ui.reg = { tipo: 'fert', desdeM: 0, desdeC: c, hastaM: String(hoy.getFullYear()) === c ? hoy.getMonth() : 11, hastaC: c, cli: '', sel: {}, agrupar: 'plan', guardar: true };
  }
  const r = ui.reg;
  const clientes = [...new Set(db.planes.map((p) => p.cliente || 'Sin cliente'))].sort((a, b) => a.localeCompare(b, 'es'));
  const planes = db.planes.filter((p) => !r.cli || (p.cliente || 'Sin cliente') === r.cli).sort((a, b) => (a.cliente || '').localeCompare(b.cliente || '', 'es') || a.nombre.localeCompare(b.nombre, 'es'));
  const elegidos = planes.filter((p) => r.sel[p.id]);
  const meses = mesesIntervalo(r);
  // Planes de baja en todo el intervalo: se pueden elegir a mano, pero no se marcan solos
  const activoInt = (p) => (POR_CAMP.includes(r.tipo) ? activoEnCamp(p, r.desdeC) : meses.some((x) => !bajaEn(p, x.camp, x.i)));
  const selMes = (id, val) => `<select class="cell izq" id="${id}" style="width:auto">${CALC.MESES.map((m, k) => `<option value="${k}" ${+val === k ? 'selected' : ''}>${m}</option>`).join('')}</select>`;
  const selCamp = (id, val) => `<select class="cell izq" id="${id}" style="width:auto">${(cs.includes(String(val)) ? cs : [...cs, String(val)].sort()).map((c) => `<option ${String(val) === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
  const t = TIPOS_REG.find((x) => x[0] === r.tipo);
  v.innerHTML = `<div class="card"><h2>Registros e informes de la campaña</h2>
    <p class="small muted" style="margin:2px 0 12px">Documentos para el cuaderno de explotación y el RD 1051/2022 de nutrición sostenible, a partir de lo planificado en cada plan.</p>
    <div class="tipos-reg">${TIPOS_REG.map(([k, n]) => `<button data-rt="${k}" aria-pressed="${r.tipo === k}">${n}</button>`).join('')}</div>
    <p class="small" style="margin:10px 0 0">${esc(t[2])}</p>
    <div class="grid2" style="margin-top:14px;align-items:start">
      <div><h3>${POR_CAMP.includes(r.tipo) ? 'Campaña' : 'Intervalo de meses'}</h3>
        ${POR_CAMP.includes(r.tipo) ? `<div class="row">${selCamp('rDC', r.desdeC)}</div>` : `<div class="row"><span class="small muted">Desde</span>${selMes('rDM', r.desdeM)}${selCamp('rDC', r.desdeC)}<span class="small muted">hasta</span>${selMes('rHM', r.hastaM)}${selCamp('rHC', r.hastaC)}</div>
        <p class="small muted">${meses.length ? plural(meses.length, 'mes', 'meses') + ': ' + esc(textoIntervalo(meses)) : '<span style="color:var(--danger)">El final es anterior al inicio</span>'}</p>`}
        ${r.tipo === 'fert' || r.tipo === 'riego' || r.tipo === 'plan' ? `<h3 style="margin-top:14px">Agrupar</h3><div class="filtros"><button data-ra="plan" aria-pressed="${r.agrupar === 'plan'}">Un PDF por plan</button><button data-ra="cliente" aria-pressed="${r.agrupar === 'cliente'}">Un PDF por cliente</button></div>` : ''}
        ${od !== 'no-disponible' ? `<label class="chk small" style="margin-top:12px"><input type="checkbox" id="rGu" ${r.guardar ? 'checked' : ''}> Guardar en OneDrive (${r.tipo === 'pedidos' ? 'carpeta Planes de abonado' : 'carpeta de cada cliente'})</label>` : '<p class="small muted" style="margin-top:12px">En la tablet los PDF se abren aquí y quedan en Drive; el ordenador los pasa a OneDrive.</p>'}
        ${r.tipo === 'fert' ? (() => { const n = productosSinValor().length; return `<p class="small muted" style="margin-top:12px">Tipo de tratamiento y formas de N y P₂O₅: salen de cada producto.${n ? ` <span style="color:var(--danger)">${plural(n, 'producto usado sin completar', 'productos usados sin completar')}</span> <button class="btn peq" id="rValor">Completar</button>` : ' Todo completo.'}</p>`; })() : ''}
        ${r.tipo === 'rd' ? `<p class="small muted" style="margin-top:10px">Un PDF por cliente (unidad de producción); cada plan elegido es una hoja de cultivo.</p>${faltasHtml(elegidos, r.desdeC)}` : ''}
        ${['r6', 'r1', 'r2', 'r5b'].includes(r.tipo) ? `<p class="small muted" style="margin-top:10px">Un PDF por cliente${(() => { const sin = [...new Set(elegidos.map(claveTitular))].filter((c) => !(db.titulares[c] || {}).rea); return sin.length ? ` · <span style="color:var(--danger)">sin código REA: ${esc(sin.join(', '))}</span> (pestaña Finca)` : ''; })()}</p>` : ''}
        <div class="row" style="margin-top:14px"><button class="btn p" id="rGen" ${elegidos.length && (meses.length || POR_CAMP.includes(r.tipo)) ? '' : 'disabled'}>Generar ${r.tipo === 'pedidos' || POR_CLIENTE.includes(r.tipo) ? 'PDF por cliente' : 'PDF' + (r.agrupar === 'cliente' ? ' por cliente' : ' por plan')}</button><span class="small muted">${plural(elegidos.length, 'plan elegido', 'planes elegidos')}</span></div>
        ${r.tipo === 'r1' ? htmlLluvias() : ''}
        <div id="rRes" style="margin-top:12px">${regResultados.length ? `<h3>Generados</h3>${regResultados.map((x, k) => `<div class="row small" style="margin:4px 0"><span style="flex:1">${esc(x.nombre)}${x.ruta ? ` <span class="chip v">${esc(x.ruta)}</span>` : x.pendiente ? ' <span class="chip amb">en Drive</span>' : ''}</span><button class="btn peq" data-rver="${k}">Ver</button></div>`).join('')}` : ''}</div></div>
      <div><h3>Planes</h3>
        <div class="row"><select class="cell izq" id="rCli" style="flex:1"><option value="">Todos los clientes</option>${clientes.map((c) => `<option ${r.cli === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><button class="btn peq" id="rTodos">Marcar todos</button><button class="btn peq" id="rNing">Ninguno</button></div>
        <div class="lista-imp" style="margin-top:8px;max-height:52vh">${planes.map((p) => `<label><input type="checkbox" data-rp="${p.id}" ${r.sel[p.id] ? 'checked' : ''}> ${esc(p.nombre)} <span class="muted small">${esc(p.cliente)} · ${esc(p.finca)}</span>${bajaDesde(p) ? ` <span class="chip">baja ${esc(textoBaja(p))}</span>` : ''}</label>`).join('') || '<p class="muted small" style="padding:8px">Sin planes.</p>'}</div></div></div></div>`;
  const re = () => renderRegistros(v);
  $$('[data-rt]', v).forEach((b) => { b.onclick = () => {
    if (b.dataset.rt === 'pedidos' && r.tipo !== 'pedidos') { const d = mesPedidoDefecto(); r.desdeM = r.hastaM = d.m; r.desdeC = r.hastaC = d.c; }
    r.tipo = b.dataset.rt; re(); }; });
  $$('[data-ra]', v).forEach((b) => { b.onclick = () => { r.agrupar = b.dataset.ra; re(); }; });
  [['rDM', 'desdeM'], ['rDC', 'desdeC'], ['rHM', 'hastaM'], ['rHC', 'hastaC']].forEach(([id, k]) => { const e = $('#' + id, v); if (e) e.onchange = () => { r[k] = e.value; re(); }; });
  if ($('#rGu', v)) $('#rGu', v).onchange = (e) => { r.guardar = e.target.checked; };
  $('#rCli', v).onchange = (e) => { r.cli = e.target.value; r.sel = {}; for (const p of db.planes) if (r.cli && (p.cliente || 'Sin cliente') === r.cli && activoInt(p)) r.sel[p.id] = true; re(); };
  $('#rTodos', v).onclick = () => { for (const p of planes) if (activoInt(p)) r.sel[p.id] = true; re(); };
  $('#rNing', v).onclick = () => { r.sel = {}; re(); };
  $$('[data-rp]', v).forEach((c) => { c.onchange = () => { if (c.checked) r.sel[c.dataset.rp] = true; else delete r.sel[c.dataset.rp]; const b = $('#rGen', v); const n = planes.filter((p) => r.sel[p.id]).length; b.disabled = !n || !(meses.length || POR_CAMP.includes(r.tipo)); b.nextElementSibling.textContent = plural(n, 'plan elegido', 'planes elegidos'); if (r.tipo === 'rd') re(); }; });
  $$('[data-rver]', v).forEach((b) => { b.onclick = () => { const x = regResultados[+b.dataset.rver]; verPdf(x.blob, x.nombre); }; });
  if ($('#rValor', v)) $('#rValor', v).onclick = () => completarValores(re);
  if (r.tipo === 'r1') enlazarLluvias(v, re);
  $('#rGen', v).onclick = async () => { $('#rGen', v).disabled = true; try { await generarRegistros(planes.filter((p) => r.sel[p.id]), meses); } catch (e) { toast('No se pudo generar: ' + (e.message || e), true); } re(); };
}

async function generarRegistros(planes, meses) {
  const r = ui.reg, base = { logo: logoCache, autor: db.config.autor || '' };
  const interv = textoIntervalo(meses), docs = [];
  const mesesDe = (p) => meses.filter((x) => !bajaEn(p, x.camp, x.i));
  if (r.tipo === 'fert' || r.tipo === 'riego') planes = planes.filter((p) => mesesDe(p).length);
  const carpetaDe = (p) => p.carpeta || ((p.cliente || 'Sin cliente') + '/' + (p.finca || 'Sin finca'));
  const grupos = (r.agrupar === 'cliente' || POR_CLIENTE.includes(r.tipo)) && r.tipo !== 'pedidos'
    ? [...planes.reduce((m, p) => { const k = p.cliente || 'Sin cliente'; (m.get(k) || m.set(k, []).get(k)).push(p); return m; }, new Map()).entries()].map(([cli, ps]) => ({ nombre: cli, planes: ps, carpeta: carpetaDe(ps[0]).split('/')[0] }))
    : planes.map((p) => ({ nombre: p.nombre, planes: [p], carpeta: carpetaDe(p) }));
  const sufijo = meses.length > 1 ? `${CALC.MESES[meses[0].i].slice(0, 3)} ${meses[0].camp}-${CALC.MESES[meses[meses.length - 1].i].slice(0, 3)} ${meses[meses.length - 1].camp}` : meses.length ? `${CALC.MESES[meses[0].i]} ${meses[0].camp}` : '';
  if (r.tipo === 'fert') for (const g of grupos) docs.push({ nombre: `Registro fertilización ${g.nombre} ${sufijo}.pdf`, carpeta: g.carpeta, blob: PDF.registroFert({ ...base, titulo: `Registro de fertilización · ${g.nombre}`, intervalo: interv, planes: g.planes.map((p) => datosRegFert(p, mesesDe(p))) }) });
  if (r.tipo === 'riego') for (const g of grupos) docs.push({ nombre: `Registro riego ${g.nombre} ${sufijo}.pdf`, carpeta: g.carpeta, blob: PDF.registroRiego({ ...base, titulo: `Registro de riego · ${g.nombre}`, intervalo: interv, planes: g.planes.map((p) => datosRegRiego(p, mesesDe(p))) }) });
  if (r.tipo === 'plan') for (const g of grupos) { const ds = g.planes.map((p) => datosPlanAnual(p, r.desdeC)).filter(Boolean); if (ds.length) docs.push({ nombre: `Plan de abonado ${g.nombre} ${r.desdeC}.pdf`, carpeta: g.carpeta, blob: PDF.planAnual({ ...base, campana: r.desdeC, planes: ds }) }); }
  if (r.tipo === 'rd') for (const g of grupos) { const d = datosRD(g.nombre, g.planes, r.desdeC); if (d) docs.push({ nombre: `Plan de abonado RD 1051 ${g.nombre} ${r.desdeC}.pdf`, carpeta: g.carpeta, blob: PDF.planRD({ ...base, ...d }) }); }
  if (r.tipo === 'r6') for (const g of grupos) { const d = datosR6(g.nombre, g.planes, r.desdeC); if (d.hojas.length) docs.push({ nombre: `Registro 6 Balance N ${g.nombre} ${r.desdeC}.pdf`, carpeta: g.carpeta, blob: PDF.registro6({ ...base, ...d }) }); }
  if (r.tipo === 'r2') for (const g of grupos) docs.push({ nombre: `Registro 2 Declaracion CU ${g.nombre} ${r.desdeC}.pdf`, carpeta: g.carpeta, blob: PDF.registro2({ ...base, ...datosR2(g.nombre, g.planes, r.desdeC) }) });
  if (r.tipo === 'r1') for (const g of grupos) { const d = datosR1(g.nombre, g.planes, meses); docs.push({ nombre: `Registro 1 Alertas lluvia ${g.nombre} ${sufijo}.pdf`, carpeta: g.carpeta, blob: PDF.registro1({ ...base, intervalo: interv, ...d }) }); }
  if (r.tipo === 'r5b') for (const g of grupos) { const d = datosR5B(g.nombre, g.planes, meses); if (d.filas.length) docs.push({ nombre: `Registro 5-B Estiercol ${g.nombre} ${sufijo}.pdf`, carpeta: g.carpeta, blob: PDF.registro5b({ ...base, intervalo: interv, ...d }) }); }
  if (r.tipo === 'pedidos') {
    const porCli = planes.reduce((m, p) => { const k = p.cliente || 'Sin cliente'; (m.get(k) || m.set(k, []).get(k)).push(p); return m; }, new Map());
    for (const [cli, ps] of [...porCli.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'))) {
      const d = datosPedidosCliente(cli, ps.sort((a, b) => (a.finca || '').localeCompare(b.finca || '', 'es') || a.nombre.localeCompare(b.nombre, 'es')), meses);
      if (!d.total.length) continue;
      docs.push({ nombre: `Pedido ${cli} ${sufijo}.pdf`, raiz: CARPETA_INFORMES, blob: PDF.pedidos({ ...base, intervalo: interv, ...d }) });
    }
  }
  if (!docs.length) { toast('No hay datos para ese intervalo', true); return; }
  if (od === 'pedir-permiso' && r.guardar) { if (await ALM.reconectar().catch(() => false)) od = 'listo'; }
  regResultados = [];
  for (const x of docs) {
    const res = { nombre: x.nombre, blob: x.blob, ruta: null, pendiente: false };
    try {
      if (od === 'listo' && r.guardar) res.ruta = x.raiz ? await ALM.guardarEnRaiz(x.raiz, x.nombre, x.blob) : await ALM.guardarPDF(x.carpeta, x.nombre, x.blob);
      else if (od === 'no-disponible' && !offline) { await NUBE.subirPdf(x.nombre, x.blob, x.raiz ? { tipo: 'raiz', carpeta: x.raiz } : { tipo: 'registro', carpeta: x.carpeta }); res.pendiente = true; }
    } catch (e) { toast(`${x.nombre}: ${e.message || e}`, true); }
    regResultados.push(res);
  }
  if (docs.length === 1) verPdf(docs[0].blob, docs[0].nombre);
  toast(`${plural(docs.length, 'PDF generado', 'PDF generados')}${regResultados.some((x) => x.ruta) ? ' y guardados en OneDrive' : regResultados.some((x) => x.pendiente) ? ': el ordenador los pasará a OneDrive' : ''}`);
}

/* ======================================================================
   Plan de abonado RD 1051/2022 por unidad de producción (1.7)
   Un documento por cliente; cada plan suyo es una hoja de cultivo. Estructura del modelo oficial:
   1 datos generales · 2 recintos y cultivo · 3 suelo y agua · 4 necesidades, aportes y límites ·
   5 suelo y emisiones · 6 asesoramiento y firmas · Anexo I recintos SIGPAC.
   ====================================================================== */
const RD_TXT = {
  lluvia: 'Clima semiárido mediterráneo, con las lluvias concentradas en otoño y primavera y veranos secos. La lluvia no se descuenta del riego; se tiene en cuenta para no fertilizar antes de episodios de lluvia intensa.',
  objetivoMO: 'Mantener o aumentar la materia orgánica del suelo. Se priorizará el uso de fertilizantes y enmiendas orgánicas cuando la analítica lo aconseje, y se favorecerá la incorporación de restos de poda y la cubierta vegetal en calles cuando sea posible.',
  prohibiciones: 'No se aplicarán fertilizantes sobre suelo inundado o encharcado ni con aviso rojo de lluvias de AEMET. Al disponer de riego localizado, con los fertilizantes disueltos en el agua de riego y fraccionados según las necesidades del cultivo, no son de aplicación los periodos de prohibición de fertilización nitrogenada del Anexo II (art. 4).',
  almacenamiento: 'Fertilizantes almacenados en lugar cubierto, seco y ventilado, fuera de zonas inundables y alejados de cauces, pozos y captaciones; abonos líquidos en depósitos en buen estado y protegidos frente a derrames. Sin apilamiento de estiércoles ni fertilizantes orgánicos en las parcelas.',
  proteccion: 'Riego ajustado a las necesidades del cultivo para evitar drenajes y el lavado de nitratos; revisión periódica del sistema de riego (uniformidad, fugas y presiones) para evitar escorrentías; sin aplicación de fertilizantes junto a cauces, pozos y captaciones.',
  asesoramiento: 'Plan elaborado con asesoramiento técnico en fertilización (art. 6.6 del RD 1051/2022). Se podrá modificar a lo largo de la campaña según la evolución del cultivo y del clima, respetando los principios de las partes I y II del Anexo III.',
  cuaderno: 'Cada aplicación de fertilizantes se anotará en la sección de fertilización del cuaderno de explotación en el plazo máximo de un mes (fecha, recinto, producto, valor agronómico, dosis, forma de aplicación y maquinaria).',
  metodo: 'Balance de nutrientes (Anexo III, parte I): necesidades según la cosecha prevista y la extracción del cultivo, descontando el nitrógeno mineral del suelo, la mineralización de la materia orgánica, los estiércoles y enmiendas aportados y los nutrientes del agua de riego.'
};
const rdTxt = (k) => ((db.config.rd || {})[k] || '').trim() || RD_TXT[k];
const claveTitular = (p) => p.cliente || 'Sin cliente';
const titularDe = (p) => (db.titulares && db.titulares[claveTitular(p)]) || {};
const esCarto = (a) => !!(a && a.origen === 'cartografia');

/* ---------- Recintos SIGPAC: pegar una lista ---------- */
const USOS_SIGPAC = ['CI', 'FY', 'FS', 'FL', 'OV', 'OF', 'OC', 'VI', 'VF', 'VO', 'FV', 'TA', 'TH', 'PS', 'PR', 'PA', 'IV', 'CA', 'ED', 'IM', 'ZU', 'ZV', 'AG', 'FO', 'MT', 'CO', 'ZC'];
function supHa(txt) {
  if (txt == null || txt === '') return null;
  let s = String(txt).trim().replace(/\s/g, '');
  if (/,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,5678
  let v = parseFloat(s); if (!Number.isFinite(v)) return null;
  if (v > 1000) v = v / 10000; // venía en m²
  return Math.round(v * 10000) / 10000;
}
const MUNICIPIOS_30 = ['Abanilla', 'Abarán', 'Águilas', 'Albudeite', 'Alcantarilla', 'Aledo', 'Alguazas', 'Alhama de Murcia', 'Archena', 'Beniel', 'Blanca', 'Bullas', 'Calasparra', 'Campos del Río', 'Caravaca de la Cruz', 'Cartagena', 'Cehegín', 'Ceutí', 'Cieza', 'Fortuna', 'Fuente Álamo de Murcia', 'Jumilla', 'Librilla', 'Lorca', 'Lorquí', 'Mazarrón', 'Molina de Segura', 'Moratalla', 'Mula', 'Murcia', 'Ojós', 'Pliego', 'Puerto Lumbreras', 'Ricote', 'San Javier', 'San Pedro del Pinatar', 'Torre-Pacheco', 'Las Torres de Cotillas', 'Totana', 'Ulea', 'La Unión', 'Villanueva del Río Segura', 'Yecla', 'Santomera', 'Los Alcázares'];
function parsearRecintos(texto) {
  const out = [], t = String(texto || '').replace(/\r/g, '');
  const rec = (o) => { if (o.pol != null && o.par != null) out.push({ prov: o.prov ?? '', mun: o.mun ?? '', municipio: o.municipio || '', agr: o.agr ?? '', zona: o.zona ?? '', pol: o.pol, par: o.par, rec: o.rec ?? '', uso: o.uso || '', sup: o.sup ?? null }); };
  const deRef = (c) => { const x = String(c || '').trim().split(':'); return x.length === 7 && x.every((y) => /^\d+$/.test(y)) ? { prov: x[0], mun: x[1], municipio: x[0] === '30' ? MUNICIPIOS_30[+x[1] - 1] || '' : '', agr: x[2], zona: x[3], pol: x[4], par: x[5], rec: x[6] } : null; };
  // XML del croquis del visor SIGPAC: solo la referencia (y la superficie, en m², si se dibujó)
  if (/<LINEA_DECLARACION/i.test(t)) {
    for (const l of new DOMParser().parseFromString(t, 'text/xml').getElementsByTagName('LINEA_DECLARACION')) {
      const v = (k) => { const e = l.getElementsByTagName(k)[0]; return e ? e.textContent.trim() : ''; }, r = deRef(['PROV', 'MUN_CAT', 'AGREGADO', 'ZONA', 'POLIGONO', 'PARCELA', 'RECINTO'].map(v).join(':')), m2 = parseFloat((v('SUPERFICIE_DECLARADA') || v('DN_SURFACE')).replace(',', '.'));
      if (r) rec({ ...r, sup: m2 > 0 ? Math.round(m2) / 10000 : null });
    }
    return out;
  }
  // Tabla del mapa de recintos: recinto; cultivo; ha; riego; zona vulnerable; uso; ha SIGPAC; origen
  const tabla = t.replace(/^\ufeff/, '').split('\n').map((l) => l.split(l.includes('\t') ? '\t' : ';').map((c) => c.trim())).filter((c) => c.length >= 7 && deRef(c[0]));
  if (tabla.length) {
    for (const c of tabla) { const h = parseFloat(c[2].replace(',', '.')); rec({ ...deRef(c[0]), uso: /^[A-Z]{2}$/.test(c[5]) ? c[5] : '', sup: h > 0 ? h : null }); Object.assign(out[out.length - 1], { cultivo: c[1], riego: c[3], zv: c[4], hs: parseFloat(c[6].replace(',', '.')) || null }); }
    // Un recinto con dos cultivos llega en dos líneas y así se queda: cada plan coge la suya
    return out;
  }
  // a) Texto con etiquetas (copiado del visor SIGPAC): un bloque por «Provincia»
  if (/parcela/i.test(t) && /pol[ií]gono/i.test(t)) {
    const bloques = t.split(/(?=provincia\s*[:=]?\s*\d)/i).filter((b) => /parcela/i.test(b));
    for (const b of bloques) {
      const g = (re) => { const m = b.match(re); return m ? m[1].trim() : null; };
      rec({ prov: g(/provincia\s*[:=]?\s*(\d+)/i), mun: g(/municipio\s*[:=]?\s*(\d+)/i), municipio: g(/municipio\s*[:=]?\s*\d*\s*[-–(]?\s*([A-Za-zÁÉÍÓÚÑáéíóúñ][A-Za-zÁÉÍÓÚÑáéíóúñ .'-]+?)\s*\)?\s*(?:\n|$|agregado|zona|pol)/i), agr: g(/agregado\s*[:=]?\s*(\d+)/i), zona: g(/zona\s*[:=]?\s*(\d+)/i), pol: g(/pol[ií]gono\s*[:=]?\s*(\d+)/i), par: g(/parcela\s*[:=]?\s*(\d+)/i), rec: g(/recinto\s*[:=]?\s*(\d+)/i), uso: (g(/\b[Uu][Ss][Oo](?:\s*SIGPAC|\s*sigpac)?\s*[:=]?\s*([A-Z]{2})\b/) || ''), sup: supHa(g(/superficie[^\d]*([\d.,]+)/i)) });
    }
    if (out.length) return out;
  }
  for (const linea of t.split('\n')) {
    const l = linea.trim(); if (!l || /provincia|pol[ií]gono|parcela/i.test(l) && !/\d/.test(l)) continue;
    // b) Código SIGPAC de 7 partes: 30:29:0:0:12:45:1
    const m = l.match(/(\d{1,2})\s*[:\-/]\s*(\d{1,3})\s*[:\-/]\s*(\d{1,3})\s*[:\-/]\s*(\d{1,3})\s*[:\-/]\s*(\d{1,4})\s*[:\-/]\s*(\d{1,5})\s*[:\-/]\s*(\d{1,5})/);
    let resto = l, o = null;
    if (m) { o = { prov: m[1], mun: m[2], agr: m[3], zona: m[4], pol: m[5], par: m[6], rec: m[7] }; resto = l.replace(m[0], ' '); }
    const celdas = resto.split(/\t|;|\||\s{2,}|\s+/).map((c) => c.trim()).filter(Boolean);
    const enteros = [], decimales = []; let uso = '', municipio = '';
    for (const c of celdas) {
      if (/^\d+$/.test(c)) enteros.push(c);
      else if (/^\d+[.,]\d+$/.test(c) || /^\d{1,3}(\.\d{3})+,\d+$/.test(c)) decimales.push(c);
      else if (USOS_SIGPAC.includes(c.toUpperCase()) && c.length === 2) uso = c.toUpperCase();
      else if (/^[A-Za-zÁÉÍÓÚÑáéíóúñ][A-Za-zÁÉÍÓÚÑáéíóúñ'-]{2,}$/.test(c) && !municipio && !/^(ha|has|m2)$/i.test(c)) municipio = c;
    }
    if (!o) {
      if (enteros.length >= 7) o = { prov: enteros[0], mun: enteros[1], agr: enteros[2], zona: enteros[3], pol: enteros[4], par: enteros[5], rec: enteros[6] };
      else if (enteros.length >= 5) o = { prov: enteros[0], mun: enteros[1], pol: enteros[2], par: enteros[3], rec: enteros[4] };
      else if (enteros.length >= 3) o = { pol: enteros[0], par: enteros[1], rec: enteros[2] };
      else continue;
    }
    rec({ ...o, uso, municipio, sup: supHa(decimales[0]) });
  }
  return out;
}

/* ---------- Pegar recintos en un plan ---------- */
const MAPA_RECINTOS = 'https://fgagro-cmd.github.io/asesor/recintos/index.html';
const raizCultivo = (c) => String(c || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().slice(0, 5);
const claveRecinto = (r) => [r.prov, r.mun, r.agr, r.zona, r.pol, r.par, r.rec].map((x) => String(x ?? '').trim() || '0').join(':');
/* Del mapa llegan todas las fincas del cliente y el plan es una sola: se marcan las del cultivo del plan que no están ya en otro plan suyo.
   Un recinto puede repartirse entre varios planes, cada uno con sus hectáreas: se descuenta lo que ya tienen los otros y se propone lo que queda */
const quedaAlgo = (queda, de) => queda > Math.max(0.02, de * 0.03);
function prepararRecintos(lista, p) {
  const c = raizCultivo(p.tipoCultivo || p.cultivo), hay = !!c && lista.some((r) => raizCultivo(r.cultivo) === c), propios = new Set((p.sigpac || []).map(claveRecinto));
  const otros = db.planes.filter((q) => q.id !== p.id && claveTitular(q) === claveTitular(p) && !planDeBaja(q) && (q.sigpac || []).length);
  return lista.map((r) => {
    const k = claveRecinto(r), rc = raizCultivo(r.cultivo), en = [];
    for (const q of otros) { const xs = q.sigpac.filter((x) => claveRecinto(x) === k); if (xs.length) en.push({ nombre: q.nombre, ha: xs.reduce((s, x) => s + (+x.sup || 0), 0), mismo: !rc || !raizCultivo(q.tipoCultivo || q.cultivo) || raizCultivo(q.tipoCultivo || q.cultivo) === rc }); }
    const de = +r.sup || 0, queda = Math.round((de - en.filter((x) => x.mismo).reduce((s, x) => s + x.ha, 0)) * 10000) / 10000, comp = en.some((x) => x.mismo), cabe = !comp || quedaAlgo(queda, de);
    return { ...r, en, de, queda, comp, propio: propios.has(k), sup: comp && cabe ? queda : r.sup, si: cabe && !(hay && rc && rc !== c) };
  });
}
function pegarRecintos(p, re) {
  const habia = (p.sigpac || []).length;
  const m = modal('Pegar recintos SIGPAC', `<p class="small">Abre el mapa de recintos, elige los recintos (con el nº de expediente de la PAC salen todos) y pulsa «Copiar recintos». Luego pégalos aquí.</p>
    <a class="btn p" id="sgMapa" href="${MAPA_RECINTOS}" target="_blank" rel="noopener" style="justify-content:center;text-decoration:none;margin-bottom:8px">Abrir el mapa de recintos</a>
    <textarea id="sgTxt" rows="5" style="width:100%" aria-label="Recintos pegados" placeholder="Pega aquí"></textarea>
    <label class="small" style="display:block;margin-top:6px">O elige el fichero del mapa o el XML del visor SIGPAC <input type="file" id="sgFich" accept=".csv,.txt,.xml,text/csv,text/plain,text/xml" style="max-width:100%"></label>
    <details class="small muted" style="margin-top:6px"><summary>Otras listas que valen</summary>De la PAC, de una hoja de cálculo o del visor: una línea por recinto con el código (30:29:0:0:12:45:1) o con provincia, municipio, polígono, parcela y recinto en columnas. La superficie en ha y el uso (CI, FY…) se recogen si aparecen.</details>
    <div id="sgPrev" class="small" style="margin-top:8px"></div>
    <label class="chk small" style="margin-top:8px${habia ? '' : ';display:none'}"><input type="checkbox" id="sgSust"> Sustituir ${habia === 1 ? 'el recinto que ya tiene' : `los ${habia} recintos que ya tiene`} el plan</label>`,
  { pie: '<button class="btn" data-cerrar>Cancelar</button><button class="btn p" id="sgOk" disabled>Añadir</button>', ancho: true });
  let lista = [], hayTxt = false;
  const sust = () => $('#sgSust', m).checked, van = () => lista.filter((r) => r.si && (sust() || !r.propio));
  const suma = () => {
    const v = van(), n = v.length, ok = $('#sgOk', m); ok.disabled = !n; ok.textContent = n ? `Añadir ${plural(n, 'recinto', 'recintos')}` : 'Añadir';
    const t = $('#sgTot', m); if (!t) return;
    const ha = v.reduce((s, r) => s + (+r.sup || 0), 0) + (sust() ? 0 : (p.sigpac || []).reduce((s, r) => s + (+r.sup || 0), 0)), zv = v.filter((r) => r.zv), si = zv.filter((r) => r.zv === 'Sí').length, a = [];
    const mal = v.find((r) => !(r.sup > 0)); if (mal && lista.some((r) => r.sup > 0)) a.push(`Pon las hectáreas de ${[mal.pol, mal.par, mal.rec].join(':')}.`);
    const porRec = new Map(); for (const r of v) { const k = claveRecinto(r), x = porRec.get(k) || { r, ha: 0 }; x.ha += +r.sup || 0; porRec.set(k, x); }
    for (const { r, ha: h } of porRec.values()) { const t2 = h + r.en.reduce((s, x) => s + x.ha, 0); if (r.hs > 0 && t2 > r.hs * 1.02 + 0.005) a.push(`${[r.pol, r.par, r.rec].join(':')}: entre todos los planes suman ${fmt(t2, 2)} ha y el recinto tiene ${fmt(r.hs, 2)}.`); }
    if (n && p.superficie && Math.abs(ha - p.superficie) > 0.005) a.push(`El plan tiene ${fmt(p.superficie, 2)} ha: esa superficie no se cambia.`);
    if (zv.length && si && !p.zv) a.push(`Según el SIGPAC ${si === n ? 'están' : `${si} de ${n} están`} en zona vulnerable y el plan dice «No». Revísalo en Finca: no lo cambio.`);
    if (zv.length === n && n && !si && p.zv) a.push('Según el SIGPAC no están en zona vulnerable y el plan dice que sí. Revísalo en Finca: no lo cambio.');
    t.innerHTML = `<b>${plural(n, 'recinto marcado', 'recintos marcados')}</b>${n ? ` · el plan quedaría con ${fmt(ha, 2)} ha en recintos` : ''}${a.map((x) => `<br><span style="color:var(--danger)">${esc(x)}</span>`).join('')}`;
  };
  const dib = () => {
    const sin = lista.filter((r) => !(r.sup > 0));
    $('#sgPrev', m).innerHTML = !lista.length ? (hayTxt ? '<span style="color:var(--danger)">No reconozco ningún recinto: revisa que haya polígono, parcela y recinto.</span>' : '') : `${sin.length && sin.every((r) => r.prov && r.mun) ? `<div class="banner" style="margin:0 0 8px;display:block">${sin.length === 1 ? 'Un recinto viene' : `${sin.length} recintos vienen`} sin superficie. <a href="${MAPA_RECINTOS}#r=${esc([...new Set(lista.map(claveRecinto))].join(','))}" target="_blank" rel="noopener" id="sgComp">Completarlos en el mapa</a>, copiar y pegar aquí.</div>` : ''}
      <div id="sgTot" style="margin-bottom:6px"></div>${lista.length > 3 ? '<div class="row" style="margin-bottom:6px"><button class="btn peq" data-sgt="1">Marcar todos</button><button class="btn peq" data-sgt="0">Ninguno</button></div>' : ''}
      ${lista.map((r, i) => `<div style="display:flex;gap:10px;align-items:center;border-top:1px solid var(--line)"><label class="chk" style="padding:7px 0;align-items:flex-start;flex:1;min-width:0"><input type="checkbox" data-sgr="${i}" ${r.si ? 'checked' : ''} style="margin-top:3px"><span><b>${esc([r.pol, r.par, r.rec].join(':'))}</b>${r.cultivo ? ` · ${esc(r.cultivo)}` : ''}<span class="small muted" style="display:block">${esc([r.municipio || (r.mun ? `Municipio ${r.mun}` : ''), r.uso, r.riego, r.zv === 'Sí' ? 'zona vulnerable' : ''].filter(Boolean).join(' · '))}${r.propio ? ' · <b>ya está en este plan</b>' : ''}${r.en.length ? `<br><b>También en ${r.en.map((x) => `${esc(x.nombre)} (${fmt(x.ha, 2)} ha)`).join(', ')}.</b>${r.comp ? (quedaAlgo(r.queda, r.de) ? ` Quedan ${fmt(r.queda, 2)} de ${fmt(r.de, 2)} ha.` : ' No quedan hectáreas libres.') : ''}` : ''}</span></span></label><label class="small muted" style="flex:none;display:flex;align-items:center;gap:5px"><input class="cell" data-sgh="${i}" inputmode="decimal" value="${esc(fmtIn(r.sup))}" aria-label="Hectáreas de ${esc([r.pol, r.par, r.rec].join(':'))} en este plan" style="width:74px;text-align:right">ha</label></div>`).join('')}`;
    $$('[data-sgh]', m).forEach((c) => { c.oninput = () => { const v = parseFloat(c.value.trim().replace(',', '.')), r = lista[+c.dataset.sgh]; r.sup = v > 0 ? Math.round(v * 10000) / 10000 : null; if (r.sup && !r.si) { r.si = true; $(`[data-sgr="${c.dataset.sgh}"]`, m).checked = true; } suma(); }; });
    $$('[data-sgr]', m).forEach((c) => { c.onchange = () => { lista[+c.dataset.sgr].si = c.checked; suma(); }; });
    $$('[data-sgt]', m).forEach((b) => { b.onclick = () => { lista.forEach((r) => { r.si = b.dataset.sgt === '1'; }); $$('[data-sgr]', m).forEach((c) => { c.checked = b.dataset.sgt === '1'; }); suma(); }; });
    const co = $('#sgComp', m); if (co) co.onclick = () => { setTimeout(() => { $('#sgTxt', m).value = ''; leer(''); }, 300); };
    suma();
  };
  const leer = (t) => { hayTxt = !!t.trim(); lista = prepararRecintos(parsearRecintos(t), p); dib(); };
  $('#sgTxt', m).oninput = (e) => leer(e.target.value);
  $('#sgFich', m).onchange = (e) => { const f = e.target.files[0]; if (f) f.text().then((t) => { $('#sgTxt', m).value = ''; leer(t); }, () => toast('No se pudo leer el fichero', true)); };
  $('#sgSust', m).onchange = suma;
  $('#sgOk', m).onclick = () => {
    const v = van().map(({ prov, mun, municipio, agr, zona, pol, par, rec, uso, sup }) => ({ prov, mun, municipio, agr, zona, pol, par, rec, uso, sup })); if (!v.length) return;
    const nueva = (sust() ? [] : (p.sigpac || [])).concat(v);
    commit(() => { p.sigpac = nueva; if (!p.superficie) p.superficie = Math.round(p.sigpac.reduce((s, r) => s + (+r.sup || 0), 0) * 10000) / 10000 || null; }, { render: false });
    cerrarModal(); re(); toast(plural(v.length, 'recinto añadido', 'recintos añadidos'));
  };
}

/* ---------- Ficha: titular y recintos (pestaña Finca) ---------- */
function htmlRD(p) {
  const t = titularDe(p), rs = p.sigpac || [];
  const tot = rs.reduce((s, r) => s + (+r.sup || 0), 0);
  const dif = rs.length && p.superficie && Math.abs(tot - p.superficie) > 0.005;
  const c = (i, k, v, w) => `<td${w ? ` style="width:${w}"` : ''}><input class="cell${k === 'municipio' ? ' izq' : ''}" data-sg="${i}" data-sgk="${k}" value="${esc(k === 'sup' ? fmtIn(v) : (v ?? ''))}"></td>`;
  return `<div class="card" style="margin-top:14px;box-shadow:none"><h3>Plan de abonado RD 1051 · titular y recintos SIGPAC</h3>
    <p class="small muted">Titular, NIF, código REA y unidad de producción son comunes a todos los planes de <b>${esc(claveTitular(p))}</b>.</p>
    <div class="grid4">
      <label class="fld"><span>NIF del titular</span><input data-tit="nif" value="${esc(t.nif || '')}"></label>
      <label class="fld"><span>Código REA / SIEX</span><input data-tit="rea" value="${esc(t.rea || '')}"></label>
      <label class="fld" style="grid-column:span 2"><span>Unidad de producción</span><input data-tit="up" value="${esc(t.up || '')}" placeholder="UP-01 – Explotación de ${esc(claveTitular(p))}"></label>
    </div>
    <h3 style="margin-top:14px">Recintos SIGPAC de este plan <span class="small muted" style="font-weight:400">${rs.length ? `${plural(rs.length, 'recinto', 'recintos')} · ${fmt(tot, 4)} ha` : ''}</span> ${dif ? `<span class="chip amb">no coincide con la superficie del plan (${fmt(p.superficie, 2)} ha)</span>` : ''}</h3>
    ${rs.length ? `<div class="scroll-x"><table class="t"><tr><th>Prov.</th><th>Mun.</th><th>Municipio</th><th>Agr.</th><th>Zona</th><th>Pol.</th><th>Parc.</th><th>Rec.</th><th>Uso</th><th class="n">Sup. (ha)</th><th></th></tr>
      ${rs.map((r, i) => `<tr>${c(i, 'prov', r.prov, '44px')}${c(i, 'mun', r.mun, '50px')}${c(i, 'municipio', r.municipio)}${c(i, 'agr', r.agr, '40px')}${c(i, 'zona', r.zona, '40px')}${c(i, 'pol', r.pol, '50px')}${c(i, 'par', r.par, '56px')}${c(i, 'rec', r.rec, '46px')}${c(i, 'uso', r.uso, '44px')}${c(i, 'sup', r.sup, '80px')}<td><button class="btn peq rojo" data-sgdel="${i}">Quitar</button></td></tr>`).join('')}</table></div>` : '<p class="small muted">Sin recintos. Elígelos en el mapa de recintos y pégalos.</p>'}
    <div class="row" style="margin-top:8px"><button class="btn peq p" id="sgPegar">Pegar recintos…</button><button class="btn peq" id="sgAdd">+ Recinto</button>${rs.length && !p.superficie ? '<button class="btn peq" id="sgSup">Usar la suma como superficie</button>' : ''}</div></div>`;
}
function enlazarRD(el, p) {
  const re = () => renderDetalleSoloCuerpo();
  $$('[data-tit]', el).forEach((i) => i.addEventListener('change', () => commit((d) => { d.titulares = d.titulares || {}; const k = claveTitular(p); d.titulares[k] = { ...(d.titulares[k] || {}), [i.dataset.tit]: i.value.trim() }; }, { render: false })));
  $$('[data-sg]', el).forEach((i) => i.addEventListener('change', () => { commit(() => { const r = p.sigpac[+i.dataset.sg]; const k = i.dataset.sgk; r[k] = k === 'sup' ? supHa(i.value) : k === 'uso' ? i.value.trim().toUpperCase() : i.value.trim(); }, { render: false }); re(); }));
  $$('[data-sgdel]', el).forEach((b) => { b.onclick = () => { commit(() => { p.sigpac.splice(+b.dataset.sgdel, 1); }, { render: false }); re(); }; });
  $('#sgAdd', el).onclick = () => { commit(() => { const u = (p.sigpac || []).slice(-1)[0] || {}; p.sigpac = p.sigpac || []; p.sigpac.push({ prov: u.prov || '30', mun: u.mun || '', municipio: u.municipio || '', agr: u.agr || '0', zona: u.zona || '0', pol: '', par: '', rec: '', uso: u.uso || '', sup: null }); }, { render: false }); re(); };
  const bs = $('#sgSup', el); if (bs) bs.onclick = () => { commit(() => { p.superficie = Math.round(p.sigpac.reduce((s, r) => s + (+r.sup || 0), 0) * 10000) / 10000; }, { render: false }); re(); };
  $('#sgPegar', el).onclick = () => pegarRecintos(p, re);
}

/* ---------- Datos del documento ---------- */
const P_A_P2O5 = 2.2914, K_A_K2O = 1.2046;
function datosHojaRD(p, campKey, n) {
  const camp = p.campanas && p.campanas[campKey]; if (!camp) return null;
  const ix = ixProd(), A = analDePlan(p), b = CALC.balanceN(p, camp, A, 'estimado', cfg());
  const rep = db.repartos.find((r) => r.id === p.reparto) || null;
  const nc = CALC.necesidades(p, camp, A, cfg(), rep);
  const sup = +p.superficie || 0;
  const s = A.suelo && !A.suelo.plantilla ? A.suelo : null, sv = (s && s.v) || {};
  const w = A.agua && !A.agua.plantilla ? A.agua : null;
  const anual = [0, 1, 2].map((j) => nc.plan12.reduce((t, m) => t + (+m[j] || 0), 0));
  // Productos de la campaña, sumados por producto
  const prods = new Map(); let mo = 0;
  CALC.MESES.forEach((mm, k) => {
    for (const l of FERT.mes(p, camp, k, ix).lineas) {
      if (!(l.w > 0)) continue;
      const nom = l.prod ? l.prod.nombre : l.nombre, u = l.liquido ? 'L' : 'kg';
      const x = prods.get(nom) || { nombre: nom, u, tipo: tipoProducto(l.prod), riq: l.prod ? `${fmt(l.prod.riq.n, l.prod.riq.n % 1 ? 1 : 0)}-${fmt(l.prod.riq.p2o5, l.prod.riq.p2o5 % 1 ? 1 : 0)}-${fmt(l.prod.riq.k2o, l.prod.riq.k2o % 1 ? 1 : 0)}` : '–', dosis: 0, meses: [], uf: [0, 0, 0] };
      x.dosis += l.w; if (!x.meses.includes(k)) x.meses.push(k);
      x.uf[0] += +l.uf.n || 0; x.uf[1] += +l.uf.p2o5 || 0; x.uf[2] += +l.uf.k2o || 0;
      prods.set(nom, x);
      if (x.tipo === 'Orgánico' && !l.liquido) mo += l.w * sup;
    }
  });
  const textoMeses = (ms) => { ms.sort((a, b2) => a - b2); const r = []; let a = ms[0], z = ms[0]; for (const m of ms.slice(1).concat([null])) { if (m === z + 1) { z = m; continue; } r.push(a === z ? CALC.MESES[a].slice(0, 3) : `${CALC.MESES[a].slice(0, 3)}–${CALC.MESES[z].slice(0, 3)}`); a = z = m; } return r.join(', ').toLowerCase(); };
  const estKg = b.est.reduce((t, e) => t + e.dosis * sup, 0), estMS = b.est.reduce((t, e) => { const tp = CALC.TABLAS.estiercol.find((x) => CALC.norm(x.tipo) === CALC.norm(e.tipo)); return t + (tp && tp.humedo ? 0 : e.dosis * e.ms / 100 * sup); }, 0);
  const rec = [0, 1, 2].map((j) => nc.objetivo[j]);
  const lim = [rec[0] != null ? rec[0] * 1.2 : null, rec[1] != null ? rec[1] * 5 * 1.3 : null, rec[2] != null ? rec[2] * 5 * 1.2 : null];
  if (b.planton) lim[0] = b.planton.lim;
  // P2O5 y K2O: necesidad total del cultivo frente a fertilizantes + estiércol de este año + agua de riego
  const est1 = b.est.filter((e) => e.anio === 1), estPK = [0, est1.reduce((t, e) => t + e.p2o5, 0), est1.reduce((t, e) => t + e.k2o, 0)];
  const recV = [rec[0], nc.teor[1], nc.teor[2]];
  for (const j of [1, 2]) lim[j] = recV[j] != null ? recV[j] * 5 * (j === 1 ? 1.3 : 1.2) : null;
  const aportV = [anual[0], anual[1] + estPK[1] + (nc.agua[1] || 0), anual[2] + estPK[2] + (nc.agua[2] || 0)];
  const verif = ['N', 'P₂O₅', 'K₂O'].map((nu, j) => ({ nu, rec: recV[j], lim: lim[j], txtLim: j === 0 ? 'necesidad + 20 %' : `5 años + ${j === 1 ? 30 : 20} %`, aport: aportV[j], ok: lim[j] == null ? null : aportV[j] <= lim[j] + 0.05 }));
  if (b.planton) Object.assign(verif[0], { menor: true, txtLim: 'plantón', ok: anual[0] < b.planton.lim - 0.05 });
  if (p.vulnerable) { const lo = +db.config.limiteNOrganico || 170; verif.push({ nu: 'N orgánico', rec: null, lim: lo, txtLim: 'zona vulnerable', aport: b.nOrgTotal, ok: b.nOrgTotal <= lo + 0.05 }); }
  const nombreHoja = `Hoja ${n}: ${p.cultivo || p.tipoCultivo || 'cultivo'}${p.finca ? ' · ' + p.finca : ''}`;
  return {
    n, nombre: nombreHoja, corto: `Hoja ${n}`, plan: p.nombre, finca: p.finca || '', cultivo: p.cultivo || p.tipoCultivo || '', tipoCultivo: p.tipoCultivo || '', sup, arboles: p.arboles, anio: p.anioPlantacion,
    vulnerable: !!p.vulnerable, zvCorto: CALC.tipoZV(p) ? CALC.TABLAS.zv[CALC.tipoZV(p)].corto : '', prod: b.planton ? null : b.prod, coef: b.coef, planton: !!b.planton,
    suelo: { origen: s ? (esCarto(s) ? `Cartografía de suelos${s.ref ? ' (' + s.ref + ')' : ''}` : `Analítica ${fechaEs(s.fecha)}${s.ref ? ' · ' + s.ref : ''}`) : 'Sin datos', carto: esCarto(s), mo: sv.mo, ph: sv.ph, ce: sv.ce, ntotal: sv.ntotal, no3: sv.no3, p2o5: sv.p != null ? sv.p * P_A_P2O5 : null, k2o: sv.k != null ? ((s.u || {}).k === 'meq/100 g' ? sv.k * 391 : sv.k) * K_A_K2O : null, caliza: sv.caliza, textura: sv.textura || p.textura || '' },
    agua: { nombre: w ? (w.nombre || 'Analítica de agua') + (w.fecha ? ' · ' + fechaEs(w.fecha) : '') : 'Sin analítica de agua', m3: b.dosisRiego, riegos: CALC.riego(p, camp, cfg()).filas.reduce((t, f) => t + (f.n || 0), 0), aporte: nc.agua.slice(0, 5) },
    balance: { S1: b.S1, E1: b.E1, E2: b.E2, E3: b.E3, E4: b.E4, aporte: b.aporte },
    rec, anual, verif, estSinAnal: b.est.some((e) => e.sinAnalitica && e.dosis > 0),
    productos: [...prods.values()].sort((a, b2) => a.meses[0] - b2.meses[0] || a.nombre.localeCompare(b2.nombre, 'es')).map((x) => ({ ...x, total: x.dosis * sup, cuando: textoMeses(x.meses.slice()) })),
    totUP: anual.map((v) => v * sup), estKg, estMS, moKg: mo, recintos: (p.sigpac || []).map((r) => ({ ...r, cultivo: p.cultivo || p.tipoCultivo || '' }))
  };
}
/* Programa de actuación de zonas vulnerables en vigor (Orden de 30 de noviembre de 2026, BORM nº 279, anexo I) */
function textoVulnerable(planes) {
  const vs = planes.filter((p) => p.vulnerable); if (!vs.length) return '';
  const ex = [...new Set(vs.map((p) => CALC.TABLAS.exclusion[p.grupo]).filter(Boolean).map((e) => e.txt))];
  return ` En ${vs.length === planes.length ? 'la unidad de producción, situada' : 'las hojas situadas'} en zona vulnerable se aplica además el programa de actuación de la Región de Murcia (Orden de 30 de noviembre de 2026, BORM nº 279, anexo I): no se aportará nitrógeno, tampoco con estiércol, en los periodos de exclusión de su tabla 1${ex.length ? ' (' + ex.join('; ') + ')' : ''}; la fertirrigación se fraccionará según los estados fenológicos y el abonado de fondo no superará el 25 % del nitrógeno total; los riegos por goteo no superarán 5 horas seguidas; no se regará ni se abonará con aviso rojo por lluvias de AEMET o Protección Civil, y ante previsión de lluvia fuerte se ajustarán riego y abonado anotándolo en el cuaderno; el nitrógeno de origen orgánico no superará 170 kg N/ha y año; en plantones de leñosos el nitrógeno mineral será menor de 50 kg N/ha y año; se dejarán 5 m sin abonar junto al dominio público hidráulico y 100 m alrededor de pozos, fuentes y aljibes para consumo humano; se hará el balance de nitrógeno al inicio (estimado) y al final (cerrado) de cada cultivo; ${[...new Set(vs.map((p) => CALC.tipoZV(p)))].map((z) => (vs.some((p) => CALC.tipoZV(p) !== z) ? 'en ' + CALC.TABLAS.zv[z].corto + ', ' : '') + CALC.TABLAS.zv[z].txtAnal).join('; ')}, con el número de analíticas que corresponde a la superficie en zona vulnerable e identificadas con su recinto SIGPAC o coordenadas UTM.`;
}
function faltasRD(cliente, planes, campKey) {
  const t = db.titulares[cliente] || {}, c = db.config.rd || {}, f = [];
  if (!t.nif) f.push('NIF del titular'); if (!t.rea) f.push('código REA/SIEX');
  if (!c.registro) f.push('nº de registro del asesor (Ajustes)'); if (!c.precipitacion) f.push('precipitación media (Ajustes)');
  for (const p of planes) {
    const q = [], camp = p.campanas && p.campanas[campKey], s = anal(p.analSuelo);
    if (!camp) q.push(`sin campaña ${campKey}`);
    if (!(p.sigpac || []).length) q.push('recintos SIGPAC');
    else { const st = p.sigpac.reduce((t, r) => t + (+r.sup || 0), 0); if (p.superficie && Math.abs(st - p.superficie) > 0.01) q.push(`los recintos suman ${fmt(st, 2)} ha y el plan tiene ${fmt(p.superficie, 2)} ha`); }
    if (!s || s.plantilla) q.push('datos de suelo');
    if (camp && !CALC.num(camp.produccionEst) && !CALC.balanceN(p, camp, analDePlan(p), 'estimado', cfg()).planton) q.push('producción estimada');
    if (camp && !(camp.necesidades || []).some((x) => CALC.num(x)) && !guiaDe(p, camp).vals.some((x) => x != null)) q.push('necesidades');
    if (q.length) f.push(`${p.nombre}: ${q.join(', ')}`);
  }
  return f;
}
function datosRD(cliente, planes, campKey) {
  const t = db.titulares[cliente] || {}, c = db.config.rd || {};
  const hojas = planes.map((p) => p).sort((a, b) => (a.tipoCultivo || '').localeCompare(b.tipoCultivo || '', 'es') || a.nombre.localeCompare(b.nombre, 'es'))
    .map((p, k) => datosHojaRD(p, campKey, k + 1)).filter(Boolean).map((h, k) => ({ ...h, n: k + 1, nombre: h.nombre.replace(/^Hoja \d+/, `Hoja ${k + 1}`), corto: `Hoja ${k + 1}` }));
  if (!hojas.length) return null;
  const titular = planes.map((p) => p.titular).find(Boolean) || cliente;
  const supT = hojas.reduce((s, h) => s + h.sup, 0);
  const cultivos = [...new Set(hojas.map((h) => h.cultivo).filter(Boolean))];
  const conf = db.config.planAnual || {};
  const hoy = new Date().toISOString().slice(0, 10);
  return {
    campana: campKey, cliente,
    general: [['Titular de la explotación', titular], ['NIF', t.nif || ''], ['Código SIEX / REA', t.rea || ''], ['Unidad de producción', t.up || `UP-01 – Explotación de ${titular}`], ['Campaña agrícola', campKey], ['Fecha de elaboración', fechaEs(hoy)], ['Plan elaborado por', c.asesor || db.config.autor || ''], ['Técnico asesor (nº de registro)', c.registro || '']],
    cultivos: cultivos.join(', '), supT, hojas,
    regimen: 'Regadío, riego localizado por goteo con fertirrigación',
    rotacion: 'Cultivo leñoso permanente, sin rotación (Anexo III, parte I.1.b: el plan cubre los cálculos de un año).',
    precipitacion: c.precipitacion ? `${c.precipitacion} mm/año de media` : '', lluvia: rdTxt('lluvia'),
    metodo: RD_TXT.metodo, aplicacion: conf.aplicacion || TEXTO_APLICACION,
    totUP: [0, 1, 2].map((j) => hojas.reduce((s, h) => s + h.totUP[j], 0)), estKg: hojas.reduce((s, h) => s + h.estKg, 0), estSinAnal: hojas.some((h) => h.estSinAnal), estMS: hojas.reduce((s, h) => s + h.estMS, 0), moKg: hojas.reduce((s, h) => s + h.moKg, 0),
    objetivoMO: rdTxt('objetivoMO'), medidas: conf.medidas || TEXTO_MEDIDAS, prohibiciones: rdTxt('prohibiciones') + textoVulnerable(planes), almacenamiento: rdTxt('almacenamiento'), proteccion: rdTxt('proteccion'), asesoramiento: rdTxt('asesoramiento'), cuaderno: rdTxt('cuaderno'),
    autor: c.asesor || db.config.autor || '', recintos: hojas.flatMap((h) => h.recintos.map((r) => ({ ...r, hoja: h.corto })))
  };
}

/* ======================================================================
   Registros del anexo IV de la Orden de nitratos de 30/11/2026 (1.12)
   ====================================================================== */
const reaDe = (cli) => ((db.titulares || {})[cli] || {}).rea || '';
const nombreTitular = (cli, planes) => (planes.find((p) => p.titular) || {}).titular || cli;
function recintosTxt(p) {
  return CALC.recintosTxt(p);
}
/* Registro 6: balance de N por hoja (estimado y, si hay producción real, cerrado) */
function datosR6(cli, planes, campKey) {
  const fila = (b) => {
    if (!b) return null;
    const nm = b.no3s != null ? b.no3s * 5 * 0.226 : null;
    const D = b.est.reduce((t, e) => t + (+e.dosis || 0), 0) / 1000;
    return { nm, fA: b.fa ? b.fa.valor / 100 : null, fB: b.fb ? b.fb.valor : null, E1: b.E1, H: b.hum ? b.hum.valor : null, E2: b.E2, D, N: D ? b.E3 / D : null, E3: b.E3, R: b.dosisRiego, A: b.no3w, E4: b.E4, P: b.planton ? null : b.prod, EX: b.planton ? null : b.coef, S1: b.planton ? null : b.S1, aporte: b.aporteBruto, planton: b.planton ? b.planton.lim : null };
  };
  const hojas = planes.filter((p) => p.campanas && p.campanas[campKey]).map((p) => {
    const camp = p.campanas[campKey], A = analDePlan(p);
    const bE = CALC.balanceN(p, camp, A, 'estimado', cfg());
    const bC = CALC.num(camp.produccionReal) ? CALC.balanceN(p, camp, A, 'cerrado', cfg()) : null;
    return {
      nombre: p.nombre, cultivo: p.cultivo || p.tipoCultivo || '–', sigpac: recintosTxt(p), ha: p.superficie, riego: 'Localizado (goteo)', lineas: `${p.lineas || 1} por fila`,
      periodo: `Campaña ${campKey}`, enmienda: bE.est.length ? [...new Set(bE.est.map((e) => e.tipo || e.nombre))].join(', ') : 'Ninguna',
      agua: (A.agua && A.agua.nombre) || '–', zv: CALC.zvTxt(p), est: fila(bE), cer: fila(bC)
    };
  });
  return { cliente: cli, titular: nombreTitular(cli, planes), rea: reaDe(cli), campana: campKey, hojas };
}
/* Registro 2: declaración responsable de mantenimiento de la instalación de riego */
function datosR2(cli, planes, campKey) {
  const t = (db.titulares || {})[cli] || {};
  return { cliente: cli, titular: nombreTitular(cli, planes), nif: t.nif || '', rea: t.rea || '', campana: campKey, fincas: [...new Set(planes.map((p) => p.finca).filter(Boolean))].join(', ') };
}
const clavesMes = (meses) => new Set(meses.map((x) => `${x.camp}-${String(x.i + 1).padStart(2, '0')}`));
/* Registro 1: lluvias de más de 15 mm/día del intervalo */
function datosR1(cli, planes, meses) {
  const claves = clavesMes(meses);
  const filas = (db.lluvias || []).filter((l) => l.fecha && claves.has(String(l.fecha).slice(0, 7))).sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { cliente: cli, titular: nombreTitular(cli, planes), rea: reaDe(cli), fincas: [...new Set(planes.map((p) => p.finca).filter(Boolean))].join(', '), filas };
}
/* Registro 5-B: estiércoles con fecha de aplicación en el intervalo */
function datosR5B(cli, planes, meses) {
  const claves = clavesMes(meses), filas = [];
  // Todas las campañas: el estiércol de octubre suele apuntarse en la campaña siguiente. Los de año 2 y 3 ya se registraron al aplicarse.
  for (const p of planes) for (const camp of Object.values(p.campanas || {})) {
    if (!(camp.estiercoles || []).length) continue;
    const b = CALC.balanceN(p, camp, analDePlan(p), 'estimado', cfg());
    camp.estiercoles.forEach((e, i) => {
      if ((+e.anio || 1) > 1 || !e.fecha || !claves.has(String(e.fecha).slice(0, 7))) return;
      const be = b.est[i] || {}, kg = (+e.dosis || 0) * (+p.superficie || 0);
      filas.push({ fecha: e.fecha, doc: e.doc || '', tipo: `${be.tipo || be.nombre || 'Estiércol'}: ${fmt(kg, 0)} kg`,
        transp: [e.transp, e.autor && 'DGMA ' + e.autor, e.sandach && 'SANDACH ' + e.sandach].filter(Boolean).join(' · '), matricula: e.matricula || '',
        origen: [e.ganadero, e.rega && 'REGA ' + e.rega, e.operador].filter(Boolean).join(' · '), destino: e.recinto || recintosTxt(p), e3: (+e.anio || 1) === 1 ? be.nMin : null, plan: p.nombre });
    });
  }
  filas.sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { cliente: cli, titular: nombreTitular(cli, planes), rea: reaDe(cli), filas };
}
/* Lluvias de más de 15 mm/día de la zona (db.lluvias), para el Registro 1 */
const LLUVIA_DEF = { riego: 'Riego suspendido el día de la lluvia y reanudado según la humedad del suelo', abono: 'Sin fertirrigación hasta la normalización del riego' };
function htmlLluvias() {
  const ls = (db.lluvias || []).slice().sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  return `<h3 style="margin-top:16px">Lluvias de más de 15 mm/día</h3>
    <p class="small muted">Valen para todos los clientes de la zona. Medidas con pluviómetro propio o la estación más cercana (SIAM, AEMET). Con aviso rojo por lluvias está prohibido regar y abonar.</p>
    <div style="overflow-x:auto"><table class="t small"><tr><th>Fecha</th><th class="n">mm</th><th>Estación</th><th>Actuación riego</th><th>Actuación abonado</th><th>Normalización</th><th></th></tr>
    ${ls.map((l) => `<tr><td><input type="date" class="cell izq" data-ll="${l.id}" data-c="fecha" value="${esc(l.fecha || '')}" style="width:auto"></td>
      <td class="w"><input class="cell" data-ll="${l.id}" data-c="mm" value="${fmtIn(l.mm)}" style="width:60px"></td>
      <td><input class="cell izq" data-ll="${l.id}" data-c="estacion" value="${esc(l.estacion || '')}" placeholder="Pluviómetro propio / SIAM"></td>
      <td><input class="cell izq" data-ll="${l.id}" data-c="riego" value="${esc(l.riego || '')}"></td>
      <td><input class="cell izq" data-ll="${l.id}" data-c="abono" value="${esc(l.abono || '')}"></td>
      <td><input type="date" class="cell izq" data-ll="${l.id}" data-c="normal" value="${esc(l.normal || '')}" style="width:auto"></td>
      <td><button class="btn peq rojo" data-lldel="${l.id}">Quitar</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Sin lluvias apuntadas.</td></tr>'}</table></div>
    <button class="btn peq" id="llAdd" style="margin-top:8px">+ Añadir lluvia</button>`;
}
function enlazarLluvias(v, re) {
  $$('[data-ll]', v).forEach((i) => { i.onchange = () => { commit((d) => { const l = d.lluvias.find((x) => x.id === i.dataset.ll); if (l) l[i.dataset.c] = i.dataset.c === 'mm' ? CALC.num(i.value) : i.value.trim(); }, { render: false }); }; });
  $$('[data-lldel]', v).forEach((b) => { b.onclick = () => { commit((d) => { d.lluvias = d.lluvias.filter((x) => x.id !== b.dataset.lldel); }, { render: false }); re(); }; });
  const add = $('#llAdd', v);
  if (add) add.onclick = () => {
    const ult = (db.lluvias || []).slice(-1)[0];
    commit((d) => { d.lluvias = d.lluvias || []; d.lluvias.push({ id: 'll' + Date.now().toString(36), fecha: new Date().toISOString().slice(0, 10), mm: null, estacion: ult ? ult.estacion : '', riego: LLUVIA_DEF.riego, abono: LLUVIA_DEF.abono, normal: '' }); }, { render: false });
    re();
  };
}
