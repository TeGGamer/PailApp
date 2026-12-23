/**
 * Las salidas de la 7c (spec `ola2-7c-nube`): dos equipos contra la nube de mentira, desde la decisión
 * hasta que los dos ven lo mismo que la nube.
 * Correr con: npx tsx --test pruebas/decisiones-pantalla.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { borrarBache, cambiarBache, registrarBache, type CambiosBache, type EntradaBache } from "../lib/almacen-baches";
import { nuevoIdLocal } from "../lib/almacen-insumos-propios";
import { leerCerveceriaVisible } from "../lib/almacen-cerveceria";
import { alCambiarBaches, contextoLocal, leerBachesVisibles } from "../lib/baches-pantalla";
import type { OperacionCola } from "../lib/db/tipos-bd";
import type { ResultadoEsEste } from "../lib/nube/bajar";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { resultado } from "../lib/conflicto";
import {
  alTocarDecisiones, decidirConflicto, descartarCambio, esOtro, fraseEsEste, leerPendientes, lineaDecision, lineaNube,
  reintentarAlta, salidasDeBorrado, textoDato,
  type Caso, type Respuesta,
} from "../lib/decisiones-pantalla";
import { crearAppCuenta, type AppCuenta } from "../lib/nube/app-cuenta";
import { baseEnMemoria } from "./base-en-memoria";
import { almacenFalso, CODIGO, CONFIG, nubeFalsa, type NubeFalsa } from "./nube-falsa";

const ANA = "ana@ejemplo.co";
const LISTA: Respuesta = { que: "lista" };
const CAMBIO: Respuesta = { que: "cambio" };

const apps: AppCuenta[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.detener();
    await app.sesion.cerrarSesion();
  }
});

const reloj = {
  ahora: () => Date.now(),
  programar(ms: number, f: () => void) {
    const id = setTimeout(f, ms);
    return () => clearTimeout(id);
  },
};

async function equipo(nube: NubeFalsa) {
  const base = baseEnMemoria();
  const app = crearAppCuenta({
    base, config: CONFIG, almacen: almacenFalso(), pestana: almacenFalso(), fetch: nube.fetch, reloj, limiteMs: 500,
    alCambiarBaches: () => {},
  });
  apps.push(app);
  await app.abrir();
  await app.pedirCodigo(ANA);
  await app.confirmar(CODIGO);
  await app.quieto();
  assert.equal(app.estado().vista.que, "dentro", app.estado().aviso ?? "");
  /** Una vuelta entera, sin esperar las pausas de un fallo. */
  const sincronizar = async () => {
    await app.alVolverLaRed();
    await app.quieto();
  };
  const ctx = () => contextoLocal(base, "COP");
  const pendientes = async () => (await leerPendientes(base)).decisiones;
  /** El único que espera decisión. Las dos cuentas tienen que coincidir. */
  async function caso<Q extends Caso["que"]>(que: Q) {
    const lista = await pendientes();
    assert.equal(lista.length, 1, JSON.stringify(lista.map((d) => d.caso.que)));
    assert.equal(app.sincronizacion.estado().porDecidir, 1, "la cuenta de la línea");
    assert.equal(lista[0].caso.que, que);
    return { bache: lista[0].bache, caso: lista[0].caso as Extract<Caso, { que: Q }> };
  }
  async function nadaPendiente() {
    await sincronizar();
    assert.deepEqual(await pendientes(), []);
    assert.equal(app.sincronizacion.estado().porDecidir, 0);
    assert.equal(app.sincronizacion.estado().que, "sincronizado");
  }
  return {
    app, base, ctx, sincronizar, pendientes, caso, nadaPendiente,
    crear: async (mas: Partial<EntradaBache> = {}) => registrarBache(await ctx(), { ...entrada, ...mas }, nuevoIdLocal()),
    cambiar: async (localId: string, cambios: CambiosBache) => cambiarBache(await ctx(), localId, cambios, nuevoIdLocal()),
    borrar: async (localId: string) => borrarBache(await ctx(), localId, nuevoIdLocal()),
  };
}
type Equipo = Awaited<ReturnType<typeof equipo>>;

const entrada: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia" }, fechaCoccion: "2026-12-01",
  metricas: { og: 1.05, fg: 1.01, ibuRealAltura: 25, srm: 12 },
};

/** Lo que ve cada equipo y lo que tiene la nube: tienen que decir lo mismo. */
async function iguales(nube: NubeFalsa, ...equipos: Equipo[]) {
  const nubeVe = nube.baches.filter((b) => !b.deleted_at)
    .map((b) => `${b.local_id}|${b.estado}|${b.notas_cata}|${b.notas_proceso}|${Number(b.og_real ?? 0)}`).sort();
  for (const e of equipos) {
    await e.sincronizar();
    const ve = (await leerBachesVisibles(e.base))
      .map((b) => `${b.localId}|${b.estado}|${b.notasCata}|${b.notasProceso}|${b.ogReal ?? 0}`).sort();
    assert.deepEqual(ve, nubeVe);
  }
}

/** Dos equipos de Ana con el mismo bache ya subido y bajado. */
async function dos() {
  const nube = nubeFalsa();
  nube.cerveceria(ANA);
  const a = await equipo(nube);
  const b = await equipo(nube);
  const { localId } = await a.crear();
  await a.sincronizar();
  await b.sincronizar();
  return { nube, a, b, localId };
}

/** Los dos cambian sin internet; sube primero A: B queda en conflicto. */
async function chocados(deA: CambiosBache | "borrar", deB: CambiosBache | "borrar") {
  const d = await dos();
  d.nube.caida = true;
  for (const [e, cambio] of [[d.a, deA], [d.b, deB]] as const) {
    if (cambio === "borrar") await e.borrar(d.localId);
    else await e.cambiar(d.localId, cambio);
  }
  d.nube.caida = false;
  await d.a.sincronizar();
  await d.b.sincronizar();
  return d;
}

test("conflicto: se elige dato por dato, se ve cómo queda y los dos terminan iguales", async () => {
  const { nube, a, b } = await chocados({ ogReal: 1.06, notasCata: "de A" }, { ogReal: 1.07, notasCata: "de B" });
  const { caso } = await b.caso("conflicto");
  assert.deepEqual(caso.opciones.datos.map((d) => d.campo).sort(), ["notasCata", "ogReal"]);
  assert.equal((await leerPendientes(b.base)).porSubir.size, 0, "lo que espera decisión no está «por subir»");
  assert.deepEqual(await decidirConflicto(b.base, caso.visto, { ogReal: "nube" }),
    { que: "error", motivo: "Falta elegir un dato." });
  const eleccion = { ogReal: "nube", notasCata: "juntar" } as const;
  const queda = resultado(caso.local, caso.nube, eleccion);
  assert.ok("datos" in queda);
  assert.deepEqual(await decidirConflicto(b.base, caso.visto, eleccion), LISTA);
  await b.nadaPendiente();
  await iguales(nube, a, b);
  assert.equal((await leerBachesVisibles(a.base))[0].notasCata, queda.datos.notasCata);
});

test("conflicto: «Todo lo de la nube» y «Todo lo de este equipo»", async () => {
  for (const [lado, queda] of [["nube", "de A"], ["equipo", "de B"]] as const) {
    const { nube, a, b } = await chocados({ notasCata: "de A" }, { notasCata: "de B" });
    const { caso } = await b.caso("conflicto");
    assert.deepEqual(await decidirConflicto(b.base, caso.visto, lado), LISTA);
    await b.nadaPendiente();
    await iguales(nube, a, b);
    assert.equal((await leerBachesVisibles(a.base))[0].notasCata, queda);
  }
});

test("conflicto con un borrado: las cuatro salidas", async () => {
  const salidas = [
    { deA: "borrar", deB: { notasCata: "de B" }, borrado: "en_la_nube", lado: "nube", quedan: 0 },
    { deA: "borrar", deB: { notasCata: "de B" }, borrado: "en_la_nube", lado: "equipo", quedan: 1 },
    { deA: { notasCata: "de A" }, deB: "borrar", borrado: "aqui", lado: "equipo", quedan: 0 },
    { deA: { notasCata: "de A" }, deB: "borrar", borrado: "aqui", lado: "nube", quedan: 1 },
  ] as const;
  for (const s of salidas) {
    const { nube, a, b } = await chocados(s.deA, s.deB);
    const { caso } = await b.caso("conflicto");
    assert.equal(caso.opciones.borrado, s.borrado);
    assert.deepEqual(await decidirConflicto(b.base, caso.visto, s.lado), LISTA);
    await b.nadaPendiente();
    await iguales(nube, a, b);
    assert.equal((await leerBachesVisibles(a.base)).length, s.quedan, `${s.borrado} ${s.lado}`);
  }
});

test("si mientras se decide cambia algo, no se resuelve a ciegas", async () => {
  const { nube, b, localId } = await chocados({ notasCata: "de A" }, { notasCata: "de B" });
  const antes = (await b.caso("conflicto")).caso;
  nube.caida = true;
  await b.cambiar(localId, { notasProceso: "otra pestaña" });
  assert.deepEqual(await decidirConflicto(b.base, antes.visto, "nube"), CAMBIO);
  nube.caida = false;
  const ahora = (await b.pendientes())[0].caso;
  assert.equal(ahora.que, "conflicto");
  assert.deepEqual(await decidirConflicto(b.base, { ...antes.visto, revision: "vieja", operaciones:
    (ahora as Extract<Caso, { que: "conflicto" }>).visto.operaciones }, "nube"), CAMBIO);
  assert.equal((await b.pendientes()).length, 1);
});

/** Los dos guardan la misma receta del mismo día sin internet: al segundo le sale el posible duplicado. */
async function repetidos(deB: Partial<EntradaBache> = {}) {
  const nube = nubeFalsa();
  nube.cerveceria(ANA);
  const a = await equipo(nube);
  const b = await equipo(nube);
  nube.caida = true;
  await a.crear({ notasProceso: "de A" });
  const mio = await b.crear({ notasProceso: "de B", ...deB });
  nube.caida = false;
  await a.sincronizar();
  await b.sincronizar();
  return { nube, a, b, mio };
}

test("posible duplicado: «Es otro» sube el segundo", async () => {
  const { nube, a, b } = await repetidos();
  const { caso } = await b.caso("repetido");
  assert.match(caso.candidatos[0].texto, /^Bache #1 · 1 dic · .+ · 50 L$/);
  assert.deepEqual(await esOtro(b.base, "COP", caso.operacionId, caso.candidatos.map((c) => c.batchId)), LISTA);
  await b.nadaPendiente();
  assert.equal(nube.baches.length, 2);
  await iguales(nube, a, b);
});

test("posible duplicado: un candidato que no se mostró no se da por otro", async () => {
  const { nube, b } = await repetidos();
  const { caso } = await b.caso("repetido");
  assert.deepEqual(await esOtro(b.base, "COP", caso.operacionId, []), CAMBIO);
  assert.equal(nube.baches.length, 1);
  assert.equal((await b.pendientes()).length, 1);
});

test("posible duplicado: «Es este» queda con el de la nube y los datos distintos esperan", async () => {
  const { nube, a, b } = await repetidos();
  const { caso } = await b.caso("repetido");
  // Lo que pasaría de este equipo sale de los datos.
  assert.ok(caso.candidatos[0].pasan.includes("Notas de proceso: «de B»"), JSON.stringify(caso.candidatos[0].pasan));
  nube.caida = true;
  assert.deepEqual(fraseEsEste(await b.app.esEste(caso.operacionId, caso.candidatos[0].batchId)),
    { listo: false, texto: "Necesita internet." });
  nube.caida = false;
  const r = fraseEsEste(await b.app.esEste(caso.operacionId, caso.candidatos[0].batchId));
  assert.equal(r.listo, true, r.texto);
  await b.sincronizar();
  const choque = (await b.caso("conflicto")).caso;
  assert.deepEqual(await decidirConflicto(b.base, choque.visto, "equipo"), LISTA);
  await b.nadaPendiente();
  assert.equal(nube.baches.length, 1);
  await iguales(nube, a, b);
  assert.equal((await leerBachesVisibles(a.base))[0].notasProceso, "de B");
});

const archivar = (nube: NubeFalsa, si: boolean) => { nube.cervecerias[0].archivada_en = si ? "2026-12-01" : null; };

test("cambio rechazado: se dice todo lo que se pierde y al descartar queda lo de la nube", async () => {
  const { nube, a, b, localId } = await dos();
  archivar(nube, true);
  await b.cambiar(localId, { notasCata: "no entra", ogReal: 1.08 });
  await b.sincronizar();
  await b.cambiar(localId, { notasProceso: "la de detrás" });
  const { caso } = await b.caso("rechazado");
  assert.equal(caso.motivo, "La cervecería está archivada en la nube.");
  for (const perdido of ["OG: 1.080", "Notas de cata: «no entra»", "Notas de proceso: «la de detrás»"]) {
    assert.ok(caso.pierde.includes(perdido), `${perdido} en ${JSON.stringify(caso.pierde)}`);
  }
  assert.deepEqual(await descartarCambio(b.base, { ...caso.visto, operaciones: ["otra"] }), CAMBIO);
  assert.deepEqual(await descartarCambio(b.base, (await b.caso("rechazado")).caso.visto), LISTA);
  archivar(nube, false);
  await b.nadaPendiente();
  await iguales(nube, a, b);
  assert.equal((await leerBachesVisibles(b.base))[0].notasCata, "");
});

test("baja rechazada: lo que se pierde es el borrado", async () => {
  const { nube, a, b, localId } = await dos();
  archivar(nube, true);
  await b.borrar(localId);
  await b.sincronizar();
  const { caso } = await b.caso("rechazado");
  assert.deepEqual(caso.pierde, ["El borrado: el bache vuelve a aparecer."]);
  assert.deepEqual(await descartarCambio(b.base, caso.visto), LISTA);
  archivar(nube, false);
  await b.nadaPendiente();
  await iguales(nube, a, b);
  assert.equal((await leerBachesVisibles(b.base)).length, 1);
});

test("alta rechazada: «Volver a intentar», también si aquí está dada de baja", async () => {
  for (const deBaja of [false, true]) {
    const { nube, a, b } = await dos();
    archivar(nube, true);
    const nuevo = await b.crear({ fechaCoccion: "2026-12-09" });
    await b.sincronizar();
    if (deBaja) await b.borrar(nuevo.localId);
    const { bache, caso } = await b.caso("alta_rechazada");
    assert.equal(bache.localId, nuevo.localId);
    archivar(nube, false);
    assert.deepEqual(await reintentarAlta(b.base, caso.visto), LISTA);
    await b.nadaPendiente();
    await iguales(nube, a, b);
    assert.equal(nube.baches.filter((x) => !x.deleted_at).length, deBaja ? 1 : 2);
  }
});

test("ya no está en la nube: se muestra, sin salida que lo borre", async () => {
  const { nube, b, localId } = await dos();
  nube.baches.splice(0, 1);
  await b.cambiar(localId, { notasCata: "única" });
  await b.sincronizar();
  const { bache } = await b.caso("perdido");
  assert.equal(bache.notasCata, "única");
  assert.ok(await leerCerveceriaVisible(b.base));
});

test("restauraron la nube y no lo trae: se muestra aunque no haya nada en cola", async () => {
  const { nube, b } = await dos();
  nube.baches.splice(0, 1);
  nube.epocas.set(nube.cervecerias[0].id as string, "epoca-restaurada");
  await b.sincronizar();
  const { bache, caso } = await b.caso("perdido");
  assert.deepEqual([bache.deletedAt, caso.que], [null, "perdido"]);
});

test("lo que tiene cambios sin subir se marca por subir, no como decisión", async () => {
  const { nube, b, localId } = await dos();
  nube.caida = true;
  await b.cambiar(localId, { notasCata: "en camino" });
  await b.sincronizar();
  const p = await leerPendientes(b.base);
  assert.deepEqual([[...p.porSubir], p.decisiones], [[localId], []]);
  assert.deepEqual(lineaNube(b.app.sincronizacion.estado()), { texto: "Sin internet: 1 por subir", entrar: false });
  nube.caida = false;
});

test("la línea dice cada estado, y el código en vez del mensaje del servidor", () => {
  const linea = (que: string, porSubir = 0, extra: object = {}) =>
    lineaNube({ que, porSubir, porDecidir: 0, ...extra } as never);
  assert.equal(linea("sin_cuenta"), null);
  assert.equal(linea("sincronizado")!.texto, "Todo subido");
  assert.equal(linea("subiendo", 2)!.texto, "Subiendo 2");
  assert.equal(linea("subiendo")!.texto, "Revisando la nube");
  assert.equal(linea("sin_red", 2)!.texto, "Sin internet: 2 por subir");
  assert.equal(linea("sin_red")!.texto, "Sin internet");
  assert.deepEqual(linea("vuelve_a_entrar"), { texto: "Vuelve a entrar para sincronizar", entrar: true });
  assert.equal(linea("fallo", 0, { codigo: "XX000" })!.texto, "No se pudo sincronizar (XX000)");
  assert.equal(linea("decidir"), null);
  assert.equal(linea("decidir", 3)!.texto, "Subiendo 3");
});

test("cada dato se lee como en la pantalla", () => {
  assert.equal(textoDato("ogReal", null), "sin medir");
  assert.equal(textoDato("notasCata", ""), "vacío");
  assert.equal(textoDato("fgReal", 1.01), "1.010");
  assert.equal(textoDato("abvReal", 5.5), "5,5 %");
  assert.equal(textoDato("litrosFermentadorRealesMl", 18_500), "18,5 L");
  assert.equal(textoDato("estado", "fermentando"), "Fermentando");
});

/* ───────── Lista de arreglos (spec §3, puntos 6 a 10) ───────── */

/** Como cerrarlo con el envasado, que todavía no existe: solo quedan las notas de cata. */
function cerrarYBorrar(nube: NubeFalsa, localId: string) {
  const fila = nube.baches.find((x) => x.local_id === localId)!;
  Object.assign(fila, {
    estado: "cerrado", deleted_at: "2026-12-01T00:00:00+00:00", revision: "cerrado-y-borrado",
    version: Number(fila.version) + 1, cambio: 900,
  });
}

test("6: con varias se llega a todas, también a las dadas de baja, y con una abierta no se salta", async () => {
  const { nube, a, b, localId } = await dos();
  const otro = await b.crear({ fechaCoccion: "2026-12-09" });
  await b.sincronizar();
  nube.caida = true;
  await a.cambiar(localId, { notasCata: "de A" });
  await b.borrar(localId);
  await b.cambiar(otro.localId, { notasCata: "única" });
  nube.caida = false;
  await a.sincronizar();
  nube.baches.splice(nube.baches.findIndex((f) => f.local_id === otro.localId), 1);
  await b.sincronizar();
  const lista = await b.pendientes();
  assert.equal(lista.length, 2);
  const toque = alTocarDecisiones(lista, false);
  assert.ok(toque && "lista" in toque, "con varias se muestra la lista");
  assert.deepEqual(toque.lista.map((d) => d.bache.localId).sort(), [localId, otro.localId].sort());
  const textos = toque.lista.map(lineaDecision);
  assert.equal(textos.filter((t) => t.endsWith("· dado de baja en este equipo")).length, 1, JSON.stringify(textos));
  assert.match(textos.join(" | "), /Bache #\d[^|]*· Machete Tropical · 1 dic/);
  assert.equal(alTocarDecisiones(lista, true), null, "con una abierta no se pierde lo marcado");
  assert.deepEqual(alTocarDecisiones(lista.slice(1), false), { abrir: lista[1].bache.localId });
});

test("7: con un borrado se ve antes cómo queda, qué no pasa y qué se pierde", async () => {
  const { nube, b, localId } = await dos();
  nube.caida = true;
  await b.cambiar(localId, { notasCata: "cata mía", notasProceso: "PROCESO MÍO", ogReal: 1.07 });
  nube.caida = false;
  cerrarYBorrar(nube, localId);
  await b.sincronizar();
  const { caso } = await b.caso("conflicto");
  const [dejar, recuperar] = salidasDeBorrado(caso);
  assert.deepEqual([dejar.texto, recuperar.texto], ["Dejarlo borrado", "Recuperarlo con mis datos"]);
  assert.ok(recuperar.queda!.includes("Notas de cata: «cata mía»"), JSON.stringify(recuperar.queda));
  assert.ok(recuperar.queda!.includes("Notas de proceso: vacío"));
  assert.ok(recuperar.queda!.includes("OG: sin medir"));
  assert.ok(recuperar.queda!.includes("ABV: sin medir"), "con el ABV");
  assert.deepEqual(recuperar.noPasan.map((l) => l.split(":")[0]).sort(), ["Estado", "Notas de proceso", "OG"]);
  assert.match(recuperar.noPasan.join(), /está cerrado/);
  assert.equal(dejar.queda, undefined);
  for (const perdido of ["OG: 1.070", "Notas de proceso: «PROCESO MÍO»", "Notas de cata: «cata mía»"]) {
    assert.ok(dejar.pierde!.includes(perdido), JSON.stringify(dejar.pierde));
  }
  // Lo enseñado es lo que queda.
  assert.deepEqual(await decidirConflicto(b.base, caso.visto, recuperar.lado), LISTA);
  await b.nadaPendiente();
  const quedo = (await leerBachesVisibles(b.base))[0];
  assert.deepEqual([quedo.notasCata, quedo.notasProceso, quedo.ogReal], ["cata mía", "", null]);
});

test("7: borrado aquí: «Conservarlo» enseña cómo queda y «Borrarlo» qué pierdo", async () => {
  const { b } = await chocados({ notasCata: "de A", ogReal: 1.06 }, "borrar");
  const { caso } = await b.caso("conflicto");
  const [borrar, conservar] = salidasDeBorrado(caso);
  assert.deepEqual([borrar.texto, conservar.texto], ["Borrarlo", "Conservarlo"]);
  assert.ok(conservar.queda!.includes("Notas de cata: «de A»"));
  assert.ok(conservar.queda!.includes("OG: 1.060"));
  assert.deepEqual(conservar.noPasan, []);
  assert.equal(borrar.queda, undefined);
  assert.deepEqual(borrar.pierde, ["Vacíos aquí: OG, notas de cata"]);
});

test("8: al descartar un cambio se avisa siempre que puede desaparecer", async () => {
  const { nube, b } = await chocados("borrar", { notasCata: "mía" });
  const { caso: choque } = await b.caso("conflicto");
  archivar(nube, true);
  assert.deepEqual(await decidirConflicto(b.base, choque.visto, "equipo"), LISTA);
  await b.sincronizar();
  const { caso } = await b.caso("rechazado");
  assert.equal(caso.aviso, "Si en la nube está borrado, desaparece de este equipo.");
  assert.deepEqual(await descartarCambio(b.base, caso.visto), LISTA);
  archivar(nube, false);
  await b.nadaPendiente();
  assert.equal((await leerBachesVisibles(b.base)).length, 0);
});

test("9: lo vacié aquí también sale en lo que se pierde", async () => {
  const { nube, b, localId } = await dos();
  await b.cambiar(localId, { ogReal: 1.06, notasCata: "c" });
  await b.sincronizar();
  archivar(nube, true);
  await b.cambiar(localId, { ogReal: null, notasCata: "" });
  await b.sincronizar();
  const { caso } = await b.caso("rechazado");
  const vacios = caso.pierde.find((l) => l.startsWith("Vacíos aquí: "))!;
  assert.match(vacios, /\bOG\b/);
  assert.match(vacios, /notas de cata/);
  assert.ok(!caso.pierde.some((l) => l.startsWith("OG:")));
});

test("10: lo decidido avisa para que suba", async () => {
  const avisos: boolean[] = [];
  const dejar = alCambiarBaches((deFuera) => avisos.push(deFuera));
  try {
    const { b } = await chocados({ notasCata: "de A" }, { notasCata: "de B" });
    const { caso } = await b.caso("conflicto");
    avisos.length = 0;
    await decidirConflicto(b.base, caso.visto, "equipo");
    assert.deepEqual(avisos, [false], "conflicto");

    const r = await repetidos();
    const repetido = (await r.b.caso("repetido")).caso;
    avisos.length = 0;
    await esOtro(r.b.base, "COP", repetido.operacionId, repetido.candidatos.map((c) => c.batchId));
    assert.deepEqual(avisos, [false], "es otro");
  } finally {
    dejar();
  }
});

test("10: «Es este» no corre con una vuelta en medio", async () => {
  const { nube, b } = await repetidos();
  const { caso } = await b.caso("repetido");
  let soltar = () => {};
  const llego = new Promise<void>((avisar) => {
    nube.interceptar = (p) => {
      if (!p.ruta.endsWith("/registrar_bache")) return undefined;
      nube.interceptar = null;
      avisar();
      return new Promise<Response>((responder) => { soltar = () => responder(nube.normal(p)); });
    };
  });
  await b.crear({ fechaCoccion: "2026-12-09" });
  const vuelta = b.app.alGuardar();
  await llego;
  const antes = nube.peticiones.length;
  const enlace = b.app.esEste(caso.operacionId, caso.candidatos[0].batchId);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(nube.peticiones.length, antes, "espera a que termine lo que ya salió");
  soltar();
  await vuelta;
  assert.equal(fraseEsEste(await enlace).listo, true);
});

test("10: cada final de «Es este» dice si la pantalla se cierra", () => {
  const casos: [ResultadoEsEste, boolean, RegExp][] = [
    [{ que: "enlazado" }, true, /quedó el bache de la nube/],
    [{ que: "en_conflicto" }, true, /Elige qué hacer/],
    [{ que: "ya_no_esta" }, true, /se vuelve a enviar/],
    [{ que: "cambios_sin_subir" }, false, /Primero sube o resuelve/],
    [{ que: "local_borrado" }, false, /Puedes elegir «Es otro»/],
    [{ que: "volver_a_mostrar" }, false, /Cambió mientras decidías/],
    [{ que: "sin_cuenta" }, false, /Vuelve a entrar/],
    [{ que: "parar", motivo: "sin_red" }, false, /Necesita internet/],
  ];
  for (const [r, listo, texto] of casos) {
    assert.equal(fraseEsEste(r).listo, listo, r.que);
    assert.match(fraseEsEste(r).texto, texto, r.que);
  }
});

test("10: un conflicto dañado se muestra como tal, y «sin permiso» se dice en palabras", async () => {
  const { b } = await chocados({ notasCata: "de A" }, { notasCata: "de B" });
  b.base.retocar<OperacionCola>("cola", (filas) => {
    for (const o of filas) if (o.sincronizacion.estado === "conflicto") o.sincronizacion.nube = {} as never;
  });
  assert.equal((await b.pendientes())[0].caso.que, "danado");
  b.base.retocar<OperacionCola>("cola", (filas) => {
    for (const o of filas) {
      if (o.sincronizacion.estado === "conflicto") {
        o.sincronizacion = { estado: "rechazada", motivo: "sin_permiso", mensaje: "42501" };
      }
    }
  });
  const caso = (await b.pendientes())[0].caso;
  assert.equal(caso.que === "rechazado" && caso.motivo, "Tu cuenta no tiene permiso para guardarlo.");
});

test("10: «Es este» compara con el de la nube si ya bajó", async () => {
  const { b } = await repetidos();
  const { caso } = await b.caso("repetido");
  // El estado es igual en los dos y no hay nada medido: solo pasan las notas.
  assert.deepEqual(caso.candidatos[0].pasan, ["Notas de proceso: «de B»"]);
});
