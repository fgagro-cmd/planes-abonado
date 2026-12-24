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
   la superficie y la cantidad total, sí. El cálculo está en motor.js y usa registros.js de la app. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = path.join(__dirname, '..'), M = require('./motor.js');
const [fDatos, fHojas, mes] = process.argv.slice(2);
if (!fDatos || !fHojas || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || '')) { console.error('Uso: node cuaderno.js datos.json hojas.json AAAA-MM'); process.exit(2); }
let db = JSON.parse(fs.readFileSync(fDatos, 'utf8')); if (db.datos && !db.planes) db = db.datos;
if (!Array.isArray(db.planes) || !Array.isArray(db.productos)) throw new Error('datos.json no parece de Planes de abonado');
let hojas = JSON.parse(fs.readFileSync(fHojas, 'utf8')); if (!Array.isArray(hojas)) hojas = hojas.values;
hojas = hojas.filter((h) => h && h[0] && h[0] !== 'ID plan');
const CALC = require(path.join(R, 'calc.js')), FERT = require(path.join(R, 'fert.js'));
const ctx = { console, ...M.entorno(CALC, FERT, db, mes.slice(0, 4)) };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(R, 'registros.js'), 'utf8'), ctx, { filename: 'registros.js' });
for (const f of ['fechaLinea', 'rangosDias', 'tipoProducto', 'estiercolesFert']) if (typeof ctx[f] !== 'function') throw new Error('registros.js ha cambiado: falta ' + f);
process.stdout.write(JSON.stringify(M.importar({ CALC, FERT, db, reg: ctx, cfg: ctx.cfg() }, hojas, mes), null, 1));
