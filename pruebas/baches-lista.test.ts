/**
 * Lista y detalle de baches: orden, filtros, qué se cambia y cómo se muestran los ingredientes (spec ola2-7a §2).
 * Correr con: npx tsx --test pruebas/baches-lista.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { cambiarBache, type BacheLocal } from "../lib/almacen-baches";
import {
  abrirBorrador, alCambiarBaches, anotarDosCocciones, aniosDe, bacheDe, borrarDetalle, cambiosDe, contextoLocal, datosDe,
  excesos, filtrarBaches, FRASE_DOS_COCCIONES, guardarBache, guardarDetalle, leerBachesVisibles, ordenarBaches,
  escribirDato, ordenarInsumos, rebasar, salirDeDensidad, sinGuardar, textoInsumo, trasGuardar, type Borrador,
  type DatosDetalle,
} from "../lib/baches-pantalla";
import { alcoholBallingHall, calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { baseEnMemoria } from "./base-en-memoria";

const bache = (mas: Partial<BacheLocal>) => ({
  localId: "b", nombreReceta: "Pale", fechaCoccion: "2026-12-22", numeroProvisional: "2026-#1", numeroBache: null,
  anio: null, deletedAt: null, estado: "cocinando", ogReal: 1.052, fgReal: null, abvReal: null,
  litrosFermentadorRealesMl: 19_250, notasProceso: "", notasCata: "", trazasNota: null, ...mas,
}) as BacheLocal;

test("del más nuevo al más viejo: fecha y después número, el de la nube si lo tiene", () => {
  const lista = [
    bache({ localId: "a", numeroProvisional: "2026-#9" }),
    bache({ localId: "b", numeroProvisional: "2026-#10" }),
    bache({ localId: "c", fechaCoccion: "2027-01-01", numeroProvisional: "2027-#1" }),
    bache({ localId: "d", numeroProvisional: "2026-#2", numeroBache: 30 }),
  ];
  assert.deepEqual(ordenarBaches(lista).map((b) => b.localId), ["c", "d", "b", "a"]);
  assert.equal(lista[0].localId, "a", "no se toca la lista de entrada");
});

test("filtro por año y buscador sin tildes ni mayúsculas", () => {
  const lista = [
    bache({ localId: "a", nombreReceta: "Rubia de Montaña" }),
    bache({ localId: "b", nombreReceta: "Stout", fechaCoccion: "2027-02-01" }),
    bache({ localId: "c", nombreReceta: "Café stout" }),
  ];
  assert.deepEqual(aniosDe(lista), ["2027", "2026"]);
  const ids = (anio: string, texto: string) => filtrarBaches(lista, anio, texto).map((b) => b.localId);
  assert.deepEqual(ids("", ""), ["a", "b", "c"]);
  assert.deepEqual(ids("2026", ""), ["a", "c"]);
  assert.deepEqual(ids("", "  CAFE "), ["c"]);
  assert.deepEqual(ids("", "montana"), ["a"]);
  assert.deepEqual(ids("2027", "stout"), ["b"]);
});

const abv = (og: number, fg: number) => Number(alcoholBallingHall(og, fg).abv.toFixed(2));
const abierto = (mas: Partial<BacheLocal> = {}) => abrirBorrador(bache(mas), "op");
/** Entrar a un campo, escribir lo que sea y salir. */
const teclear = (br: Borrador, ...pasos: Partial<DatosDetalle>[]) => {
  const alEntrar = { ogReal: br.datos.ogReal, fgReal: br.datos.fgReal };
  return salirDeDensidad(pasos.reduce(escribirDato, br), alEntrar);
};

test("el ABV se calcula al salir de OG o FG, no con cada tecla", () => {
  const inicial = abierto({ abvReal: 4.2 });
  // Falta la FG: el que había se queda.
  assert.equal(teclear(inicial, { ogReal: 1.06 }).datos.abvReal, 4.2);
  assert.equal(escribirDato(inicial, { fgReal: 1.012 }).datos.abvReal, 4.2, "con la tecla todavía no");
  const conFg = teclear(inicial, { fgReal: 1.012 });
  assert.equal(conFg.datos.abvReal, abv(1.052, 1.012));
  // «1052» sin punto deja la OG vacía a medio camino: el ABV no se toca.
  const amano = escribirDato(conFg, { abvReal: 5 });
  assert.equal(teclear(amano, { ogReal: null }).datos.abvReal, 5);
  // La FG borrada tecla por tecla tampoco deja un ABV de números a medias.
  assert.equal(teclear(amano, { fgReal: 1 }, { fgReal: null }).datos.abvReal, 5);
  // Corregido a mano se queda hasta que cambie OG o FG; entrar y salir sin cambiar no cuenta.
  assert.equal(teclear(amano, { notasCata: "x" }).datos.abvReal, 5);
  assert.equal(teclear(amano, { fgReal: null }, { fgReal: 1.012 }).datos.abvReal, 5);
  assert.equal(teclear(amano, { ogReal: 1.06 }).datos.abvReal, abv(1.06, 1.012));
});

test("si otra pestaña cambia la OG, el ABV que no se puso a mano es el de la pareja que queda", () => {
  const escrito = teclear(abierto(), { fgReal: 1.01 });
  const ajena = { ogReal: 1.07 };
  assert.equal(rebasar(escrito, [bache(ajena)])!.datos.abvReal, abv(1.07, 1.01));
  // Recalculado aquí después de ponerlo a mano, ya no cuenta como puesto a mano.
  const recalculado = teclear(escribirDato(escrito, { abvReal: 5 }), { fgReal: 1.012 });
  assert.equal(rebasar(recalculado, [bache(ajena)])!.datos.abvReal, abv(1.07, 1.012));
  // Puesto a mano, se respeta.
  assert.equal(rebasar(escribirDato(escrito, { abvReal: 5 }), [bache(ajena)])!.datos.abvReal, 5);
  // Si allá quedaron las dos y el ABV, y aquí no se había escrito otra cosa, vale el de allá.
  const deAlla = { ogReal: 1.07, fgReal: 1.01, abvReal: 7.7 };
  assert.equal(rebasar(escrito, [bache(deAlla)])!.datos.abvReal, 7.7);
  // Sin nada nuevo de allá, el calculado aquí sigue.
  assert.equal(rebasar(escrito, [bache({})])!.datos.abvReal, abv(1.052, 1.01));
});

test("tras guardar se estrena el id y lo escrito mientras guardaba sigue sin guardar", () => {
  const enviado = escribirDato(abierto(), { notasCata: "uno" });
  const despues = escribirDato(enviado, { notasCata: "uno y dos" });
  const guardado = bache({ notasCata: "uno" });
  const br = trasGuardar(despues, enviado, guardado, "op-2")!;
  assert.deepEqual([br.operacionId, br.datos.notasCata, br.original.notasCata], ["op-2", "uno y dos", "uno"]);
  assert.equal(sinGuardar(br), true);
  // Volver a lo de antes mientras guardaba también es un cambio.
  const vuelta = trasGuardar(escribirDato(enviado, { notasCata: "" }), enviado, guardado, "op-2")!;
  assert.equal(vuelta.datos.notasCata, "");
  assert.equal(sinGuardar(vuelta), true);
  assert.equal(sinGuardar(trasGuardar(enviado, enviado, guardado, "op-2")), false);
  // Ya hay otro abierto, o ninguno: no se toca.
  const otro = abrirBorrador(bache({ localId: "otro" }), "op-9");
  assert.equal(trasGuardar(otro, enviado, guardado, "op-2"), otro);
  assert.equal(trasGuardar(null, enviado, guardado, "op-2"), null);
});

test("a guardar solo va lo que la persona cambió, y vacío es «sin medir»", () => {
  const original = datosDe(bache({ ogReal: 1.0524, trazasNota: "maní" }));
  assert.deepEqual(cambiosDe(original, original), {});
  // Entrar y salir del campo redondea a lo que se ve: no es un cambio.
  assert.deepEqual(cambiosDe(original, { ...original, ogReal: 1.052, litros: 19.25 }), {});
  assert.deepEqual(cambiosDe(original, { ...original, notasCata: "rica" }), { notasCata: "rica" });
  assert.deepEqual(
    cambiosDe(original, { ...original, ogReal: null, litros: 18.5, estado: "fermentando", trazasNota: "" }),
    { ogReal: null, litrosFermentadorRealesMl: 18_500, estado: "fermentando", trazasNota: "" }
  );
});

test("notas y trazas que pasan el tope se avisan, no se recortan", () => {
  const d = datosDe(bache({}));
  assert.deepEqual(excesos(d), []);
  assert.deepEqual(excesos({ ...d, trazasNota: "ñ".repeat(300), notasProceso: "a".repeat(20_000) }), []);
  assert.equal(excesos({ ...d, trazasNota: "ñ".repeat(301) }).length, 1);
  assert.equal(excesos({ ...d, notasProceso: "a".repeat(20_001), notasCata: "a".repeat(20_001) }).length, 2);
});

test("los ingredientes salen por etapa, minutos de mayor a menor, día y nombre", () => {
  const l = (nombre: string, etapa: string, minutos: number | null = null, diaRelativo: number | null = null) =>
    ({ nombre, etapa, minutos, diaRelativo }) as BacheLocal["insumos"][number];
  const lineas = [
    l("Dry B", "fermentacion", null, 7), l("Magnum", "hervor", 10), l("Pilsen", "macerado"), l("Citra", "hervor", 60),
    l("Dry A", "fermentacion", null, 7), l("Levadura", "fermentacion"), l("Ámbar", "macerado"), l("Azúcar", "hervor"),
  ];
  assert.deepEqual(ordenarInsumos(lineas).map((x) => x.nombre),
    ["Ámbar", "Pilsen", "Citra", "Magnum", "Azúcar", "Levadura", "Dry A", "Dry B"]);
});

test("lo cambiado en el detalle se guarda en el bache de verdad", async () => {
  const receta = { ...RECETAS_EJEMPLO[0], id: "lote-1" };
  const fisica = calcularFisicaAltitud(receta);
  const metricas = calcularMetricasReceta(receta, fisica, calcularTermodinamicaYAgua(receta, fisica));
  const base = baseEnMemoria();
  const r = await guardarBache(base, "COP", { operacionId: "a", receta, metricas, fecha: "2026-12-22", notas: "", vistos: [] });
  const guardado = (r as { bache: BacheLocal }).bache;
  const original = datosDe(guardado);
  const actual = teclear(teclear(abrirBorrador(guardado, "op"), { ogReal: 1.05 }), { fgReal: 1.01 }).datos;
  const nuevo = await cambiarBache(await contextoLocal(base, "COP"), guardado.localId, cambiosDe(original, actual));
  assert.deepEqual([nuevo.ogReal, nuevo.fgReal, nuevo.abvReal], [1.05, 1.01, actual.abvReal]);
  assert.deepEqual(cambiosDe(datosDe(nuevo), actual), {});
});

test("cada ingrediente dice cuándo va, sin precios", () => {
  const l = (mas: object) => ({ nombre: "Citra", cantidad: 80.5, unidad: "g", etapa: "hervor", minutos: null,
    diaRelativo: null, costoUnitario: "999", ...mas }) as BacheLocal["insumos"][number];
  assert.equal(textoInsumo(l({ minutos: 15 })), "80,5 g Citra · Hervor · 15 min");
  assert.equal(textoInsumo(l({ minutos: 0 })), "80,5 g Citra · Hervor · 0 min");
  assert.equal(textoInsumo(l({ etapa: "fermentacion", minutos: 0, diaRelativo: 4 })), "80,5 g Citra · Fermentación · día 4");
});

/* ───────── El detalle abierto ───────── */

test("al volver a leer, lo escrito no se pisa y lo demás se pone al día", () => {
  const b = bache({ ogReal: 1.0524 });
  const br = abrirBorrador(b, "op");
  assert.equal(sinGuardar(br), false);
  const escrito = { ...br, datos: { ...br.datos, notasCata: "a medio escribir", ogReal: 1.052 } };
  const fresco = bache({ ogReal: 1.0524, estado: "fermentando", notasCata: "de otra pestaña", notasProceso: "nueva" });
  const nuevo = rebasar(escrito, [fresco])!;
  assert.deepEqual(
    [nuevo.datos.notasCata, nuevo.datos.estado, nuevo.datos.notasProceso],
    ["a medio escribir", "fermentando", "nueva"]
  );
  assert.deepEqual(cambiosDe(nuevo.original, nuevo.datos), { notasCata: "a medio escribir" });
});

test("si el bache ya no está, se cierra solo cuando no hay nada escrito", () => {
  const br = abrirBorrador(bache({}), "op");
  assert.equal(rebasar(br, []), null);
  const escrito = { ...br, datos: { ...br.datos, notasCata: "x" } };
  assert.equal(rebasar(escrito, []), escrito);
  assert.equal(rebasar(null, []), null);
});

test("la frase de las dos cocciones queda sin guardar, y no en un bache empacado", () => {
  const br = anotarDosCocciones(abrirBorrador(bache({ notasProceso: "antes" }), "op"));
  assert.equal(br.datos.notasProceso, `antes\n${FRASE_DOS_COCCIONES}`);
  assert.equal(br.original.notasProceso, "antes");
  assert.equal(sinGuardar(br), true);
  assert.equal(sinGuardar(anotarDosCocciones(abrirBorrador(bache({ estado: "empacado" }), "op"))), false);
});

test("guardar y borrar desde el detalle avisan a la lista; si fallan, dicen por qué", async () => {
  const receta = { ...RECETAS_EJEMPLO[0], id: "lote-1" };
  const fisica = calcularFisicaAltitud(receta);
  const metricas = calcularMetricasReceta(receta, fisica, calcularTermodinamicaYAgua(receta, fisica));
  const base = baseEnMemoria();
  assert.deepEqual(await leerBachesVisibles(base), []);
  assert.equal(base.filas("cervecerias").length, 0, "leer no crea nada");
  let avisos = 0;
  const soltar = alCambiarBaches(() => avisos++);
  await guardarBache(base, "COP", { operacionId: "a", receta, metricas, fecha: "2026-12-22", notas: "", vistos: [] });
  const [b] = await leerBachesVisibles(base);
  const br = abrirBorrador(b, "cambio-1");
  const escrito = { ...br, datos: { ...br.datos, notasCata: "rica" } };
  base.fallarAlPoner("cola", "QuotaExceededError");
  const fallo = await guardarDetalle(base, "COP", escrito);
  assert.deepEqual(fallo, { que: "error", recargar: false, motivo: "No hay espacio en el dispositivo: no se guardó nada." });
  base.fallarAlPoner(null);
  assert.equal((await guardarDetalle(base, "COP", escrito)).que, "guardado");
  assert.equal((await leerBachesVisibles(base))[0].notasCata, "rica");
  assert.equal((await borrarDetalle(base, "COP", b, "baja-1")).que, "borrado");
  assert.deepEqual(await leerBachesVisibles(base), []);
  assert.equal(avisos, 3);
  soltar();
});

test("el detalle abierto en una cuenta no pasa a otra, aunque tenga el mismo localId", async () => {
  const deAna = bache({ breweryId: "ana", notasProceso: "de Ana" });
  const deBeto = bache({ breweryId: "beto", notasProceso: "de Beto" });
  const br = abrirBorrador(deAna, "op");
  const escrito = { ...br, datos: { ...br.datos, notasCata: "de Ana" } };
  assert.equal(bacheDe(escrito, [deBeto]), undefined);
  assert.deepEqual(rebasar(escrito, [deBeto]), escrito, "lo escrito se queda a la vista, sin mezclarse");
  assert.equal(rebasar(br, [deBeto]), null);
});

test("el detalle de algo «sin cuenta» sigue al bache cuando pasa a la cuenta, y ahí se queda", () => {
  const br = abrirBorrador(bache({ breweryId: "sin-cuenta" }), "op");
  const escrito = { ...br, datos: { ...br.datos, notasCata: "rica" } };
  const despues = rebasar(escrito, [bache({ breweryId: "ana" })])!;
  assert.equal(despues.breweryId, "ana");
  assert.equal(despues.datos.notasCata, "rica");
  assert.equal(bacheDe(despues, [bache({ breweryId: "beto" })]), undefined);
});

test("tras guardar en una cuenta no se toca el detalle que se abrió en otra con el mismo localId", () => {
  const enviado = escribirDato(abrirBorrador(bache({ breweryId: "ana" }), "op"), { notasCata: "de Ana" });
  const deBeto = escribirDato(abrirBorrador(bache({ breweryId: "beto" }), "op-b"), { notasCata: "de Beto" });
  assert.equal(trasGuardar(deBeto, enviado, bache({ breweryId: "ana", notasCata: "de Ana" }), "op-2"), deBeto);
});

test("guardar o borrar un detalle de otra cuenta no toca nada", async () => {
  const receta = { ...RECETAS_EJEMPLO[0], id: "lote-1" };
  const fisica = calcularFisicaAltitud(receta);
  const metricas = calcularMetricasReceta(receta, fisica, calcularTermodinamicaYAgua(receta, fisica));
  const base = baseEnMemoria();
  await guardarBache(base, "COP", { operacionId: "a", receta, metricas, fecha: "2026-12-22", notas: "", vistos: [] });
  const [b] = await leerBachesVisibles(base);
  const br = { ...abrirBorrador(b, "cambio-1"), breweryId: "otra-cuenta" };
  const escrito = { ...br, datos: { ...br.datos, notasCata: "ajena" } };
  const antes = JSON.stringify([base.filas("baches"), base.filas("cola")]);
  assert.equal((await guardarDetalle(base, "COP", escrito)).que, "error");
  assert.equal((await borrarDetalle(base, "COP", br, "baja-1")).que, "error");
  assert.equal(JSON.stringify([base.filas("baches"), base.filas("cola")]), antes);
});
