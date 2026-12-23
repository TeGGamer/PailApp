/**
 * Los relojes del día de olla (spec `coccion-fallos` 2 y 3): el segundo macerado no se cierra con un
 * hervor que ya estaba en marcha, y un doble toque no arranca y pausa.
 * Correr con: npx tsx --test pruebas/coccion-relojes.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { empastar, MACERADO_DETENIDO } from "../lib/brewing/dia-olla";

// El hervor guardado antes de «recargar»: el módulo lee `window` la primera vez que se le pide.
const datos = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  localStorage: {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => { datos.set(k, v); },
  },
};

const receta = RECETAS_EJEMPLO[0];
const MIN = 60_000;

async function relojes() {
  return {
    hervor: await import("../components/bitacora/cronometro-hervor"),
    macerado: await import("../components/bitacora/reloj-macerado"),
  };
}

test("un hervor que ya estaba en marcha no cierra el macerado, ni al pausar, seguir o mover un minuto", async () => {
  const { hervor, macerado } = await relojes();
  let h = hervor.arrancarHervor(receta, hervor.HERVOR_DETENIDO, 0);
  const m = empastar(receta, MACERADO_DETENIDO, 10 * MIN);
  const abierto = () => assert.equal(macerado.maceradoAtras(m, true, h), false);
  abierto();
  h = hervor.pausarHervor(h, 11 * MIN);
  abierto();
  // Pausa larga: `inicioMs` queda después del macerado, y aun así no es un hervor nuevo.
  h = hervor.seguirHervor(h, 45 * MIN);
  abierto();
  for (const delta of [1, -1]) {
    h = hervor.ajustarHervor(h, [], delta, 46 * MIN, 3600);
    abierto();
  }
});

test("el hervor que arranca después sí lo cierra", async () => {
  const { hervor, macerado } = await relojes();
  const m = empastar(receta, MACERADO_DETENIDO, 10 * MIN);
  const h = hervor.arrancarHervor(receta, hervor.HERVOR_DETENIDO, 70 * MIN);
  assert.equal(macerado.maceradoAtras(m, true, h), true);
  assert.equal(macerado.maceradoAtras(m, true, { ...h, recetaId: "otra" }), false);
  assert.equal(macerado.maceradoAtras(m, true, hervor.HERVOR_DETENIDO), false);
});

test("con la receta borrada se cierra; sin macerado no hay nada que cerrar", async () => {
  const { hervor, macerado } = await relojes();
  const m = empastar(receta, MACERADO_DETENIDO, 10 * MIN);
  assert.equal(macerado.maceradoAtras(m, false, hervor.HERVOR_DETENIDO), true);
  assert.equal(macerado.maceradoAtras(MACERADO_DETENIDO, false, hervor.HERVOR_DETENIDO), false);
});

test("tras recargar sigue sabiendo cuándo arrancó; uno guardado por la versión anterior no cierra nada", async () => {
  const { hervor, macerado } = await relojes();
  const m = empastar(receta, MACERADO_DETENIDO, 10 * MIN);
  const guardado = hervor.arrancarHervor(receta, hervor.HERVOR_DETENIDO, 70 * MIN);
  datos.set("taphaus_bitacora_hervor_v2", JSON.stringify(guardado));
  const leido = hervor.obtenerHervor();
  assert.equal(leido.arrancadoMs, 70 * MIN);
  assert.equal(macerado.maceradoAtras(m, true, leido), true);
  assert.equal(macerado.maceradoAtras(m, true, { ...leido, arrancadoMs: null }), false);
});

test("tras arrancar, pausar o seguir, un toque antes de 1 segundo no hace nada", async () => {
  const { hervor } = await relojes();
  assert.equal(hervor.esRebote(null, 5_000), false);
  assert.equal(hervor.esRebote(5_000, 5_000), true);
  assert.equal(hervor.esRebote(5_000, 5_999), true);
  assert.equal(hervor.esRebote(5_000, 6_000), false);
  // Si el reloj del equipo retrocede, el botón no se queda muerto.
  assert.equal(hervor.esRebote(5_000, 1_000), false);
});
