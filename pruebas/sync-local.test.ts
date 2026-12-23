import assert from "node:assert/strict";
import { test } from "node:test";
import {
  borrarBache, cambiarBache, leerBaches, registrarBache, type BacheLocal, type EntradaBache,
} from "../lib/almacen-baches";
import { guardarInsumoPropio, leerCola, marcarEnviada, type ContextoLocal } from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  CLAVE_AJUSTES, type AjustesLocales, type CerveceriaLocal, type InsumoPropioGuardado, type OperacionCola,
} from "../lib/db/tipos-bd";
import { nuevaSinCuenta } from "../lib/almacen-cerveceria";
import type { FilaBache } from "../lib/nube/respuestas";
import {
  aceptar, aceptarAjeno, anotar, chocar, porSubir, sigueVigente, tomarParaEnviar, type Envio,
} from "../lib/sync-local";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";

type Contexto = ContextoLocal & { base: BaseEnMemoria };

/** Con la cuenta `c-1` abierta, como la deja entrar. */
function cuenta(): Contexto {
  const base = baseEnMemoria();
  base.retocar<CerveceriaLocal>("cervecerias", (f) => {
    f.push({
      clave: "c-1", id: "c-1", localId: "c-1", nombre: "La Prueba", pais: "CO", zonaHoraria: "America/Bogota",
      moneda: "COP", usuarioId: "u-ana", correo: "ana@ejemplo.co", archivadaEn: null, marca: 0, epoca: null,
      completa: false,
    });
  });
  base.retocar<AjustesLocales>("ajustes", (f) => { f.push({ clave: CLAVE_AJUSTES, activa: "c-1", saliendo: false, noSonDe: {} }); });
  return { base, cerveceria: { id: "c-1", localId: "c-1", moneda: "COP" } };
}

const entrada: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-mia", volumenFinalLitros: 110 }, fechaCoccion: "2026-12-10",
  metricas: { og: 1.052, fg: 1.012, ibuRealAltura: 35, srm: 8 },
};

const cacao = {
  nombre: "Cacao", tipo: "libre", fabricante: null, notas: "", parametros: {}, costoUnitario: null,
  unidadCosto: "g", moneda: "COP",
} as const;

async function tomar(ctx: Contexto, operacionId: string): Promise<Envio> {
  const t = await tomarParaEnviar(ctx.base, operacionId);
  assert.equal(t.que, "enviar");
  return (t as { envio: Envio }).envio;
}

const fila = (b: BacheLocal, cambios: Partial<FilaBache> = {}): FilaBache => ({
  id: "s-1", brewery_id: "c-1", local_id: b.localId, recipe_id: "r-1", numero_bache: 4, numero_provisional: b.numeroProvisional,
  anio: 2026, codigo: "2026-004", nombre_receta: b.nombreReceta, estilo_id: b.estiloId, estilo_nombre: b.estiloNombre,
  estilo_propio_nombre: null, estado: "cocinando", fecha_coccion: b.fechaCoccion, fecha_empaque: null,
  coccion_local_id: null, confirmado_distinto_de: [], litros_plan_ml: b.litrosPlanMl, litros_fermentador_reales_ml: null,
  og_plan: 1.052, og_real: null, fg_plan: 1.012, fg_real: null, abv_real: null, ibu_real: 35, srm: 8,
  ph_macerado_real: null, eficiencia_real_pct: null, litros_lote_ml: null, merma_fermentador_ml: null,
  merma_envasado_ml: null, merma_confirmada_por: null, merma_confirmada_por_nombre: null, merma_confirmada_en: null,
  moneda: "COP", costo_total: null, costo_litro_vendible: null, costo_completo: true, trazas: [], trazas_nota: null,
  receta_congelada: b.recetaCongelada as unknown as Record<string, unknown>, notas_proceso: "", notas_cata: "",
  resumen_agente: "r", creado_por: "u-ana", creado_por_nombre: "Ana", version: 1, updated_at: "2026-12-10T00:00:00+00:00",
  deleted_at: null, ultima_operacion_id: "alta", cambio: 1, revision: "rev-1", ...cambios,
});

const estados = async (ctx: Contexto) => (await leerCola(ctx)).map((o) => [o.operacionId, o.sincronizacion.estado]);

test("se toma la primera sin cerrar de cada registro, también si la anterior espera un reintento", async () => {
  const ctx = cuenta();
  const b = await registrarBache(ctx, entrada, "alta");
  await cambiarBache(ctx, b.localId, { notasCata: "a" }, "c1");
  assert.deepEqual(await porSubir(ctx.base), ["alta", "c1"]);
  assert.equal((await tomarParaEnviar(ctx.base, "c1")).que, "nada");
  assert.equal(await marcarEnviada(ctx, "c1"), null);
  await anotar(ctx.base, await tomar(ctx, "alta"), { estado: "error", mensaje: "429" });
  assert.equal((await tomarParaEnviar(ctx.base, "c1")).que, "nada");
  // Otro registro no queda frenado.
  const otro = await registrarBache(ctx, { ...entrada, fechaCoccion: "2026-12-20" }, "otro");
  assert.equal((await tomar(ctx, "otro")).registro.localId, otro.localId);
  assert.equal((await tomar(ctx, "alta")).op.intentos, 1);
});

test("lo tomado queda marcado como enviado y lleva la cuenta, la época y el registro", async () => {
  const ctx = cuenta();
  await registrarBache(ctx, entrada, "alta");
  ctx.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].epoca = "e-1"; f[0].archivadaEn = "2026-12-01"; });
  const envio = await tomar(ctx, "alta");
  assert.deepEqual([envio.sello, envio.usuarioId, envio.archivada], [{ activa: "c-1", epoca: "e-1" }, "u-ana", true]);
  assert.ok((await leerCola(ctx))[0].enviadaEn);
});

test("sin cuenta abierta no sale nada", async () => {
  const ctx = cuenta();
  await registrarBache(ctx, entrada, "alta");
  ctx.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = null; });
  assert.deepEqual(await porSubir(ctx.base), []);
  assert.equal((await tomarParaEnviar(ctx.base, "alta")).que, "nada");
});

test("lo guardado sin cuenta no sale", async () => {
  const ctx = cuenta();
  ctx.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f.push(nuevaSinCuenta("COP")); });
  ctx.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = null; });
  await registrarBache({ base: ctx.base, cerveceria: { id: "", localId: "sin-cuenta", moneda: "COP" } }, entrada, "alta");
  assert.deepEqual(await porSubir(ctx.base), []);
  assert.equal((await tomarParaEnviar(ctx.base, "alta")).que, "nada");
  assert.equal(ctx.base.filas<OperacionCola>("cola")[0].enviadaEn, null);
});

test("un alta con un insumo propio sin subir espera, sin marcarse; con el insumo arriba, sale", async () => {
  const ctx = cuenta();
  const propio = await guardarInsumoPropio(ctx, cacao, "insumo");
  const receta = { ...entrada.receta, ingredientesLibres: [{
    id: "l", insumoPropioLocalId: propio.localId, nombre: "Cacao", cantidad: 1, unidad: "kg" as const,
    etapa: "hervor" as const, diaRelativo: null, nota: null,
  }] };
  await registrarBache(ctx, { ...entrada, receta }, "alta");
  assert.equal((await tomarParaEnviar(ctx.base, "alta")).que, "espera_insumos");
  assert.equal((await leerCola(ctx)).find((o) => o.operacionId === "alta")!.enviadaEn, null);
  ctx.base.retocar<InsumoPropioGuardado>("insumos", (f) => { Object.assign(f[0], { id: "i-1" }); });
  assert.equal((await tomarParaEnviar(ctx.base, "alta")).que, "enviar");
});

test("al aceptar sin nada detrás, el registro queda como la fila, con su base y sus líneas", async () => {
  const ctx = cuenta();
  const b = await registrarBache(ctx, entrada, "alta");
  ctx.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].epoca = "e-1"; });
  const envio = await tomar(ctx, "alta");
  assert.equal(await aceptar(ctx.base, envio, fila(b, { notas_cata: "de la nube" })), "guardada");
  const [r] = await leerBaches(ctx);
  assert.deepEqual([r.id, r.version, r.numeroBache, r.codigo, r.notasCata], ["s-1", 1, 4, "2026-004", "de la nube"]);
  assert.deepEqual(r.origen, { epoca: "e-1", revision: "rev-1" });
  assert.deepEqual(r.insumos, b.insumos);
  const [op] = await leerCola(ctx);
  assert.deepEqual([op.sincronizacion.estado, op.payload, op.intentos], ["sincronizado", null, 1]);
});

test("al aceptar con cambios detrás, toma lo del servidor y conserva lo editado y la baja", async () => {
  const ctx = cuenta();
  const b = await registrarBache(ctx, entrada, "alta");
  const envio = await tomar(ctx, "alta");
  await cambiarBache(ctx, b.localId, { notasCata: "mía", ogReal: 1.05, estado: "fermentando" }, "c1");
  await borrarBache(ctx, b.localId, "baja");
  await aceptar(ctx.base, envio, fila(b));
  const [r] = await leerBaches(ctx, true);
  assert.deepEqual([r.id, r.numeroBache, r.notasCata, r.ogReal, r.estado, r.ultimaOperacionId],
    ["s-1", 4, "mía", 1.05, "fermentando", "baja"]);
  assert.ok(r.deletedAt);
  assert.equal(r.origen!.revision, "rev-1");
});

test("una respuesta no se guarda si cambió la cuenta o la época, ni si la operación ya se cerró", async () => {
  for (const cambio of [
    (ctx: Contexto) => ctx.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = null; }),
    (ctx: Contexto) => ctx.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].epoca = "e-2"; }),
  ]) {
    const ctx = cuenta();
    const b = await registrarBache(ctx, entrada, "alta");
    const envio = await tomar(ctx, "alta");
    cambio(ctx);
    const antes = [ctx.base.filas("baches"), ctx.base.filas("cola")];
    assert.equal(await sigueVigente(ctx.base, envio.sello), false);
    for (const respuesta of [aceptar, aceptarAjeno, chocar]) {
      assert.equal(await respuesta(ctx.base, envio, fila(b)), "cambio");
    }
    assert.equal(await anotar(ctx.base, envio, { estado: "error", mensaje: "x" }), "cambio");
    assert.deepEqual([ctx.base.filas("baches"), ctx.base.filas("cola")], antes);
  }
  const ctx = cuenta();
  const b = await registrarBache(ctx, entrada, "alta");
  const envio = await tomar(ctx, "alta");
  assert.equal(await aceptar(ctx.base, envio, fila(b)), "guardada");
  assert.equal(await aceptar(ctx.base, envio, fila(b, { revision: "rev-9" })), "cerrada");
  assert.equal(await anotar(ctx.base, envio, { estado: "error", mensaje: "tarde" }), "cerrada");
  assert.equal((await leerBaches(ctx))[0].origen!.revision, "rev-1");
});

test("alta ajena sin nada detrás: manda la fila y se vuelve a leer", async () => {
  const ctx = cuenta();
  const b = await registrarBache(ctx, entrada, "alta");
  await aceptarAjeno(ctx.base, await tomar(ctx, "alta"), fila(b, { fg_real: 1.01, version: 3, revision: "rev-3" }));
  const [r] = await leerBaches(ctx);
  assert.deepEqual([r.id, r.fgReal, r.version, r.releer, r.origen!.revision], ["s-1", 1.01, 3, true, "rev-3"]);
  assert.deepEqual(r.insumos, b.insumos);
  assert.deepEqual(await estados(ctx), [["alta", "sincronizado"]]);
});

test("alta ajena con un cambio y una baja detrás: conflicto, y el registro solo recibe el id", async () => {
  const ctx = cuenta();
  const b = await registrarBache(ctx, entrada, "alta");
  const envio = await tomar(ctx, "alta");
  await cambiarBache(ctx, b.localId, { notasCata: "mía" }, "c1");
  await borrarBache(ctx, b.localId, "baja");
  const [antes] = await leerBaches(ctx, true);
  await aceptarAjeno(ctx.base, envio, fila(b, { fg_real: 1.01, version: 3 }));
  assert.deepEqual(await leerBaches(ctx, true), [{ ...antes, id: "s-1" }]);
  assert.deepEqual(await estados(ctx), [["alta", "sincronizado"], ["c1", "conflicto"], ["baja", "conflicto"]]);
  const sinc = (await leerCola(ctx))[1].sincronizacion as unknown as { versionServidor: number; nube: BacheLocal };
  assert.deepEqual([sinc.versionServidor, sinc.nube.fgReal, sinc.nube.origen!.revision], [3, 1.01, "rev-1"]);
});

test("un choque guarda la versión de la nube en la operación y no toca el registro", async () => {
  const ctx = cuenta();
  const b = await registrarBache(ctx, entrada, "alta");
  await aceptar(ctx.base, await tomar(ctx, "alta"), fila(b));
  await cambiarBache(ctx, b.localId, { notasCata: "mía" }, "c1");
  const antes = await leerBaches(ctx);
  await chocar(ctx.base, await tomar(ctx, "c1"), fila(b, { notas_cata: "suya", version: 2, revision: "rev-2" }));
  assert.deepEqual(await leerBaches(ctx), antes);
  const [, op] = await leerCola(ctx);
  assert.equal(op.sincronizacion.estado, "conflicto");
  assert.equal((op.sincronizacion as unknown as { nube: BacheLocal }).nube.notasCata, "suya");
  assert.deepEqual(await porSubir(ctx.base), []);
});
