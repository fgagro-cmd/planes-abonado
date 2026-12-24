'use strict';
/* Cuaderno de campo · motor: abonado y riego de un mes a partir de datos.json de Planes de abonado.
   Lo usan cuaderno.js (Node) y la página «Cuadernos de campo» de Claude. No lleva datos dentro.
   importar(e, hojas, mes) → { mes, fert, riego, abonos, avisos }
     e = { CALC, FERT, db, reg: { fechaLinea, rangosDias, tipoProducto, estiercolesFert }, cfg }
     hojas = [ID plan, Plan, Finca, Hoja de cultivo, Tu parte, Parcelas, Superficie de la hoja entera (ha)] */
(function (root) {
  const num = (v) => (typeof v === 'number' ? v : String(v).includes('%') ? parseFloat(String(v).replace(',', '.')) / 100 : parseFloat(String(v).replace(',', '.')));
  const r = (v, d = 3) => (v == null || !Number.isFinite(+v) ? '' : Math.round(+v * 10 ** d) / 10 ** d);
  function importar({ CALC, FERT, db, reg, cfg }, hojas, mes) {
    const [anio, m2] = mes.split('-'), i = Number(m2) - 1, dia1 = `${mes}-01`, ix = FERT.indice(db.productos);
    const anal = (id) => (id ? db.analiticas.find((a) => a.id === id) || null : null);
    const out = { mes, fert: [], riego: [], abonos: [], avisos: [] }, usados = new Map();
    for (const [id, nombre, finca, hoja, parte0, parcelas, ha0] of hojas) {
      const p = db.planes.find((x) => x.id === id);
      if (!p) { out.avisos.push(`No encuentro el plan «${nombre}» en Planes de abonado`); continue; }
      const parte = num(parte0), sup = r((+p.superficie || 0) * parte, 4);
      if (Math.abs(num(ha0) - p.superficie) > 0.005) out.avisos.push(`«${nombre}»: la superficie del plan es ${p.superficie} ha y en el cuaderno pone ${ha0}`);
      for (const e of reg.estiercolesFert(p, [{ camp: anio, i }])) out.fert.push([dia1, e.fecha.slice(0, 5), finca, hoja, parcelas, sup, e.nombre, 'Orgánico', 'Enmienda orgánica', '', r(e.dosis), 'kg', r(e.dosis * sup), r(e.n), r(e.p2o5), r(e.k2o), 'Suelo', '', 'Importado', e.origen || '']);
      const c = p.campanas && p.campanas[anio];
      if (!c) { out.avisos.push(`«${nombre}»: no tiene campaña ${anio}`); continue; }
      const inf = (c.informes || {})[i];
      if (!inf || !inf.fecha) { out.avisos.push(`«${nombre}»: el informe de ${CALC.MESES[i].toLowerCase()} ${anio} no está enviado; no se importa`); continue; }
      const env = String(inf.fecha).slice(0, 10), m = FERT.mes(p, c, i, ix), cal = FERT.calendario(p, c, anio, i);
      for (const l of m.lineas) {
        if (!(l.w > 0)) continue;
        const pr = l.prod, q = pr && pr.riq;
        if (pr) usados.set(pr.id, pr); else out.avisos.push(`«${nombre}»: «${l.nombre}» no está en la tabla de productos; sin riqueza`);
        out.fert.push([dia1, reg.fechaLinea(cal, l.periodo, l.riegos, i), finca, hoja, parcelas, sup, pr ? pr.nombre : l.nombre, reg.tipoProducto(pr), FERT.tratamiento(pr), q ? [q.n, q.p2o5, q.k2o].map((x) => String(r(x, 1) || 0).replace('.', ',')).join('-') : '',
          r(l.w), l.liquido ? 'L' : 'kg', r(l.w * sup), r(l.uf.n), r(l.uf.p2o5), r(l.uf.k2o), 'Fertirrigación (goteo)', env, 'Importado', '']);
      }
      const f = CALC.riego(p, c, cfg).filas[i];
      if (f && f.n) {
        const ag = anal(p.analAgua), ok = ag && !ag.plantilla ? ag : null, conN = !!ok && CALC.num(ok.v && ok.v.no3) != null, conP = !!ok && CALC.num(ok.v && ok.v.p) != null, a = CALC.aportesAgua(ok, f.vApl || 0);
        if (!conN) out.avisos.push(`«${nombre}»: sin analítica de agua propia; el N del agua queda sin dato`);
        out.riego.push([dia1, reg.rangosDias(cal.dias), finca, hoja, parcelas, sup, f.n, r(f.vApl / f.n), r(f.vApl), conN ? r(a[0]) : '', conP ? r(a[1]) : '', env, 'Importado']);
      }
    }
    for (const pr of [...usados.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))) { const v = FERT.valorAgro(pr) || {}; const g = (k) => (v[k] == null ? '' : r(v[k], 2)); out.abonos.push([pr.nombre, reg.tipoProducto(pr), g('n'), g('no3'), g('nh4'), g('nur'), g('norg'), g('p2o5'), g('p2o5s'), g('k2o'), v.falta ? 'Completar en Planes de abonado' : '']); }
    return out;
  }
  /* Entorno que necesita registros.js (el mismo que tiene en la app) */
  function entorno(CALC, FERT, db, anio) {
    const ix = FERT.indice(db.productos), anal = (id) => (id ? db.analiticas.find((a) => a.id === id) || null : null);
    return { CALC, FERT, db, anal, ui: { camp: anio }, ixProd: () => ix,
      analDePlan: (p) => ({ suelo: anal(p.analSuelo), agua: anal(p.analAgua), estiercoles: Object.fromEntries(db.analiticas.filter((a) => a.tipo === 'estiercol').map((a) => [a.id, a])) }),
      fechaEs: (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-'); return `${d}/${m}/${y}`; },
      cfg: () => ({ ufDe: (p, c) => FERT.ufCampana(p, c, ix), eto: db.config.eto, kc: db.config.kc, limiteNOrganico: +db.config.limiteNOrganico || 170,
        tablas: { ...CALC.TABLAS, estiercol: CALC.TABLAS.estiercol.map((t) => ({ ...t, ref: { ...(t.ref || {}), ...((db.config.estRef || {})[t.tipo] || {}) } })), antiguedad: db.config.antiguedad } }) };
  }
  /* Hojas de cultivo de un cliente, sacadas de sus planes (para cuadernos sin tabla propia) */
  function hojasDeCliente(CALC, db, mid, nomFinca) {
    return db.planes.filter((p) => p.mxCli === mid && !p.baja).map((p) => [p.id, p.nombre, (nomFinca && nomFinca(p.mxFin)) || p.finca || '', p.nombre, 1, (p.sigpac || []).length ? p.sigpac.map((s) => [s.prov, s.mun, s.agr, s.zona, s.pol, s.par, s.rec].join(':')).join(', ') : (p.recintos || ''), p.superficie]);
  }
  const api = { importar, entorno, hojasDeCliente, num, r };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MOTOR = api;
})(typeof window !== 'undefined' ? window : globalThis);
