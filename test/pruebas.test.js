'use strict';
/* Pruebas de Planes de abonado. Se pasan antes de cada subida: node --test --test-reporter=spec test/*.test.js
   Clientes, fincas, productos y analíticas son inventados: el repositorio es público.
   Google Drive también es de mentira: lo hace la función «nube» de este fichero. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { servidor, pagina, guardar, guardado, cerrar, pruebasComunes } = require('./comun.js');
const CALC = require('../calc.js'), FERT = require('../fert.js');

const DIR = path.join(__dirname, '..'), BASE = 'planes-abonado', URL_NUBE = 'https://script.google.com/macros/s/prueba/exec';
const LISTA = "typeof conn !== 'undefined' && conn !== 'iniciando' && !!document.querySelector('#view').children.length";
const cerca = (a, b, txt) => assert.ok(Math.abs(a - b) < 1e-6, `${txt || ''} sale ${a} y debe salir ${b}`);
const hace = (dias) => new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10);

/* Tres planes iguales salvo la zona vulnerable: marco 5×5 (400 árboles/ha), 2 ha, 8 m³/ha por hora de riego, 10 riegos de 1 h al mes */
const linea = (prodId, nombre, dosis, formato, riegos) => ({ prodId, nombre, dosis, formato, riegos, periodo: 'Resto mes', tanque: '' });
const campana = (estiercoles = []) => ({
  produccionEst: 30, produccionReal: null, coefExtraccion: 5.4, dosisEstM3: null, dosisRealM3: null, estiercoles,
  riego: Array.from({ length: 12 }, () => ({ h: 1, n: 10 })), ufAplicadas: Array.from({ length: 12 }, () => [0, 0, 0, 0, 0]), ajustes: {}, pdf: {},
  fert: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => [i, { lineas: [linea('x1', 'Abono Prueba 13-0-46', 20, 'pie', 10), ...(i === 3 ? [linea('x2', 'Líquido Prueba 20-0-0', 5, 'ha', 2)] : [])] }])),
});
const plan = (id, nombre, zv, camp) => ({
  id, nombre, cliente: 'Cliente Prueba', titular: 'Titular Prueba', finca: 'Finca Prueba', carpeta: 'Cliente Prueba/Finca Prueba', cultivo: 'Limonero', tipoCultivo: 'Limonero Fino', grupo: 'CITRICOS',
  marco: { filas: 5, arboles: 5 }, copa: 4, caudal: 4, emisores: 5, lineas: 1, textura: 'Franco', superficie: 2, arboles: 800, anioPlantacion: 2010, vulnerable: !!zv, zv,
  analSuelo: 'as', analAgua: 'aa', reparto: null, campanas: { 2027: camp },
});
const datos = () => ({
  version: 1, creado: '2026-01-01T00:00:00.000Z', guardado: null, config: {}, textos: {}, titulares: {}, programas: [], repartos: [],
  planes: [plan('p1', 'Limones Nueva', 'nueva', campana([{ analId: 'ae', dosis: 5000, anio: 1, fecha: '2027-02-10' }])), plan('p2', 'Limones Previa', 'previa', campana()), plan('p3', 'Limones Libre', '', campana())],
  analiticas: [
    { id: 'as', tipo: 'suelo', nombre: 'Suelo prueba', fecha: hace(60), v: { ph: 7.8, ce: 0.4, textura: 'Franco', mo: 2, ntotal: 0.12, no3: 50, p: 20, k: 250, ca: 3000, mg: 300, na: 60, cl: 40, cot: 1.2 }, u: {} },
    { id: 'aa', tipo: 'agua', nombre: 'Agua prueba', fecha: hace(60), v: { ph: 7.5, ce: 1.2, no3: 100, p: 0, k: 4, ca: 80, mg: 40, na: 60, so4: 150, cl: 90, hco3: 3, b: 0.2 }, u: {} },
    { id: 'ae', tipo: 'estiercol', nombre: 'Estiércol prueba', fecha: hace(60), v: { tipo: 'Estiércol de oveja y cabra', n: 2, ms: 50, p2o5: 1, k2o: 2 }, u: {} },
  ],
  productos: [
    { id: 'x1', nombre: 'Abono Prueba 13-0-46', riq: { n: 13, p2o5: 0, k2o: 46, no3: 13, nh4: 0 }, densidad: 1, tanque: '1', familia: '' },
    { id: 'x2', nombre: 'Líquido Prueba 20-0-0', riq: { n: 20, p2o5: 0, k2o: 0, no3: 10, nh4: 10 }, densidad: 1.2, tanque: '1', familia: '' },
  ],
});

/* ---------- Cálculos, sin navegador. Las cifras están hechas a mano con las tablas de la Orden de 30/11/2026 ---------- */
const analDe = (d, p) => ({ suelo: d.analiticas[0], agua: d.analiticas[1], estiercoles: { ae: d.analiticas[2] } });
const cfgDe = (d) => { const ix = FERT.indice(d.productos); return { ufDe: (p, c) => FERT.ufCampana(p, c, ix) }; };

test('riego: árboles por hectárea, m³ por riego y total del año', () => {
  const d = datos(), r = CALC.riego(d.planes[0], d.planes[0].campanas[2027]);
  cerca(r.arbHa, 400); cerca(r.caudalHa, 8); cerca(r.filas[0].vApl, 80); cerca(r.totApl, 960); cerca(r.totFinca, 1920); cerca(r.consumoHora, 16);
});

test('balance de nitrógeno: suelo, humus, estiércol, agua y nitrógeno que se puede aportar', () => {
  const d = datos(), p = d.planes[0], b = CALC.balanceN(p, p.campanas[2027], analDe(d, p), 'estimado', cfgDe(d));
  cerca(b.E1, 3.178125, 'suelo'); // 50 mg/kg × 25 % × 0,225 × 5 × 0,226
  cerca(b.E2, 9, 'humus');        // 40 kg/ha × 0,225
  cerca(b.E3, 22.5, 'estiércol'); // 5.000 kg × 50 % m.s. × 2 % N × 45 %
  cerca(b.E4, 19.5264, 'agua');   // 100 mg/L × 960 m³ × 0,226 ÷ 1000 × 0,9
  cerca(b.S1, 162, 'extracción'); // 30 t × 5,4
  cerca(b.aporte, 107.795475, 'aporte');
  cerca(b.nAplicado, 96, 'N del plan'); // 9 meses × 10,4 + 2,4
  assert.equal(b.excede, false);
  p.campanas[2027].produccionEst = 25;
  assert.equal(CALC.balanceN(p, p.campanas[2027], analDe(d, p), 'estimado', cfgDe(d)).excede, true);
});

test('fertirrigación: kilos por hectárea, litros a kilos por densidad y UF del mes', () => {
  const d = datos(), p = d.planes[0], m = FERT.mes(p, p.campanas[2027], 3, FERT.indice(d.productos));
  cerca(m.lineas[0].w, 80); cerca(m.lineas[1].w, 10); cerca(m.lineas[1].kg, 12);
  cerca(m.uf[0], 12.8); cerca(m.uf[2], 36.8); assert.equal(m.sinProducto, 0);
});

test('antigüedad de las analíticas según la zona vulnerable, también con tablas de antes (fallo de diciembre de 2026)', () => {
  const [nueva, previa, libre] = datos().planes, antes = { antiguedad: { suelo: 6, agua: 3, estiercol: 1 } }; // sin las tablas de zona vulnerable
  assert.deepEqual([nueva, previa, libre].map((p) => CALC.maxAntiguedad(p, 'suelo', antes)), [5, 1, 6]);
  assert.deepEqual([nueva, previa, libre].map((p) => CALC.maxAntiguedad(p, 'agua', antes)), [3, 2, 3]);
  assert.deepEqual([nueva, previa, libre].map((p) => CALC.maxAntiguedad(p, 'suelo')), [4, 1, 4]);
});

test('avisos: nitrógeno en periodo de exclusión solo en zona vulnerable', () => {
  const d = datos();
  const excl = (p) => CALC.avisos(p, '2027', d, cfgDe(d)).filter((a) => /exclusión \(/.test(a.txt)).length;
  assert.deepEqual(d.planes.map(excl), [0, 0, 0]);
  for (const p of d.planes) p.campanas[2027].fert[0] = { lineas: [linea('x1', 'Abono Prueba 13-0-46', 5, 'pie', 10)] };
  assert.deepEqual(d.planes.map(excl), [1, 1, 0]);
});

/* ---------- La app en el navegador ---------- */
const local = (d) => ({ nube: { url: URL_NUBE, clave: 'clave-de-prueba' }, equipo: 'Equipo prueba', local: { db: d, version: 1, dirty: false } });
pruebasComunes(test, { dir: DIR, lista: LISTA, zona: '#view', sembrar: (p, url) => guardar(p, url, BASE, local(datos())) });

/* Drive de mentira, con el mismo control de versiones que el script */
const nube = (d) => ({ datos: d ? JSON.stringify(d) : '', version: d ? 1 : 0, guardado: '', pdfs: [], caida: false });
function responder(n, q) {
  if (q.accion === 'leer') return { ok: true, datos: n.datos, version: n.version, guardado: n.guardado };
  if (q.accion === 'version') return { ok: true, version: n.version };
  if (q.accion === 'guardar') {
    if (!q.forzar && q.base !== n.version) return { ok: false, error: 'conflicto', version: n.version, guardado: n.guardado };
    n.datos = q.datos; n.version++; n.guardado = JSON.stringify({ equipo: q.equipo, fecha: new Date().toISOString() });
    return { ok: true, version: n.version };
  }
  if (q.accion === 'subirPdf') { n.pdfs.push({ nombre: q.nombre, base64: q.base64 }); return { ok: true, id: 'pdf' + n.pdfs.length }; }
  if (q.accion === 'pdfs') return { ok: true, pdfs: [] };
  return { ok: true };
}
const tranquila = (p) => p.waitForFunction(() => conn === 'listo' && !dirty && !guardando && versionNube > 0);
async function equipo(s, n, nombre, previo = {}) {
  const p = await pagina({ viewport: { width: 1400, height: 900 } });
  await p.context().route(URL_NUBE, (r) => n.caida ? r.abort('internetdisconnected') : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(responder(n, JSON.parse(r.request().postData()))) }));
  await guardar(p, s.url, BASE, { nube: { url: URL_NUBE, clave: 'clave-de-prueba' }, equipo: nombre, ...previo });
  await p.goto(s.url); await tranquila(p);
  return p;
}
const con = (d, fn) => async () => {
  const s = await servidor(DIR), n = nube(d); let p;
  try { p = await equipo(s, n, 'Equipo prueba'); await fn(p, n, s); assert.deepEqual(p.errores, []); }
  finally { if (p) await p.context().close(); await s.parar(); }
};
/* Busca números rotos dentro de lo que se manda a un PDF */
const ROTOS = `(o) => { const mal = []; const ver = (x, r) => { if (typeof x === 'number' && !Number.isFinite(x)) mal.push(r + ' = ' + x); else if (typeof x === 'string') { if (/NaN|undefined|\\[object/.test(x)) mal.push(r + ' = ' + x); } else if (x && typeof x === 'object') for (const k of Object.keys(x)) ver(x[k], r + '.' + k); }; ver(o, ''); return mal; }`;

const viejo = () => { const d = datos(); for (const k of ['programas', 'textos', 'titulares', 'repartos']) delete d[k]; for (const p of d.planes) delete p.zv; return d; };
test('abre datos de una versión anterior sin perder nada', con(viejo(), async (p, n) => {
  const antes = viejo(), ahora = JSON.parse(n.datos);
  assert.deepEqual(ahora.planes, antes.planes.map((x) => ({ ...x, zv: x.vulnerable ? 'nueva' : '' })));
  assert.deepEqual(ahora.analiticas, antes.analiticas); assert.deepEqual(ahora.productos, antes.productos);
  assert.ok(ahora.repartos.length > 0 && ahora.config.eto.length === 12);
  // La copia de este equipo es la misma que la de Drive
  assert.deepEqual((await guardado(p, BASE, 'local')).db, ahora);
}));

test('todas las secciones y todas las pestañas de un plan abren con datos', con(datos(), async (p) => {
  const mirar = async (donde) => {
    const txt = await p.innerText('#view');
    assert.ok(txt.trim().length > 20, `${donde} sale vacío`);
    assert.ok(!/NaN|undefined|\[object/.test(txt), `en ${donde} sale un dato roto: ${(txt.match(/.*(NaN|undefined|\[object).*/) || [])[0]}`);
  };
  const vistas = await p.$$eval('.nav', (bs) => bs.map((b) => b.dataset.vista));
  assert.ok(vistas.length >= 9);
  for (const v of vistas) { await p.click(`.nav[data-vista="${v}"]`); await mirar(v); }
  await p.click('.nav[data-vista="planes"]');
  for (const id of ['p1', 'p2', 'p3']) {
    await p.evaluate((x) => { ui.planId = x; renderAll(); }, id);
    for (const t of ['finca', 'analiticas', 'riego', 'balance', 'necesidades', 'fert']) { await p.click(`#detalle [data-tab="${t}"]`); await mirar(`${id} › ${t}`); }
  }
}));

test('el informe en PDF sale los 12 meses, con y sin zona vulnerable (fallo de diciembre de 2026)', con(datos(), async (p) => {
  const r = await p.evaluate(async (rotos) => {
    const ver = eval(rotos), out = [];
    for (const x of db.planes) for (let i = 0; i < 12; i++) {
      const d = datosInforme(x, '2027', i), b = PDF.informe(d);
      out.push({ q: x.nombre + ' ' + i, cab: (await b.text()).slice(0, 5), kb: b.size / 1024, mal: ver({ ...d, plan: null }) });
    }
    return out;
  }, ROTOS);
  assert.equal(r.length, 36);
  for (const x of r) { assert.equal(x.cab, '%PDF-', x.q); assert.ok(x.kb > 5, `${x.q}: ${x.kb} kB`); assert.deepEqual(x.mal, [], x.q); }
}));

test('generar un informe lo deja en Drive y lo marca como hecho', con(datos(), async (p, n) => {
  assert.equal(await p.evaluate(() => generarInforme(db.planes[0], '2027', 3, { abrir: false, silencio: true })), true);
  await tranquila(p);
  assert.ok(n.pdfs.some((x) => x.nombre === 'Limones Nueva Abril 2027.pdf' && Buffer.from(x.base64, 'base64').subarray(0, 5).toString() === '%PDF-'));
  const inf = JSON.parse(n.datos).planes[0].campanas[2027].informes[3];
  assert.equal(inf.revisado, true); assert.equal(inf.pdfId, 'pdf1');
}));

test('salen los PDF del balance y todos los registros', con(datos(), async (p) => {
  const r = await p.evaluate(async () => {
    const out = {};
    const x = db.planes[0], camp = x.campanas['2027'], A = analDePlan(x), bal = PDF.balance({ plan: x, campKey: '2027', b: CALC.balanceN(x, camp, A, 'estimado', cfg()), bEst: null, anal: { suelo: A.suelo, agua: A.agua, estiercoles: [] }, logo: null, autor: '' });
    out.balance = [(await bal.text()).slice(0, 5)];
    ui.vista = 'registros'; renderAll();
    for (const [t] of TIPOS_REG) {
      Object.assign(ui.reg, { tipo: t, desdeM: 0, desdeC: '2027', hastaM: 11, hastaC: '2027', guardar: false });
      await generarRegistros(db.planes.slice(), mesesIntervalo(ui.reg));
      out[t] = await Promise.all(regResultados.map(async (y) => (await y.blob.text()).slice(0, 5)));
      cerrarModal(); regResultados = [];
    }
    return out;
  });
  const uno = ['%PDF-'], tres = [...uno, ...uno, ...uno];
  assert.deepEqual(r, { balance: uno, fert: tres, riego: tres, plan: tres, rd: uno, r6: uno, r1: uno, r2: uno, r5b: uno, pedidos: uno });
}));

test('hoja de pedido: suma los kilos y litros de todos los sectores', con(datos(), async (p) => {
  const t = await p.evaluate(() => datosPedidosCliente('Cliente Prueba', db.planes, [{ camp: '2027', i: 3 }]).total.map((x) => [x.nombre, x.u, x.total]));
  assert.deepEqual(t, [['Abono Prueba 13-0-46', 'kg', 480], ['Líquido Prueba 20-0-0', 'L', 60]]); // 80 kg/ha y 10 L/ha × 2 ha × 3 planes
}));

/* Siete fincas de un sector: 80 kg/ha y 10 L/ha en abril. Con 0,253 ha salen 20,24 kg, que se imprimen como 20,2 */
const sieteFincas = () => { const d = datos(); d.planes = Array.from({ length: 7 }, (_, k) => ({ ...plan('f' + k, 'Sector ' + k, '', campana()), finca: 'Finca de Prueba Larga ' + (k + 1), superficie: 0.253, arboles: 101.2 })); return d; };
test('hoja de pedido con muchas fincas: el total suma lo impreso y su banda no se sale de la hoja', con(sieteFincas(), async (p) => {
  const r = await p.evaluate(() => {
    const out = []; // lo que se escribe y hasta dónde llega
    const ver = (n) => { const d = datosPedidosCliente('Cliente Prueba', db.planes.slice(0, n), [{ camp: '2027', i: 3 }]); out.length = 0; PDF.pedidos({ logo: null, autor: '', intervalo: 'Abril 2027', ...d }); return { d, txt: out.slice() }; };
    const J = jspdf.jsPDF; jspdf.jsPDF = function (...a) { const doc = new J(...a), t = doc.text; doc.text = function (s, x, y, op) { const w = this.getTextWidth(String(s)) + ((op && op.charSpace) || 0) * (String(s).length - 1); out.push({ s: String(s), fin: op && op.align === 'right' ? x : x + w, ancho: this.internal.pageSize.getWidth() }); return t.apply(this, arguments); }; return doc; };
    try { return { muchas: ver(7), dos: ver(2) }; } finally { jspdf.jsPDF = J; }
  });
  const { d, txt } = r.muchas;
  assert.deepEqual(d.total.map((x) => [x.nombre, x.total]), [['Abono Prueba 13-0-46', 141.4], ['Líquido Prueba 20-0-0', 17.5]]); // 7 × 20,2 y 7 × 2,5
  for (const f of d.fincas) assert.deepEqual(f.productos.map((x) => x.subtotal), [20.2, 2.5]);
  const s = txt.map((x) => x.s);
  assert.ok(s.includes('TOTAL A COMPRAR') && s.includes('Suma de las 7 fincas') && s.includes('141,4 kg'), s.slice(-12).join(' | '));
  assert.ok(r.dos.txt.some((x) => x.s === 'TOTAL A COMPRAR (FINCA DE PRUEBA LARGA 1 + FINCA DE PRUEBA LARGA 2)'));
  for (const x of [...txt, ...r.dos.txt]) assert.ok(x.fin < x.ancho - 5, `se sale: ${x.s}`);
}));

test('al generar los informes avisa de los clientes marcados que no llevan hoja de pedido', con({ ...datos(), titulares: { 'Cliente Prueba': { pedidoAuto: true } } }, async (p, n) => {
  const generar = async (mes) => {
    await p.evaluate((i) => { ui.vista = 'informes'; ui.camp = '2027'; ui.infMes = i; commit((d) => { for (const x of d.planes) marcarRevisado(x.campanas['2027'], i, true); }); renderAll(); }, mes);
    await p.click('#iGen'); await p.waitForSelector('[data-cerrar]:has-text("Cerrar")');
    const txt = await p.innerText('.cuerpo'); await p.evaluate(() => cerrarModal()); await tranquila(p);
    return txt;
  };
  const enero = await generar(0), abril = await generar(3); // enero no tiene abonos; abril sí
  assert.match(enero, /3 informes generados/); assert.match(enero, /Sin abonos este mes, no llevan hoja de pedido: Cliente Prueba\./);
  assert.match(abril, /Hojas de pedido: Cliente Prueba\./); assert.doesNotMatch(abril, /Sin abonos/);
  assert.deepEqual(n.pdfs.filter((x) => /^Pedido/.test(x.nombre)).map((x) => x.nombre), ['Pedido Cliente Prueba Abril 2027.pdf']);
  // Uno a uno: el aviso sale al completar el cliente
  await p.evaluate(() => generarInforme(db.planes[0], '2027', 0, { abrir: false }));
  assert.match(await p.innerText('body'), /Informe guardado\. Sin abonos este mes, no llevan hoja de pedido: Cliente Prueba/);
}));

test('dos equipos a la vez: el segundo no pisa lo que guardó el primero', async () => {
  const s = await servidor(DIR), n = nube(datos()); let a, b;
  try {
    a = await equipo(s, n, 'Oficina'); b = await equipo(s, n, 'Tablet');
    await a.evaluate(async () => { commit((d) => { d.planes[0].nombre = 'Cambiado en la oficina'; }); await guardarAhora(); });
    await b.evaluate(async () => { commit((d) => { d.planes[1].nombre = 'Cambiado en la tablet'; }); await guardarAhora(); });
    assert.match(await b.innerText('#banner'), /Oficina/);
    assert.equal(JSON.parse(n.datos).planes[0].nombre, 'Cambiado en la oficina');
    assert.equal((await guardado(b, BASE, 'local')).db.planes[1].nombre, 'Cambiado en la tablet'); // lo suyo sigue en su equipo hasta que elija
    await b.click('#bnRecargar'); await b.waitForSelector('#banner', { state: 'hidden' }); await tranquila(b);
    assert.deepEqual(await b.evaluate(() => db.planes.map((x) => x.nombre)), ['Cambiado en la oficina', 'Limones Previa', 'Limones Libre']);
    assert.deepEqual([...a.errores, ...b.errores], []);
  } finally { for (const p of [a, b]) if (p) await p.context().close(); await s.parar(); }
});

test('lo cambiado sin conexión se conserva al cerrar y se sube al volver', con(datos(), async (p, n) => {
  n.caida = true; await p.context().setOffline(true);
  await p.evaluate(async () => { commit((d) => { d.planes[2].nombre = 'Cambiado sin conexión'; }); await guardarAhora(); });
  assert.equal(await p.evaluate(() => dirty && offline), true);
  assert.equal((await guardado(p, BASE, 'local')).dirty, true);
  n.caida = false; await p.context().setOffline(false); // el navegador avisa a la app de que ha vuelto la conexión
  await tranquila(p);
  assert.equal(JSON.parse(n.datos).planes[2].nombre, 'Cambiado sin conexión');
}));

test('campaña nueva y plan de baja: copian lo necesario y no borran nada', con(datos(), async (p) => {
  const r = await p.evaluate(() => {
    const antes = JSON.stringify(db.planes[0].campanas['2027']);
    commit((d) => { crearCampana(d.planes[0], '2028'); d.planes[1].baja = { desde: '2027-06', fecha: '', motivo: '' }; });
    const c = db.planes[0].campanas['2028'];
    return { igual: JSON.stringify(db.planes[0].campanas['2027']) === antes, c: [c.produccionEst, c.produccionReal, c.riego.length, c.estiercoles.length, !!c.fert], baja: [bajaEn(db.planes[1], '2027', 4), bajaEn(db.planes[1], '2027', 5)], campanas: Object.keys(db.planes[1].campanas) };
  });
  assert.deepEqual(r, { igual: true, c: [30, null, 12, 0, false], baja: [false, true], campanas: ['2027'] });
}));

test('importar Excels no duplica un tipo de reparto ya retocado en la app', () => {
  const IMP = require('../importar.js'); const pct = Array.from({ length: 12 }, (_, i) => [i, 0, 0, 0, 0]);
  const plan = () => ({ grupo: 'CITRICOS', campanaActual: '2026', campanas: { 2026: { excel: { reparto: pct } } } });
  const db = { repartos: [], planes: [plan()] };
  IMP.asegurarRepartos(db); const id = db.repartos[0].id;
  db.repartos[0].pct = pct.map((m) => [m[0], 5, 0, 0, 0]); // retocado a mano
  db.planes.push(plan()); IMP.asegurarRepartos(db);
  assert.equal(db.repartos.length, 1); assert.equal(db.planes[1].reparto, id); assert.equal(db.repartos[0].pct[0][1], 5);
});

test.after(cerrar);
