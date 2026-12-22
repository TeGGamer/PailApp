import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, test, type TestContext } from "node:test";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { calcularCierreLote } from "../lib/brewing/cierre-lote";
import { calcularCosteoLote } from "../lib/brewing/planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  apartarCierresDanados, CLAVE_LOTES_HOLA_DANADOS, diagnosticarCierresHola,
  borrarCierreHola, CLAVE_LOTES_HOLA, confirmarOperacionHola, consultarOperacionHola,
  deltaParaSeccion, enviarPaqueteAHola, leerCierresHola, milesimasHola, prepararCierreHola,
  recuperarCierresHola, VENTANA_HOLA_MS,
  type ConsultaMovimientosHola, type MovimientoHola, type PaqueteProduccionHola,
} from "../lib/hola/puente-hola";

const receta = RECETAS_EJEMPLO[0];
const conexion = {
  apiUrl: "http://127.0.0.1:9",
  businessId: crypto.randomUUID(),
  sectionId: crypto.randomUUID(),
  itemIds: { "keg-20l": crypto.randomUUID(), "keg-30l": crypto.randomUUID(), "keg-50l": crypto.randomUUID() },
};
const entrada = {
  receta, conexion, moneda: "COP" as const,
  metricas: { abv: 5, ibuRealAltura: 20, srm: 4, og: 1.05, fg: 1.01 },
  costeo: calcularCosteoLote(receta, ajustesPlantaDe(receta)),
  cierre: calcularCierreLote({ litrosLote: 450, barriles20: 10 }),
};
const token = "solo-en-memoria";
const enviar = (p: PaqueteProduccionHola, transporte: typeof fetch) =>
  enviarPaqueteAHola(p, conexion, token, transporte);
const respuesta = (status = 201) => Response.json({
  movement: { id: "mov-1" }, currentStock: "12.000", detalle: token,
}, { status });
const primera = () => leerCierresHola()[0].operaciones[0];

let datos: string;
let archivo: string | null;
let fallaArchivo: boolean;
let falla = false;
beforeEach(() => {
  datos = "[]";
  archivo = null;
  fallaArchivo = false;
  falla = false;
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: {
      getItem: (clave: string) => clave === CLAVE_LOTES_HOLA ? datos : clave === CLAVE_LOTES_HOLA_DANADOS ? archivo : null,
      setItem(clave: string, valor: string) {
        if (clave === CLAVE_LOTES_HOLA_DANADOS) {
          if (fallaArchivo) throw new Error("Sin cuota");
          archivo = valor;
          return;
        }
        assert.equal(clave, CLAVE_LOTES_HOLA);
        if (falla && valor.includes('"enviando"')) throw new Error("Sin cuota");
        datos = valor;
      },
    },
  } });
});
afterEach(() => { Reflect.deleteProperty(globalThis, "window"); });

test("copiar, descargar y enviar reutilizan lote y operaciones, hasta pedir otra producción", async () => {
  const copiar = await prepararCierreHola(entrada);
  const editar = { ...entrada, cierre: { ...entrada.cierre, barriles20Netos: 9 } };
  const descargar = await prepararCierreHola(editar);
  const subir = await prepararCierreHola(editar);
  assert.equal(subir.formato, "paila.produccion.hola.v1.1");
  for (const p of [descargar, subir]) {
    assert.equal(p.loteId, copiar.loteId);
    assert.equal(p.operacionesApiHola[0].operacionId, copiar.operacionesApiHola[0].operacionId);
    assert.equal(p.operacionesApiHola[0].body.quantityDelta, 9);
  }
  await enviar(subir, async () => respuesta(401));
  await assert.rejects(prepararCierreHola(entrada), /congeladas/);
  assert.equal((await prepararCierreHola(editar)).loteId, copiar.loteId);
  assert.notEqual((await prepararCierreHola(entrada, true)).loteId, copiar.loteId);
});

test("un nombre de 500 caracteres no corta la clave UUID", async () => {
  const p = await prepararCierreHola({ ...entrada, receta: { ...receta, nombre: "x".repeat(500) } });
  const op = p.operacionesApiHola[0];
  assert.match(op.operacionId, /^[\da-f-]{36}$/);
  assert.ok(op.body.notes.startsWith(`[paila:${op.operacionId}] Paila · `));
  assert.ok(op.body.notes.length <= 400);
});

test("doble clic concurrente guarda enviando antes del único POST y persiste el resultado sin token", async () => {
  const p = await prepararCierreHola(entrada);
  let llamadas = 0;
  const post = async () => {
    llamadas++;
    assert.equal(primera().estado, "enviando");
    assert.equal(primera().holaNegocioId, conexion.businessId);
    assert.equal(primera().holaSeccionId, conexion.sectionId);
    await Promise.resolve();
    return respuesta();
  };
  await Promise.all([enviar(p, post), enviar(p, post)]);
  assert.equal(llamadas, 1);
  assert.equal(primera().estado, "exito");
  assert.equal(primera().holaMovimientoId, "mov-1");
  assert.equal(primera().currentStock, "12.000");
  assert.ok(!datos.includes(token));
});

test("si no se guarda enviando, avisa y no hay POST", async () => {
  const p = await prepararCierreHola(entrada);
  falla = true;
  let llamadas = 0;
  const res = await enviar(p, async () => { llamadas++; return respuesta(); });
  assert.match(res.errores.join(" "), /almacenamiento/);
  assert.equal(llamadas, 0);
  assert.equal(primera().intentos, 0);
});

test("sin window o sin localStorage devuelve error y no hace ningún POST", async () => {
  const paquete = await prepararCierreHola(entrada);
  Reflect.deleteProperty(globalThis, "window");
  let llamadas = 0;
  for (const caso of ["sin window", "sin localStorage"]) {
    if (caso === "sin localStorage") {
      Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
    }
    const res = await enviar(paquete, async () => { llamadas++; return respuesta(); });
    assert.equal(res.ok, false, caso);
    assert.equal(res.enviados, 0, caso);
    assert.match(res.errores.join(" "), /almacenamiento local/, caso);
    assert.equal(llamadas, 0, caso);
  }
});

function otraPestanaSinCandado(t: TestContext) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else Reflect.deleteProperty(globalThis, "navigator");
  });

  // Cada pestaña tiene su propio enCurso y comparte el mismo localStorage.
  const cargarModulo = createRequire(import.meta.url);
  const ruta = cargarModulo.resolve("../lib/hola/puente-hola.ts");
  const previo = cargarModulo.cache[ruta];
  delete cargarModulo.cache[ruta];
  let b: typeof import("../lib/hola/puente-hola");
  try {
    b = cargarModulo(ruta);
  } finally {
    if (previo) cargarModulo.cache[ruta] = previo;
    else delete cargarModulo.cache[ruta];
  }

  return b;
}

test("sin Web Locks, un POST lento conserva el éxito de otra pestaña del mismo cierre", async (t) => {
  const b = otraPestanaSinCandado(t);
  const paquete = await prepararCierreHola({
    ...entrada, cierre: calcularCierreLote({ litrosLote: 450, barriles20: 1, barriles30: 1 }),
  });
  const llamadas: string[] = [];
  const a = await enviar(paquete, async () => {
    llamadas.push("A");
    if (llamadas.length === 1) {
      await b.enviarPaqueteAHola(paquete, conexion, token, async () => {
        llamadas.push("B");
        return Response.json({ movement: { id: "mov-B" }, currentStock: 17 });
      });
    }
    return respuesta();
  });
  const [registro] = leerCierresHola();
  assert.deepEqual(llamadas, ["A", "B"]);
  assert.equal(a.enviados, 1);
  assert.deepEqual(registro.operaciones.map((op) => op.estado), ["exito", "exito"]);
  assert.equal(registro.operaciones[1].holaMovimientoId, "mov-B");
  assert.equal(registro.operaciones[1].currentStock, 17);
  assert.ok(registro.enviadoEn);
});

test("401 en la segunda de tres: solo se vuelve a enviar la pendiente", async () => {
  const p = await prepararCierreHola({
    ...entrada, cierre: calcularCierreLote({ litrosLote: 450, barriles20: 1, barriles30: 1, barriles50: 1 }),
  });
  const ids: string[] = [];
  const post: typeof fetch = async (_, init) => {
    ids.push(JSON.parse(String(init?.body)).itemId);
    return respuesta(ids.length === 2 ? 401 : 201);
  };
  await enviar(p, post);
  assert.deepEqual(leerCierresHola()[0].operaciones.map((op) => op.estado), ["exito", "pendiente", "exito"]);
  assert.equal((await enviar(p, post)).enviados, 1);
  assert.deepEqual(ids, [...Object.values(conexion.itemIds), conexion.itemIds["keg-30l"]]);
  const reintentada = leerCierresHola()[0].operaciones[1];
  assert.equal(reintentada.holaNegocioId, conexion.businessId);
  assert.equal(reintentada.holaSeccionId, conexion.sectionId);
});

test("429 queda pendiente y respeta la espera de Retry-After", async () => {
  const p = await prepararCierreHola(entrada);
  const inicio = Date.now();
  await enviar(p, async () => new Response("", { status: 429, headers: { "Retry-After": "120" } }));
  await enviar(p, async () => respuesta());
  assert.equal(primera().estado, "pendiente");
  assert.equal(primera().intentos, 1);
  assert.ok(primera().reintentarDesde! >= inicio + 120_000);
});

for (const status of [400, 403, 404, 503]) {
  test(`HTTP ${status} no se reintenta`, async () => {
    const p = await prepararCierreHola(entrada);
    await enviar(p, async () => Response.json({ code: "INSUFFICIENT_ORIGIN_STOCK" }, { status }));
    await enviar(p, async () => respuesta());
    assert.equal(primera().estado, status === 503 ? "dudosa" : "error");
    assert.equal(primera().intentos, 1);
    if (status === 400) assert.match(primera().ultimoError!, /insuficiente/);
  });
}

test("a los 60 s se aborta y queda dudosa hasta la confirmación manual", async (t) => {
  const p = await prepararCierreHola(entrada);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // Web Locks puede conceder el turno de forma asíncrona. Avanzar el reloj
  // solo una vez que el POST tenga un temporizador y su listener de aborto.
  let abortadaAntes = false;
  await enviar(p, async (_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("timeout")));
    t.mock.timers.tick(59_999);
    abortadaAntes = Boolean(init?.signal?.aborted);
    t.mock.timers.tick(1);
  }));
  assert.equal(abortadaAntes, false);
  await enviar(p, async () => respuesta());
  assert.equal(primera().estado, "dudosa");
  assert.equal(primera().intentos, 1);
  await confirmarOperacionHola(p.loteId, primera().operacionId, false);
  assert.equal(primera().estado, "pendiente");
  await enviar(p, async () => { throw new Error("sin red"); });
  await confirmarOperacionHola(p.loteId, primera().operacionId, true);
  assert.equal(primera().estado, "exito");
});

test("reabrir transforma enviando en dudosa, protege del borrado y del límite de 50", async () => {
  const p = await prepararCierreHola(entrada);
  datos = datos.replace('"pendiente"', '"enviando"');
  await assert.rejects(borrarCierreHola(p.loteId));
  await recuperarCierresHola();
  assert.equal(primera().estado, "dudosa");
  await assert.rejects(borrarCierreHola(p.loteId));
  for (let i = 0; i < 50; i++) await prepararCierreHola(entrada, true);
  assert.equal(leerCierresHola().find((r) => r.loteId === p.loteId)?.operaciones[0].estado, "dudosa");
});

test("v1 solo da por recibidos los cierres con enviadoEn y conserva la identidad al migrar", async () => {
  await prepararCierreHola(entrada);
  const viejo = JSON.parse(datos)[0];
  delete viejo.operaciones;
  viejo.paquete.formato = "paila.produccion.hola.v1";
  delete viejo.paquete.operacionesApiHola[0].operacionId;
  viejo.paquete.operacionesApiHola[0].body.notes = "Paila · anterior";
  datos = JSON.stringify([viejo, { ...viejo, loteId: "otro", enviadoEn: viejo.cerradoEn }]);
  const lista = await recuperarCierresHola();
  assert.deepEqual(lista.map((r) => r.operaciones[0].estado), ["dudosa", "exito"]);
  assert.equal(primera().operacionId, lista[0].operaciones[0].operacionId);
});

const ahora = Date.now();
const desde = new Date(ahora - 1000).toISOString();
const movimiento: MovimientoHola = {
  id: crypto.randomUUID(), itemId: conexion.itemIds["keg-20l"], movementType: "production",
  quantity: "10.000", notes: null, fromSectionId: null, toSectionId: conexion.sectionId,
  actorId: crypto.randomUUID(), createdAt: new Date(ahora).toISOString(),
};

test("milésimas exactas y sentido de la transferencia", () => {
  assert.equal(milesimasHola("10.000"), 10000);
  assert.equal(milesimasHola("-2.5"), -2500);
  for (const q of ["1e3", "abc", "1.1234", "1000000000"]) assert.equal(milesimasHola(q), null);
  const mov = { ...movimiento, movementType: "transfer" as const, fromSectionId: "a", toSectionId: "b" };
  assert.equal(deltaParaSeccion(mov, "a"), -10000);
  assert.equal(deltaParaSeccion(mov, "b"), 10000);
});

function simularConsulta(filas: MovimientoHola[]): ConsultaMovimientosHola {
  const get = (notesPrefix: string, since: string, itemId?: string) => {
    if (!since || !since.endsWith("Z") || !Number.isFinite(Date.parse(since)) ||
        ahora - Date.parse(since) > 90 * 86_400_000 || notesPrefix.length < 8) {
      throw Object.assign(new Error("VALIDATION_ERROR"), { status: 400 });
    }
    const items = filas.filter((m) => m.notes?.startsWith(notesPrefix) &&
      (m.fromSectionId === conexion.sectionId || m.toSectionId === conexion.sectionId) &&
      (!itemId || m.itemId === itemId) && Date.parse(m.createdAt) >= Date.parse(since)
    ).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return { items, nextCursor: null };
  };
  return {
    async buscarPorClave(clave, filtro) {
      return get(`[${clave}]`, filtro.desde, filtro.itemId).items;
    },
  };
}

test("consulta por clave: exige since, espera, vuelve a consultar y detecta duplicados sin reenviar", async () => {
  const p = await prepararCierreHola(entrada);
  const api = p.operacionesApiHola[0];
  const filas: MovimientoHola[] = [];
  const consulta = simularConsulta(filas);
  const clave = `paila:${api.operacionId}`;
  await assert.rejects(consulta.buscarPorClave(clave, { desde: "" }), { status: 400 });
  const revisar = (tiempo: number) => consultarOperacionHola(consulta, api, conexion.sectionId, desde, tiempo);
  assert.equal((await revisar(ahora)).estado, "dudosa");
  assert.equal((await revisar(ahora + VENTANA_HOLA_MS)).estado, "pendiente");
  filas.push({ ...movimiento, notes: api.body.notes });
  assert.equal((await revisar(ahora + VENTANA_HOLA_MS + 1)).estado, "exito");
  filas.push({ ...filas[0], id: crypto.randomUUID() });
  const doble = await revisar(ahora);
  assert.equal(doble.estado, "exito");
  assert.match(doble.aviso!, /duplicado/);
  filas[0].quantity = "1e3";
  assert.equal((await revisar(ahora)).estado, "dudosa");
  assert.equal(primera().intentos, 0);
});

// G2. La copia tiene que conservar el texto original, incluso con JSON anidado.
const roto = '{"paquete": {"cerveza": {"recetaId":"dañada","nombre":"IPA, [prueba]"}}}';

test("el diagnóstico separa registros sin escribir y un daño bloquea las escrituras", async () => {
  const p = await prepararCierreHola(entrada);
  datos = `[${roto},${datos.slice(1)}`;
  const antes = datos;
  const diag = diagnosticarCierresHola();
  assert.equal(diag.validos[0].loteId, p.loteId);
  assert.equal(diag.danados, 1);
  assert.equal(diag.jsonIlegible, false);
  await assert.rejects(prepararCierreHola(entrada, true), /dañado/);
  await assert.rejects(borrarCierreHola(p.loteId), /dañado/);
  let llamadas = 0;
  await enviar(p, async () => { llamadas++; return respuesta(); });
  assert.equal(llamadas, 0);
  assert.equal(datos, antes);
  assert.equal(archivo, null);
});

test("apartar guarda el original y mantiene los cierres válidos", async () => {
  await prepararCierreHola(entrada);
  const antes = datos;
  datos = `[${roto},${datos.slice(1)}`;
  assert.deepEqual(await apartarCierresDanados(), ["dañada"]);
  assert.equal(datos, antes);
  const [copia] = JSON.parse(archivo!);
  assert.equal(copia.crudo, roto);
  assert.ok(Number.isFinite(Date.parse(copia.apartadoEn)));
});

test("otro apartado agrega a la copia anterior", async () => {
  datos = `[${roto}]`;
  await apartarCierresDanados();
  const [primero] = JSON.parse(archivo!);
  datos = "[null]";
  await apartarCierresDanados();
  const copias = JSON.parse(archivo!);
  assert.equal(copias.length, 2);
  assert.deepEqual(copias[0], primero);
  assert.equal(copias[1].crudo, "null");
});

test("si el JSON es ilegible se conserva todo el texto", async () => {
  const texto = '  [{"loteId": 5,\n';
  datos = texto;
  assert.deepEqual(diagnosticarCierresHola(), { validos: [], danados: 1, jsonIlegible: true });
  assert.deepEqual(await apartarCierresDanados(), []);
  assert.equal(JSON.parse(archivo!)[0].crudo, texto);
  assert.equal(datos, "[]");
});

test("si falla la copia de dañados no cambia la clave principal", async () => {
  datos = `[${roto}]`;
  fallaArchivo = true;
  await assert.rejects(apartarCierresDanados(), /copia/);
  assert.equal(datos, `[${roto}]`);
  assert.equal(archivo, null);
});

test("después de apartar se puede enviar el cierre válido", async () => {
  const p = await prepararCierreHola(entrada);
  datos = `[null,${datos.slice(1)}`;
  await apartarCierresDanados();
  assert.equal((await enviar(p, async () => respuesta())).enviados, 1);
  assert.equal(primera().estado, "exito");
});

test("sin candado la reapertura espera 65 s y acepta el éxito tardío del mismo intento", async (t) => {
  const b = otraPestanaSinCandado(t);
  const p = await prepararCierreHola(entrada);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const estados: string[] = [];
  const res = await enviar(p, async () => {
    t.mock.timers.tick(10_000);
    estados.push((await b.recuperarCierresHola())[0].operaciones[0].estado);
    t.mock.timers.tick(60_000);
    estados.push((await b.recuperarCierresHola())[0].operaciones[0].estado);
    return respuesta();
  });
  assert.deepEqual(estados, ["enviando", "dudosa"]);
  assert.equal(res.enviados, 1);
  assert.equal(primera().estado, "exito");
  assert.equal(primera().holaMovimientoId, "mov-1");
});

for (const [valor, espera] of [[" 0 ", 1000], ["999999999", 900_000], [new Date(8.64e15).toUTCString(), 900_000]] as const) {
  test(`429 limita Retry-After ${valor} a ${espera} ms`, async (t) => {
    const p = await prepararCierreHola(entrada);
    const ahora = Date.now();
    t.mock.timers.enable({ apis: ["Date"], now: ahora });
    await enviar(p, async () => new Response("", { status: 429, headers: { "Retry-After": valor } }));
    assert.equal(primera().estado, "pendiente");
    assert.equal(primera().reintentarDesde, ahora + espera);
  });
}

test("la URL de Hola exige HTTPS salvo en loopback y rechaza credenciales, consulta y fragmento", async () => {
  const p = await prepararCierreHola(entrada);
  const urls: string[] = [];
  const enviarA = (apiUrl: string) => enviarPaqueteAHola(p, { ...conexion, apiUrl }, token, async (url) => {
    urls.push(String(url));
    return respuesta();
  });
  // Consulta y fragmento van sobre este equipo: con otro destino se rechazan antes, por no ser local.
  for (const url of ["http://api.x.com", "https://u:p@x", "http://127.0.0.1:9?a=1", "http://127.0.0.1:9#ruta"]) {
    assert.equal((await enviarA(url)).ok, false);
  }
  assert.equal(urls.length, 0);
  assert.equal((await enviarA("http://127.0.0.1:9")).ok, true);
  assert.deepEqual(urls, [`http://127.0.0.1:9${p.operacionesApiHola[0].ruta}`]);
});

test("el POST de inventario conserva el prefijo de la API de Hola con o sin barra final", async () => {
  for (const apiUrl of ["http://127.0.0.1:9/api", "http://127.0.0.1:9/api/"]) {
    const destino = { ...conexion, apiUrl };
    const paquete = await prepararCierreHola({ ...entrada, conexion: destino }, true);
    const urls: string[] = [];
    const res = await enviarPaqueteAHola(paquete, destino, token, async (url) => {
      urls.push(String(url));
      return respuesta();
    });
    assert.equal(res.enviados, 1);
    assert.deepEqual(urls, [
      `http://127.0.0.1:9/api/business/${conexion.businessId}/sections/${conexion.sectionId}/inventory/adjust`,
    ]);
  }
});
