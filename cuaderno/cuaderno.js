#!/usr/bin/env node
'use strict';
/* Cuaderno de campo: saca el abonado y el riego de un mes desde datos.json de Planes de abonado.
   No lo usa la app: lo ejecuta Claude en las revisiones del cuaderno. No lleva datos dentro.

   node cuaderno.js datos.json hojas.json AAAA-MM > salida.json

   hojas.json = filas de la pestaña «Hojas de cultivo» del cuaderno (con o sin cabecera):
     [ID plan, Plan, Finca, Hoja de cultivo, Tu parte (1 o 0,5), Nº de parcela, Superficie de la hoja entera (ha)]
   salida.json = { mes, fert: filas, riego: filas, abonos: filas, avisos: [] } listas para pegar en
     «Fertilización» (A:T), «Riego» (A:M) y «Abonos» (A:K).

   Reglas (decisión de Francis): lo enviado en el informe mensual es lo aplicado. Si el informe del mes no
   está enviado, el plan NO se importa y sale en avisos. Las cantidades por ha no cambian con «Tu parte»;
   la superficie y la cantidad total, sí. Usa las mismas funciones que los registros de la app (registros.js). */
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = path.join(__dirname, '..');
const [fDatos, fHojas, mes] = process.argv.slice(2);
if (!fDatos || !fHojas || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '')) { console.error('Uso: node cuaderno.js datos.json hojas.json AAAA-MM'); process.exit(2); }
let db = JSON.parse(fs.readFileSync(fDatos, 'utf8')); if (db.datos && !db.planes) db = db.datos;
if (!Array.isArray(db.planes) || !Array.isArray(db.productos)) throw new Error('datos.json no parece de Planes de abonado');
let hojas = JSON.parse(fs.readFileSync(fHojas, 'utf8')); if (!Array.isArray(hojas)) hojas = hojas.values;
const num = (v) => (typeof v === 'number' ? v : String(v).includes('%') ? parseFloat(String(v).replace(',', '.')) / 100 : parseFloat(String(v).replace(',', '.')));
hojas = hojas.filter((h) => h && h[0] && h[0] !== 'ID plan');
const [anio, m2] = mes.split('-'), i = Number(m2) - 1;

const CALC = require(path.join(R, 'calc.js')), FERT = require(path.join(R, 'fert.js')), ix = FERT.indice(db.productos);
const anal = (id) => (id ? db.analiticas.find((a) => a.id === id) || null : null);
const ctx = { console, CALC, FERT, db, anal, ui: { camp: anio }, ixProd: () => ix,
  analDePlan: (p) => ({ suelo: anal(p.analSuelo), agua: anal(p.analAgua), estiercoles: Object.fromEntries(db.analiticas.filter((a) => a.tipo === 'estiercol').map((a) => [a.id, a])) }),
  fechaEs: (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}`; } };
ctx.cfg = () => ({ ufDe: (p, c) => FERT.ufCampana(p, c, ix), eto: db.config.eto, kc: db.config.kc, limiteNOrganico: +db.config.limiteNOrganico || 170,
  tablas: { ...CALC.TABLAS, estiercol: CALC.TABLAS.estiercol.map((t) => ({ ...t, ref: { ...(t.ref || {}), ...((db.config.estRef || {})[t.tipo] || {}) } })), antiguedad: db.config.antiguedad } });
vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(R, 'registros.js'), 'utf8'), ctx, { filename: 'registros.js' });
for (const f of ['fechaLinea', 'rangosDias', 'tipoProducto', 'estiercolesFert']) if (typeof ctx[f] !== 'function') throw new Error('registros.js ha cambiado: falta ' + f);

const r = (v, d = 3) => (v == null || !Number.isFinite(+v) ? '' : Math.round(+v * 10 ** d) / 10 ** d);
const out = { mes, fert: [], riego: [], abonos: [], avisos: [] }, usados = new Map(), dia1 = `${mes}-01`;
for (const [id, nombre, finca, hoja, parte0, parcelas, ha0] of hojas) {
  const p = db.planes.find((x) => x.id === id);
  if (!p) { out.avisos.push(`No encuentro el plan «${nombre}» en Planes de abonado`); continue; }
  const parte = num(parte0), sup = r((+p.superficie || 0) * parte, 4);
  if (Math.abs(num(ha0) - p.superficie) > 0.005) out.avisos.push(`«${nombre}»: la superficie del plan es ${p.superficie} ha y en el cuaderno pone ${ha0}`);
  for (const e of ctx.estiercolesFert(p, [{ camp: anio, i }])) out.fert.push([dia1, e.fecha.slice(0, 5), finca, hoja, parcelas, sup, e.nombre, 'Orgánico', 'Enmienda orgánica', '', r(e.dosis), 'kg', r(e.dosis * sup), r(e.n), r(e.p2o5), r(e.k2o), 'Suelo', '', 'Importado', e.origen || '']);
  const c = p.campanas && p.campanas[anio];
  if (!c) { out.avisos.push(`«${nombre}»: no tiene campaña ${anio}`); continue; }
  const inf = (c.informes || {})[i];
  if (!inf || !inf.fecha) { out.avisos.push(`«${nombre}»: el informe de ${CALC.MESES[i].toLowerCase()} ${anio} no está enviado; no se importa`); continue; }
  const env = String(inf.fecha).slice(0, 10), m = FERT.mes(p, c, i, ix), cal = FERT.calendario(p, c, anio, i);
  for (const l of m.lineas) {
    if (!(l.w > 0)) continue;
    const pr = l.prod, q = pr && pr.riq;
    if (pr) usados.set(pr.id, pr); else out.avisos.push(`«${nombre}»: «${l.nombre}» no está en la tabla de productos; sin riqueza`);
    out.fert.push([dia1, ctx.fechaLinea(cal, l.periodo, l.riegos, i), finca, hoja, parcelas, sup, pr ? pr.nombre : l.nombre, ctx.tipoProducto(pr), FERT.tratamiento(pr), q ? [q.n, q.p2o5, q.k2o].map((x) => String(r(x, 1) || 0).replace('.', ',')).join('-') : '',
      r(l.w), l.liquido ? 'L' : 'kg', r(l.w * sup), r(l.uf.n), r(l.uf.p2o5), r(l.uf.k2o), 'Fertirrigación (goteo)', env, 'Importado', '']);
  }
  const f = CALC.riego(p, c, ctx.cfg()).filas[i];
  if (f && f.n) {
    const ag = anal(p.analAgua), ok = ag && !ag.plantilla ? ag : null, conN = !!ok && CALC.num(ok.v && ok.v.no3) != null, conP = !!ok && CALC.num(ok.v && ok.v.p) != null, a = CALC.aportesAgua(ok, f.vApl || 0);
    if (!conN) out.avisos.push(`«${nombre}»: sin analítica de agua propia; el N del agua queda sin dato`);
    out.riego.push([dia1, ctx.rangosDias(cal.dias), finca, hoja, parcelas, sup, f.n, r(f.vApl / f.n), r(f.vApl), conN ? r(a[0]) : '', conP ? r(a[1]) : '', env, 'Importado']);
  }
}
for (const pr of [...usados.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))) { const v = FERT.valorAgro(pr) || {}; const g = (k) => (v[k] == null ? '' : r(v[k], 2)); out.abonos.push([pr.nombre, ctx.tipoProducto(pr), g('n'), g('no3'), g('nh4'), g('nur'), g('norg'), g('p2o5'), g('p2o5s'), g('k2o'), v.falta ? 'Completar en Planes de abonado' : '']); }
process.stdout.write(JSON.stringify(out, null, 1));
