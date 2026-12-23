/**
 * Guardar el día de olla como bache: las decisiones de la pantalla (spec ola2-7a §1).
 * Correr con: npx tsx --test pruebas/baches-pantalla.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { borrarBache, type BacheLocal } from "../lib/almacen-baches";
import {
  coccionElegida, coccionesSinBache, conFraseDosCocciones, contextoLocal, fechaCorta, fraseYaHayUno, FRASE_DOS_COCCIONES,
  guardarBache, nombreBache, SIN_MEDICIONES, textoMedido, type Formulario,
} from "../lib/baches-pantalla";
import { calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import type { CoccionRegistrada } from "../lib/brewing/eficiencia";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { BaseLocal } from "../lib/db/base-local";
import type { AjustesLocales, CerveceriaLocal } from "../lib/db/tipos-bd";
import { borrarTodoLocal } from "../lib/respaldo-local";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";

const receta = { ...RECETAS_EJEMPLO[0], id: "lote-1", nombre: "Pale de la casa" };
const fisica = calcularFisicaAltitud(receta);
const metricas = calcularMetricasReceta(receta, fisica, calcularTermodinamicaYAgua(receta, fisica));
const HOY = "2026-12-23";

const coccion = (id: string, fecha = HOY, empezada = 1): CoccionRegistrada => ({
  id, fecha, empezada, recetaId: receta.id, recetaNombre: receta.nombre, metodo: "lavado", potencial: 1000,
  eficienciaPlanPct: 70, ogPlan: 1.05, fermentador: { litros: 19, densidad: 1.052, caliente: false },
});

let n = 0;
const formulario = (mas: Partial<Formulario> = {}): Formulario =>
  ({ operacionId: `op-${++n}`, receta, metricas, fecha: HOY, notas: "", vistos: [], ...mas });

const baches = (base: BaseEnMemoria) => base.filas<BacheLocal>("baches");
const foto = (base: BaseEnMemoria) => JSON.stringify([baches(base), base.filas("cola")]);
const guardar = (base: BaseLocal, f: Formulario) => guardarBache(base, "COP", f);

/** Una base con un bache de la cocción `c-1`. */
async function conUno(mas: Partial<Formulario> = { coccion: coccion("c-1") }) {
  const base = baseEnMemoria();
  const r = await guardar(base, formulario(mas));
  assert.equal(r.que, "guardado");
  return { base, bache: (r as { bache: BacheLocal }).bache };
}

test("el primer guardado crea la «sin cuenta», con la moneda de ahora", async () => {
  const base = baseEnMemoria();
  const r = await guardar(base, formulario({ coccion: coccion("c-1"), notas: "  sin novedad  " }));
  assert.equal(r.que, "guardado");
  const [b] = baches(base);
  assert.deepEqual(
    [b.fechaCoccion, b.coccionLocalId, b.ogReal, b.litrosFermentadorRealesMl, b.notasProceso, b.moneda],
    [HOY, "c-1", 1.052, 19_000, "sin novedad", "COP"]
  );
  assert.equal((r as { primero: boolean }).primero, true);
  // La moneda es la de la región de ahora, no la que quedó en la fila.
  assert.equal((await contextoLocal(base, "USD")).cerveceria.moneda, "USD");
});

test("dos toques y un reintento tras un error dejan un solo bache", async () => {
  const base = baseEnMemoria();
  const f = formulario({ coccion: coccion("c-1") });
  base.fallarAlPoner("cola", "QuotaExceededError");
  const fallo = await guardar(base, f);
  assert.deepEqual(fallo, { que: "error", recargar: false, motivo: "No hay espacio en el dispositivo: no se guardó nada." });
  assert.equal(baches(base).length, 0);
  base.fallarAlPoner(null);
  const [a, b] = await Promise.all([guardar(base, f), guardar(base, f)]);
  assert.deepEqual([a.que, b.que], ["guardado", "guardado"]);
  assert.equal(baches(base).length, 1);
});

test("una cocción que ya es un bache no se guarda otra vez, aunque se confirme", async () => {
  const { base, bache } = await conUno();
  const antes = foto(base);
  for (const vistos of [[], [bache.localId]]) {
    const r = await guardar(base, formulario({ coccion: coccion("c-1"), vistos }));
    assert.deepEqual(r, { que: "ya_es", bache });
  }
  assert.equal(foto(base), antes);
});

test("dos cocciones el mismo día: pregunta por el fermentador, y solo «Sí» crea otro", async () => {
  const { base, bache } = await conUno();
  // Con litros muy distintos también: no depende de que se parezcan.
  const otra = { ...receta, volumenFinalLitros: receta.volumenFinalLitros * 3 };
  const f = formulario({ receta: otra, coccion: coccion("c-2", HOY, 2) });
  const antes = foto(base);
  assert.deepEqual(await guardar(base, f), { que: "fermentador", baches: [bache], vistos: [bache.localId] });
  assert.equal(foto(base), antes, "«No» no crea nada");
  const si = await guardar(base, { ...f, vistos: [bache.localId] });
  assert.equal(si.que, "guardado");
  assert.equal((si as { primero: boolean }).primero, false);
  assert.equal(baches(base).length, 2);
});

test("con un «Sí», un candidato que no se mostró vuelve a preguntar", async () => {
  const { base, bache } = await conUno();
  await guardar(base, formulario({ coccion: coccion("c-2", HOY, 2), vistos: [bache.localId] }));
  const antes = foto(base);
  const r = await guardar(base, formulario({ coccion: coccion("c-3", HOY, 3), vistos: [bache.localId] }));
  assert.equal(r.que, "fermentador");
  assert.equal((r as { vistos: string[] }).vistos.length, 2);
  assert.equal(foto(base), antes);
});

test("con dos baches ese día se muestran los dos, y los dos quedan vistos", async () => {
  const { base, bache } = await conUno();
  await guardar(base, formulario({ coccion: coccion("c-2", HOY, 2), vistos: [bache.localId] }));
  const r = await guardar(base, formulario({ coccion: coccion("c-3", HOY, 3) }));
  assert.equal(r.que, "fermentador");
  const { baches: mostrados, vistos } = r as { baches: BacheLocal[]; vistos: string[] };
  // En el orden en que se hicieron.
  assert.deepEqual(mostrados.map((b) => b.coccionLocalId), ["c-1", "c-2"]);
  assert.deepEqual([...vistos].sort(), mostrados.map((b) => b.localId).sort());
});

test("solo un «Sí» deja dicho que es distinto de otro", async () => {
  const { base, bache } = await conUno();
  await guardar(base, formulario({ coccion: coccion("c-2", HOY, 2), vistos: [bache.localId] }));
  const enviados = base.filas<{ payload: { confirmadoDistinto?: boolean } }>("cola").map((o) => !!o.payload.confirmadoDistinto);
  assert.deepEqual(enviados.sort(), [false, true]);
});

test("lo ya visto no se vuelve a preguntar cuando aparece otra pregunta", async () => {
  // El de hoy, con muchos más litros: es del mismo día pero no se parece. El de ayer sí.
  const grande = { ...receta, volumenFinalLitros: receta.volumenFinalLitros * 3 };
  const { base, bache } = await conUno({ receta: grande, coccion: coccion("c-1") });
  const ayer = await guardar(base,
    formulario({ coccion: coccion("c-ayer", "2026-12-22"), fecha: "2026-12-22", vistos: [bache.localId] }));
  const deAyer = (ayer as { bache: BacheLocal }).bache;
  const f = formulario({ coccion: coccion("c-2", HOY, 2) });
  const primera = await guardar(base, f) as { que: string; vistos: string[] };
  assert.equal(primera.que, "fermentador");
  const segunda = await guardar(base, { ...f, vistos: primera.vistos }) as { que: string; vistos: string[] };
  assert.equal(segunda.que, "parecidos");
  assert.deepEqual([...segunda.vistos].sort(), [bache.localId, deAyer.localId].sort());
  assert.equal((await guardar(base, { ...f, vistos: segunda.vistos })).que, "guardado");
});

test("«Sin mediciones» se puede elegir aunque quede una cocción vieja", () => {
  const vieja = coccion("v", "2026-10-01"), otra = coccion("o", HOY, 2);
  assert.equal(coccionElegida([vieja, otra], null), otra);
  assert.equal(coccionElegida([vieja, otra], "v"), vieja);
  assert.equal(coccionElegida([vieja], SIN_MEDICIONES), undefined);
  assert.equal(coccionElegida([], null), undefined);
});

test("el primer bache pide que el navegador no borre los datos; el segundo no", async () => {
  let pedidos = 0;
  const antes = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true, value: { storage: { persist: async () => { pedidos++; return true; } } },
  });
  try {
    const { base } = await conUno();
    assert.equal(pedidos, 1);
    await guardar(base, formulario({ coccion: coccion("c-9", "2026-11-01"), fecha: "2026-11-01" }));
    assert.equal(baches(base).length, 2);
    assert.equal(pedidos, 1);
  } finally {
    if (antes) Object.defineProperty(globalThis, "navigator", antes);
  }
});

test("uno parecido de otra fecha muestra la lista, y «Es otro» guarda", async () => {
  const { base, bache } = await conUno();
  const f = formulario({ coccion: coccion("c-2", "2026-12-22"), fecha: "2026-12-22" });
  assert.deepEqual(await guardar(base, f), { que: "parecidos", candidatos: [bache], vistos: [bache.localId] });
  assert.equal((await guardar(base, { ...f, vistos: [bache.localId] })).que, "guardado");
  assert.deepEqual(baches(base).map((b) => b.confirmadoDistintoDe.length).sort(), [0, 1]);
});

test("sin cocción se guarda sin mediciones, y la de ayer conserva su fecha", async () => {
  const base = baseEnMemoria();
  await guardar(base, formulario({ fecha: "2026-12-01" }));
  // Con cocción manda su fecha, aunque el formulario traiga la de hoy.
  await guardar(base, formulario({ coccion: coccion("c-1", "2026-12-22"), fecha: HOY }));
  const [uno, dos] = baches(base).sort((a, b) => a.fechaCoccion.localeCompare(b.fechaCoccion));
  assert.deepEqual([uno.coccionLocalId, uno.ogReal, uno.litrosFermentadorRealesMl], [null, null, null]);
  assert.equal(dos.fechaCoccion, "2026-12-22");
});

test("después de borrar todo se vuelve a guardar", async () => {
  const { base } = await conUno();
  await borrarTodoLocal(base, { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} });
  assert.equal((await guardar(base, formulario({ coccion: coccion("c-9") }))).que, "guardado");
});

test("con otra cuenta activa se guarda en ella y no ve los de «sin cuenta»", async () => {
  const { base } = await conUno();
  base.retocar<CerveceriaLocal>("cervecerias", (f) => {
    f.push({ ...f[0], clave: "c-ana", id: "c-ana", localId: "c-ana" });
  });
  base.retocar<AjustesLocales>("ajustes", (f) => { f.push({ clave: "local", activa: "c-ana" } as never); });
  assert.equal((await guardar(base, formulario({ coccion: coccion("c-2") }))).que, "guardado");
  assert.deepEqual(baches(base).map((b) => b.breweryId).sort(), ["c-ana", "sin-cuenta"]);
});

test("si la cuenta cambia en plena escritura, no se guarda y se dice", async () => {
  const { base } = await conUno();
  let vez = 0;
  const cambiante: BaseLocal = {
    ejecutar: (tablas, modo, trabajo) => {
      if (tablas.includes("cola") && !vez++) {
        base.retocar<AjustesLocales>("ajustes", (f) => { f.push({ clave: "local", activa: "otra" } as never); });
      }
      return base.ejecutar(tablas, modo, trabajo);
    },
  };
  const r = await guardar(cambiante, formulario({ coccion: coccion("c-2", "2026-12-01"), fecha: "2026-12-01" }));
  assert.deepEqual(r, { que: "error", recargar: true, motivo: "La cuenta cambió en otra pestaña. Vuelve a cargar." });
  assert.equal(baches(base).length, 1);
});

test("dos pestañas a la vez con la misma cocción: la segunda se entera dentro de su escritura", async () => {
  const base = baseEnMemoria();
  const [a, b] = await Promise.all([
    guardar(base, formulario({ coccion: coccion("c-1") })), guardar(base, formulario({ coccion: coccion("c-1") })),
  ]);
  assert.deepEqual([a.que, b.que].sort(), ["guardado", "ya_es"]);
  assert.equal(baches(base).length, 1);
});

test("una fecha futura no se guarda", async () => {
  const base = baseEnMemoria();
  const r = await guardar(base, formulario({ fecha: "2026-12-24", hoy: HOY }));
  assert.equal(r.que, "error");
  assert.equal(baches(base).length, 0);
  assert.equal((await guardar(base, formulario({ fecha: HOY, hoy: HOY }))).que, "guardado");
});

test("un bache borrado no hace preguntas", async () => {
  const { base, bache } = await conUno();
  await borrarBache(await contextoLocal(base, "COP"), bache.localId);
  assert.equal((await guardar(base, formulario({ coccion: coccion("c-1") }))).que, "guardado");
});

test("un formulario abierto en otra cervecería no guarda en la de ahora", async () => {
  const { base } = await conUno();
  const antes = foto(base);
  const r = await guardar(base, formulario({ coccion: coccion("c-2", "2026-12-01"), cerveceria: "otra-cuenta" }));
  assert.deepEqual(r, { que: "error", recargar: true, motivo: "La cuenta cambió en otra pestaña. Vuelve a cargar." });
  assert.equal(foto(base), antes);
  // Lo que se abrió sin cuenta sí se guarda en la que entró después.
  const si = await guardar(base,
    formulario({ coccion: coccion("c-2", "2026-12-01"), fecha: "2026-12-01", cerveceria: "sin-cuenta" }));
  assert.notEqual(si.que, "error");
});

/* ───────── Lo que la pantalla muestra ───────── */

test("solo se ofrecen las cocciones de la receta que no son un bache, la última al final", async () => {
  const { base, bache } = await conUno();
  const lista = [coccion("c-3", HOY, 3), coccion("c-1", HOY, 1), coccion("ayer", "2026-12-22", 9), coccion("c-2", HOY, 2),
    { ...coccion("ajena"), recetaId: "otra" }];
  const ids = async () => coccionesSinBache(lista, baches(base), receta.id).map((c) => c.id);
  assert.deepEqual(await ids(), ["ayer", "c-2", "c-3"]);
  // Borrado el bache, su cocción vuelve.
  await borrarBache(await contextoLocal(base, "COP"), bache.localId);
  assert.deepEqual(await ids(), ["ayer", "c-1", "c-2", "c-3"]);
});

test("la frase de las dos cocciones se agrega una sola vez", () => {
  assert.equal(conFraseDosCocciones(""), FRASE_DOS_COCCIONES);
  assert.equal(conFraseDosCocciones("antes"), `antes\n${FRASE_DOS_COCCIONES}`);
  assert.equal(conFraseDosCocciones(`antes\n${FRASE_DOS_COCCIONES}`), `antes\n${FRASE_DOS_COCCIONES}`);
});

test("el bache se nombra con el número de la nube o, si falta, el provisional", () => {
  assert.equal(nombreBache({ numeroBache: null, anio: null, numeroProvisional: "2026-#4" }), "Bache #4 de 2026");
  assert.equal(nombreBache({ numeroBache: 7, anio: 2027, numeroProvisional: "2026-#4" }), "Bache #7 de 2027");
});

test("fechas, lo medido y la frase de «ya hay uno»", async () => {
  assert.equal(fechaCorta("2026-12-02"), "2 dic");
  assert.equal(textoMedido(coccion("c")), "OG 1.052 · 19 L al fermentador");
  assert.equal(textoMedido({ ...coccion("c"), fermentador: undefined }), "Sin mediciones");
  assert.equal(textoMedido(undefined), "Sin mediciones");
  const { bache } = await conUno();
  const lista = [coccion("c-1")];
  assert.equal(fraseYaHayUno(bache, lista, () => null, HOY), "La cocción 1 de hoy ya es el Bache #1.");
  assert.equal(fraseYaHayUno(bache, lista, () => 2, "2026-12-24"), "La cocción 2 del 23 dic ya es el Bache #1.");
  assert.equal(fraseYaHayUno(bache, [], () => null, HOY), "El Bache #1 ya es de esta receta, de hoy.");
});
