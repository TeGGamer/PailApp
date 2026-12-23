import {
  cambiarLocal, copiarAlergenos, delaCerveceria, leerInsumosPropios, leerLocales, nuevoIdLocal,
  pertenece, recortar, type ContextoLocal, type FilaCola,
} from "./almacen-insumos-propios";
import { exigirVisible } from "./almacen-cerveceria";
import { CATALOGO_FERMENTABLES, CATALOGO_LEVADURAS, CATALOGO_LUPULOS, levaduraEfectivaDe } from "./brewing/catalogo-insumos";
import type { ResultadoMetricasReceta } from "./brewing/calculos";
import { eficienciaDe, litrosFrios, type CoccionRegistrada } from "./brewing/eficiencia";
import { ID_RECETA_INICIAL } from "./brewing/receta-nueva";
import { RECETAS_EJEMPLO } from "./brewing/recetas-ejemplo";
import { empiezaPorPalabras } from "./brewing/normalizar";
import type { RecetaCervecera } from "./brewing/types";
import { transaccion, type Filas } from "./db/base-local";
import {
  DIA_RELATIVO_MAX, ESTILO_BASE_PROPIO_DEFECTO, ESTILO_SIN_ESTILO, ETAPA_DESDE_USO,
  ETAPAS_INSUMO, LIMITES_TEXTO, TABLAS_LOCALES, UNIDADES_LINEA,
  type AlergenosDeInsumo, type BacheRegistrado, type CamposRecetaD21, type InsumoPropioGuardado,
  type ParamsRegistrarBache, type ResumenBacheCandidato,
} from "./db/tipos-bd";
import { litrosAMl } from "./db/unidades";

type Receta = RecetaCervecera & CamposRecetaD21;
type Linea = ParamsRegistrarBache["insumos"][number];
export interface BacheLocal extends BacheRegistrado {
  recipeLocalId: string | null;
  insumos: Linea[];
}

/** La receta en blanco y las de ejemplo tienen el mismo id en todos los equipos. */
const IDS_FIJOS: ReadonlySet<string> = new Set([ID_RECETA_INICIAL, ...RECETAS_EJEMPLO.map((r) => r.id)]);

const catalogos = {
  fermentable: CATALOGO_FERMENTABLES, lupulo: CATALOGO_LUPULOS, levadura: CATALOGO_LEVADURAS,
};

/** Una malta renombrada puede ser otra cosa: no hereda «sin alérgenos». Los declarados sí se heredan. */
function alergenosDeFicha(tipo: Linea["tipo"], nombre: string, ficha?: { alergenos?: AlergenosDeInsumo; nombre: string }) {
  if (tipo === "fermentable" && ficha?.alergenos?.estado === "sin_alergenos" &&
      !empiezaPorPalabras(ficha.nombre.toLowerCase(), nombre.toLowerCase())) return undefined;
  return ficha?.alergenos;
}

export async function extraerInsumos(ctx: ContextoLocal, receta: Receta): Promise<Linea[]> {
  return lineasDeReceta(await leerInsumosPropios(ctx), ctx.cerveceria.moneda, receta);
}

/** La base guarda 4 decimales y exige más de 0: menos que esto queda en 0 y el bache se rechaza. */
const CANTIDAD_MINIMA = 0.00005;

/** Los topes de la base, por caracteres como ella: con más, el bache no subiría nunca. No se recorta. */
function cabe(texto: string | null | undefined, maximo: number, que: string) {
  if (Array.from(texto ?? "").length > maximo) throw new Error(`${que} es muy largo: máximo ${maximo} caracteres.`);
}

/** La base solo guarda de 0 a 100. Una medida fuera de ahí queda en la cocción, no en el bache. */
function eficienciaQueCabe(coccion: CoccionRegistrada | undefined) {
  const medida = coccion ? eficienciaDe(coccion, "fermentador") : null;
  return medida !== null && medida >= 0 && medida <= 100 ? medida : null;
}

function lineasDeReceta(propios: InsumoPropioGuardado[], moneda: string, receta: Receta): Linea[] {
  const lineas: Linea[] = [];
  function agregar(datos: Pick<Linea, "tipo" | "nombre" | "cantidad" | "unidad" | "etapa"> & Partial<Linea>) {
    const { tipo, cantidad, etapa, diaRelativo = null } = datos;
    if (!Number.isFinite(cantidad) || cantidad < CANTIDAD_MINIMA || !ETAPAS_INSUMO.includes(etapa) ||
        !UNIDADES_LINEA.includes(datos.unidad) || (diaRelativo !== null &&
          (!Number.isInteger(diaRelativo) || diaRelativo < 0 || diaRelativo > DIA_RELATIVO_MAX))) {
      throw new Error("Cantidad, unidad, etapa o día inválido.");
    }
    const catalogo = tipo === "libre" || tipo === "adicion" || tipo === "sal" ? undefined :
      catalogos[tipo].find((c) => c.id === datos.insumoCatalogoId);
    const ref = datos.customIngredientLocalId ?? (catalogo ? null : datos.insumoCatalogoId);
    const propio = propios.find((i) => i.localId === ref && i.tipo === tipo);
    if ((tipo === "libre" || datos.customIngredientLocalId) && !propio) {
      throw new Error("Falta el insumo propio de esta cervecería.");
    }
    if (propio && propio.moneda !== moneda) throw new Error("La moneda del insumo no coincide.");
    const ficha: { alergenos?: AlergenosDeInsumo; id: string; nombre: string } | undefined = catalogo;
    const nombre = recortar(propio?.nombre ?? datos.nombre, LIMITES_TEXTO.nombreInsumo);
    if (!nombre) throw new Error("Falta el nombre del insumo.");
    const costoUnitario = propio ? propio.costoUnitario : datos.costoUnitario ?? null;
    lineas.push({
      tipo, nombre, cantidad, etapa, diaRelativo, unidad: datos.unidad,
      uso: datos.uso ?? null, minutos: datos.minutos ?? null, nota: recortar(datos.nota ?? "", LIMITES_TEXTO.nota) || null,
      alfaAcidos: datos.alfaAcidos ?? null, lovibond: datos.lovibond ?? null,
      cultivoTipo: datos.cultivoTipo ?? null, cultivoPapel: datos.cultivoPapel ?? null,
      atenuacionPct: datos.atenuacionPct ?? null, costoLinea: null,
      costoUnitario, unidadCosto: costoUnitario === null ? null : propio?.unidadCosto ?? datos.unidadCosto ?? null,
      esPropio: !!propio || (!catalogo && tipo !== "sal" && tipo !== "adicion"),
      customIngredientLocalId: propio?.localId ?? null, insumoCatalogoId: propio ? null : catalogo?.id ?? null,
      alergenos: copiarAlergenos(propio?.alergenos ?? alergenosDeFicha(tipo, nombre, ficha)),
    });
  }

  for (const f of receta.fermentables) {
    if (f.kg === 0) continue;
    agregar({ tipo: "fermentable", nombre: f.nombre, insumoCatalogoId: f.insumoId, cantidad: f.kg,
      unidad: "kg", lovibond: f.lovibond, costoUnitario: String(f.costoKgCop), unidadCosto: "kg", uso: "macerado",
      etapa: "macerado" });
  }
  for (const l of receta.lupulos) {
    if (l.gramos === 0) continue;
    agregar({ tipo: "lupulo", nombre: l.nombre, insumoCatalogoId: l.insumoId, cantidad: l.gramos, unidad: "g",
      uso: l.uso, etapa: ETAPA_DESDE_USO[l.uso], minutos: l.minutos, alfaAcidos: l.alfaAcidos,
      costoUnitario: String(l.costoKgCop), unidadCosto: "kg" });
  }
  const cepa = levaduraEfectivaDe(receta);
  agregar({ tipo: "levadura", insumoCatalogoId: receta.levaduraId, nombre: cepa.nombre, unidad: "sobre",
    cantidad: receta.sobresLevadura, atenuacionPct: cepa.atenuacionPct, etapa: "fermentacion", uso: "fermentacion",
    cultivoPapel: "primaria", cultivoTipo: receta.cultivoPrimarioTipo ?? null,
    costoUnitario: moneda === "COP" ? String(cepa.costoSobreCop) : null, unidadCosto: "sobre" });
  // Campo por campo: un dato de más en la receta (un costo sin su unidad) no debe llegar a la línea.
  for (const c of receta.cultivosAdicionales ?? []) {
    agregar({ tipo: "levadura", nombre: c.nombre, insumoCatalogoId: c.insumoCatalogoId,
      customIngredientLocalId: c.insumoPropioLocalId, cultivoTipo: c.tipo, cultivoPapel: c.papel, cantidad: c.cantidad,
      unidad: c.unidad, atenuacionPct: c.atenuacionPct, etapa: c.etapa, diaRelativo: c.diaRelativo });
  }
  for (const f of receta.ingredientesLibres ?? []) {
    agregar({ tipo: "libre", nombre: f.nombre, customIngredientLocalId: f.insumoPropioLocalId, cantidad: f.cantidad,
      unidad: f.unidad, etapa: f.etapa, diaRelativo: f.diaRelativo, nota: f.nota });
  }
  for (const a of receta.adicionesHervor ?? []) {
    if (a.cantidad > 0) {
      agregar({ tipo: "adicion", nombre: a.nombre, cantidad: a.cantidad, unidad: a.unidad, minutos: a.minutos,
        etapa: "hervor", uso: "hervor" });
    }
  }
  for (const [nombre, cantidad] of Object.entries({ ...receta.planta?.sales })) {
    if (nombre !== "acidoMl" && cantidad > 0) {
      agregar({ tipo: "sal", nombre, cantidad, unidad: "g", etapa: "macerado", uso: "macerado" });
    }
  }
  return lineas;
}

export function leerBaches(ctx: ContextoLocal, incluirBajas = false) {
  return leerLocales<BacheLocal>(ctx, TABLAS_LOCALES.baches, incluirBajas);
}

type BusquedaLocal = Pick<BacheLocal, "recipeLocalId" | "nombreReceta" | "fechaCoccion" | "litrosPlanMl">;

function dia(fecha: string) {
  const ms = Date.parse(fecha);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== fecha) throw new Error("Fecha de cocción inválida.");
  return ms / 86_400_000;
}

function parecidos(baches: BacheLocal[], datos: BusquedaLocal) {
  const fecha = dia(datos.fechaCoccion);
  return baches.filter((b) =>
    (datos.recipeLocalId && b.recipeLocalId ? b.recipeLocalId === datos.recipeLocalId :
      b.nombreReceta.trim().toLowerCase() === datos.nombreReceta.trim().toLowerCase()) &&
    Math.abs(dia(b.fechaCoccion) - fecha) <= 1 &&
    Math.abs(b.litrosPlanMl - datos.litrosPlanMl) * 10 <= datos.litrosPlanMl
  );
}

export async function buscarBachesParecidos(ctx: ContextoLocal, datos: BusquedaLocal) {
  return parecidos(await leerBaches(ctx), datos);
}

export class PosibleDuplicado extends Error {
  constructor(readonly candidatos: BacheLocal[]) {
    super("Hay baches parecidos. Confirma si es otro antes de guardar.");
  }
}

export interface EntradaBache {
  receta: Receta;
  fechaCoccion: string;
  metricas: Pick<ResultadoMetricasReceta, "og" | "fg" | "ibuRealAltura" | "srm">;
  /** Registro del historial de cocciones. No se modifica ni se borra con el bache. */
  coccion?: CoccionRegistrada;
  confirmadoDistinto?: boolean;
  notasProceso?: string;
  notasCata?: string;
  trazas?: string[];
  trazasNota?: string;
}

function resumen(b: Pick<BacheRegistrado, "nombreReceta" | "fechaCoccion" | "litrosPlanMl" | "estado">) {
  return `${b.fechaCoccion} · ${b.nombreReceta} · ${b.litrosPlanMl} ml · ${b.estado}`;
}

/** Las notas del bache nunca se recortan: si pasan el tope, error y no se guarda nada (E-026 L2). */
function notaBache(texto: string, cual: "proceso" | "cata") {
  const nota = texto.trim();
  if (Array.from(nota).length > LIMITES_TEXTO.notasBache) {
    throw new Error(`Las notas de ${cual} pasan el tope de ${LIMITES_TEXTO.notasBache} caracteres.`);
  }
  return nota;
}

export function registrarBache(ctx: ContextoLocal, entrada: EntradaBache, operacionId = nuevoIdLocal()) {
  return cambiarLocal<BacheLocal>(ctx, "bache", undefined, operacionId, "rpc", (sync, _, todos, filas) => {
    const { receta, fechaCoccion, metricas, coccion } = entrada;
    if (coccion && (coccion.recetaId !== receta.id || coccion.fecha !== fechaCoccion)) {
      throw new Error("La cocción no corresponde a esta receta y fecha.");
    }
    const datos = {
      fechaCoccion, recipeLocalId: receta.id || null, nombreReceta: receta.nombre.trim(),
      litrosPlanMl: litrosAMl(receta.volumenFinalLitros),
    };
    if (!datos.litrosPlanMl || !datos.nombreReceta) throw new Error("Falta el volumen o el nombre de la receta.");
    // En la nube, dos recetas distintas con el mismo id quedarían como una sola.
    if (IDS_FIJOS.has(receta.id)) throw new Error("Guarda esta receta como tuya antes de registrar el bache.");
    cabe(datos.nombreReceta, 200, "El nombre de la receta");
    // La base admite 100, y el id de la cocción es `receta|fecha`, con el mismo tope.
    cabe(receta.id, coccion ? 89 : 100, "El identificador de la receta");
    const candidatos = parecidos(todos.filter((b) => !b.deletedAt), datos);
    if (candidatos.length && !entrada.confirmadoDistinto) throw new PosibleDuplicado(candidatos);
    const anio = fechaCoccion.slice(0, 4);
    const numero = 1 + todos.filter((b) => b.fechaCoccion.startsWith(anio)).length;
    const propios = delaCerveceria(ctx, filas.insumos as InsumoPropioGuardado[]);
    const insumos = lineasDeReceta(propios, ctx.cerveceria.moneda, receta);
    const propio = recortar(receta.estiloPropioNombre ?? "", LIMITES_TEXTO.estiloPropioNombre) || null;
    const estiloId = propio && (!receta.estiloId || receta.estiloId === ESTILO_SIN_ESTILO)
      ? ESTILO_BASE_PROPIO_DEFECTO : receta.estiloId;
    cabe(estiloId, 80, "El identificador del estilo");
    cabe(receta.estiloNombre, 120, "El nombre del estilo");
    const bache: ParamsRegistrarBache["bache"] = {
      ...datos, localId: sync.localId, numeroProvisional: `${anio}-#${numero}`,
      estiloId, estiloNombre: receta.estiloNombre, estiloPropioNombre: propio, estado: "cocinando",
      fechaEmpaque: null, coccionLocalId: coccion?.id ?? null,
      confirmadoDistintoDe: candidatos.map((c) => c.id || c.localId),
      litrosFermentadorRealesMl: coccion?.fermentador ? litrosAMl(litrosFrios(coccion.fermentador)) : null,
      ogPlan: metricas.og, ogReal: coccion?.fermentador?.densidad ?? null, fgPlan: metricas.fg, fgReal: null,
      abvReal: null, ibuReal: metricas.ibuRealAltura, srm: metricas.srm, phMaceradoReal: null,
      eficienciaRealPct: eficienciaQueCabe(coccion),
      litrosLoteMl: null, mermaFermentadorMl: null, moneda: ctx.cerveceria.moneda,
      costoTotal: null, costoLitroVendible: null, costoCompleto: !insumos.some((i) => i.tipo === "libre"),
      trazas: [...new Set(entrada.trazas)], trazasNota: recortar(entrada.trazasNota ?? "", LIMITES_TEXTO.trazasNota) || null,
      recetaCongelada: structuredClone(receta), notasProceso: notaBache(entrada.notasProceso ?? "", "proceso"),
      notasCata: notaBache(entrada.notasCata ?? "", "cata"),
      resumenAgente: resumen({ ...datos, estado: "cocinando" }),
    };
    const payload: ParamsRegistrarBache = {
      breweryId: sync.breweryId, operacionId, bache, insumos, confirmadoDistinto: entrada.confirmadoDistinto,
    };
    const registro: BacheLocal = {
      ...bache, ...sync, insumos, creadoPor: null, creadoPorNombre: "", recipeId: null,
      anio: null, numeroBache: null, codigo: null, mermaEnvasadoMl: null,
      mermaConfirmadaPor: null, mermaConfirmadaPorNombre: null, mermaConfirmadaEn: null,
    };
    return { registro, payload };
  });
}

/** Las dos respuestas a un «posible duplicado» parten de la misma operación trabada. */
function operacionTrabada(ctx: ContextoLocal, filas: Filas, operacionId: string) {
  const cola = filas.cola as FilaCola[];
  const op = cola.find((o) => pertenece(ctx, o.breweryId) && o.operacionId === operacionId);
  if (!op || op.entidad !== "bache" || op.sincronizacion.estado !== "posible_duplicado") {
    throw new Error("La operación no es un bache en posible duplicado de esta cervecería.");
  }
  // Un cambio mal clasificado apuntaría el bache a otro del servidor.
  if (op.accion !== "rpc") throw new Error("Solo el alta de un bache se resuelve como duplicado.");
  const lista = filas.baches as BacheLocal[];
  const previo = lista.find((b) => pertenece(ctx, b.breweryId) && b.localId === op.localId);
  if (!previo) throw new Error("Falta el bache local de la operación.");
  if (previo.id) throw new Error("El alta ya está resuelta: el bache local tiene id del servidor.");
  const candidatos: ResumenBacheCandidato[] = op.sincronizacion.candidatos;
  return { cola, op, lista, previo, candidatos };
}

/** «Es otro»: el alta vuelve a la cola con el mismo operacionId. */
export function confirmarBacheDistinto(ctx: ContextoLocal, operacionId: string): Promise<BacheLocal> {
  return transaccion(ctx.base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas) => {
    exigirVisible(filas, ctx.cerveceria);
    const { op, lista, previo, candidatos } = operacionTrabada(ctx, filas, operacionId);
    const sumar = (previos: string[]) => [...new Set([...previos, ...candidatos.map((c) => c.batchId)])];
    const payload = op.payload as ParamsRegistrarBache;
    op.payload = {
      ...payload, confirmadoDistinto: true,
      bache: { ...payload.bache, confirmadoDistintoDe: sumar(payload.bache.confirmadoDistintoDe) },
    };
    op.sincronizacion = { estado: "pendiente" };
    const registro = { ...previo, confirmadoDistintoDe: sumar(previo.confirmadoDistintoDe) };
    lista[lista.indexOf(previo)] = registro;
    return registro;
  });
}

/** «Es este»: el registro local pasa a apuntar al bache del servidor y el alta no se envía más. */
export function enlazarBacheExistente(ctx: ContextoLocal, operacionId: string, batchId: string): Promise<BacheLocal> {
  return transaccion(ctx.base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas) => {
    exigirVisible(filas, ctx.cerveceria);
    const { cola, op, lista, previo, candidatos } = operacionTrabada(ctx, filas, operacionId);
    if (!candidatos.some((c) => c.batchId === batchId)) throw new Error("Ese bache no está entre los candidatos.");
    // La baja que quedó en cola llevaría este id y borraría en el servidor el bache de otra persona.
    if (previo.deletedAt) throw new Error("El bache local está dado de baja: no se puede enlazar.");
    if (lista.some((b) => b !== previo && pertenece(ctx, b.breweryId) && b.id === batchId)) {
      throw new Error("Ese bache del servidor ya lo tiene otro bache local.");
    }
    for (const posterior of cola.slice(cola.indexOf(op) + 1)) {
      if (!pertenece(ctx, posterior.breweryId) || posterior.entidad !== "bache" || posterior.localId !== op.localId) continue;
      const payload = posterior.payload as { id?: string } | null;   // null: ya sincronizada
      if (payload?.id === "") posterior.payload = { ...payload, id: batchId };
    }
    op.sincronizacion = { estado: "sincronizado" };
    op.payload = null;
    const registro = { ...previo, id: batchId };
    lista[lista.indexOf(previo)] = registro;
    return registro;
  });
}

type CambiosBache = Partial<Pick<BacheLocal, "notasProceso" | "notasCata" | "trazasNota" |
  "ogReal" | "fgReal" | "abvReal" | "litrosFermentadorRealesMl">> & { estado?: "cocinando" | "fermentando" };

export function cambiarBache(ctx: ContextoLocal, localId: string, cambios: CambiosBache, operacionId = nuevoIdLocal()) {
  return cambiarLocal<BacheLocal>(ctx, "bache", localId, operacionId, "cambio", (sync, previo) => {
    if (!previo || previo.estado === "cerrado" || previo.estado === "empacado") throw new Error("El bache está congelado.");
    const registro = { ...previo, ...sync };
    if (cambios.estado) registro.estado = cambios.estado;
    for (const k of ["ogReal", "fgReal", "abvReal", "litrosFermentadorRealesMl"] as const) {
      if (cambios[k] !== undefined) registro[k] = cambios[k];
    }
    if (cambios.trazasNota !== undefined) registro.trazasNota = recortar(cambios.trazasNota ?? "", LIMITES_TEXTO.trazasNota) || null;
    if (cambios.notasCata !== undefined) registro.notasCata = notaBache(cambios.notasCata, "cata");
    if (cambios.notasProceso !== undefined) registro.notasProceso = notaBache(cambios.notasProceso, "proceso");
    registro.resumenAgente = resumen(registro);
    // `origen` y `releer` son del equipo: no viajan en la operación.
    const payload: BacheLocal = { ...registro };
    delete payload.origen;
    delete payload.releer;
    return { registro, payload };
  });
}

export function borrarBache(ctx: ContextoLocal, localId: string, operacionId = nuevoIdLocal()) {
  return cambiarLocal<BacheLocal>(ctx, "bache", localId, operacionId, "baja", (sync, previo) =>
    ({ registro: { ...previo!, ...sync }, payload: sync }));
}
