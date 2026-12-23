/**
 * Copia, restauración y borrado de la base local (specs/ola2-indexeddb.md, parte B; contrato
 * ola2-contrato-cuenta-sync §2). La copia lleva solo la cervecería visible. El archivo que se
 * restaura no es de confianza: cada fila se valida, y un registro entra entero o no entra.
 */
import { cerveceriaVisible, nuevaSinCuenta } from "./almacen-cerveceria";
import { PREFIJO_STORAGE } from "./almacen-recetas";
import type { BacheLocal } from "./almacen-baches";
import type { FilaCola } from "./almacen-insumos-propios";
import { ErrorAlmacenLocal, NOMBRE_BASE, transaccion, type BaseLocal, type Filas } from "./db/base-local";
import {
  CLAVE_SIN_CUENTA, CULTIVO_PAPELES, CULTIVO_TIPOS, DIA_RELATIVO_MAX, erroresAlergenos, ESTADOS_BACHE,
  ETAPAS_INSUMO, LIMITES_TEXTO, MOTIVOS_RECHAZO_COLA, TIPOS_INSUMO_PROPIO, TIPOS_LINEA_BACHE, UNIDADES_COSTO,
  UNIDADES_LINEA, USOS_LINEA,
  type AjustesLocales, type CerveceriaLocal, type InsumoPropioGuardado, type OperacionCola,
} from "./db/tipos-bd";
import { esIdPeligroso } from "./brewing/normalizar";
import { esRecetaInicialSinTocar } from "./brewing/receta-nueva";
import type { RecetaCervecera } from "./brewing/types";
import { esCodigoMoneda } from "./regiones/monedas";

/** Las claves de la sesión de la cuenta en localStorage. */
export const PREFIJO_SESION = "taphaus_sesion";
/** Lo que se espera a la base antes de seguir sin ella. */
export const ESPERA_BASE_MS = 5_000;
export const ESPERA_RESTAURAR_MS = 15_000;
export const AVISO_PENDIENTE = "Se borrará cuando cierres las otras pestañas.";

export type CerveceriaCopiada = Pick<CerveceriaLocal,
  "clave" | "id" | "localId" | "nombre" | "pais" | "zonaHoraria" | "moneda" | "archivadaEn">;

export interface CopiaLocal {
  version: 1;
  cerveceria: CerveceriaCopiada;
  insumos: InsumoPropioGuardado[];
  baches: BacheLocal[];
  cola: OperacionCola[];
}

const LEIDAS = ["insumos", "baches", "cola", "cervecerias", "ajustes"] as const;

const de = (c: Pick<CerveceriaLocal, "clave" | "localId">, breweryId: string) =>
  breweryId === c.clave || breweryId === c.localId;

export function conLimite<T>(promesa: Promise<T>, ms = ESPERA_BASE_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const reloj = setTimeout(() => reject(new ErrorAlmacenLocal("bloqueado")), ms);
    promesa.then(
      (v) => { clearTimeout(reloj); resolve(v); },
      (e) => { clearTimeout(reloj); reject(e); },
    );
  });
}

/* ───────── Copia ───────── */

/** Los de la «sin cuenta», que no se llaman «de otra cuenta». */
function cuantosSinCuenta(filas: Filas, baches: readonly BacheLocal[]) {
  const sin = (filas.cervecerias as CerveceriaLocal[]).find((c) => c.id === "");
  return sin ? baches.filter((b) => de(sin, b.breweryId)).length : 0;
}

/**
 * `copia` es null si no hay cervecería visible; `ocultos` cuenta los baches que no van y
 * `sinCuenta`, cuántos de ellos están guardados sin cuenta.
 */
export function copiaLocal(
  base: BaseLocal
): Promise<{ copia: CopiaLocal | null; ocultos: number; sinCuenta: number }> {
  return transaccion(base, LEIDAS, "readonly", (filas) => {
    const visible = cerveceriaVisible(filas);
    const baches = filas.baches as BacheLocal[];
    const propios = (b: { breweryId: string }) => !!visible && de(visible, b.breweryId);
    const fuera = baches.filter((b) => !b.deletedAt && !propios(b));
    const ocultos = fuera.length, sinCuenta = cuantosSinCuenta(filas, fuera);
    if (!visible) return { copia: null, ocultos, sinCuenta };
    const insumos = (filas.insumos as InsumoPropioGuardado[]).filter(propios);
    const lista = baches.filter(propios);
    const hay = new Set([
      ...insumos.map((i) => `insumo_propio ${i.localId}`), ...lista.map((b) => `bache ${b.localId}`),
    ]);
    // La huella de un registro que ya no está no sale.
    const cola = (filas.cola as FilaCola[])
      .filter((o) => propios(o) && hay.has(`${o.entidad} ${o.localId}`))
      .map((fila) => {
        const op = { ...fila };
        delete op.numero;
        return op;
      });
    const { clave, id, localId, nombre, pais, zonaHoraria, moneda, archivadaEn } = visible;
    return {
      ocultos, sinCuenta,
      copia: {
        version: 1 as const,
        cerveceria: { clave, id, localId, nombre, pais, zonaHoraria, moneda, archivadaEn },
        insumos, baches: lista, cola,
      },
    };
  });
}

/** Para el botón de copia: nunca falla. Si la base no responde, dice qué falta. */
export async function copiaConAviso(base: BaseLocal, ms = ESPERA_BASE_MS) {
  try {
    const { copia, ocultos, sinCuenta } = await conLimite(copiaLocal(base), ms);
    const cuantos = (n: number) => (n === 1 ? "1 bache oculto" : `${n} baches ocultos`);
    const partes = [
      ocultos > sinCuenta && `${cuantos(ocultos - sinCuenta)} de otra cuenta`,
      sinCuenta > 0 && `${cuantos(sinCuenta)} ${sinCuenta === 1 ? "guardado" : "guardados"} sin cuenta`,
    ].filter(Boolean);
    const aviso = partes.length ? `La copia no lleva ${partes.join(" ni ")}.` : null;
    return { copia, aviso };
  } catch {
    return {
      copia: null,
      aviso: "La copia se bajó sin los baches ni los insumos propios: no se pudo leer el almacén local.",
    };
  }
}

/* ───────── Validación del archivo ───────── */

type Obj = Record<string, unknown>;
const obj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const texto = (x: unknown, max = 2000): x is string => typeof x === "string" && Array.from(x).length <= max;
const lleno = (x: unknown, max = 200) => texto(x, max) && !!x.trim();
const oNulo = (x: unknown, f: (v: unknown) => boolean) => x === null || f(x);
const numero = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const entero = (x: unknown) => Number.isInteger(x) && (x as number) >= 0;
const uno = (x: unknown, lista: readonly string[]) => typeof x === "string" && lista.includes(x);
const textos = (x: unknown, max = 500) => Array.isArray(x) && x.length <= max && x.every((v) => texto(v, 200));
const decimal = (x: unknown) => texto(x, 40) && !!x.trim() && Number.isFinite(Number(x)) && Number(x) >= 0;
const fecha = (x: unknown) => texto(x, 10) && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(Date.parse(x)).toISOString().slice(0, 10) === x;

function alergenos(x: unknown) {
  return obj(x) && textos(x.codigos, 40) && oNulo(x.detalleOtros, (v) => texto(v, LIMITES_TEXTO.alergenosDetalle)) &&
    !erroresAlergenos(x as never).length;
}

function sincronizable(r: Obj) {
  return texto(r.id, 100) && lleno(r.breweryId, 100) && lleno(r.localId, 100) && entero(r.version) &&
    texto(r.updatedAt, 60) && oNulo(r.deletedAt, (v) => texto(v, 60)) &&
    oNulo(r.ultimaOperacionId, (v) => texto(v, 100)) &&
    (r.releer === undefined || typeof r.releer === "boolean") &&
    (r.origen === undefined || (obj(r.origen) && oNulo(r.origen.epoca, (v) => texto(v, 100)) && texto(r.origen.revision, 100)));
}

function insumoValido(r: Obj) {
  return sincronizable(r) && uno(r.tipo, TIPOS_INSUMO_PROPIO) && lleno(r.nombre, LIMITES_TEXTO.nombreInsumo) &&
    texto(r.nombreNormalizado, 200) && oNulo(r.fabricante, (v) => texto(v, LIMITES_TEXTO.nombreInsumo)) &&
    obj(r.parametros) && oNulo(r.costoUnitario, decimal) && uno(r.unidadCosto, UNIDADES_COSTO) &&
    esCodigoMoneda(r.moneda) && texto(r.notas, LIMITES_TEXTO.nota) && alergenos(r.alergenos);
}

function lineaValida(l: unknown) {
  return obj(l) && uno(l.tipo, TIPOS_LINEA_BACHE) && oNulo(l.insumoCatalogoId, (v) => texto(v, 200)) &&
    oNulo(l.customIngredientLocalId, (v) => texto(v, 100)) && lleno(l.nombre, LIMITES_TEXTO.nombreInsumo) &&
    typeof l.esPropio === "boolean" && numero(l.cantidad) && (l.cantidad as number) > 0 &&
    uno(l.unidad, UNIDADES_LINEA) && oNulo(l.uso, (v) => uno(v, USOS_LINEA)) && uno(l.etapa, ETAPAS_INSUMO) &&
    oNulo(l.diaRelativo, (v) => entero(v) && (v as number) <= DIA_RELATIVO_MAX) && oNulo(l.minutos, numero) &&
    oNulo(l.alfaAcidos, numero) && oNulo(l.lovibond, numero) && oNulo(l.atenuacionPct, numero) &&
    oNulo(l.cultivoTipo, (v) => uno(v, CULTIVO_TIPOS)) && oNulo(l.cultivoPapel, (v) => uno(v, CULTIVO_PAPELES)) &&
    oNulo(l.costoUnitario, decimal) && oNulo(l.unidadCosto, (v) => uno(v, UNIDADES_COSTO)) &&
    oNulo(l.costoLinea, decimal) && oNulo(l.nota, (v) => texto(v, LIMITES_TEXTO.nota)) && alergenos(l.alergenos);
}

const lineas = (x: unknown) => Array.isArray(x) && x.length <= 500 && x.every(lineaValida);

function bacheValido(r: Obj) {
  const opcionales = ["litrosFermentadorRealesMl", "ogReal", "fgReal", "abvReal", "phMaceradoReal",
    "eficienciaRealPct", "litrosLoteMl", "mermaFermentadorMl", "mermaEnvasadoMl"];
  const textosOpcionales = ["recipeId", "codigo", "estiloNombre", "fechaEmpaque", "coccionLocalId",
    "mermaConfirmadaPor", "mermaConfirmadaPorNombre", "mermaConfirmadaEn", "creadoPor", "recipeLocalId"];
  return sincronizable(r) && opcionales.every((k) => oNulo(r[k], numero)) &&
    textosOpcionales.every((k) => oNulo(r[k], (v) => texto(v, 200))) &&
    oNulo(r.numeroBache, entero) && oNulo(r.anio, entero) && texto(r.numeroProvisional, 60) &&
    lleno(r.nombreReceta, 2000) && texto(r.estiloId, 200) &&
    oNulo(r.estiloPropioNombre, (v) => texto(v, LIMITES_TEXTO.estiloPropioNombre)) && uno(r.estado, ESTADOS_BACHE) &&
    fecha(r.fechaCoccion) && textos(r.confirmadoDistintoDe) && entero(r.litrosPlanMl) && (r.litrosPlanMl as number) > 0 &&
    numero(r.ogPlan) && numero(r.fgPlan) && numero(r.ibuReal) && numero(r.srm) && esCodigoMoneda(r.moneda) &&
    oNulo(r.costoTotal, decimal) && oNulo(r.costoLitroVendible, decimal) && typeof r.costoCompleto === "boolean" &&
    textos(r.trazas, 40) && oNulo(r.trazasNota, (v) => texto(v, LIMITES_TEXTO.trazasNota)) &&
    obj(r.recetaCongelada) && JSON.stringify(r.recetaCongelada).length <= 500_000 &&
    texto(r.notasProceso, LIMITES_TEXTO.notasBache) && texto(r.notasCata, LIMITES_TEXTO.notasBache) &&
    texto(r.resumenAgente, 20_000) && texto(r.creadoPorNombre, LIMITES_TEXTO.nombreMostrado) && lineas(r.insumos);
}

/**
 * La `nube` de un conflicto acaba dentro del registro al resolverlo: es el mismo bache, con su receta,
 * sus líneas y la revisión que se muestra. El `id` no se compara: puede ser uno viejo. Es lo que basta
 * para resolver; al restaurar, además, tiene que cumplir `bacheValido`.
 */
export function esSuNube(nube: unknown, registro: { breweryId?: unknown; localId?: unknown }): nube is Obj {
  return obj(nube) && nube.breweryId === registro.breweryId && nube.localId === registro.localId &&
    obj(nube.origen) && lleno(nube.origen.revision, 100) && obj(nube.recetaCongelada) && Array.isArray(nube.insumos);
}

function sincronizacionValida(s: unknown) {
  if (!obj(s)) return false;
  switch (s.estado) {
    case "pendiente":
    case "sincronizado":
      return true;
    case "conflicto":
      return entero(s.versionLocal) && entero(s.versionServidor) && obj(s.nube);
    case "posible_duplicado":
      return Array.isArray(s.candidatos) && s.candidatos.length <= 100 && s.candidatos.every((c) =>
        obj(c) && lleno(c.batchId, 100) && oNulo(c.numeroBache, entero) && texto(c.nombreReceta) &&
        texto(c.fechaCoccion, 40) && oNulo(c.litrosLoteMl, numero) && texto(c.creadoPorNombre, 200));
    case "error":
      return texto(s.mensaje);
    case "rechazada":
      return uno(s.motivo, MOTIVOS_RECHAZO_COLA) && texto(s.mensaje);
    default:
      return false;
  }
}

function operacionValida(o: Obj, fila: Obj) {
  // El alta de un bache es su RPC; la de un insumo, un `alta`.
  const acciones = [o.entidad === "bache" ? "rpc" : "alta", "cambio", "baja"];
  if (!lleno(o.operacionId, 100) || o.breweryId !== fila.breweryId || !uno(o.accion, acciones) ||
      !texto(o.creadaEn, 60) || !entero(o.intentos) || !sincronizacionValida(o.sincronizacion) ||
      !oNulo(o.enviadaEn, (v) => texto(v, 60)) || !textos(o.absorbidas, 10_000)) return false;
  const s = o.sincronizacion as Obj;
  if (o.entidad === "bache" && s.estado === "conflicto" && !(esSuNube(s.nube, fila) && bacheValido(s.nube))) return false;
  const p = o.payload;
  if (p === null) return (o.sincronizacion as Obj).estado === "sincronizado";
  if (!obj(p) || (p.breweryId !== undefined && p.breweryId !== o.breweryId) ||
      JSON.stringify(p).length > 1_500_000) return false;
  // Es lo que se enviará: cumple las mismas reglas que el registro y apunta a él.
  if (o.accion === "rpc") {
    return obj(p.bache) && p.bache.localId === fila.localId && p.operacionId === o.operacionId &&
      bacheValido({ ...fila, ...p.bache }) && lineas(p.insumos);
  }
  if (p.localId !== fila.localId) return false;
  // Vacío: quedó en cola antes de subir.
  if ((o.accion === "cambio" || o.accion === "baja") && p.id !== "" && p.id !== fila.id) return false;
  if (o.accion === "baja") return sincronizable(p);
  return o.entidad === "bache" ? bacheValido(p) : insumoValido(p);
}

/** La regla de la restauración; también decide qué fila del servidor se guarda. */
export function cerveceriaValida(c: unknown): c is CerveceriaCopiada {
  if (!obj(c) || !lleno(c.clave, 100) || !lleno(c.localId, 100) || !texto(c.id, 100) || !texto(c.nombre, 200) ||
      !texto(c.pais, 10) || !texto(c.zonaHoraria, 60) || !esCodigoMoneda(c.moneda) ||
      !oNulo(c.archivadaEn, (v) => texto(v, 60))) return false;
  // La de una cuenta usa su id como clave; la «sin cuenta» no tiene id.
  return c.id === "" || (c.clave === c.id && c.localId === c.id && c.id !== CLAVE_SIN_CUENTA);
}

/** Sin claves que puedan tocar prototipos. */
const limpiar = (x: unknown): unknown => JSON.parse(JSON.stringify(x), (k, v) =>
  ["__proto__", "constructor", "prototype"].includes(k) ? undefined : v);

/* ───────── Restauración ───────── */

export interface ResultadoRestauracion {
  entraron: { baches: number; insumos: number };
  yaEstaban: { baches: number; insumos: number };
  /** Una línea por registro que no entró, con el porqué. */
  descartados: string[];
  /** La copia traía cambios sin subir de registros que el equipo ya tiene. */
  cambiosNoAplicados: number;
  /** Cambios del archivo que no se sabe de qué registro son. */
  cambiosDanados: number;
  /** Lo que entró es de una cervecería que ahora no se ve. */
  oculto: boolean;
  /** Y es la «sin cuenta»: se verá al salir de la cuenta. */
  sinCuenta: boolean;
}

export function restaurarLocal(base: BaseLocal, datos: unknown): Promise<ResultadoRestauracion> {
  const copia = limpiar(datos);
  if (!obj(copia) || copia.version !== 1 || !cerveceriaValida(copia.cerveceria) ||
      !Array.isArray(copia.insumos) || !Array.isArray(copia.baches) || !Array.isArray(copia.cola)) {
    return Promise.reject(new Error("La parte de los baches de esta copia no se puede leer."));
  }
  const origen = copia.cerveceria;
  const archivo = copia as unknown as { insumos: unknown[]; baches: unknown[]; cola: unknown[] };

  return transaccion(base, LEIDAS, "readwrite", (filas) => {
    const cervecerias = filas.cervecerias as CerveceriaLocal[];
    const delEquipo = origen.id === ""
      ? cervecerias.find((c) => c.id === "")
      : cervecerias.find((c) => c.clave === origen.clave);
    const destino: CerveceriaLocal = delEquipo ?? (origen.id === "" ? nuevaSinCuenta(origen.moneda) : {
      ...origen, usuarioId: null, correo: null, marca: 0, epoca: null, completa: false,
    });
    const cola = filas.cola as FilaCola[];
    const conocidas = new Map<string, string>();
    for (const op of cola) for (const id of [op.operacionId, ...op.absorbidas]) conocidas.set(id, op.breweryId);

    const resultado: ResultadoRestauracion = {
      entraron: { baches: 0, insumos: 0 }, yaEstaban: { baches: 0, insumos: 0 },
      descartados: [], cambiosNoAplicados: 0, cambiosDanados: 0, oculto: false, sinCuenta: false,
    };
    // Una con `entidad` dañada también es del registro: así lo descarta en vez de perderse.
    const esDe = (o: Obj, registro: Obj, entidad: string) => o.localId === registro.localId &&
      (o.entidad === entidad || (o.entidad !== "insumo_propio" && o.entidad !== "bache"));
    const ops = archivo.cola.filter(obj);
    const conDueno = ops.filter((o) => archivo.insumos.some((i) => obj(i) && esDe(o, i, "insumo_propio")) ||
      archivo.baches.some((b) => obj(b) && esDe(o, b, "bache")));
    resultado.cambiosDanados = archivo.cola.length - conDueno.length;
    const aceptadas = new Set<Obj>();
    const opsDeArchivo = new Set<string>();
    let deLaNube = false;

    for (const [tabla, entidad, valido] of [
      ["insumos", "insumo_propio", insumoValido], ["baches", "bache", bacheValido],
    ] as const) {
      const lista = filas[tabla] as Obj[];
      const vistos = new Set<string>();
      archivo[tabla].forEach((crudo, indice) => {
        const nombre = obj(crudo) && typeof (crudo.nombreReceta ?? crudo.nombre) === "string"
          ? String(crudo.nombreReceta ?? crudo.nombre).slice(0, 80)
          : `${entidad === "bache" ? "bache" : "insumo"} ${indice + 1}`;
        const descartar = (porque: string) => { resultado.descartados.push(`«${nombre}»: ${porque}`); };
        if (!obj(crudo) || !valido(crudo) || !de(origen, crudo.breweryId as string) ||
            (origen.id === "" && crudo.id !== "")) return descartar("está dañado");
        const localId = crudo.localId as string;
        if (vistos.has(localId)) return descartar("está repetido en el archivo");
        vistos.add(localId);
        const suyas = ops.filter((o) => esDe(o, crudo, entidad));

        if (lista.some((r) => r.localId === localId || (crudo.id !== "" && r.id === crudo.id))) {
          resultado.yaEstaban[tabla]++;
          if (suyas.some((o) => (o.sincronizacion as Obj | null)?.estado !== "sincronizado" &&
              !conocidas.has(o.operacionId as string))) resultado.cambiosNoAplicados++;
          return;
        }
        if (suyas.some((o) => o.entidad !== entidad || !operacionValida(o, crudo))) {
          return descartar("sus cambios están dañados");
        }
        // Sin su alta por enviar no subiría nunca. `operacionValida` ya exigió la acción de cada entidad.
        if (crudo.id === "") {
          const altas = suyas.filter((o) => o.accion === "alta" || o.accion === "rpc");
          if (!altas.length) return descartar("sus cambios están incompletos");
          if (altas.every((o) => (o.sincronizacion as Obj).estado === "sincronizado")) {
            return descartar("dice que ya subió, pero no trae su identificador de la nube");
          }
        }
        const ids = suyas.flatMap((o) => [o.operacionId as string, ...(o.absorbidas as string[])]);
        const chocada = ids.find((id) => conocidas.has(id));
        if (chocada !== undefined) {
          return descartar(de(destino, conocidas.get(chocada)!)
            ? "ya se había usado en este equipo" : "en este equipo ya es de una cuenta");
        }
        if (new Set(ids).size !== ids.length || ids.some((id) => opsDeArchivo.has(id))) {
          return descartar("repite cambios de otro registro");
        }
        if (entidad === "bache" && crudo.id === "") {
          const falta = (crudo.insumos as Obj[]).some((l) => l.customIngredientLocalId !== null &&
            !(filas.insumos as InsumoPropioGuardado[]).some((i) =>
              i.localId === l.customIngredientLocalId && de(destino, i.breweryId)));
          if (falta) return descartar("falta un insumo propio que usa");
        }

        ids.forEach((id) => opsDeArchivo.add(id));
        suyas.forEach((o) => aceptadas.add(o));
        lista.push({ ...crudo, breweryId: destino.clave });
        resultado.entraron[tabla]++;
        if (crudo.id !== "") deLaNube = true;
      });
    }

    // Los cambios entran en el orden del archivo, que es el de envío; `numero` lo pone la base.
    for (const o of ops) {
      if (!aceptadas.has(o)) continue;
      const fila: Obj = { ...o, breweryId: destino.clave };
      delete fila.numero;
      if (obj(fila.payload) && fila.payload.breweryId !== undefined) {
        fila.payload = { ...fila.payload, breweryId: destino.clave };
      }
      cola.push(fila as unknown as FilaCola);
    }

    if (resultado.entraron.baches || resultado.entraron.insumos) {
      if (!delEquipo) cervecerias.push(destino);
      if (deLaNube) Object.assign(destino, { marca: 0, completa: false });
      resultado.oculto = cerveceriaVisible(filas)?.clave !== destino.clave;
      resultado.sinCuenta = destino.id === "";
    }
    return resultado;
  });
}

const contar = (n: number, uno_: string, varios: string) => `${n} ${n === 1 ? uno_ : varios}`;

/** El aviso de la parte de los baches, para la pantalla. */
export function textoRestauracion(r: ResultadoRestauracion) {
  const partes = [
    `Entraron ${contar(r.entraron.baches, "bache", "baches")} y ${contar(r.entraron.insumos, "insumo propio", "insumos propios")}.`,
  ];
  const ya = r.yaEstaban.baches + r.yaEstaban.insumos;
  if (ya) partes.push(`${contar(ya, "registro ya estaba", "registros ya estaban")}: se quedó lo del equipo.`);
  if (r.cambiosNoAplicados) {
    partes.push("La copia traía cambios sin subir que este equipo no tiene: no se aplicaron.");
  }
  if (r.cambiosDanados) {
    partes.push(r.cambiosDanados === 1
      ? "1 cambio de la copia está dañado y no se aplicó."
      : `${r.cambiosDanados} cambios de la copia están dañados y no se aplicaron.`);
  }
  if (r.descartados.length) partes.push(`${contar(r.descartados.length, "no entró", "no entraron")}.`);
  if (r.oculto) {
    partes.push(r.sinCuenta
      ? "Lo que entró está guardado sin cuenta: se verá al salir de la cuenta."
      : "Lo que entró es de una cuenta que ahora no está abierta: queda oculto.");
  }
  return {
    texto: partes.join(" "), detalle: r.descartados, alerta: r.descartados.length > 0 || r.cambiosDanados > 0,
  };
}

/** Para el botón de importar: nunca falla ni deja las recetas esperando a una base que no responde. */
export async function restaurarConAviso(base: BaseLocal, datos: unknown, ms = ESPERA_RESTAURAR_MS) {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  try {
    const resultado = await Promise.race([
      restaurarLocal(base, datos),
      new Promise<null>((resolve) => { reloj = setTimeout(() => resolve(null), ms); }),
    ]);
    if (resultado) return textoRestauracion(resultado);
    // La restauración sigue corriendo: decir que falló invitaría a repetirla a ciegas.
    return {
      texto: "Restaurar los baches está tardando demasiado y puede que termine solo. Mira si entraron antes de repetir.",
      detalle: [] as string[], alerta: true,
    };
  } catch {
    return { texto: "Los baches de la copia no se pudieron restaurar.", detalle: [] as string[], alerta: true };
  } finally {
    clearTimeout(reloj);
  }
}

/* ───────── Borrar todo ───────── */

export interface ResumenParaBorrar {
  sinSubir: number;
  /** De los sin subir, los que no salen en la copia: de otra cuenta y guardados sin cuenta. */
  deOtraCuenta: number;
  sinCuenta: number;
  /** Subidos que la nube pudo perder: puede que la única copia sea esta. */
  soloAqui: number;
  /** La cuenta activa y los baches en riesgo con su última operación: si cambia, no se borra. */
  mostrado: string;
}

/** Sin `revision` de la nube, o de antes de que se restaurara allá: no consta que siga arriba. */
function puedeSerUnica(b: BacheLocal, cervecerias: CerveceriaLocal[]) {
  if (b.deletedAt || !b.id) return false;
  const suya = cervecerias.find((c) => de(c, b.breweryId));
  return !b.origen?.revision || b.origen.epoca !== suya?.epoca;
}

function enRiesgo(filas: Filas): ResumenParaBorrar {
  const visible = cerveceriaVisible(filas);
  const abiertos = new Set((filas.cola as FilaCola[])
    .filter((o) => o.entidad === "bache" && o.sincronizacion.estado !== "sincronizado")
    .map((o) => o.localId));
  const baches = filas.baches as BacheLocal[];
  const sin = baches.filter((b) => abiertos.has(b.localId));
  const solo = baches.filter((b) => !abiertos.has(b.localId) && puedeSerUnica(b, filas.cervecerias as CerveceriaLocal[]));
  const fuera = sin.filter((b) => !visible || !de(visible, b.breweryId));
  const sinCuenta = cuantosSinCuenta(filas, fuera);
  return {
    sinSubir: sin.length, deOtraCuenta: fuera.length - sinCuenta, sinCuenta, soloAqui: solo.length,
    mostrado: JSON.stringify([
      (filas.ajustes as AjustesLocales[])[0]?.activa ?? null,
      [...sin, ...solo].map((b) => `${b.breweryId}|${b.localId}|${b.ultimaOperacionId}`).sort(),
    ]),
  };
}

/** Baches sin subir, cuántos de ellos no salen en la copia y cuáles pueden estar solo aquí. */
export function resumenParaBorrar(base: BaseLocal): Promise<ResumenParaBorrar> {
  return transaccion(base, LEIDAS, "readonly", enRiesgo);
}

/** El aviso antes de borrar; null si no hay nada en riesgo. */
export function textoParaBorrar({ sinSubir, deOtraCuenta, sinCuenta, soloAqui }: ResumenParaBorrar): string | null {
  if (!sinSubir && !soloAqui) return null;
  const partes = [
    deOtraCuenta > 0 && `${deOtraCuenta} de otra cuenta`,
    sinCuenta > 0 && `${sinCuenta} ${sinCuenta === 1 ? "guardado" : "guardados"} sin cuenta`,
  ].filter(Boolean);
  const fuera = partes.length
    ? ` ${partes.join(" y ")} no ${deOtraCuenta + sinCuenta === 1 ? "sale" : "salen"} en la copia.`
    : "";
  const avisos = [
    sinSubir > 0 && `Hay ${sinSubir === 1 ? "1 bache que no ha" : `${sinSubir} baches que no han`} subido.${fuera}`,
    soloAqui > 0 && `${soloAqui === 1 ? "1 bache puede" : `${soloAqui} baches pueden`} estar solo en este equipo.`,
  ].filter(Boolean);
  return `${avisos.join(" ")} Antes de borrar puedes bajar la copia con «Exportar todo».`;
}

/** Algo cambió entre los dos toques: no se borró y hay que confirmar otra vez. */
export const textoCambioAlBorrar = (ahora: ResumenParaBorrar) => [
  "Algo cambió mientras confirmabas: no se borró nada.", textoParaBorrar(ahora), "Toca otra vez para borrar.",
].filter(Boolean).join(" ");

type Claves = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

function claves(almacen: Claves, prefijo: string) {
  const lista: string[] = [];
  for (let i = 0; i < almacen.length; i++) {
    const k = almacen.key(i);
    if (k?.startsWith(prefijo)) lista.push(k);
  }
  return lista;
}

/** Quita la sesión y devuelve cómo ponerla de nuevo, sin pisar una que haya aparecido mientras. */
function quitarSesion(almacen: Claves) {
  const sesion = claves(almacen, PREFIJO_SESION).map((k) => [k, almacen.getItem(k) ?? ""] as const);
  sesion.forEach(([k]) => almacen.removeItem(k));
  return () => {
    if (!claves(almacen, PREFIJO_SESION).length) sesion.forEach(([k, v]) => almacen.setItem(k, v));
  };
}

/** El correo de quien esperaba un código está en `sessionStorage`, con el mismo prefijo de la sesión. */
function quitarEspera(pestana: Claves | undefined) {
  if (pestana) claves(pestana, PREFIJO_SESION).forEach((k) => pestana.removeItem(k));
}

/**
 * Vacía las cinco tablas en una transacción y después quita las claves de la app. La sesión se quita
 * antes, para que un corte la deje como «perdida», y se devuelve si no se vació. Con `mostrado`, solo
 * borra si en esa misma transacción sigue igual que lo que se enseñó; si no, devuelve lo que hay ahora.
 */
export async function borrarTodoLocal(
  base: BaseLocal, almacen: Claves, mostrado?: string, pestana?: Claves
): Promise<ResumenParaBorrar | null> {
  const devolverSesion = quitarSesion(almacen);
  let cambio: ResumenParaBorrar | null;
  try {
    cambio = await transaccion(base, LEIDAS, "readwrite", (filas: Filas) => {
      const ahora = enRiesgo(filas);
      if (mostrado !== undefined && ahora.mostrado !== mostrado) return ahora;
      for (const tabla of LEIDAS) filas[tabla].length = 0;
      return null;
    });
  } catch (error) {
    devolverSesion();
    throw error;
  }
  if (cambio) devolverSesion();
  else {
    claves(almacen, PREFIJO_STORAGE).forEach((k) => almacen.removeItem(k));
    quitarEspera(pestana);
  }
  return cambio;
}

/**
 * Solo cuando la base no se puede leer. El borrado no se puede cancelar: si otra pestaña la tiene
 * abierta, o no contesta a tiempo, queda pendiente y devuelve `pendiente`.
 */
export async function borrarBaseIlegible(
  base: { cerrar(): Promise<void> }, almacen: Claves, nombre = NOMBRE_BASE, ms = ESPERA_BASE_MS,
  pestana?: Claves
): Promise<"borrada" | "pendiente"> {
  const devolverSesion = quitarSesion(almacen);
  // Cerrar espera a la apertura, y esa puede no contestar nunca.
  await conLimite(base.cerrar(), ms).catch(() => {});
  const fabrica = globalThis.indexedDB;
  let estado: "borrada" | "pendiente";
  try {
    estado = !fabrica ? "borrada" : await new Promise((resolve, reject) => {
      const pedido = fabrica.deleteDatabase(nombre);
      const reloj = setTimeout(() => resolve("pendiente"), ms);
      const terminar = (fin: () => void) => { clearTimeout(reloj); fin(); };
      pedido.onsuccess = () => terminar(() => resolve("borrada"));
      pedido.onblocked = () => terminar(() => resolve("pendiente"));
      pedido.onerror = () => terminar(() => reject(pedido.error));
    });
  } catch (error) {
    devolverSesion();
    throw error;
  }
  claves(almacen, PREFIJO_STORAGE).forEach((k) => almacen.removeItem(k));
  quitarEspera(pestana);
  return estado;
}

/* ───────── Recetas de una copia con baches ───────── */

/**
 * La receta inicial tiene un id fijo, y en un equipo nuevo lo ocupa justo cuando la copia trae con
 * él la primera receta del cervecero. Con baches en la copia, la inicial sin tocar se quita.
 */
export function recetasQueQuedan(existentes: readonly RecetaCervecera[], almacenLocal: unknown): RecetaCervecera[] {
  const conBaches = obj(almacenLocal) && Array.isArray(almacenLocal.baches) && almacenLocal.baches.length > 0;
  return existentes.filter((r) => !conBaches || !esRecetaInicialSinTocar(r));
}

/** Cuando lo importado no se pudo guardar: sin ello, y con la inicial donde estaba. */
export function listaTrasFallar(
  antes: readonly RecetaCervecera[], ahora: readonly RecetaCervecera[], importadas: readonly RecetaCervecera[]
): RecetaCervecera[] {
  const ids = new Set(importadas.map((r) => r.id));
  const lista = ahora.filter((r) => !ids.has(r.id));
  antes.forEach((r, i) => {
    if (esRecetaInicialSinTocar(r) && !lista.some((x) => x.id === r.id)) lista.splice(i, 0, r);
  });
  return lista;
}

export const avisoCopiaSinRecetas = (baches: { texto: string; detalle: string[] }) => ({
  tono: "alerta" as const,
  texto: `${baches.texto} La copia no traía recetas que se puedan leer.`,
  detalle: baches.detalle,
});

/**
 * Con baches en el archivo, la receta conserva su id si está libre en el equipo y no se repite: así
 * el bache restaurado sigue apuntando a ella. Si no, uno nuevo, como siempre.
 */
export function idsParaImportar<R extends { id: string }>(
  recetas: readonly R[], existentes: readonly R[], conservar: boolean, marca: string | number
): R[] {
  const ocupados = new Set(existentes.map((r) => r.id));
  return recetas.map((r, i) => {
    // 100 es el tope de `local_id` en la base.
    const libre = conservar && !!r.id && Array.from(r.id).length <= 100 && !esIdPeligroso(r.id) && !ocupados.has(r.id);
    const id = libre ? r.id : `lote-${marca}-${i}`;
    ocupados.add(id);
    return { ...r, id };
  });
}
