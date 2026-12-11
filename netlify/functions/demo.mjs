import { T } from "./_lib/store.mjs";
import { exigir } from "./_lib/auth.mjs";

// Datos de prueba (solo admin), para enseñar el panel de trabajo con contenido.
//  · GET  /api/demo                  → cuántas órdenes y mecánicos de prueba hay ahora mismo
//  · POST /api/demo {accion:"cargar"} → crea las órdenes y los mecánicos de prueba que falten (no pisa nada de lo existente)
//  · POST /api/demo {accion:"quitar"} → borra SOLO lo marcado como de prueba (demo:true)
// Reglas de seguridad:
//  · Todo lo de prueba lleva `demo: true` y un id que empieza por «demo»; lo real nunca se toca.
//  · No se crean facturas: son inmutables y van encadenadas, así que una factura de prueba ensuciaría la contabilidad real.
//  · Si a una orden de prueba ya se le emitió una factura, NO se borra (se avisa), para no dejar una factura sin su orden.
//  · Los mecánicos de prueba no tienen contraseña: nadie puede entrar con ellos, solo sirven para repartir el trabajo en el tablero.
export const config = { path: "/api/demo" };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const MECS = [
  { usuario: "demo.marcos", nombre: "Marcos (demo)" },
  { usuario: "demo.lucia", nombre: "Lucía (demo)" },
];
const H = 36e5, D = 24 * H;
const r2 = (x) => Math.round(x * 100) / 100;
const lin = (c, t, i) => ({ c, t, i });

// `hace` = cuánto tiempo atrás se recibió el coche. Los estados y presupuestos cubren todos los casos que enseña el panel.
const ORDENES = [
  { id: "demo0001", mat: "4821KLM", marca: "Seat", modelo: "León", anio: 2018, km: 96400, cli: "Ana Ruiz", tel: "600111222", mot: ["Frenos"], otro: "", estado: "Diagnóstico", mec: "demo.marcos", notas: "Pastillas delanteras al límite.", hace: 2 * D },
  { id: "demo0002", mat: "7733HJB", marca: "Renault", modelo: "Clio", anio: 2015, km: 142000, cli: "Pedro Gil", tel: "600333444", mot: ["Distribución"], otro: "Ruido al arrancar", estado: "Recibido", mec: "", notas: "", hace: 3 * H },
  { id: "demo0003", mat: "1190GTR", marca: "Ford", modelo: "Focus", anio: 2020, km: 58200, cli: "Marta Sanz", tel: "600555666", mot: ["Aceite y filtros", "Revisión"], otro: "", estado: "En reparación", mec: "demo.lucia", notas: "", hace: 1 * D,
    pres: [lin("Aceite 5W30", "Pieza", 48), lin("Filtro de aceite", "Pieza", 12), lin("Mano de obra", "Mano de obra", 35)], vb: "ok" },
  { id: "demo0004", mat: "4821KLM", marca: "Seat", modelo: "León", anio: 2018, km: 81000, cli: "Ana Ruiz", tel: "600111222", mot: ["Neumáticos"], otro: "", estado: "Entregado", mec: "demo.marcos", notas: "Cambio de 4 neumáticos.", hace: 240 * D,
    pres: [lin("Neumáticos x4", "Pieza", 360), lin("Equilibrado y montaje", "Mano de obra", 40)], vb: "ok" },
  { id: "demo0005", mat: "9054DNP", marca: "Volkswagen", modelo: "Golf", anio: 2016, km: 121500, cli: "Luis Fernández", tel: "600777888", mot: ["Embrague"], otro: "", estado: "Esperando aprobación", mec: "demo.marcos", notas: "Embrague patina en 3ª y 4ª.", hace: 2 * D + 5 * H,
    pres: [lin("Kit de embrague", "Pieza", 285), lin("Volante bimasa", "Pieza", 340), lin("Mano de obra", "Mano de obra", 180)], vb: "ok", enviado: true },
  { id: "demo0006", mat: "3320BCX", marca: "Peugeot", modelo: "208", anio: 2021, km: 34800, cli: "Carmen Ortega", tel: "600999000", mot: ["Aire acondicionado"], otro: "", estado: "Diagnóstico", mec: "demo.lucia", notas: "No enfría. Posible fuga de gas.", hace: 1 * D + 2 * H,
    pres: [lin("Recarga de gas R1234yf", "Pieza", 95), lin("Detección de fugas", "Mano de obra", 45)], vb: "pendiente" },
  { id: "demo0007", mat: "6612FGH", marca: "Toyota", modelo: "Yaris", anio: 2019, km: 67300, cli: "Javier Molina", tel: "600222333", mot: ["Revisión", "Frenos"], otro: "", estado: "Listo", mec: "demo.marcos", notas: "Todo hecho. Avisar al cliente para recogerlo.", hace: 4 * D,
    pres: [lin("Pastillas de freno delanteras", "Pieza", 54), lin("Líquido de frenos", "Pieza", 14), lin("Mano de obra", "Mano de obra", 70)], vb: "ok" },
  { id: "demo0008", mat: "2087JKL", marca: "Citroën", modelo: "C3", anio: 2014, km: 158900, cli: "Rosa Cano", tel: "600444555", mot: ["Sistema eléctrico"], otro: "Se queda sin batería", estado: "Recibido", mec: "", notas: "", hace: 1 * H },
];

// Camino de estados por el que ha pasado cada orden (para que el historial tenga sentido)
const ESTADOS = ["Recibido", "Diagnóstico", "Esperando aprobación", "En reparación", "Listo", "Entregado"];

const construir = (d, ahora) => {
  const creado = ahora - d.hace, pres = d.pres || [];
  const o = {
    id: d.id, demo: true, mat: d.mat, marca: d.marca, modelo: d.modelo, anio: d.anio, km: d.km, cli: d.cli, tel: d.tel, mot: d.mot, otro: d.otro,
    estado: d.estado, mec: d.mec, notas: d.notas, fotos: [], foto: "", pres, vb: d.vb || "",
    creado, rev: 1, mod: creado, modPor: "admin",
    fecha: new Date(creado).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" }),
  };
  const hasta = ESTADOS.indexOf(d.estado), paso = (ahora - creado) / (hasta + 1);
  o.hist = ESTADOS.slice(0, hasta + 1).map((estado, i) => ({ estado, fecha: Math.round(creado + paso * i), por: "admin" }));
  o.mod = o.hist.at(-1).fecha;
  if (d.enviado) { // presupuesto enviado al cliente, todavía sin respuesta (el cliente lo verá si se le genera el enlace)
    const base = pres.reduce((a, l) => a + l.i, 0);
    o.presV = [{ n: 1, lineas: pres.map((l) => ({ ...l })), base: r2(base), iva: r2(base * 0.21), total: r2(base * 1.21), huella: "demo" + d.id, enviada: ahora - 3 * H, por: "admin" }];
  }
  return o;
};

const handler = async (req) => {
  if (!exigir(req, "admin")) return json({ error: "No autorizado" }, 403);
  const t = T("main");

  const demos = async () => {
    const ids = (await t.list("ordenes/")).filter((k) => k.startsWith("ordenes/demo"));
    const us = (await t.list("usuarios/")).filter((k) => k.startsWith("usuarios/demo."));
    return { ids, us };
  };

  if (req.method === "GET") {
    const { ids, us } = await demos();
    return json({ ordenes: ids.length, mecanicos: us.length });
  }
  if (req.method !== "POST") return json({ error: "No encontrado" }, 404);

  const accion = (await req.json().catch(() => ({}))).accion;

  if (accion === "cargar") {
    const ahora = Date.now();
    let ordenes = 0, mecanicos = 0;
    for (const m of MECS) // sin contraseña (`pass` ausente): el login lo rechaza siempre
      if (await t.putNew("usuarios/" + m.usuario, { usuario: m.usuario, nombre: m.nombre, rol: "mecanico", activo: true, libre: false, sv: 0, demo: true })) mecanicos++;
    for (const d of ORDENES) // putNew: lo que ya existe (y quizá se ha editado) no se pisa
      if (await t.putNew("ordenes/" + d.id, construir(d, ahora))) ordenes++;
    return json({ ordenes, mecanicos });
  }

  if (accion === "quitar") {
    const { ids, us } = await demos();
    let ordenes = 0, mecanicos = 0;
    const conservadas = [];
    for (const k of ids) {
      const id = k.slice("ordenes/".length), o = await t.get(k);
      if (!o || o.demo !== true) continue; // solo lo marcado como de prueba
      const fac = await t.get("facturaorden/" + id);
      if (fac?.historial?.length) { conservadas.push(o.mat); continue; } // tiene facturas: no se borra
      const enl = await t.get("enlaceorden/" + id);
      if (enl) { await t.del("enlaces/" + enl.h); await t.del("enlaceorden/" + id); }
      await t.del(k); ordenes++;
    }
    for (const k of us) {
      const u = await t.get(k);
      if (u?.demo === true) { await t.del(k); mecanicos++; }
    }
    return json({ ordenes, mecanicos, conservadas });
  }
  return json({ error: "Acción no válida" }, 400);
};

export default async (req) => {
  try { return await handler(req); }
  catch (e) { console.error(e); return json({ error: "Error del servidor: " + (e?.message || e) }, 500); }
};
