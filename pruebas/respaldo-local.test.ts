/**
 * Copia, restauración y borrado (specs/ola2-indexeddb.md, parte B, prueba 9).
 * Correr con: npx tsx --test pruebas/respaldo-local.test.ts
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { asegurarSinCuenta, nuevaSinCuenta } from "../lib/almacen-cerveceria";
import {
  borrarBache, buscarBachesParecidos, cambiarBache, leerBaches, PosibleDuplicado, registrarBache,
  type BacheLocal, type EntradaBache,
} from "../lib/almacen-baches";
import {
  guardarInsumoPropio, leerCola, leerInsumosPropios, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { crearBaseLocal, transaccion } from "../lib/db/base-local";
import { CLAVE_AJUSTES, CLAVE_SIN_CUENTA } from "../lib/db/tipos-bd";
import {
  borrarBaseIlegible, borrarTodoLocal, copiaConAviso, copiaLocal, idsParaImportar, restaurarLocal,
  resumenParaBorrar, restaurarConAviso, textoRestauracion,
  avisoCopiaSinRecetas, listaTrasFallar, recetasQueQuedan, textoParaBorrar, textoCambioAlBorrar,
} from "../lib/respaldo-local";
import { marcarNombresImportados } from "../lib/brewing/normalizar";
import { recetasIniciales } from "../lib/brewing/receta-nueva";
import type { RecetaCervecera } from "../lib/brewing/types";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";
import { FabricaFalsa } from "./idb-falso";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Contexto = ContextoLocal & { base: BaseEnMemoria };

const insumo = {
  nombre: "Cacao", tipo: "libre", fabricante: "Finca", notas: "tostado", parametros: { a: 1 },
  costoUnitario: "30000", unidadCosto: "kg", moneda: "COP",
} as const;
const entrada: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia", volumenFinalLitros: 110 },
  fechaCoccion: "2026-12-31",
  metricas: { og: 1.054, fg: 1.01, ibuRealAltura: 25, srm: 12 },
};

/** Un equipo con la «sin cuenta» creada. */
async function equipo(): Promise<Contexto> {
  const base = baseEnMemoria();
  const sin = await asegurarSinCuenta(base, "COP");
  return { base, cerveceria: sin };
}

const cuenta = { ...nuevaSinCuenta("COP"), clave: "c-1", id: "c-1", localId: "c-1", nombre: "Cervecería X",
  usuarioId: "usuario-1", correo: "a@b.co", marca: 40, completa: true, epoca: "e1" };
const activar = (base: BaseEnMemoria, activa: string | null) => base.ejecutar(["ajustes"], "readwrite", () =>
  [{ tabla: "ajustes", poner: { clave: CLAVE_AJUSTES, activa, saliendo: false, noSonDe: {} } }]);
async function equipoConCuenta(): Promise<Contexto> {
  const base = baseEnMemoria();
  await base.ejecutar(["cervecerias"], "readwrite", () => [{ tabla: "cervecerias", poner: cuenta }]);
  await activar(base, "c-1");
  return { base, cerveceria: cuenta };
}

/** Lo que pasa por el archivo. */
const archivo = async (base: BaseEnMemoria) => JSON.parse(JSON.stringify((await copiaLocal(base)).copia));

/** Un bache con insumo propio, un cambio y una baja: lo que la app produce hoy. */
async function lleno(ctx: Contexto) {
  const propio = await guardarInsumoPropio(ctx, insumo, "i1");
  const b = await registrarBache(ctx, {
    ...entrada, receta: { ...entrada.receta, ingredientesLibres: [{ nombre: "Cacao", cantidad: 2, unidad: "kg",
      etapa: "maduracion", diaRelativo: 10, insumoPropioLocalId: propio.localId, nota: "x" }] } as any,
  }, "a1");
  await cambiarBache(ctx, b.localId, { notasCata: "rica", ogReal: 1.05 }, "c1");
  const otro = await registrarBache(ctx, { ...entrada, fechaCoccion: "2026-03-01" }, "a2");
  await borrarBache(ctx, otro.localId, "b2");
  return b;
}

/** Como se ven en un archivo: JSON no escribe los `undefined`. El número de la cola lo pone cada base. */
const tablas = (base: BaseEnMemoria) => JSON.parse(JSON.stringify({
  insumos: base.filas("insumos"), baches: base.filas("baches"),
  cola: base.filas("cola").map((f) => ({ ...f, numero: undefined })), cervecerias: base.filas("cervecerias"),
}));

beforeEach(() => {
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new FabricaFalsa() });
});

/* ───────── Ida y vuelta ───────── */

test("ida y vuelta idéntica en un equipo vacío, con todas las recetas de ejemplo; dos veces no duplica", async () => {
  const a = await equipo();
  await lleno(a);
  for (const [i, receta] of RECETAS_EJEMPLO.entries()) {
    await registrarBache(a, { ...entrada, receta: { ...receta, id: `propia-${receta.id}` }, fechaCoccion: `2025-01-${String(i + 1).padStart(2, "0")}`,
      confirmadoDistinto: true, trazas: ["gluten"], trazasNota: "nota" }, `r${i}`);
  }
  const copia = await archivo(a.base);
  const b = await equipo();
  const r = await restaurarLocal(b.base, copia);
  assert.deepEqual(r.descartados, []);
  assert.deepEqual(r.entraron, { baches: 2 + RECETAS_EJEMPLO.length, insumos: 1 });
  assert.equal(r.oculto, false);
  assert.deepEqual(tablas(b.base), tablas(a.base));

  const otra = await restaurarLocal(b.base, copia);
  assert.deepEqual(otra.entraron, { baches: 0, insumos: 0 });
  assert.deepEqual(otra.yaEstaban, { baches: 2 + RECETAS_EJEMPLO.length, insumos: 1 });
  assert.equal(otra.cambiosNoAplicados, 0);
  assert.deepEqual(tablas(b.base), tablas(a.base));
});

test("en un equipo sin nada crea la «sin cuenta»", async () => {
  const a = await equipo();
  await lleno(a);
  const base = baseEnMemoria();
  await restaurarLocal(base, await archivo(a.base));
  assert.equal((base.filas("cervecerias")[0] as any).clave, CLAVE_SIN_CUENTA);
  assert.equal((await leerBaches({ base, cerveceria: a.cerveceria })).length, 1);
});

test("no pisa lo que ya está, y avisa si la copia traía cambios sin subir que el equipo no tiene", async () => {
  const a = await equipo();
  const b = await lleno(a);
  const vieja = await archivo(a.base);
  await cambiarBache(a, b.localId, { notasCata: "nueva" }, "c9");
  const antes = tablas(a.base);
  const igual = await restaurarLocal(a.base, vieja);
  assert.deepEqual(tablas(a.base), antes);
  // La copia vieja no trae nada que el equipo no conozca.
  assert.equal(igual.cambiosNoAplicados, 0);

  const nueva = await archivo(a.base);
  const enOtro = await equipo();
  await restaurarLocal(enOtro.base, vieja);
  const r = await restaurarLocal(enOtro.base, nueva);
  assert.equal(r.cambiosNoAplicados, 1);
  assert.match(textoRestauracion(r).texto, /cambios sin subir/);
  assert.equal((await leerBaches(enOtro, true)).find((x) => x.localId === b.localId)!.notasCata, "rica");
});

/* ───────── Ya está ───────── */

test("copia «sin cuenta» y los baches pasan a una cuenta: al restaurar no duplica", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  for (const tabla of ["insumos", "baches", "cola"] as const) {
    a.base.retocar<any>(tabla, (filas) => filas.forEach((f) => { f.breweryId = "c-1"; }));
  }
  const antes = tablas(a.base);
  const r = await restaurarLocal(a.base, copia);
  assert.deepEqual(r.entraron, { baches: 0, insumos: 0 });
  assert.deepEqual(tablas(a.base), antes);
});

test("copia hecha antes de sincronizar y restaurada después: no duplica, ni por localId ni por id", async () => {
  const a = await equipo();
  const b = await lleno(a);
  const copia = await archivo(a.base);
  a.base.retocar<any>("baches", (filas) => filas.forEach((f) => { f.id = `srv-${f.localId}`; }));
  const antes = tablas(a.base);
  assert.equal((await restaurarLocal(a.base, copia)).entraron.baches, 0);
  assert.deepEqual(tablas(a.base), antes);
  // Tras «es este» el localId del equipo no es el de la copia: se reconoce por el id.
  const sincronizada = await archivo(a.base);
  sincronizada.cerveceria = { ...sincronizada.cerveceria };
  const cta = await equipoConCuenta();
  cta.base.retocar<any>("baches", () => {});
  await cta.base.ejecutar(["baches"], "readwrite", () =>
    [{ tabla: "baches", poner: { ...(a.base.filas("baches")[0] as any), breweryId: "c-1", localId: "otro", id: `srv-${b.localId}` } }]);
  const c = structuredClone(sincronizada);
  c.cerveceria = { ...c.cerveceria, clave: "c-1", id: "c-1", localId: "c-1" };
  for (const fila of [...c.insumos, ...c.baches, ...c.cola]) {
    fila.breweryId = "c-1";
    if (fila.payload?.breweryId) fila.payload.breweryId = "c-1";
  }
  const r = await restaurarLocal(cta.base, c);
  assert.equal(r.yaEstaban.baches, 1);
});

test("huella: un bache que pasó a una cuenta y ya no está no vuelve desde una copia «sin cuenta»", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  const copia = await archivo(a.base);
  a.base.retocar<any>("cola", (filas) => filas.forEach((f) => {
    f.breweryId = "c-1";
    f.sincronizacion = { estado: "sincronizado" };
    f.payload = null;
  }));
  a.base.retocar<any>("baches", (filas) => filas.splice(0));
  const r = await restaurarLocal(a.base, copia);
  assert.deepEqual(r.entraron, { baches: 0, insumos: 0 });
  assert.match(r.descartados[0], /ya es de una cuenta/);
  assert.equal(a.base.filas("baches").length, 0);
});

test("un operacionId repetido, también en absorbidas, descarta solo su registro", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  await registrarBache(a, { ...entrada, fechaCoccion: "2026-03-01" }, "a2");
  const copia = await archivo(a.base);
  for (const usado of ["operacionId", "absorbidas"]) {
    const b = await equipo();
    await registrarBache(b, { ...entrada, fechaCoccion: "2025-05-05" }, usado === "operacionId" ? "a1" : "z");
    if (usado === "absorbidas") b.base.retocar<any>("cola", (f) => { f[0].absorbidas = ["a1"]; });
    const r = await restaurarLocal(b.base, copia);
    assert.equal(r.entraron.baches, 1, usado);
    assert.equal(r.descartados.length, 1, usado);
    assert.match(r.descartados[0], /ya se había usado/);
  }
  // Las absorbidas de la copia también cuentan.
  const conAbsorbida = structuredClone(copia);
  conAbsorbida.cola[0].absorbidas = ["ya"];
  const c = await equipo();
  await registrarBache(c, { ...entrada, fechaCoccion: "2025-05-05" }, "ya");
  assert.equal((await restaurarLocal(c.base, conAbsorbida)).entraron.baches, 1);
});

test("un bache que no está en la nube no entra sin su insumo propio", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  const sin = { ...copia, insumos: [] };
  const b = await equipo();
  const r = await restaurarLocal(b.base, sin);
  assert.equal(r.entraron.baches, 1);   // el otro no usa el insumo
  assert.match(r.descartados[0], /falta un insumo/);
  const nube = structuredClone(sin);
  nube.cerveceria = { ...nube.cerveceria, clave: "c-1", id: "c-1", localId: "c-1" };
  for (const fila of [...nube.baches, ...nube.cola]) {
    fila.breweryId = "c-1";
    if (fila.payload?.breweryId) fila.payload.breweryId = "c-1";
  }
  nube.baches.forEach((x: any, i: number) => { x.id = `srv-${i}`; });
  const c = await equipoConCuenta();
  assert.equal((await restaurarLocal(c.base, nube)).entraron.baches, 2);
});

/* ───────── Cuentas y ocultos ───────── */

test("lo oculto no sale en la copia y se cuenta; el archivo no lleva correo, usuario, marca ni época", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  const sinCuentaLocal = await archivo(a.base);
  await a.base.ejecutar(["cervecerias"], "readwrite", () => [{ tabla: "cervecerias", poner: cuenta }]);
  await activar(a.base, "c-1");
  const enCuenta = { base: a.base, cerveceria: cuenta };
  await registrarBache(enCuenta, { ...entrada, fechaCoccion: "2026-02-02" }, "a2");
  const { copia, ocultos } = await copiaLocal(a.base);
  assert.equal(ocultos, 1);
  assert.equal(copia!.baches.length, 1);
  assert.deepEqual(copia!.cola.map((o) => o.operacionId), ["a2"]);
  const texto = JSON.stringify(copia);
  for (const no of ["a@b.co", "usuario-1", "usuarioId", "correo", "marca", "\"epoca\"", "completa", "numero\""]) {
    assert.ok(!texto.includes(no), no);
  }
  assert.match((await copiaConAviso(a.base)).aviso!, /1 bache oculto/);
  assert.equal((sinCuentaLocal.baches as unknown[]).length, 1);
});

test("restaurar lo de otra cuenta no lo muestra; si trae filas de la nube, marca y completa vuelven a cero", async () => {
  const a = await equipoConCuenta();
  await registrarBache(a, entrada, "a1");
  a.base.retocar<any>("baches", (f) => { f[0].id = "srv-1"; });
  const copia = await archivo(a.base);

  const b = await equipo();
  const r = await restaurarLocal(b.base, copia);
  assert.equal(r.oculto, true);
  assert.equal((await leerBaches(b)).length, 0);
  const fila = b.base.filas<any>("cervecerias").find((c) => c.id === "c-1");
  assert.deepEqual([fila.usuarioId, fila.correo, fila.marca, fila.completa, fila.epoca], [null, null, 0, false, null]);

  // Si la cervecería ya estaba, gana la del equipo, pero hay que volver a bajar todo.
  const c = await equipoConCuenta();
  await restaurarLocal(c.base, copia);
  const suya = c.base.filas<any>("cervecerias")[0];
  assert.deepEqual([suya.nombre, suya.correo, suya.epoca, suya.marca, suya.completa], ["Cervecería X", "a@b.co", "e1", 0, false]);
});

test("un registro «sin cuenta» con id del servidor, o de otra cervecería, no entra", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  const copia = await archivo(a.base);
  const ajena = (x: any) => { for (const fila of [x.baches[0], x.cola[0], x.cola[0].payload]) fila.breweryId = "c-9"; };
  for (const cambio of [(x: any) => { x.baches[0].id = "srv"; }, ajena]) {
    const c = structuredClone(copia);
    cambio(c);
    const b = await equipo();
    const r = await restaurarLocal(b.base, c);
    assert.equal(r.entraron.baches, 0);
    assert.equal(b.base.filas("cola").length, 0);
  }
});

/* ───────── Archivo dañado ───────── */

/** Un valor que ningún campo admite, salvo los que de verdad son objetos libres. */
const MALO = [[1]];

test("cada campo se valida: con uno dañado el registro no entra, ni su cola", async () => {
  const a = await equipo();
  await lleno(a);
  a.base.retocar<any>("baches", (f) => f.forEach((b) => { b.origen = { epoca: "e", revision: "r" }; b.releer = false; }));
  const copia = await archivo(a.base);
  const conLibre = copia.baches.findIndex((b: any) => b.insumos.some((l: any) => l.tipo === "libre"));
  const casos: [string, (c: any) => any][] = [
    ["baches", (c) => c.baches[conLibre]], ["insumos", (c) => c.insumos[0]],
    ["linea", (c) => c.baches[conLibre].insumos[0]], ["cola", (c) => c.cola.find((o: any) => o.operacionId === "c1")],
  ];
  for (const [nombre, fila] of casos) {
    for (const campo of Object.keys(fila(copia))) {
      if (["parametros", "recetaCongelada", "payload", "numero"].includes(campo)) continue;
      if (nombre === "cola" && campo === "localId") continue;   // no se sabe de quién es: abajo
      const c = structuredClone(copia);
      fila(c)[campo] = MALO;
      const b = await equipo();
      await restaurarLocal(b.base, c);
      const bache = b.base.filas<any>("baches").some((x) => x.localId === copia.baches[conLibre].localId);
      const tieneInsumo = b.base.filas("insumos").length;
      assert.equal(nombre === "insumos" ? tieneInsumo : bache ? 1 : 0, 0, `${nombre}.${campo}`);
      assert.ok(!b.base.filas<any>("cola").some((o) => o.localId === fila(copia).localId && nombre !== "linea"),
        `${nombre}.${campo}: quedó su cola`);
    }
  }
});

test("un cambio suelto se avisa, y un bache que no está en la nube no entra sin su alta", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  const suelto = structuredClone(copia);
  suelto.cola.find((o: any) => o.operacionId === "c1").localId = MALO;
  suelto.cola.push(7);
  const b = await equipo();
  const r = await restaurarLocal(b.base, suelto);
  assert.deepEqual([r.entraron.baches, r.cambiosDanados], [2, 2]);
  assert.match(textoRestauracion(r).texto, /2 cambios de la copia están dañados/);

  const sinAlta = structuredClone(copia);
  sinAlta.cola = sinAlta.cola.filter((o: any) => o.operacionId !== "a1");
  const c = await equipo();
  const s = await restaurarLocal(c.base, sinAlta);
  assert.equal(s.entraron.baches, 1);
  assert.match(s.descartados[0], /incompletos/);
});

test("lo que un cambio mandará al servidor también se valida", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  const casos: [string, (p: any) => void][] = [
    ["i1", (p) => { p.nombre = MALO; }], ["a1", (p) => { p.bache.notasCata = MALO; }],
    ["a1", (p) => { p.insumos[0].cantidad = -1; }], ["a1", (p) => { p.de_mas = "x".repeat(1_500_000); }],
    ["c1", (p) => { p.estado = "listo"; }], ["c1", (p) => { p.localId = "otro"; }],
    ["b2", (p) => { p.deletedAt = MALO; }], ["b2", (p) => { p.localId = "otro"; }],
  ];
  for (const [i, [operacion, cambio]] of casos.entries()) {
    const c = structuredClone(copia);
    cambio(c.cola.find((o: any) => o.operacionId === operacion).payload);
    const b = await equipo();
    const r = await restaurarLocal(b.base, c);
    assert.ok(r.descartados.some((d) => /dañados|falta un insumo/.test(d)), `caso ${i}`);
    assert.ok(!b.base.filas<any>("cola").some((o) => o.operacionId === operacion), `caso ${i}`);
  }
});

test("topes y valores fuera de lista no entran; una copia que no es de este formato se rechaza", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  const casos: ((b: any) => void)[] = [
    (b) => { b.notasCata = "x".repeat(20_001); }, (b) => { b.estado = "listo"; },
    (b) => { b.fechaCoccion = "2026-02-30"; }, (b) => { b.moneda = "XXX"; }, (b) => { b.litrosPlanMl = 0; },
    (b) => { b.insumos[0].cantidad = -1; }, (b) => { b.insumos[0].etapa = "otra"; },
    (b) => { b.costoTotal = "mucho"; }, (b) => { b.trazasNota = "x".repeat(301); },
    (b) => { b.recetaCongelada = { x: "x".repeat(500_001) }; },
  ];
  for (const [i, cambio] of casos.entries()) {
    const c = structuredClone(copia);
    cambio(c.baches[0]);
    const b = await equipo();
    assert.equal((await restaurarLocal(b.base, c)).descartados.length, 1, `caso ${i}`);
  }
  for (const mala of [null, 3, {}, { ...copia, version: 2 }, { ...copia, baches: {} }, { ...copia, cola: null },
    { ...copia, cerveceria: { ...copia.cerveceria, id: "c-1" } }]) {
    const b = await equipo();
    await assert.rejects(restaurarLocal(b.base, mala));
    assert.equal(b.base.filas("baches").length, 0);
  }
});

test("el número de la cola no lo decide el archivo, y las claves peligrosas se quitan", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = JSON.parse(JSON.stringify(await archivo(a.base))
    .replace('"parametros":{', '"parametros":{"__proto__":{"x":1},"constructor":{"x":1},'));
  copia.cola.forEach((o: any) => { o.numero = 1; });
  const b = await equipo();
  await guardarInsumoPropio(b, { ...insumo, nombre: "Propio" }, "mio");
  await restaurarLocal(b.base, copia);
  const numeros = b.base.filas<any>("cola").map((o) => o.numero);
  assert.equal(new Set(numeros).size, numeros.length);
  assert.deepEqual((await leerCola(b)).map((o) => o.operacionId), ["mio", "i1", "a1", "c1", "a2", "b2"]);
  const propio = (await leerInsumosPropios(b)).find((i) => i.nombre === "Cacao")!;
  assert.deepEqual(Object.keys(propio.parametros), ["a"]);
});

test("todo entra en una transacción: si falla al escribir la cola, no entra nada", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  const b = await equipo();
  b.base.fallarAlPoner("cola");
  await assert.rejects(restaurarLocal(b.base, copia));
  assert.deepEqual([b.base.filas("baches").length, b.base.filas("insumos").length], [0, 0]);
});

/* ───────── La huella y la copia ───────── */

test("la huella de un registro que ya no está no se exporta", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  await registrarResultado(a, "a1", { estado: "sincronizado" });
  a.base.retocar<any>("baches", (f) => f.splice(0));
  assert.deepEqual((await copiaLocal(a.base)).copia!.cola, []);
});

test("si la base no abre o no responde, la copia avisa qué falta", async () => {
  const fabrica = new FabricaFalsa();
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: fabrica });
  fabrica.fallaAbrir = "UnknownError";
  const rota = await copiaConAviso(crearBaseLocal("x"));
  assert.equal(rota.copia, null);
  assert.match(rota.aviso!, /sin los baches/);
  const colgada = { ejecutar: () => new Promise<void>(() => {}) };
  assert.match((await copiaConAviso(colgada, 20)).aviso!, /sin los baches/);
});

/* ───────── Recetas ───────── */

test("la receta conserva su id si está libre, y un bache repetido de esa receta avisa", async () => {
  const receta = entrada.receta;
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  const b = await equipo();
  await restaurarLocal(b.base, await archivo(a.base));
  const [importada] = idsParaImportar([receta], [], true, 5);
  assert.equal(importada.id, receta.id);
  await assert.rejects(registrarBache(b, { ...entrada, receta: { ...receta, id: importada.id, nombre: "Otro nombre" } }),
    PosibleDuplicado);

  const ids = (lista: { id: string }[]) => lista.map((r) => r.id);
  assert.deepEqual(ids(idsParaImportar([{ id: "x" }, { id: "x" }, { id: "" }], [], true, 5)), ["x", "lote-5-1", "lote-5-2"]);
  assert.deepEqual(ids(idsParaImportar([{ id: "x" }], [{ id: "x" }], true, 5)), ["lote-5-0"]);
  assert.deepEqual(ids(idsParaImportar([{ id: "libre" }], [], false, 5)), ["lote-5-0"]);
});

/* ───────── Borrar todo ───────── */

function almacenDe(inicial: Record<string, string>) {
  const datos = new Map(Object.entries(inicial));
  return {
    datos,
    get length() { return datos.size; },
    key: (i: number) => [...datos.keys()][i] ?? null,
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => { datos.set(k, v); },
    removeItem: (k: string) => { datos.delete(k); },
  };
}
const CLAVES = { taphaus_sesion: "vieja", taphaus_bitacora_recetas_v1: "[]", ajena: "x" };

/** Sin subir, de otra cuenta y sin cuenta. */
const cuentas = async (base: BaseEnMemoria) => {
  const r = await resumenParaBorrar(base);
  return [r.sinSubir, r.deOtraCuenta, r.sinCuenta];
};

test("el resumen cuenta los baches sin subir y los de otra cuenta", async () => {
  const a = await equipo();
  await lleno(a);
  assert.deepEqual(await cuentas(a.base), [2, 0, 0]);
  await a.base.ejecutar(["cervecerias"], "readwrite", () => [{ tabla: "cervecerias", poner: cuenta }]);
  await activar(a.base, "c-1");
  // Los de antes de entrar son «sin cuenta», no de otra cuenta.
  assert.deepEqual(await cuentas(a.base), [2, 0, 2]);
});

test("borrar todo vacía las cinco tablas y quita las claves de la app y la sesión", async () => {
  const a = await equipoConCuenta();
  await lleno(a);
  const almacen = almacenDe(CLAVES);
  await borrarTodoLocal(a.base, almacen);
  for (const tabla of ["insumos", "baches", "cola", "cervecerias", "ajustes"] as const) {
    assert.equal(a.base.filas(tabla).length, 0, tabla);
  }
  assert.deepEqual([...almacen.datos.keys()], ["ajena"]);
});

test("la sesión se quita antes de vaciar; si el vaciado falla no se borra nada y vuelve", async () => {
  const a = await equipo();
  await lleno(a);
  const antes = tablas(a.base);
  const almacen = almacenDe(CLAVES);
  let alVaciar: (string | null)[] = [];
  const rota = {
    ejecutar: () => {
      alVaciar = [almacen.getItem("taphaus_sesion")];
      return Promise.reject(new Error("sin espacio"));
    },
  };
  await assert.rejects(borrarTodoLocal(rota, almacen));
  assert.deepEqual(alVaciar, [null]);
  assert.equal(almacen.getItem("taphaus_sesion"), "vieja");
  assert.equal(almacen.getItem("taphaus_bitacora_recetas_v1"), "[]");
  assert.deepEqual(tablas(a.base), antes);

  const renovada = {
    ejecutar: () => {
      almacen.setItem("taphaus_sesion", "nueva");
      return Promise.reject(new Error("x"));
    },
  };
  await assert.rejects(borrarTodoLocal(renovada, almacen));
  assert.equal(almacen.getItem("taphaus_sesion"), "nueva");
});

test("con la base ilegible y ocupada el borrado queda pendiente; libre, se borra", async () => {
  const fabrica = new FabricaFalsa();
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: fabrica });
  const base = crearBaseLocal("x");
  await transaccion(base, ["cola"], "readonly", () => {});
  const ocupada = fabrica.conexion("x");
  ocupada.onversionchange = () => {};
  const almacen = almacenDe(CLAVES);
  const cerrada = { cerrar: async () => {} };
  assert.equal(await borrarBaseIlegible(cerrada, almacen, "x"), "pendiente");
  assert.deepEqual([...almacen.datos.keys()], ["ajena"]);
  ocupada.close();
  assert.equal(await borrarBaseIlegible(cerrada, almacenDe(CLAVES), "libre"), "borrada");
});

/* ───────── Ajuste del Gate ───────── */

test("una operación del archivo no puede apuntar a otro bache", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  const casos: [string, (o: any) => void][] = [
    ["a1", (o) => { o.payload.bache.localId = "de-otro"; }],
    ["a1", (o) => { o.payload.operacionId = "de-otra"; }],
    ["a1", (o) => { o.accion = "alta"; o.payload = structuredClone(copia.baches.find((x: any) => x.localId === o.localId)); }],
    ["c1", (o) => { o.payload.id = "de-otro"; }],
    ["b2", (o) => { o.payload.id = "de-otro"; }],
    ["i1", (o) => { o.accion = "rpc"; }],
  ];
  for (const [i, [operacion, cambio]] of casos.entries()) {
    const c = structuredClone(copia);
    cambio(c.cola.find((o: any) => o.operacionId === operacion));
    const b = await equipo();
    const r = await restaurarLocal(b.base, c);
    assert.ok(r.descartados.some((d) => /dañados/.test(d)), `caso ${i}`);
    assert.ok(!b.base.filas<any>("cola").some((o) => o.operacionId === operacion), `caso ${i}`);
  }
});

test("un cambio encolado antes de que el alta tuviera id sigue entrando", async () => {
  const a = await equipoConCuenta();
  const b = await registrarBache(a, entrada, "a1");
  await cambiarBache(a, b.localId, { notasCata: "antes de subir" }, "c1");
  await registrarResultado(a, "a1", { estado: "sincronizado" });
  a.base.retocar<any>("baches", (f) => { f[0].id = "srv-1"; });
  await cambiarBache(a, b.localId, { notasCata: "después" }, "c2");
  await borrarBache(a, b.localId, "b1");
  const nuevo = await equipoConCuenta();
  const r = await restaurarLocal(nuevo.base, await archivo(a.base));
  assert.deepEqual([r.descartados, r.entraron.baches], [[], 1]);
  assert.equal(nuevo.base.filas("cola").length, 3);
});

test("el id de una receta del archivo solo se conserva si cabe y no es peligroso", () => {
  for (const id of ["x".repeat(101), "__proto__", "constructor"]) {
    assert.equal(idsParaImportar([{ id }], [], true, 7)[0].id, "lote-7-0", id.slice(0, 20));
  }
  assert.equal(idsParaImportar([{ id: "x".repeat(100) }], [], true, 7)[0].id, "x".repeat(100));
});

/** Una fábrica a medida: los pedidos solo contestan lo que se les diga. */
const fabricaQue = (deleteDatabase: () => unknown) =>
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: { open: () => ({}), deleteDatabase } });

test("con una base que no contesta, borrar todo no se cuelga: queda pendiente", { timeout: 3000 }, async () => {
  fabricaQue(() => ({}));
  const base = crearBaseLocal("x");
  void base.ejecutar(["cola"], "readonly", () => []).catch(() => {});
  const almacen = almacenDe(CLAVES);
  assert.equal(await borrarBaseIlegible(base, almacen, "x", 20), "pendiente");
  assert.deepEqual([...almacen.datos.keys()], ["ajena"]);
});

test("si borrar la base falla, la sesión vuelve y no se quita nada", async () => {
  fabricaQue(() => {
    const pedido: { error?: Error; onerror?: () => void } = {};
    queueMicrotask(() => { pedido.error = new Error("no"); pedido.onerror!(); });
    return pedido;
  });
  const almacen = almacenDe(CLAVES);
  await assert.rejects(borrarBaseIlegible({ cerrar: async () => {} }, almacen, "x", 20));
  assert.deepEqual(Object.fromEntries(almacen.datos), CLAVES);
});

test("una restauración lenta no se anuncia como fallida; un fallo sí", async () => {
  const a = await equipo();
  await lleno(a);
  const copia = await archivo(a.base);
  const lenta = await restaurarConAviso({ ejecutar: () => new Promise<void>(() => {}) }, copia, 20);
  assert.match(lenta.texto, /tardando demasiado.*antes de repetir/);
  assert.equal(lenta.alerta, true);
  const rota = await restaurarConAviso({ ejecutar: () => Promise.reject(new Error("x")) }, copia, 20);
  assert.equal(rota.texto, "Los baches de la copia no se pudieron restaurar.");
  assert.equal(rota.alerta, true);
  const bien = await restaurarConAviso((await equipo()).base, copia);
  assert.match(bien.texto, /Entraron 2 baches/);
  assert.equal(bien.alerta, false);
});

test("lo «sin cuenta» que entra con una cuenta abierta se verá al salir de ella", async () => {
  const a = await equipo();
  await lleno(a);
  const r = await restaurarLocal((await equipoConCuenta()).base, await archivo(a.base));
  assert.deepEqual([r.oculto, r.sinCuenta], [true, true]);
  const { texto } = textoRestauracion(r);
  assert.match(texto, /se verá al salir de la cuenta/);
  assert.doesNotMatch(texto, /no está abierta/);
});

/* ───────── Segundo ajuste (revisiones/ola2-respaldo-lupa-claude.md) ───────── */

/** Lo mismo que hace «Importar» con las recetas de una copia. */
function importar(enElEquipo: RecetaCervecera[], recetas: RecetaCervecera[], almacenLocal: unknown) {
  const quedan = recetasQueQuedan(enElEquipo, almacenLocal);
  const conId = idsParaImportar(recetas, quedan, almacenLocal !== undefined, 5)
    .map((r) => ({ ...r, actualizadaEn: "2026-12-22T10:00:00Z" }));
  const { recetas: importadas } = marcarNombresImportados(conId, quedan);
  return { quedan, importadas, lista: [...importadas, ...quedan] };
}

test("en un equipo nuevo la primera receta conserva su id y repetir su bache avisa", async () => {
  const mia = { ...recetasIniciales()[0], nombre: "Mi IPA", volumenFinalLitros: 110, actualizadaEn: "2026-12-20T10:00:00Z" };
  const a = await equipo();
  // La receta inicial ya no registra baches: se le pone su id a uno registrado, como el de un equipo anterior.
  await registrarBache(a, { ...entrada, receta: { ...mia, id: "antes" } }, "a1");
  a.base.retocar<BacheLocal>("baches", (f) => { f[0].recipeLocalId = mia.id; });
  const copia = await archivo(a.base);
  const b = await equipo();
  await restaurarLocal(b.base, copia);
  const { lista, importadas } = importar(recetasIniciales(), [mia], copia);
  assert.deepEqual(lista.map((r) => [r.id, r.nombre]), [[mia.id, "Mi IPA"]]);
  const parecidos = await buscarBachesParecidos(b, {
    recipeLocalId: importadas[0].id, nombreReceta: "otro nombre", fechaCoccion: entrada.fechaCoccion, litrosPlanMl: 110_000,
  });
  assert.equal(parecidos.length, 1);
});

test("la receta inicial editada, o una copia sin baches, quedan como hoy", () => {
  const [inicial] = recetasIniciales();
  const editada = { ...inicial, nombre: "Stout de B", actualizadaEn: "2026-12-21T10:00:00Z" };
  const conBaches = { baches: [{}] };
  assert.deepEqual(recetasQueQuedan([inicial, RECETAS_EJEMPLO[0]], conBaches), [RECETAS_EJEMPLO[0]]);
  assert.deepEqual(recetasQueQuedan([editada], conBaches), [editada]);
  for (const sin of [undefined, null, {}, { baches: [] }, { baches: "no" }]) {
    assert.deepEqual(recetasQueQuedan([inicial], sin), [inicial]);
  }
  assert.equal(importar([editada], [inicial], conBaches).importadas[0].id, "lote-5-0");
});

test("si no se puede guardar, vuelve la lista de antes, con la inicial en su sitio", () => {
  const [inicial] = recetasIniciales();
  const mia = { ...inicial, nombre: "Mi IPA", actualizadaEn: "2026-12-20T10:00:00Z" };
  for (const antes of [[inicial], [RECETAS_EJEMPLO[0], inicial, RECETAS_EJEMPLO[1]]]) {
    const { lista, importadas } = importar(antes, [mia], { baches: [{}] });
    assert.deepEqual(listaTrasFallar(antes, lista, importadas), antes);
  }
  // Lo que llegó de otra pestaña mientras tanto se queda.
  const { lista, importadas } = importar([inicial], [mia], { baches: [{}] });
  assert.deepEqual(listaTrasFallar([inicial], [RECETAS_EJEMPLO[0], ...lista], importadas), [inicial, RECETAS_EJEMPLO[0]]);
});

test("un bache no acepta textos más largos que los de la base, contados por caracteres", async () => {
  const ctx = await equipo();
  let n = 0;
  const registrar = (cambios: object) => registrarBache(ctx,
    { ...entrada, receta: { ...entrada.receta, ...cambios }, confirmadoDistinto: true }, `t${n++}`);
  for (const [campo, max, que] of [
    ["nombre", 200, /nombre de la receta.*200/], ["estiloNombre", 120, /nombre del estilo.*120/],
    ["estiloId", 80, /identificador del estilo.*80/],
  ] as const) {
    const guardado = await registrar({ [campo]: "🍺".repeat(max) });
    assert.equal(Array.from(String(guardado[campo === "nombre" ? "nombreReceta" : campo])).length, max);
    const antes = tablas(ctx.base);
    await assert.rejects(registrar({ [campo]: "x".repeat(max + 1) }), que);
    assert.deepEqual(tablas(ctx.base), antes);
  }
});

test("sin id y con el alta ya cerrada no entra: no subiría nunca, y el aviso lo dice", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  const copia = await archivo(a.base);
  Object.assign(copia.cola[0], { sincronizacion: { estado: "sincronizado" }, payload: null });
  const b = await equipo();
  const r = await restaurarLocal(b.base, copia);
  assert.equal(r.entraron.baches, 0);
  assert.match(r.descartados[0], /ya subió.*identificador/);
  assert.equal(b.base.filas("cola").length, 0);
});

test("una operación que no quedó con ningún registro se cuenta, aunque tenga otra entidad", async () => {
  const a = await equipo();
  const bache = await registrarBache(a, entrada, "a1");
  await cambiarBache(a, bache.localId, { notasCata: "Rica" }, "c1");
  const copia = await archivo(a.base);
  copia.cola[1].entidad = "insumo_propio";
  const r = await restaurarLocal((await equipo()).base, copia);
  assert.equal(r.cambiosDanados, 1);
  assert.equal(textoRestauracion(r).alerta, true);
});

test("lo «sin cuenta» no se llama «de otra cuenta» al copiar ni al borrar", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  await a.base.ejecutar(["cervecerias"], "readwrite", () => [{ tabla: "cervecerias", poner: cuenta }]);
  await activar(a.base, "c-1");
  assert.equal((await copiaConAviso(a.base)).aviso, "La copia no lleva 1 bache oculto guardado sin cuenta.");
  assert.match(textoParaBorrar(await resumenParaBorrar(a.base))!, /1 guardado sin cuenta no sale en la copia/);
  assert.doesNotMatch(textoParaBorrar(await resumenParaBorrar(a.base))!, /otra cuenta/);
  // Uno de cada: la cuenta X y la «sin cuenta», con la cuenta Y abierta.
  await registrarBache({ base: a.base, cerveceria: cuenta }, { ...entrada, fechaCoccion: "2026-02-02" }, "a2");
  const otra = { ...cuenta, clave: "c-2", id: "c-2", localId: "c-2" };
  await a.base.ejecutar(["cervecerias"], "readwrite", () => [{ tabla: "cervecerias", poner: otra }]);
  await activar(a.base, "c-2");
  assert.equal((await copiaConAviso(a.base)).aviso,
    "La copia no lleva 1 bache oculto de otra cuenta ni 1 bache oculto guardado sin cuenta.");
  assert.match(textoParaBorrar(await resumenParaBorrar(a.base))!,
    /1 de otra cuenta y 1 guardado sin cuenta no salen en la copia/);
  assert.equal(textoParaBorrar({ sinSubir: 0, deOtraCuenta: 0, sinCuenta: 0, soloAqui: 0, mostrado: "" }), null);
});

test("una copia con baches y sin recetas lo dice", () => {
  const aviso = avisoCopiaSinRecetas({ texto: "Entraron 1 bache.", detalle: ["x"] });
  assert.deepEqual(aviso, {
    tono: "alerta", texto: "Entraron 1 bache. La copia no traía recetas que se puedan leer.", detalle: ["x"],
  });
});

test("un bache sin subir no entra apuntando a un insumo de otra cervecería", async () => {
  const a = await equipo();
  const conInsumo = await lleno(a);
  const copia = await archivo(a.base);
  const b = await equipo();
  b.base.retocar<any>("insumos", (f) => { f.push({ ...copia.insumos[0], breweryId: "c-9", id: "srv" }); });
  await restaurarLocal(b.base, copia);
  // El otro bache, que no usa el insumo, sí entra.
  assert.deepEqual(b.base.filas<any>("baches").map((x) => x.localId === conInsumo.localId), [false]);
});

test("si el bache ya bajó de la nube a la cuenta, la copia vieja «sin cuenta» no lo duplica", async () => {
  const a = await equipo();
  await registrarBache(a, entrada, "a1");
  const copia = await archivo(a.base);
  const b = await equipoConCuenta();
  b.base.retocar<any>("baches", (f) => {
    f.push({ ...copia.baches[0], breweryId: "c-1", id: "srv-1", origen: { epoca: null, revision: "r1" } });
  });
  await restaurarLocal(b.base, copia);
  assert.equal(b.base.filas("baches").length, 1);
});

/* ───────── Lo confirmado es lo que se borra (spec ola2-7a §4) ───────── */

const borrable = async (base: BaseEnMemoria) => (await resumenParaBorrar(base)).mostrado;

test("un bache guardado en otra pestaña entre los dos toques no se pierde", async () => {
  const a = await equipoConCuenta();
  const almacen = almacenDe(CLAVES);
  const mostrado = await borrable(a.base);
  await registrarBache(a, entrada, "nuevo");
  const nuevo = await borrarTodoLocal(a.base, almacen, mostrado);
  assert.equal(nuevo?.sinSubir, 1);
  assert.equal(a.base.filas("baches").length, 1);
  assert.equal(a.base.filas("cola").length, 1);
  assert.deepEqual([...almacen.datos.keys()].sort(), Object.keys(CLAVES).sort(), "la sesión vuelve");
  // Confirmado con el aviso nuevo, sí se borra.
  assert.equal(await borrarTodoLocal(a.base, almacen, nuevo.mostrado), null);
  assert.equal(a.base.filas("baches").length, 0);
});

test("un cambio a un bache por subir, o de cuenta activa, también detiene el borrado", async () => {
  const a = await equipo();
  const b = await registrarBache(a, entrada, "alta");
  let mostrado = await borrable(a.base);
  await cambiarBache(a, b.localId, { notasCata: "otra nota" }, "cambio");
  assert.notEqual(await borrarTodoLocal(a.base, almacenDe(CLAVES), mostrado), null);
  mostrado = await borrable(a.base);
  await a.base.ejecutar(["cervecerias"], "readwrite", () => [{ tabla: "cervecerias", poner: cuenta }]);
  await activar(a.base, "c-1");
  assert.notEqual(await borrarTodoLocal(a.base, almacenDe(CLAVES), mostrado), null);
  assert.equal(a.base.filas("baches").length, 1);
});

test("la posible única copia se cuenta, aunque esté oculta, y no dos veces", async () => {
  const a = await equipoConCuenta();
  await registrarBache(a, entrada, "alta");
  const con = async (cambio: object) => {
    a.base.retocar<BacheLocal>("baches", (f) => { Object.assign(f[0], cambio); });
    return resumenParaBorrar(a.base);
  };
  // Con algo por subir ya está en «sin subir».
  assert.deepEqual([(await con({ id: "srv-1" })).sinSubir, (await con({})).soloAqui], [1, 0]);
  a.base.retocar("cola", (f) => { f.length = 0; });
  const solo = async (cambio: object) => (await con(cambio)).soloAqui;
  const origen = { epoca: "e1", revision: "r-1" };
  assert.equal(await solo({ origen }), 0);
  // Si entre los dos toques pasa a poder ser la única copia, tampoco se borra.
  const mostrado = await borrable(a.base);
  await con({ origen: undefined });
  assert.equal((await borrarTodoLocal(a.base, almacenDe(CLAVES), mostrado))?.soloAqui, 1);
  assert.equal(await solo({ origen: undefined }), 1);
  assert.equal(await solo({ origen: { epoca: "e1" } }), 1);
  assert.equal(await solo({ origen: { epoca: "e0", revision: "r-1" } }), 1);
  assert.equal(await solo({ deletedAt: "2026-12-23" }), 0);
  assert.equal(await solo({ deletedAt: null, id: "" }), 0);
  await activar(a.base, null);
  assert.equal(await solo({ id: "srv-1" }), 1, "de otra cuenta también");
});

test("el aviso de la posible única copia", () => {
  const nada = { sinSubir: 0, deOtraCuenta: 0, sinCuenta: 0, soloAqui: 0, mostrado: "" };
  assert.equal(textoParaBorrar(nada), null);
  assert.equal(textoParaBorrar({ ...nada, soloAqui: 1 }),
    "1 bache puede estar solo en este equipo. Antes de borrar puedes bajar la copia con «Exportar todo».");
  assert.equal(textoParaBorrar({ ...nada, sinSubir: 1, soloAqui: 2 }),
    "Hay 1 bache que no ha subido. 2 baches pueden estar solo en este equipo." +
    " Antes de borrar puedes bajar la copia con «Exportar todo».");
  assert.equal(textoCambioAlBorrar(nada), "Algo cambió mientras confirmabas: no se borró nada. Toca otra vez para borrar.");
  assert.match(textoCambioAlBorrar({ ...nada, soloAqui: 1 }), /nada\. 1 bache puede .* Toca otra vez para borrar\.$/);
});

test("borrar todo quita también el correo de quien esperaba un código, y solo si borra", async () => {
  const pestana = () => almacenDe({ taphaus_sesion_espera: "{\"correo\":\"ana@ejemplo.co\"}", ajena: "1" });
  const a = await equipoConCuenta();
  await lleno(a);
  const sigue = pestana();
  assert.ok(await borrarTodoLocal(a.base, almacenDe(CLAVES), "lo que ya no es", sigue));
  assert.equal(sigue.datos.size, 2, "no borró: se queda");
  const limpia = pestana();
  await borrarTodoLocal(a.base, almacenDe(CLAVES), undefined, limpia);
  assert.deepEqual([...limpia.datos.keys()], ["ajena"]);
  const rota = pestana();
  await borrarBaseIlegible({ cerrar: async () => {} }, almacenDe(CLAVES), "x", 10, rota);
  assert.deepEqual([...rota.datos.keys()], ["ajena"]);
});
