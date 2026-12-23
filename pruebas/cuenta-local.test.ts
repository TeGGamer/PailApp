/**
 * Entrar y salir de una cuenta en el equipo (spec `ola2-cliente-nube` 5b; contrato §2 y §7).
 * Correr con: npx tsx --test pruebas/cuenta-local.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { borrarBache, cambiarBache, registrarBache, leerBaches, type BacheLocal, type EntradaBache } from "../lib/almacen-baches";
import { asegurarSinCuenta, CambioDeCuenta, leerCerveceriaVisible } from "../lib/almacen-cerveceria";
import {
  guardarInsumoPropio, leerCola, leerInsumosPropios, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  activar, bachesPorPreguntar, guardarCerveceria, pasarSinCuenta, queQuedoAMedias, responderNoSon,
  salirLocal, terminarSalida,
} from "../lib/cuenta-local";
import type { AjustesLocales, CerveceriaLocal, EstadoSincronizacion, OperacionCola } from "../lib/db/tipos-bd";
import type { FilaCerveceria } from "../lib/nube/respuestas";
import { copiaLocal, restaurarLocal } from "../lib/respaldo-local";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";

const ANA = { id: "u-a", correo: "ana@ejemplo.co" };
const BETO = { id: "u-b", correo: "beto@ejemplo.co" };
const fila = (id: string, cambios: Partial<FilaCerveceria> = {}): FilaCerveceria => ({
  id, local_id: "principal", nombre: `Cervecería ${id}`, pais: "CO", zona_horaria: "America/Bogota",
  moneda: "COP", altitud_metros: 0, umbral_merma_pct: 10, creado_por: "u", fundada_en: null,
  archivada_en: null, creado_en: "", updated_at: "", ...cambios,
});

const sinCuenta = (base: BaseEnMemoria): ContextoLocal =>
  ({ base, cerveceria: { id: "", localId: "sin-cuenta", moneda: "COP" } });
const de = (base: BaseEnMemoria, id: string): ContextoLocal =>
  ({ base, cerveceria: { id, localId: id, moneda: "COP" } });

let dia = 0;
/** Cada bache en una fecha distinta, para que no salte «posible duplicado». */
const entrada = (): EntradaBache => ({
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia" },
  fechaCoccion: new Date(Date.UTC(2026, 0, 1) + 5 * 86_400_000 * ++dia).toISOString().slice(0, 10),
  metricas: { og: 1.05, fg: 1.01, ibuRealAltura: 25, srm: 12 },
});
const cacao = {
  nombre: "Cacao", tipo: "libre" as const, fabricante: null, notas: "", parametros: {},
  costoUnitario: null, unidadCosto: "kg" as const, moneda: "COP" as const,
};

async function entrar(base: BaseEnMemoria, id: string, usuario = ANA) {
  await guardarCerveceria(base, fila(id), usuario);
  await activar(base, id, usuario.id);
  return de(base, id);
}
async function baches(base: BaseEnMemoria, cuantos: number) {
  await asegurarSinCuenta(base, "COP");
  const lista: BacheLocal[] = [];
  for (let i = 0; i < cuantos; i++) lista.push(await registrarBache(sinCuenta(base), entrada()));
  return lista;
}
const ids = (lista: { localId: string }[]) => lista.map((b) => b.localId).sort();
const foto = (base: BaseEnMemoria) => JSON.stringify((["insumos", "baches", "cola", "cervecerias", "ajustes"] as const)
  .map((t) => base.filas(t)));
const ajustes = (base: BaseEnMemoria) => base.filas<AjustesLocales>("ajustes")[0];
const cuentas = (base: BaseEnMemoria) => base.filas<CerveceriaLocal>("cervecerias").filter((c) => c.id !== "");

/** Deja un registro como lo dejará la sincronización: con id, con origen y sin nada por enviar. */
function subido(base: BaseEnMemoria, tabla: "baches" | "insumos", localId: string, epoca: string | null) {
  base.retocar<BacheLocal>(tabla, (filas) => {
    for (const f of filas) if (f.localId === localId) Object.assign(f, { id: `s-${localId}`, origen: { epoca, revision: "r" } });
  });
  base.retocar<OperacionCola>("cola", (filas) => {
    for (const o of filas) if (o.localId === localId) Object.assign(o, { sincronizacion: { estado: "sincronizado" }, payload: null });
  });
}
const conEpoca = (base: BaseEnMemoria, clave: string, epoca: string | null) =>
  base.retocar<CerveceriaLocal>("cervecerias", (filas) => {
    for (const c of filas) if (c.clave === clave) Object.assign(c, { epoca, marca: 9, completa: true });
  });

/* ───────── Guardar la cervecería ───────── */

test("la cervecería nueva usa el id del servidor como clave y localId", async () => {
  const base = baseEnMemoria();
  const guardada = await guardarCerveceria(base, fila("c-a", { archivada_en: "2026-01-01" }), ANA);
  assert.deepEqual(guardada, {
    clave: "c-a", id: "c-a", localId: "c-a", nombre: "Cervecería c-a", pais: "CO", zonaHoraria: "America/Bogota",
    moneda: "COP", archivadaEn: "2026-01-01", usuarioId: "u-a", correo: "ana@ejemplo.co",
    marca: 0, epoca: null, completa: false,
  });
  assert.deepEqual(cuentas(base), [guardada]);
  assert.equal(base.filas("ajustes").length, 0);
});

test("la restaurada se refresca y se completa; lo que ya bajó no se toca, y no se duplica", async () => {
  const base = baseEnMemoria();
  await guardarCerveceria(base, fila("c-a"), ANA);
  base.retocar<CerveceriaLocal>("cervecerias", (f) =>
    Object.assign(f[0], { usuarioId: null, correo: null, nombre: "vieja", marca: 7, epoca: "e1", completa: true }));
  const nueva = fila("c-a", { nombre: "Nueva", pais: "MX", zona_horaria: "America/Mexico_City", moneda: "MXN", archivada_en: "x" });
  const r = await guardarCerveceria(base, nueva, ANA);
  assert.deepEqual(
    [r.nombre, r.pais, r.zonaHoraria, r.moneda, r.archivadaEn, r.usuarioId, r.correo, r.marca, r.epoca, r.completa],
    ["Nueva", "MX", "America/Mexico_City", "MXN", "x", "u-a", ANA.correo, 7, "e1", true]
  );
  // Un correo que ya estaba no se pisa.
  assert.equal((await guardarCerveceria(base, nueva, { id: "u-a", correo: "otro@ejemplo.co" })).correo, ANA.correo);
  assert.equal(cuentas(base).length, 1);
});

test("la de otro usuario da error y no cambia nada", async () => {
  const base = baseEnMemoria();
  await guardarCerveceria(base, fila("c-a"), ANA);
  const antes = foto(base);
  await assert.rejects(() => guardarCerveceria(base, fila("c-a", { nombre: "z" }), BETO), /otro usuario/);
  assert.equal(foto(base), antes);
});

test("una fila que la restauración no aceptaría no se guarda, ni nueva ni encima de otra", async () => {
  const malas: Partial<Record<keyof FilaCerveceria, unknown>>[] = [
    { pais: undefined }, { zona_horaria: undefined }, { archivada_en: undefined }, { moneda: "BRL" },
  ];
  const base = baseEnMemoria();
  for (const yaEstaba of [false, true]) {
    if (yaEstaba) await guardarCerveceria(base, fila("c-a"), ANA);
    const antes = foto(base);
    for (const cambio of malas) {
      await assert.rejects(
        () => guardarCerveceria(base, fila("c-a", cambio as Partial<FilaCerveceria>), ANA), /incompleta/,
        Object.keys(cambio)[0]
      );
    }
    assert.equal(foto(base), antes);
  }
});

test("no se guarda una cervecería sin id, sin usuario o con la clave de «sin cuenta»", async () => {
  const base = baseEnMemoria();
  for (const id of ["", "sin-cuenta"]) await assert.rejects(() => guardarCerveceria(base, fila(id), ANA), /incompleta/);
  await assert.rejects(() => guardarCerveceria(base, fila("c-a"), { id: "", correo: "a@b.co" }), /identificar/);
  assert.equal(base.filas("cervecerias").length, 0);
});

/* ───────── La pregunta ───────── */

test("se pregunta por los baches activos «sin cuenta», y por ningún otro", async () => {
  const base = baseEnMemoria();
  assert.deepEqual(await bachesPorPreguntar(base, "c-a"), []);
  const [a, b, baja] = await baches(base, 3);
  await borrarBache(sinCuenta(base), baja.localId);
  assert.deepEqual(ids(await bachesPorPreguntar(base, "c-a")), ids([a, b]));
  await entrar(base, "c-b", BETO);
  await registrarBache(de(base, "c-b"), entrada());
  assert.deepEqual(ids(await bachesPorPreguntar(base, "c-a")), ids([a, b]));
});

test("«no son de aquí»: no se repite, salvo un bache nuevo o desde Cuenta; es por cervecería", async () => {
  const base = baseEnMemoria();
  const [a] = await baches(base, 1);
  await guardarCerveceria(base, fila("c-a"), ANA);
  const antes = foto(base);
  await responderNoSon(base, "c-a", [a.localId]);
  assert.deepEqual(ajustes(base).noSonDe, { "c-a": [a.localId] });
  assert.equal(JSON.stringify(JSON.parse(foto(base)).slice(0, 4)), JSON.stringify(JSON.parse(antes).slice(0, 4)));
  assert.deepEqual(await bachesPorPreguntar(base, "c-a"), []);
  assert.deepEqual(ids(await bachesPorPreguntar(base, "c-a", true)), [a.localId]);
  assert.deepEqual(ids(await bachesPorPreguntar(base, "c-b")), [a.localId]);
  const [nuevo] = await baches(base, 1);
  assert.deepEqual(ids(await bachesPorPreguntar(base, "c-a")), ids([a, nuevo]));
  await responderNoSon(base, "c-a", [nuevo.localId]);
  await responderNoSon(base, "c-b", [a.localId]);
  assert.deepEqual(ajustes(base).noSonDe["c-a"], [a.localId, nuevo.localId]);
  assert.deepEqual(await bachesPorPreguntar(base, "c-a"), []);
});

/* ───────── Pasar lo «sin cuenta» ───────── */

test("«sí»: pasa todo, también las bajas y los insumos, con su cola en orden y cada payload", async () => {
  const base = baseEnMemoria();
  await asegurarSinCuenta(base, "COP");
  await guardarInsumoPropio(sinCuenta(base), cacao, "insumo");
  const [a, baja] = await baches(base, 2);
  await cambiarBache(sinCuenta(base), a.localId, { notasCata: "seca" }, "cambio");
  await borrarBache(sinCuenta(base), baja.localId, "baja");
  await registrarResultado(sinCuenta(base), "insumo", { estado: "sincronizado" });   // payload null
  await guardarCerveceria(base, fila("c-a", { moneda: "MXN" }), ANA);
  const colaAntes = base.filas<OperacionCola>("cola");

  assert.deepEqual(await pasarSinCuenta(base, "c-a", [a.localId], "u-a"), { movidos: true, quedaron: [] });
  assert.equal(ajustes(base).activa, "c-a");
  for (const tabla of ["insumos", "baches", "cola"] as const) {
    for (const f of base.filas(tabla)) assert.equal(f.breweryId, "c-a", tabla);
  }
  const cola = base.filas<OperacionCola>("cola");
  assert.deepEqual(cola.map((o) => [o.operacionId, o.localId]), colaAntes.map((o) => [o.operacionId, o.localId]));
  for (const o of cola) if (o.payload) assert.equal((o.payload as { breweryId: string }).breweryId, "c-a", o.operacionId);
  assert.equal(base.filas<BacheLocal>("baches").length, 2);
  for (const b of base.filas<BacheLocal>("baches")) assert.equal(b.moneda, "COP");
});

test("si la lista cambió desde la pregunta, no se mueve nada y vuelve la de ahora", async () => {
  const base = baseEnMemoria();
  const [a, b] = await baches(base, 2);
  await guardarCerveceria(base, fila("c-a"), ANA);
  // Otra pestaña agrega uno entre la pregunta y el «sí».
  const c = (await baches(base, 1))[0];
  const antes = foto(base);
  for (const mostrados of [[a.localId, b.localId], [a.localId, b.localId, "otro"], [a.localId, b.localId, c.localId, "x"]]) {
    const r = await pasarSinCuenta(base, "c-a", mostrados, "u-a");
    assert.equal(r.movidos, false);
    assert.deepEqual(!r.movidos && ids(r.baches), ids([a, b, c]));
  }
  assert.equal(foto(base), antes);
});

test("lo que la cervecería ya tiene, como registro o como huella, se queda «sin cuenta»", async () => {
  const base = baseEnMemoria();
  await asegurarSinCuenta(base, "COP");
  const insumo = await guardarInsumoPropio(sinCuenta(base), cacao);
  const [repetido, conHuella, libre] = await baches(base, 3);
  await guardarCerveceria(base, fila("c-a"), ANA);
  base.retocar<BacheLocal>("baches", (f) => f.push({ ...repetido, breweryId: "c-a", notasCata: "la de la cuenta" }));
  base.retocar<BacheLocal>("insumos", (f) => f.push({ ...(f[0]), breweryId: "c-a" }));
  base.retocar<OperacionCola>("cola", (f) => f.push({
    ...f.find((o) => o.localId === conHuella.localId)!, breweryId: "c-a", operacionId: "huella",
    sincronizacion: { estado: "sincronizado" }, payload: null, numero: 99,
  } as OperacionCola));

  const r = await pasarSinCuenta(base, "c-a", ids([repetido, conHuella, libre]), "u-a");
  assert.equal(ajustes(base).activa, "c-a");
  assert.deepEqual(r.movidos && r.quedaron.sort(), [insumo.localId, repetido.localId, conHuella.localId].sort());
  const donde = (localId: string) => base.filas<BacheLocal>("baches")
    .filter((b) => b.localId === localId).map((b) => [b.breweryId, b.notasCata]);
  assert.deepEqual(donde(repetido.localId), [["c-a", "la de la cuenta"], ["sin-cuenta", ""]]);
  assert.deepEqual(donde(conHuella.localId), [["sin-cuenta", ""]]);
  assert.deepEqual(donde(libre.localId), [["c-a", ""]]);
  assert.deepEqual(base.filas("insumos").map((i) => i.breweryId).sort(), ["c-a", "sin-cuenta"]);
  const colaDe = (localId: string) => base.filas<OperacionCola>("cola")
    .filter((o) => o.localId === localId && o.operacionId !== "huella").map((o) => o.breweryId);
  assert.deepEqual(colaDe(repetido.localId), ["sin-cuenta"]);
  assert.deepEqual(colaDe(conHuella.localId), ["sin-cuenta"]);
  assert.deepEqual(colaDe(insumo.localId), ["sin-cuenta"]);
  assert.deepEqual(colaDe(libre.localId), ["c-a"]);
  // No se vuelve a preguntar por ellos.
  assert.deepEqual(await bachesPorPreguntar(base, "c-a"), []);
});

/* ───────── Abrir la cuenta ───────── */

test("activar solo vale para la cervecería de ese usuario, y repetirlo no cambia nada", async () => {
  const base = baseEnMemoria();
  await guardarCerveceria(base, fila("c-a"), ANA);
  await assert.rejects(() => activar(base, "c-a", "u-b"), /otro usuario/);
  await assert.rejects(() => activar(base, "c-a", ""), /otro usuario/);
  await assert.rejects(() => activar(base, "c-x", "u-a"), /no está/);
  assert.equal(base.filas("ajustes").length, 0);
  await activar(base, "c-a", "u-a");
  await activar(base, "c-a", "u-a");
  assert.equal(ajustes(base).activa, "c-a");
  assert.equal((await leerCerveceriaVisible(base))!.clave, "c-a");
});

test("con otra cuenta abierta o una salida a medias, ningún paso de entrar escribe", async () => {
  const base = baseEnMemoria();
  await baches(base, 1);
  const pasos = () => [
    () => guardarCerveceria(base, fila("c-b"), BETO),
    () => pasarSinCuenta(base, "c-b", ids(base.filas<BacheLocal>("baches")), "u-b"),
    () => responderNoSon(base, "c-b", ["x"]),
    () => activar(base, "c-b", "u-b"),
  ];
  await guardarCerveceria(base, fila("c-b"), BETO);
  await entrar(base, "c-a");
  let antes = foto(base);
  for (const paso of pasos()) await assert.rejects(paso, CambioDeCuenta);
  assert.equal(foto(base), antes);
  await salirLocal(base, "c-a", null);
  antes = foto(base);
  for (const paso of pasos()) await assert.rejects(paso, CambioDeCuenta);
  assert.equal(foto(base), antes);
});

test("pasar o activar una cervecería que no está en el equipo no hace nada", async () => {
  const base = baseEnMemoria();
  const [a] = await baches(base, 1);
  const antes = foto(base);
  for (const clave of ["c-x", "sin-cuenta"]) {
    await assert.rejects(() => pasarSinCuenta(base, clave, [a.localId], "u-a"), /no está/);
  }
  assert.equal(foto(base), antes);
});

test("«sí» con la cervecería de otro usuario no mueve ni abre nada", async () => {
  const base = baseEnMemoria();
  const [a] = await baches(base, 1);
  await guardarCerveceria(base, fila("c-a"), ANA);
  const antes = foto(base);
  for (const usuario of ["u-b", ""]) {
    await assert.rejects(() => pasarSinCuenta(base, "c-a", [a.localId], usuario), /otro usuario/);
  }
  assert.equal(foto(base), antes);
});

/* ───────── Salir ───────── */

test("salir quita lo que se sabe subido y deja la cola, la marca en 0 y la salida a medias", async () => {
  const base = baseEnMemoria();
  const ctx = await entrar(base, "c-a");
  await responderNoSon(base, "c-a", ["x"]);
  const insumo = await guardarInsumoPropio(ctx, cacao);
  const subidoUno = await registrarBache(ctx, entrada());
  const baja = await registrarBache(ctx, entrada());
  await borrarBache(ctx, baja.localId);
  conEpoca(base, "c-a", "e1");
  subido(base, "baches", subidoUno.localId, "e1");
  subido(base, "baches", baja.localId, "e1");
  subido(base, "insumos", insumo.localId, "e1");
  const cola = base.filas("cola");

  assert.deepEqual(await salirLocal(base, "c-a", "e1"), { quitados: 1, ocultos: 0 });
  assert.deepEqual(base.filas("baches"), []);
  assert.deepEqual(base.filas("insumos"), []);
  assert.deepEqual(base.filas("cola"), cola);
  const [c] = cuentas(base);
  assert.deepEqual([c.marca, c.completa, c.epoca], [0, false, "e1"]);
  assert.deepEqual(ajustes(base), { clave: "ajustes", activa: null, saliendo: true, noSonDe: { "c-a": ["x"] } });
});

const ABIERTAS: EstadoSincronizacion[] = [
  { estado: "pendiente" }, { estado: "error", mensaje: "x" }, { estado: "rechazada", motivo: "invalida", mensaje: "x" },
  { estado: "conflicto", versionLocal: 1, versionServidor: 2 } as EstadoSincronizacion,
  { estado: "posible_duplicado", candidatos: [] },
];

test("se queda oculto lo abierto, lo sin origen, lo de otra época, lo sin id y el insumo que usan", async () => {
  const base = baseEnMemoria();
  const ctx = await entrar(base, "c-a");
  const usado = await guardarInsumoPropio(ctx, cacao);
  const suelto = await guardarInsumoPropio(ctx, { ...cacao, nombre: "Café" });
  const conInsumo = entrada();
  conInsumo.receta = { ...conInsumo.receta, ingredientesLibres: [{
    id: "l", insumoPropioLocalId: usado.localId, nombre: "Cacao", cantidad: 1, unidad: "kg", etapa: "hervor",
    diaRelativo: null, nota: null,
  }] };
  const conEstado: BacheLocal[] = [];
  for (let i = 0; i < ABIERTAS.length; i++) conEstado.push(await registrarBache(ctx, i ? entrada() : conInsumo));
  const sinOrigen = await registrarBache(ctx, entrada());
  const viejo = await registrarBache(ctx, entrada());
  const sinId = await registrarBache(ctx, entrada());
  conEpoca(base, "c-a", "e2");
  for (const b of [...conEstado, sinOrigen, sinId]) subido(base, "baches", b.localId, "e2");
  subido(base, "baches", viejo.localId, "e1");
  subido(base, "insumos", usado.localId, "e2");
  subido(base, "insumos", suelto.localId, "e2");
  base.retocar<OperacionCola>("cola", (f) => conEstado.forEach((b, i) => {
    f.find((o) => o.localId === b.localId)!.sincronizacion = ABIERTAS[i];
  }));
  base.retocar<BacheLocal>("baches", (f) => {
    delete f.find((b) => b.localId === sinOrigen.localId)!.origen;
    Object.assign(f.find((b) => b.localId === sinId.localId)!, { id: "" });
  });

  const r = await salirLocal(base, "c-a", "e2");
  assert.deepEqual(ids(base.filas<BacheLocal>("baches")), ids([...conEstado, sinOrigen, viejo, sinId]));
  assert.deepEqual(r, { quitados: 0, ocultos: 8 });
  assert.deepEqual(ids(base.filas<BacheLocal>("insumos")), [usado.localId]);
  assert.deepEqual(await leerCerveceriaVisible(base), null);
});

test("un insumo con un cambio sin subir se queda aunque nadie lo use", async () => {
  const base = baseEnMemoria();
  const ctx = await entrar(base, "c-a");
  const insumo = await guardarInsumoPropio(ctx, cacao, "alta");
  conEpoca(base, "c-a", "e1");
  subido(base, "insumos", insumo.localId, "e1");
  await guardarInsumoPropio(ctx, { ...cacao, nombre: "Cacao 2" }, "cambio", insumo.localId);
  await salirLocal(base, "c-a", undefined);
  assert.equal(base.filas("insumos").length, 1);
});

for (const [caso, guardada, leida, quitados] of [
  ["la leída es otra", "e1", "e2", 0],
  ["la nube ya no tiene época", "e1", null, 0],
  ["es la misma", "e1", "e1", 1],
  ["no se pudo leer", "e1", undefined, 1],
  ["el equipo nunca confirmó ninguna y la nube ya tiene", null, "e-nueva", 0],
  ["nunca se confirmó ninguna y no se pudo leer", null, undefined, 0],
  ["nunca se confirmó ninguna y la nube no tiene", null, null, 0],
] as const) {
  test(`época al salir: ${caso}`, async () => {
    const base = baseEnMemoria();
    const b = await registrarBache(await entrar(base, "c-a"), entrada());
    conEpoca(base, "c-a", guardada);
    subido(base, "baches", b.localId, guardada);
    assert.deepEqual(await salirLocal(base, "c-a", leida), { quitados, ocultos: 1 - quitados });
    assert.equal(base.filas("baches").length, 1 - quitados);
    assert.equal(ajustes(base).saliendo, true);
  });
}

test("con la época de la cervecería ya confirmada, el registro sin época se queda", async () => {
  const base = baseEnMemoria();
  const b = await registrarBache(await entrar(base, "c-a"), entrada());
  conEpoca(base, "c-a", "e1");
  subido(base, "baches", b.localId, null);
  assert.deepEqual(await salirLocal(base, "c-a", "e1"), { quitados: 0, ocultos: 1 });
});

test("si falta la fila de la cervecería no se quita nada, pero se sale", async () => {
  const base = baseEnMemoria();
  const b = await registrarBache(await entrar(base, "c-a"), entrada());
  conEpoca(base, "c-a", "e1");
  subido(base, "baches", b.localId, "e1");
  base.retocar("cervecerias", (f) => f.splice(0));
  assert.deepEqual(await salirLocal(base, "c-a", null), { quitados: 0, ocultos: 1 });
  assert.equal(base.filas("baches").length, 1);
  assert.deepEqual([ajustes(base).activa, ajustes(base).saliendo], [null, true]);
});

test("salir no toca lo de otras cervecerías, y repetirlo no cambia nada", async () => {
  const base = baseEnMemoria();
  const [suelto] = await baches(base, 1);
  await entrar(base, "c-a");
  conEpoca(base, "c-a", "e1");
  subido(base, "baches", suelto.localId, "e1");
  assert.deepEqual(await salirLocal(base, "c-a", "e1"), { quitados: 0, ocultos: 0 });
  assert.equal(base.filas("baches").length, 1);
  const antes = foto(base);
  assert.deepEqual(await salirLocal(base, "c-a", "e1"), { quitados: 0, ocultos: 0 });
  assert.equal(foto(base), antes);
  await terminarSalida(base);
  assert.equal(ajustes(base).saliendo, false);
});

test("una pestaña vieja no cierra la cuenta que otra abrió", async () => {
  const base = baseEnMemoria();
  await entrar(base, "c-a");
  const antes = foto(base);
  await assert.rejects(() => salirLocal(base, "c-b", null), CambioDeCuenta);
  assert.equal(foto(base), antes);
});

test("sin cuenta abierta, salir y terminar no escriben nada", async () => {
  const base = baseEnMemoria();
  assert.deepEqual(await salirLocal(base, "c-a", null), { quitados: 0, ocultos: 0 });
  await terminarSalida(base);
  assert.equal(base.filas("ajustes").length, 0);
});

/* ───────── Al abrir ───────── */

test("al abrir: cada fila de la tabla, y la salida a medias se mira primero", async () => {
  const base = baseEnMemoria();
  assert.deepEqual(await queQuedoAMedias(base, null), { que: "sin_cuenta" });
  assert.deepEqual(await queQuedoAMedias(base, "u-a"), { que: "entrada_a_medias", usuarioId: "u-a" });
  await entrar(base, "c-a");
  const antes = foto(base);
  assert.deepEqual(await queQuedoAMedias(base, "u-a"), { que: "normal" });
  assert.deepEqual(await queQuedoAMedias(base, null), { que: "sesion_perdida", clave: "c-a" });
  assert.deepEqual(await queQuedoAMedias(base, "u-b"), { que: "otro_usuario", clave: "c-a", usuarioId: "u-b" });
  assert.equal(foto(base), antes);
  await salirLocal(base, "c-a", null);
  for (const usuario of [null, "u-a", "u-b"]) {
    assert.deepEqual(await queQuedoAMedias(base, usuario), { que: "salida_a_medias" });
  }
});

test("una activa sin su fila, o sin usuario, con sesión es una entrada a medias", async () => {
  const base = baseEnMemoria();
  await entrar(base, "c-a");
  base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].usuarioId = null; });
  assert.deepEqual(await queQuedoAMedias(base, "u-a"), { que: "entrada_a_medias", usuarioId: "u-a" });
  base.retocar("cervecerias", (f) => f.splice(0));
  assert.deepEqual(await queQuedoAMedias(base, "u-a"), { que: "entrada_a_medias", usuarioId: "u-a" });
  assert.deepEqual(await queQuedoAMedias(base, null), { que: "sesion_perdida", clave: "c-a" });
  // Volver a guardarla la deja completa.
  await guardarCerveceria(base, fila("c-a"), ANA);
  assert.deepEqual(await queQuedoAMedias(base, "u-a"), { que: "normal" });
});

/* ───────── Recorridos del contrato §7 ───────── */

test("4 · dos cuentas: B no ve lo de A, no se lo ofrecen, y al volver A sigue con su cola", async () => {
  const base = baseEnMemoria();
  const a = await entrar(base, "c-a");
  const b = await registrarBache(a, entrada(), "alta-a");
  await guardarInsumoPropio(a, cacao, "insumo-a");
  await salirLocal(base, "c-a", null);
  await terminarSalida(base);

  await guardarCerveceria(base, fila("c-b"), BETO);
  assert.deepEqual(await bachesPorPreguntar(base, "c-b"), []);
  await activar(base, "c-b", "u-b");
  assert.deepEqual(await leerBaches(de(base, "c-b")), []);
  assert.deepEqual(await leerCola(de(base, "c-b")), []);
  assert.deepEqual(await leerInsumosPropios(de(base, "c-b")), []);
  await salirLocal(base, "c-b", null);
  await terminarSalida(base);

  const otraVez = await entrar(base, "c-a");
  assert.deepEqual(ids(await leerBaches(otraVez)), [b.localId]);
  assert.deepEqual((await leerCola(otraVez)).map((o) => o.operacionId), ["alta-a", "insumo-a"]);
  assert.equal((await leerInsumosPropios(otraVez)).length, 1);
});

test("5 · «no son»: siguen visibles al salir, con su cola", async () => {
  const base = baseEnMemoria();
  const [a] = await baches(base, 1);
  await guardarCerveceria(base, fila("c-a"), ANA);
  await responderNoSon(base, "c-a", [a.localId]);
  await activar(base, "c-a", "u-a");
  assert.deepEqual(await leerBaches(de(base, "c-a")), []);
  await salirLocal(base, "c-a", null);
  await terminarSalida(base);
  assert.equal((await leerCerveceriaVisible(base))!.id, "");
  assert.deepEqual(ids(await leerBaches(sinCuenta(base))), [a.localId]);
  assert.equal((await leerCola(sinCuenta(base))).length, 1);
});

test("6 · un fallo de la base en cualquier paso no deja nada a medias", async () => {
  const base = baseEnMemoria();
  await asegurarSinCuenta(base, "COP");
  await guardarInsumoPropio(sinCuenta(base), cacao);
  const [a] = await baches(base, 1);
  const falla = async (tabla: Parameters<BaseEnMemoria["fallarAlPoner"]>[0], paso: () => Promise<unknown>) => {
    const antes = foto(base);
    base.fallarAlPoner(tabla);
    await assert.rejects(paso, `${tabla}`);
    base.fallarAlPoner(null);
    assert.equal(foto(base), antes, `${tabla}`);
  };
  await falla("cervecerias", () => guardarCerveceria(base, fila("c-a"), ANA));
  await guardarCerveceria(base, fila("c-a"), ANA);
  for (const tabla of ["insumos", "baches", "cola", "ajustes"] as const) {
    await falla(tabla, () => pasarSinCuenta(base, "c-a", [a.localId], "u-a"));
  }
  await falla("ajustes", () => responderNoSon(base, "c-a", [a.localId]));
  await falla("ajustes", () => activar(base, "c-a", "u-a"));
  await pasarSinCuenta(base, "c-a", [a.localId], "u-a");
  conEpoca(base, "c-a", "e1");
  subido(base, "baches", a.localId, "e1");
  // Aquí salir borra además de escribir: si la escritura falla, lo borrado vuelve.
  for (const tabla of ["cervecerias", "ajustes"] as const) await falla(tabla, () => salirLocal(base, "c-a", "e1"));
  assert.deepEqual(await salirLocal(base, "c-a", "e1"), { quitados: 1, ocultos: 0 });
  await falla("ajustes", () => terminarSalida(base));
});

test("6 · un corte entre pasos termina bien al abrir", async () => {
  const base = baseEnMemoria();
  const [a] = await baches(base, 1);
  // Cortado tras guardar la cervecería: sigue la entrada.
  await guardarCerveceria(base, fila("c-a"), ANA);
  assert.equal((await queQuedoAMedias(base, "u-a")).que, "entrada_a_medias");
  // Cortado justo después del «sí»: sin sesión se siguen viendo los baches.
  await pasarSinCuenta(base, "c-a", [a.localId], "u-a");
  assert.equal((await queQuedoAMedias(base, null)).que, "sesion_perdida");
  const ctx = de(base, (await leerCerveceriaVisible(base))!.id);
  assert.deepEqual(ids(await leerBaches(ctx)), [a.localId]);
  // Cortado entre salir y cerrar la sesión: se termina la salida.
  await salirLocal(base, "c-a", null);
  assert.equal((await queQuedoAMedias(base, "u-a")).que, "salida_a_medias");
  await terminarSalida(base);
  assert.equal((await queQuedoAMedias(base, null)).que, "sin_cuenta");
});

test("18 · copia de antes de entrar: lo que pasó a una cuenta no se le ofrece a otra", async () => {
  const base = baseEnMemoria();
  const [x] = await baches(base, 1);
  const { copia } = await copiaLocal(base);
  await guardarCerveceria(base, fila("c-a"), ANA);
  await pasarSinCuenta(base, "c-a", [x.localId], "u-a");
  conEpoca(base, "c-a", "e1");
  subido(base, "baches", x.localId, "e1");
  assert.deepEqual(await salirLocal(base, "c-a", "e1"), { quitados: 1, ocultos: 0 });
  await terminarSalida(base);

  const r = await restaurarLocal(base, copia);
  assert.equal(r.entraron.baches, 0);
  assert.equal(r.descartados.length, 1);
  await guardarCerveceria(base, fila("c-b"), BETO);
  assert.deepEqual(await bachesPorPreguntar(base, "c-b"), []);
});

test("con `exigirAbierta`, salir sin ninguna abierta es cambio de cuenta, salvo salida a medias", async () => {
  const base = baseEnMemoria();
  await entrar(base, "c-a");
  await salirLocal(base, "c-a", undefined, true);
  assert.deepEqual(await salirLocal(base, "c-a", undefined, true), { quitados: 0, ocultos: 0 });
  await terminarSalida(base);
  const antes = foto(base);
  await assert.rejects(() => salirLocal(base, "c-a", undefined, true), CambioDeCuenta);
  assert.deepEqual(await salirLocal(base, "c-a", undefined), { quitados: 0, ocultos: 0 });
  assert.equal(foto(base), antes);
});
