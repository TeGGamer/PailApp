import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { registrarBache, type BacheLocal } from "../lib/almacen-baches";
import { leerCola } from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { ParamsRegistrarBache } from "../lib/db/tipos-bd";
import {
  altaDeReceta, cambioDeBache, deFilaBache, mismosOcho, paraRegistrar, tieneLoEnviado,
} from "../lib/nube/convertir";
import type { FilaBache } from "../lib/nube/respuestas";
import { baseConSinCuenta } from "./base-en-memoria";

const sql = (archivo: string) => readFileSync(`supabase/migrations/${archivo}`, "utf8").replace(/\r/g, "");
const BASE = sql("001_base.sql");

function concedidas(orden: "INSERT" | "UPDATE", tabla: string): string[] {
  const hallado = new RegExp(`GRANT ${orden} \\(([^)]*)\\)\\s*ON public\\.${tabla} TO`).exec(BASE);
  assert.ok(hallado, `falta el GRANT ${orden} de ${tabla}`);
  return hallado[1].split(",").map((c) => c.trim()).filter(Boolean);
}

const fuera = (columnas: string[], permitidas: string[]) => columnas.filter((c) => !permitidas.includes(c));

async function alta() {
  const ctx = { base: baseConSinCuenta("planta"), cerveceria: { id: "", localId: "planta", moneda: "COP" as const } };
  const bache = await registrarBache(ctx, {
    receta: { ...RECETAS_EJEMPLO[0], id: "receta-mia", volumenFinalLitros: 110 }, fechaCoccion: "2026-12-10",
    metricas: { og: 1.052, fg: 1.012, ibuRealAltura: 35.4, srm: 8.1 }, notasCata: "fresca",
  }, "op-alta");
  return { bache, payload: (await leerCola(ctx))[0].payload as ParamsRegistrarBache };
}

/** Una fila como la devolvería la base para ese bache. */
function filaDe(b: BacheLocal, cambios: Partial<FilaBache> = {}): FilaBache {
  const columnas = concedidas("INSERT", "baches");
  const fila = Object.fromEntries(columnas.map((c) => {
    const campo = c.replace(/_([a-z])/g, (_, l: string) => l.toUpperCase());
    return [c, (b as unknown as Record<string, unknown>)[campo] ?? null];
  }));
  return {
    ...fila, id: "s-1", brewery_id: "c-1", local_id: b.localId, recipe_id: "r-1", numero_bache: 7, anio: 2026,
    codigo: "2026-007", version: 3, updated_at: "2026-12-11T00:00:00+00:00", deleted_at: null,
    creado_por: "u-1", creado_por_nombre: "Ana", cambio: 9, revision: "rev-1", ultima_operacion_id: "op-x",
    litros_lote_ml: null, merma_fermentador_ml: null, merma_envasado_ml: null, merma_confirmada_por: null,
    merma_confirmada_por_nombre: null, merma_confirmada_en: null,
    ...cambios,
  } as unknown as FilaBache;
}

test("solo se envían columnas que la base deja escribir", async () => {
  const { bache, payload } = await alta();
  assert.deepEqual(fuera(Object.keys(altaDeReceta("c-1", payload)), concedidas("INSERT", "recetas")), []);
  const cambio = cambioDeBache("cambio", bache, "op");
  assert.deepEqual(fuera(Object.keys(cambio), concedidas("UPDATE", "baches")), []);
  // Los 8 datos, el resumen, que sigue activo y la operación: ni uno más.
  assert.equal(Object.keys(cambio).length, 11);
  assert.equal(cambio.deleted_at, null);
  assert.deepEqual(fuera(Object.keys(cambioDeBache("baja", { ...bache, deletedAt: "2026-12-12" }, "op")),
    concedidas("UPDATE", "baches")), []);
});

test("de un bache cerrado solo sale lo que su trigger acepta", async () => {
  const { bache } = await alta();
  const aceptadas = /ARRAY\['notas_cata'[\s\S]*?\]/.exec(BASE)![0].match(/'([a-z_]+)'/g)!.map((c) => c.slice(1, -1));
  const cerrado = { ...bache, estado: "cerrado" as const, deletedAt: "2026-12-12" };
  for (const accion of ["cambio", "baja"] as const) {
    assert.deepEqual(fuera(Object.keys(cambioDeBache(accion, cerrado, "op")), aceptadas), []);
  }
  assert.deepEqual(Object.keys(cambioDeBache("cambio", cerrado, "op")),
    ["notas_cata", "deleted_at", "ultima_operacion_id"]);
  assert.deepEqual(cambioDeBache("baja", cerrado, "op"), { deleted_at: "2026-12-12", ultima_operacion_id: "op" });
});

test("el alta manda con su nombre cada dato que la función de la base lee", async () => {
  const { payload } = await alta();
  const rpc = sql("004_rpc.sql");
  const funcion = rpc.slice(rpc.indexOf("CREATE FUNCTION public.registrar_bache"));
  const cuerpo = funcion.slice(0, funcion.indexOf("$$;"));
  const lee = (de: string) => [...new Set([...cuerpo.matchAll(new RegExp(`${de} ->>? '([A-Za-z]+)'`, "g"))].map((m) => m[1]))];
  const args = paraRegistrar("c-1", "op", payload);
  // `fechaEmpaque`, la merma y el costo van vacíos al nacer, pero la clave tiene que estar.
  assert.deepEqual(lee("p_bache").filter((k) => !(k in args.p_bache)), []);
  assert.deepEqual(lee("v_linea").filter((k) => !(k in args.p_insumos[0])), []);
  const parametros = [...funcion.slice(0, funcion.indexOf("RETURNS")).matchAll(/\b(p_[a-z_]+)\s+(uuid|jsonb|boolean)/g)];
  assert.deepEqual(Object.keys(args), parametros.map((m) => m[1]));
});

test("la receta sale de la copia congelada del bache", async () => {
  const { bache, payload } = await alta();
  assert.deepEqual(altaDeReceta("c-1", payload), {
    brewery_id: "c-1", local_id: "receta-mia", nombre: bache.nombreReceta, estilo_id: bache.estiloId,
    estilo_nombre: bache.estiloNombre, estilo_propio_nombre: null, volumen_ml: 110_000,
    esquema_version: bache.recetaCongelada.esquema ?? 1, payload: bache.recetaCongelada,
  });
});

test("los 8 datos se comparan con los decimales de la base", async () => {
  const { bache } = await alta();
  const con = { ...bache, ogReal: 1.05005, fgReal: 1.012, abvReal: 4.985 };
  assert.ok(mismosOcho(con, { ...con, ogReal: 1.0501, abvReal: 4.99 }));
  assert.ok(!mismosOcho(con, { ...con, ogReal: 1.05 }));
  // Sobre el número escrito: `toFixed(4)` daría 1.0111 y la base guarda 1.0112.
  assert.ok(mismosOcho({ ...con, fgReal: 1.01115 }, { ...con, fgReal: 1.0112 }));
  assert.ok(!mismosOcho({ ...con, fgReal: 1.01115 }, { ...con, fgReal: 1.0111 }));
  assert.ok(!mismosOcho(con, { ...con, abvReal: 4.98 }));
  assert.ok(!mismosOcho(con, { ...con, fgReal: null }));
  for (const [campo, otro] of [["estado", "fermentando"], ["litrosFermentadorRealesMl", 90_000],
    ["notasProceso", "x"], ["notasCata", "y"], ["trazasNota", "z"]] as const) {
    assert.ok(!mismosOcho(bache, { ...bache, [campo]: otro }), campo);
  }
  // Lo que no es editable no cuenta.
  const otro = { ...bache, nombreReceta: "otra", version: 99 };
  assert.ok(mismosOcho(bache, otro));
});

test("la fila de la nube se vuelve registro: ids, origen y datos; lo que no trae se conserva", async () => {
  const { bache } = await alta();
  const local = { ...bache, releer: true };
  const fila = filaDe(local, { og_real: 1.05, notas_cata: "de la nube", costo_total: 1234.5 });
  const r = deFilaBache(fila, { epoca: "e-1", previo: local });
  assert.deepEqual(r.origen, { epoca: "e-1", revision: "rev-1" });
  assert.deepEqual([r.id, r.breweryId, r.version, r.numeroBache, r.codigo, r.recipeId, r.ogReal, r.notasCata, r.costoTotal],
    ["s-1", "c-1", 3, 7, "2026-007", "r-1", 1.05, "de la nube", "1234.5"]);
  assert.deepEqual(r.insumos, local.insumos);
  assert.equal(r.recipeLocalId, "receta-mia");
  assert.equal(r.releer, true);
});

test("ninguna columna se queda por el camino", async () => {
  const { bache } = await alta();
  // Todas con algo dentro y sin registro previo: un campo olvidado saldría vacío.
  const llena = filaDe(bache, {
    fecha_empaque: "2026-12-20", coccion_local_id: "c-9", litros_fermentador_reales_ml: 90_000, og_real: 1.05,
    fg_real: 1.01, abv_real: 5.2, ph_macerado_real: 5.3, eficiencia_real_pct: 70, costo_total: 1234.5,
    costo_litro_vendible: 12.5, trazas_nota: "maní", notas_proceso: "p", notas_cata: "c",
    estilo_propio_nombre: "De la casa",
  });
  const vueltas = filaDe(deFilaBache(llena, { epoca: null }), { costo_total: 1234.5, costo_litro_vendible: 12.5 });
  const columnas = concedidas("INSERT", "baches").filter((c) => c !== "brewery_id" && c !== "recipe_id");
  for (const columna of columnas) {
    const de = (f: FilaBache) => (f as unknown as Record<string, unknown>)[columna];
    assert.notEqual(de(llena), null, columna);
    assert.deepEqual(de(vueltas), de(llena), columna);
  }
});

test("las líneas que vienen con la fila reemplazan a las del equipo", async () => {
  const { bache } = await alta();
  const linea = {
    id: "l", brewery_id: "c-1", batch_id: "s-1", tipo: "libre", insumo_catalogo_id: null, custom_ingredient_id: "i-1",
    nombre: "Cacao", es_propio: true, cantidad: 2, unidad: "kg", uso: null, etapa: "hervor", dia_relativo: 3,
    minutos: 10, alfa_acidos: null, lovibond: null, atenuacion_pct: null, cultivo_tipo: null, cultivo_papel: null,
    costo_unitario: 250.5, unidad_costo: "g", costo_linea: null, nota: "tostado", alergenos_estado: "con_alergenos",
    alergenos: ["mani"], alergenos_detalle: null,
  };
  const r = deFilaBache(filaDe(bache, { bache_insumos: [{ ...linea, insumos_propios: { local_id: "cacao-local" } }] }),
    { epoca: null });
  assert.equal(r.insumos.length, 1);
  assert.deepEqual(
    [r.insumos[0].nombre, r.insumos[0].customIngredientLocalId, r.insumos[0].costoUnitario, r.insumos[0].diaRelativo,
      r.insumos[0].alergenos.codigos],
    ["Cacao", "cacao-local", "250.5", 3, ["mani"]]);
  // Sin registro previo y sin pedir la receta, sale de la copia congelada.
  assert.equal(r.recipeLocalId, "receta-mia");
  // Si la fila la trae, manda la de la nube.
  const conReceta = filaDe(bache, { recetas: { local_id: "receta-de-alla" } });
  assert.equal(deFilaBache(conReceta, { epoca: null }).recipeLocalId, "receta-de-alla");
  assert.equal(deFilaBache(conReceta, { epoca: null, previo: bache }).recipeLocalId, "receta-de-alla");
});

test("lo enviado está en la fila solo si coincide todo, y una fila borrada no cuenta para un cambio", async () => {
  const { bache } = await alta();
  const enviado = cambioDeBache("cambio", { ...bache, ogReal: 1.05005 }, "op-2");
  const fila = filaDe(bache, { ...(enviado as Partial<FilaBache>) });
  assert.ok(tieneLoEnviado(fila, enviado));
  assert.ok(!tieneLoEnviado({ ...fila, ultima_operacion_id: "otra" }, enviado));
  assert.ok(!tieneLoEnviado({ ...fila, og_real: 1.06 }, enviado));
  assert.ok(!tieneLoEnviado({ ...fila, deleted_at: "2026-12-12T00:00:00+00:00" }, enviado));
  const baja = cambioDeBache("baja", { ...bache, deletedAt: "2026-12-12T00:00:00.000Z" }, "op-3");
  assert.ok(tieneLoEnviado({ ...fila, ultima_operacion_id: "op-3", deleted_at: "2026-12-12T00:00:00+00:00" }, baja));
  assert.ok(!tieneLoEnviado({ ...fila, ultima_operacion_id: "op-3" }, baja));
});
