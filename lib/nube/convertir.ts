/**
 * Del equipo a las columnas de la base y al revés (contrato `ola2-cuenta-sync` §3). Todo puro.
 * Los nombres y lo que se puede enviar salen de `001_base.sql` y `004_rpc.sql`.
 */
import type { BacheLocal } from "../almacen-baches";
import type { CampoSync, ParamsRegistrarBache } from "../db/tipos-bd";
import type { FilaBache, FilaInsumoDeBache } from "./respuestas";

type Linea = BacheLocal["insumos"][number];

/** Los datos que se pueden editar, con los decimales que guarda la base (null: no es un número). */
const EDITABLES = [
  ["estado", "estado", null],
  ["ogReal", "og_real", 4],
  ["fgReal", "fg_real", 4],
  ["abvReal", "abv_real", 2],
  ["litrosFermentadorRealesMl", "litros_fermentador_reales_ml", 0],
  ["notasProceso", "notas_proceso", null],
  ["notasCata", "notas_cata", null],
  ["trazasNota", "trazas_nota", null],
] as const;

export type Campo = (typeof EDITABLES)[number][0];
export type DatosEditables = Pick<BacheLocal, Campo>;

/** Redondea como `numeric(p, n)`: sobre el texto decimal y la mitad hacia arriba. Aquí no hay negativos. */
function redondear(x: number, decimales: number) {
  const [cifras, exponente = "0"] = String(x).split("e");
  return Number(`${Math.round(Number(`${cifras}e${Number(exponente) + decimales}`))}e-${decimales}`);
}

export function comoLaBase(valor: string | number | null | undefined, decimales: number | null) {
  return typeof valor === "number" && decimales !== null ? redondear(valor, decimales) : valor ?? null;
}

/** Cuáles de los 8 datos editables la base vería distintos. */
export function camposDistintos(a: DatosEditables, b: DatosEditables): Campo[] {
  return EDITABLES.filter(([campo, , decimales]) => comoLaBase(a[campo], decimales) !== comoLaBase(b[campo], decimales))
    .map(([campo]) => campo);
}

export function mismosOcho(a: DatosEditables, b: DatosEditables): boolean {
  return !camposDistintos(a, b).length;
}

const texto = (n: number | null) => (n === null ? null : String(n));

function deFilaLinea(l: FilaInsumoDeBache): Linea {
  return {
    tipo: l.tipo as Linea["tipo"], insumoCatalogoId: l.insumo_catalogo_id, nombre: l.nombre, esPropio: l.es_propio,
    cantidad: l.cantidad, unidad: l.unidad as Linea["unidad"], uso: l.uso as Linea["uso"],
    etapa: l.etapa as Linea["etapa"], diaRelativo: l.dia_relativo, minutos: l.minutos, alfaAcidos: l.alfa_acidos,
    lovibond: l.lovibond, atenuacionPct: l.atenuacion_pct, cultivoTipo: l.cultivo_tipo as Linea["cultivoTipo"],
    cultivoPapel: l.cultivo_papel as Linea["cultivoPapel"], costoUnitario: texto(l.costo_unitario),
    unidadCosto: l.unidad_costo as Linea["unidadCosto"], costoLinea: texto(l.costo_linea), nota: l.nota,
    alergenos: {
      estado: l.alergenos_estado as Linea["alergenos"]["estado"], codigos: l.alergenos,
      detalleOtros: l.alergenos_detalle,
    },
    customIngredientLocalId: l.insumos_propios?.local_id ?? null,
  };
}

/**
 * La fila de la nube como registro del equipo. Lo que la fila no trae se toma de `previo`: las líneas
 * y la receta local si no se pidieron, y la marca `releer`. La nube solo guarda uuid: los ids locales
 * de la receta y de los insumos propios vienen aparte.
 */
export function deFilaBache(
  f: FilaBache, { epoca, previo }: { epoca: string | null; previo?: BacheLocal }
): BacheLocal {
  const receta = f.receta_congelada as unknown as BacheLocal["recetaCongelada"];
  return {
    ...previo,
    id: f.id, breweryId: f.brewery_id, localId: previo?.localId ?? f.local_id, version: f.version,
    updatedAt: f.updated_at, deletedAt: f.deleted_at, ultimaOperacionId: f.ultima_operacion_id,
    origen: { epoca, revision: f.revision },
    recipeId: f.recipe_id, recipeLocalId: f.recetas?.local_id ?? (previo ? previo.recipeLocalId : receta.id || null),
    numeroBache: f.numero_bache, numeroProvisional: f.numero_provisional, anio: f.anio, codigo: f.codigo,
    nombreReceta: f.nombre_receta, estiloId: f.estilo_id, estiloNombre: f.estilo_nombre,
    estiloPropioNombre: f.estilo_propio_nombre, estado: f.estado, fechaCoccion: f.fecha_coccion,
    fechaEmpaque: f.fecha_empaque, coccionLocalId: f.coccion_local_id,
    confirmadoDistintoDe: f.confirmado_distinto_de,
    litrosPlanMl: f.litros_plan_ml, litrosFermentadorRealesMl: f.litros_fermentador_reales_ml,
    ogPlan: f.og_plan, ogReal: f.og_real, fgPlan: f.fg_plan, fgReal: f.fg_real, abvReal: f.abv_real,
    ibuReal: f.ibu_real, srm: f.srm, phMaceradoReal: f.ph_macerado_real,
    eficienciaRealPct: f.eficiencia_real_pct, litrosLoteMl: f.litros_lote_ml,
    mermaFermentadorMl: f.merma_fermentador_ml, mermaEnvasadoMl: f.merma_envasado_ml,
    mermaConfirmadaPor: f.merma_confirmada_por, mermaConfirmadaPorNombre: f.merma_confirmada_por_nombre,
    mermaConfirmadaEn: f.merma_confirmada_en,
    moneda: f.moneda as BacheLocal["moneda"], costoTotal: texto(f.costo_total),
    costoLitroVendible: texto(f.costo_litro_vendible), costoCompleto: f.costo_completo,
    trazas: f.trazas, trazasNota: f.trazas_nota, recetaCongelada: receta,
    notasProceso: f.notas_proceso, notasCata: f.notas_cata, resumenAgente: f.resumen_agente,
    creadoPor: f.creado_por, creadoPorNombre: f.creado_por_nombre,
    insumos: f.bache_insumos?.map(deFilaLinea) ?? previo?.insumos ?? [],
  };
}

/** Los argumentos de `registrar_bache`. La cervecería es la del envío, no la guardada en la operación. */
export function paraRegistrar(breweryId: string, operacionId: string, payload: ParamsRegistrarBache) {
  return {
    p_brewery_id: breweryId, p_operacion_id: operacionId, p_bache: payload.bache, p_insumos: payload.insumos,
    p_confirmado_distinto: payload.confirmadoDistinto ?? false,
  };
}

/** La receta que un alta necesita, tomada de la copia congelada del bache. */
export function altaDeReceta(breweryId: string, { bache }: ParamsRegistrarBache) {
  return {
    brewery_id: breweryId, local_id: bache.recipeLocalId, nombre: bache.nombreReceta, estilo_id: bache.estiloId,
    estilo_nombre: bache.estiloNombre, estilo_propio_nombre: bache.estiloPropioNombre,
    volumen_ml: bache.litrosPlanMl, esquema_version: bache.recetaCongelada.esquema ?? 1,
    payload: bache.recetaCongelada,
  };
}

/** Lo que manda un `PATCH`. De un bache cerrado la base solo acepta las notas de cata y la baja. */
export function cambioDeBache(
  accion: "cambio" | "baja", payload: CampoSync | BacheLocal, operacionId: string
): Record<string, unknown> {
  const firma = { ultima_operacion_id: operacionId };
  if (accion === "baja") return { deleted_at: payload.deletedAt, ...firma };
  // Un cambio manda que el bache sigue activo: así «recuperar» no se pierde al juntarse con la edición
  // siguiente. No revive nada por accidente: solo se aplica sobre la `revision` que este equipo vio.
  const activo = { deleted_at: null, ...firma };
  const bache = payload as BacheLocal;
  if (bache.estado === "cerrado") return { notas_cata: bache.notasCata, ...activo };
  return {
    ...Object.fromEntries(EDITABLES.map(([campo, columna, d]) => [columna, comoLaBase(bache[campo], d)])),
    resumen_agente: bache.resumenAgente,
    ...activo,
  };
}

/** ¿La fila tiene la firma de esa operación y todo lo que se envió con ella? Del borrado, solo si lo está. */
export function tieneLoEnviado(f: FilaBache, enviado: Record<string, unknown>): boolean {
  const fila = f as unknown as Record<string, unknown>;
  // La hora del borrado puede volver escrita de otra forma: basta con que coincida si lo está o no.
  return Object.entries(enviado).every(([columna, valor]) =>
    columna === "deleted_at" ? (fila[columna] === null) === (valor === null) : fila[columna] === valor);
}
