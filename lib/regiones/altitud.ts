/**
 * Altitud y clima de la bodega (lote 2 del paso global).
 *
 * - Lista de ciudades cerveceras de altura con lat/lon, para buscar la más cercana SIN internet.
 * - Las de Colombia que ya son zonas del paquete Colombia (Medellín, Rionegro, Santa Elena,
 *   Bogotá) eligen esa zona: así conservan su agua de acueducto y el motor Rust/WASM no cambia.
 *   Bogotá queda en los 2.600 m de la zona (la ciudad está a ~2.640 m: 0,1 °C de diferencia).
 * - Todo lo demás escribe zonaId "manual" + altitudManualM. Ojo: la zona «a mano» todavía usa el
 *   agua de EPM; se arregla en el lote 3 (Tu agua).
 * - Del GPS solo se guardan los metros. Las coordenadas se usan un instante y se descartan.
 *
 * Altitudes redondeadas (m s. n. m.) y coordenadas del centro de cada ciudad. Un error de decenas
 * de metros no importa: 100 m mueven el hervor unos 0,3 °C.
 */
import { quitarCompensacionAltitud } from "../brewing/calculos";
import type { FisicaAltitud, IdZonaColombia, RecetaCervecera } from "../brewing/types";
import { obtenerZonaPorId } from "../brewing/zonas-colombia";
import { PAISES, type CodigoPais } from "./paises";

export type IdZonaPreset = Exclude<IdZonaColombia, "manual">;

export interface CiudadAltitud {
  id: string;
  nombre: string;
  pais: CodigoPais;
  altitudM: number;
  /** Centro de la ciudad; null si es una región sin un punto claro (no entra a la búsqueda). */
  coordenadas: { lat: number; lon: number } | null;
  /** Zona del paquete Colombia que la representa (con su agua y su temperatura). */
  zonaId?: IdZonaPreset;
}

export const ALTITUD_MIN_M = 0;
export const ALTITUD_MAX_M = 4500;
/** Distancia máxima para decir «cerca de…». */
export const RADIO_CIUDAD_KM = 75;
/** Altitudes del GPS que se creen (fuera de esto el teléfono se equivocó). */
const GPS_MIN_M = -50;
const GPS_MAX_M = 5000;

const c = (lat: number, lon: number) => ({ lat, lon });

export const CIUDADES_ALTITUD: readonly CiudadAltitud[] = [
  // Colombia (las cuatro primeras y la costa son zonas del paquete Colombia)
  { id: "co-medellin", nombre: "Medellín", pais: "CO", altitudM: 1495, coordenadas: c(6.2442, -75.5812), zonaId: "medellin" },
  { id: "co-rionegro", nombre: "Rionegro (Oriente Antioqueño)", pais: "CO", altitudM: 2125, coordenadas: c(6.1551, -75.3737), zonaId: "oriente" },
  { id: "co-santa-elena", nombre: "Santa Elena (Medellín)", pais: "CO", altitudM: 2500, coordenadas: c(6.2097, -75.4997), zonaId: "santa-elena" },
  { id: "co-bogota", nombre: "Bogotá", pais: "CO", altitudM: 2600, coordenadas: c(4.711, -74.0721), zonaId: "bogota" },
  { id: "co-manizales", nombre: "Manizales", pais: "CO", altitudM: 2150, coordenadas: c(5.0703, -75.5138) },
  { id: "co-pasto", nombre: "Pasto", pais: "CO", altitudM: 2530, coordenadas: c(1.2136, -77.2811) },
  { id: "co-tunja", nombre: "Tunja", pais: "CO", altitudM: 2820, coordenadas: c(5.5353, -73.3678) },
  { id: "co-cali", nombre: "Cali", pais: "CO", altitudM: 1000, coordenadas: c(3.4516, -76.532) },
  { id: "co-costa", nombre: "Costa Caribe", pais: "CO", altitudM: 0, coordenadas: null, zonaId: "nivel-mar" },
  // México
  { id: "mx-cdmx", nombre: "Ciudad de México", pais: "MX", altitudM: 2240, coordenadas: c(19.4326, -99.1332) },
  { id: "mx-toluca", nombre: "Toluca", pais: "MX", altitudM: 2660, coordenadas: c(19.2826, -99.6557) },
  { id: "mx-puebla", nombre: "Puebla", pais: "MX", altitudM: 2135, coordenadas: c(19.0414, -98.2063) },
  { id: "mx-guadalajara", nombre: "Guadalajara", pais: "MX", altitudM: 1565, coordenadas: c(20.6597, -103.3496) },
  { id: "mx-queretaro", nombre: "Querétaro", pais: "MX", altitudM: 1820, coordenadas: c(20.5888, -100.3899) },
  // Ecuador
  { id: "ec-quito", nombre: "Quito", pais: "EC", altitudM: 2850, coordenadas: c(-0.1807, -78.4678) },
  { id: "ec-cuenca", nombre: "Cuenca", pais: "EC", altitudM: 2560, coordenadas: c(-2.9001, -79.0059) },
  // Perú
  { id: "pe-cusco", nombre: "Cusco", pais: "PE", altitudM: 3400, coordenadas: c(-13.532, -71.9675) },
  { id: "pe-arequipa", nombre: "Arequipa", pais: "PE", altitudM: 2335, coordenadas: c(-16.409, -71.5375) },
  { id: "pe-lima", nombre: "Lima", pais: "PE", altitudM: 150, coordenadas: c(-12.0464, -77.0428) },
  // Bolivia
  { id: "bo-la-paz", nombre: "La Paz", pais: "BO", altitudM: 3640, coordenadas: c(-16.4897, -68.1193) },
  { id: "bo-cochabamba", nombre: "Cochabamba", pais: "BO", altitudM: 2560, coordenadas: c(-17.3895, -66.1568) },
  { id: "bo-sucre", nombre: "Sucre", pais: "BO", altitudM: 2810, coordenadas: c(-19.0196, -65.2619) },
  // Chile y Argentina
  { id: "cl-santiago", nombre: "Santiago", pais: "CL", altitudM: 570, coordenadas: c(-33.4489, -70.6693) },
  { id: "ar-mendoza", nombre: "Mendoza", pais: "AR", altitudM: 750, coordenadas: c(-32.8895, -68.8458) },
  { id: "ar-buenos-aires", nombre: "Buenos Aires", pais: "AR", altitudM: 25, coordenadas: c(-34.6037, -58.3816) },
  // España
  { id: "es-madrid", nombre: "Madrid", pais: "ES", altitudM: 650, coordenadas: c(40.4168, -3.7038) },
  // Estados Unidos
  { id: "us-denver", nombre: "Denver", pais: "US", altitudM: 1610, coordenadas: c(39.7392, -104.9903) },
  { id: "us-boulder", nombre: "Boulder", pais: "US", altitudM: 1655, coordenadas: c(40.015, -105.2705) },
  { id: "us-fort-collins", nombre: "Fort Collins", pais: "US", altitudM: 1525, coordenadas: c(40.5853, -105.0844) },
  { id: "us-colorado-springs", nombre: "Colorado Springs", pais: "US", altitudM: 1840, coordenadas: c(38.8339, -104.8214) },
  { id: "us-salt-lake-city", nombre: "Salt Lake City", pais: "US", altitudM: 1290, coordenadas: c(40.7608, -111.891) },
  { id: "us-albuquerque", nombre: "Albuquerque", pais: "US", altitudM: 1620, coordenadas: c(35.0844, -106.6504) },
  { id: "us-santa-fe", nombre: "Santa Fe", pais: "US", altitudM: 2135, coordenadas: c(35.687, -105.9378) },
  { id: "us-flagstaff", nombre: "Flagstaff", pais: "US", altitudM: 2105, coordenadas: c(35.1983, -111.6513) },
];

export function obtenerCiudad(id: string): CiudadAltitud | undefined {
  return CIUDADES_ALTITUD.find((x) => x.id === id);
}

/** Distancia en km entre dos puntos (haversine, Tierra de 6.371 km). */
export function distanciaKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** La ciudad de la lista más cercana, si está a menos de `radioKm`. */
export function ciudadMasCercana(
  punto: { lat: number; lon: number },
  radioKm = RADIO_CIUDAD_KM,
  ciudades: readonly CiudadAltitud[] = CIUDADES_ALTITUD
): { ciudad: CiudadAltitud; km: number } | null {
  let mejor: { ciudad: CiudadAltitud; km: number } | null = null;
  for (const ciudad of ciudades) {
    if (!ciudad.coordenadas) continue;
    const km = distanciaKm(punto, ciudad.coordenadas);
    if (km <= radioKm && (!mejor || km < mejor.km)) mejor = { ciudad, km };
  }
  return mejor;
}

export function limitarAltitud(m: number): number {
  return Math.round(Math.max(ALTITUD_MIN_M, Math.min(ALTITUD_MAX_M, m)));
}

/** Lo que devuelve el teléfono (solo lo que hace falta de GeolocationCoordinates). */
export interface LecturaUbicacion {
  lat: number;
  lon: number;
  altitud: number | null;
}

export type ResultadoUbicacion =
  /** El teléfono dio la altitud. `cerca` es solo para el mensaje. */
  | { fuente: "gps"; metros: number; cerca: CiudadAltitud | null }
  /** Sin altitud: se tomó la ciudad más cercana. */
  | { fuente: "ciudad"; ciudad: CiudadAltitud; km: number }
  /** Sin altitud y sin ciudad cerca: hay que escribir los metros. */
  | { fuente: "ninguna" };

/**
 * Orden del plan: 1) altitud del teléfono si es razonable, 2) ciudad más cercana (≤ 75 km),
 * 3) nada (se escriben los metros). Un 0 exacto se toma como «sin dato» (algunos teléfonos lo
 * mandan así cuando no saben).
 */
export function resolverUbicacion(lectura: LecturaUbicacion): ResultadoUbicacion {
  const cercana = Number.isFinite(lectura.lat) && Number.isFinite(lectura.lon)
    ? ciudadMasCercana({ lat: lectura.lat, lon: lectura.lon })
    : null;
  const alt = lectura.altitud;
  if (typeof alt === "number" && Number.isFinite(alt) && alt !== 0 && alt >= GPS_MIN_M && alt <= GPS_MAX_M) {
    return { fuente: "gps", metros: limitarAltitud(alt), cerca: cercana?.ciudad ?? null };
  }
  if (cercana) return { fuente: "ciudad", ciudad: cercana.ciudad, km: cercana.km };
  return { fuente: "ninguna" };
}

/** A dónde se mueve la receta: una zona del paquete Colombia o unos metros (zona «a mano»). */
export type DestinoAltitud =
  | { tipo: "zona"; zonaId: IdZonaPreset }
  | { tipo: "metros"; metros: number; tempC?: number };

export function destinoDeCiudad(ciudad: CiudadAltitud): DestinoAltitud {
  return ciudad.zonaId ? { tipo: "zona", zonaId: ciudad.zonaId } : { tipo: "metros", metros: ciudad.altitudM };
}

/**
 * Cambio de receta para ir a un destino. La temperatura sigue siendo la del cervecero, salvo en
 * las zonas de Colombia, que traen la suya (como siempre). Si la altitud cambia y el amargor
 * estaba compensado, se devuelven los gramos originales.
 */
export function parcialAltitud(
  receta: Pick<RecetaCervecera, "lupulos" | "compensacionAltitud">,
  fisica: Pick<FisicaAltitud, "altitudMetros" | "tempAmbienteGrados">,
  destino: DestinoAltitud
): Partial<RecetaCervecera> {
  const base: Partial<RecetaCervecera> =
    destino.tipo === "zona"
      ? (() => {
          const z = obtenerZonaPorId(destino.zonaId);
          return { zonaId: z.id, altitudManualM: z.altitudMetros, tempAmbienteManualC: z.tempAmbienteGrados };
        })()
      : {
          zonaId: "manual",
          altitudManualM: limitarAltitud(destino.metros),
          tempAmbienteManualC: destino.tempC ?? fisica.tempAmbienteGrados,
        };
  const cambiaAltitud = base.altitudManualM !== fisica.altitudMetros;
  return cambiaAltitud && receta.compensacionAltitud ? { ...base, ...quitarCompensacionAltitud(receta) } : base;
}

/**
 * Ciudad que corresponde a la receta, para dejarla marcada en la lista: la de su zona o, en la
 * zona «a mano», una de la lista con esos metros exactos (primero las del país elegido).
 */
export function ciudadDeReceta(
  receta: Pick<RecetaCervecera, "zonaId" | "altitudManualM">,
  pais: CodigoPais
): CiudadAltitud | null {
  if (receta.zonaId !== "manual") return CIUDADES_ALTITUD.find((x) => x.zonaId === receta.zonaId) ?? null;
  const iguales = CIUDADES_ALTITUD.filter((x) => !x.zonaId && x.altitudM === limitarAltitud(receta.altitudManualM));
  return iguales.find((x) => x.pais === pais) ?? iguales[0] ?? null;
}

/** Ciudades agrupadas por país, con el país elegido primero. */
export function ciudadesPorPais(pais: CodigoPais): { pais: CodigoPais; nombre: string; ciudades: CiudadAltitud[] }[] {
  const grupos = PAISES.map((p) => ({
    pais: p.codigo,
    nombre: p.nombre,
    ciudades: CIUDADES_ALTITUD.filter((x) => x.pais === p.codigo),
  })).filter((g) => g.ciudades.length > 0);
  return [...grupos.filter((g) => g.pais === pais), ...grupos.filter((g) => g.pais !== pais)];
}

/** «1.495 m» con el formato del país (siempre con separador de miles). */
export function formatearMetros(m: number, locale: string): string {
  let texto: string;
  try {
    texto = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 0,
      useGrouping: "always",
    } as Intl.NumberFormatOptions).format(m);
  } catch {
    texto = String(Math.round(m));
  }
  return `${texto} m`;
}
