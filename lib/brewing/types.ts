import type { FormaVaso } from "@/lib/carta/vasos";
import type { AlergenosDeInsumo, CamposRecetaD21 } from "../db/tipos-bd";
import type { IdAcido } from "./ph";

export type IdZonaColombia =
  | "medellin"
  | "oriente"
  | "santa-elena"
  | "bogota"
  | "nivel-mar"
  | "manual";

export interface ZonaCervecera {
  id: IdZonaColombia;
  nombre: string;
  region: string;
  altitudMetros: number;
  tempAmbienteGrados: number;
  perfilAguaId: string;
  notaTermica: string;
}

export interface FisicaAltitud {
  altitudMetros: number;
  tempAmbienteGrados: number;
  puntoEbullicionC: number;
  presionKpa: number;
  presionPsiAbs: number;
  deltaPsiManometro: number;
  /** Rendimiento de una carga de 60 min frente al nivel del mar (solo informativo). */
  factorIsomerizacionLupulo: number;
  /** Razón de la tasa de isomerización a la ebullición local frente a 100 °C. */
  razonTasaIsomerizacion: number;
}

export interface PerfilIonicoAgua {
  id: string;
  nombre: string;
  descripcion: string;
  ca: number;
  mg: number;
  na: number;
  so4: number;
  cl: number;
  hco3: number;
  phBase: number;
}

export type CategoriaFermentable = "base" | "caramelo" | "tostada" | "adjunto" | "azucar";

export interface InsumoFermentableCatalogo {
  id: string;
  nombre: string;
  proveedor: string;
  categoria: CategoriaFermentable;
  ppg: number; // Extracto potencial (puntos por libra por galón)
  lovibond: number; // Color °L / SRM base
  costoKgCop: number;
  notaSensorial: string;
  /** Otros nombres con que se busca (en inglés, de otra maltería, del estilo): solo para el buscador. */
  alias?: string;
  /** La levadura de cerveza no lo fermenta (lactosa, maltodextrina): suma a la OG y queda entero en la FG. */
  noFermentable?: boolean;
  alergenos: AlergenosDeInsumo;
}

export interface ItemFermentableReceta {
  id: string;
  insumoId: string;
  nombre: string;
  categoria: CategoriaFermentable;
  kg: number;
  ppg: number;
  lovibond: number;
  costoKgCop: number;
}

export type UsoLupulo = "hervor" | "fwh" | "whirlpool" | "dryhop";

/** Para qué se compra el lúpulo. Decide en qué minuto entra cuando se agrega a la receta. */
export type RolLupulo = "amargor" | "aroma" | "doble";

export interface InsumoLupuloCatalogo {
  id: string;
  nombre: string;
  alfaAcidos: number;
  origen: string;
  perfil: string;
  costoKgCop: number;
  /** De amargor entra al arranque del hervor; de aroma o doble propósito, a 15 min. */
  rol?: RolLupulo;
  /** Otros nombres con que se busca: solo para el buscador. */
  alias?: string;
  alergenos: AlergenosDeInsumo;
}

export interface ItemLupuloReceta {
  id: string;
  insumoId: string;
  nombre: string;
  gramos: number;
  alfaAcidos: number;
  minutos: number;
  uso: UsoLupulo;
  costoKgCop: number;
}

export interface InsumoLevaduraCatalogo {
  id: string;
  nombre: string;
  laboratorio: string;
  atenuacionPct: number;
  tempMinC: number;
  tempMaxC: number;
  floculacion: "Baja" | "Media" | "Alta" | "Muy alta";
  perfil: string;
  costoSobreCop: number;
  alergenos: AlergenosDeInsumo;
}

export type TipoEquipoMacerador =
  | "olla-acero"
  | "keggle"
  | "nevera-aislada"
  | "all-in-one";

/** De dónde salen los números del estilo. */
export type FuenteEstilo = "bjcp-2021" | "brewers-association" | "referencia" | "libre";

export interface EstiloBjcpReferencia {
  id: string;
  codigoBjcp: string;
  nombre: string;
  /** Grupo del selector, p. ej. «21 · IPA». */
  categoria: string;
  fuente: FuenteEstilo;
  /** true = el estilo no fija números (sin estilo, con fruta, madera…): no se juzga ni se aconseja. */
  sinRangos?: boolean;
  /** Aclaración corta (p. ej. por qué un estilo moderno no tiene guía oficial). */
  nota?: string;
  ogMin: number;
  ogMax: number;
  fgMin: number;
  fgMax: number;
  ibuMin: number;
  ibuMax: number;
  srmMin: number;
  srmMax: number;
  abvMin: number;
  abvMax: number;
  buguIdeal: number;
  perfilAguaObjetivoId: string;
}

/** Ajustes de planta que se guardan con la receta (no se pierden al cambiar de pestaña). */
export interface AjustesPlanta {
  /** null = agua de la zona activa. "propia" = reporte ingresado a mano. */
  perfilOrigenId: string | null;
  /** null = perfil sugerido por el estilo. */
  perfilObjetivoId: string | null;
  /** null = usar el autocálculo hasta que el cervecero edite una sal. */
  sales: SalesAguaGramos | null;
  /** Ácido con el que se dosifica en Sales y ácido. */
  acidoId: IdAcido;
  aguaPropia: PerfilIonicoAgua | null;
  volCo2Objetivo: number;
  tempCamaraFriaC: number;
  tempMaxFermentacionC: number;
  brixOriginal: number;
  brixActual: number;
  factorWcf: number;
  costoGasEnergiaCop: number;
  costoInsumosVariosCop: number;
  costoManoObraCop: number;
  costoEmpaqueUnidad330Cop: number;
  mermaEnvasadoPct: number;
  // ── Envasado, carbonatación y costos (área planta; opcionales, defecto en ajustes-planta) ──
  /** Litros que van al balde de embotellado. null = volumen final × (1 − merma). */
  litrosEmbotellar?: number | null;
  azucarPriming?: AzucarPriming;
  /** Temperatura más alta que verán las botellas. null = la mayor entre 25 °C y el clima de la zona. */
  tempBotellaC?: number | null;
  tuboChopera?: IdTuboChopera;
  /** Altura del grifo sobre el barril, en metros. */
  alturaGrifoM?: number;
  /** "lote" = gas, varios y mano de obra en $ por lote; "litro" = $ por litro (escalan). */
  modoCostosOperativos?: ModoCostoOperativo;
  costosFijosMesCop?: number;
  litrosEnvasadosMes?: number;
  formatoLevadura?: FormatoLevadura;
  precioLadrillo500gCop?: number;
  /** Lotes que comparten la misma compra de levadura (reinoculación). 1 = sin reinocular. */
  usosLevadura?: number;
  precioCo2KgCop?: number;
  precioAzucarPrimingKgCop?: number;
  impuestoConsumoPct?: number;
  ivaPct?: number;
  pctCostoObjetivo?: number;
  precioPintaPublicoCop?: number | null;
  precioBotellaPublicoCop?: number | null;
  /**
   * Precio del sobre de levadura que escribió el cervecero. null = el del catálogo (solo con el
   * paquete Colombia; fuera de él, 0). Como todo campo «…Cop», en la moneda elegida.
   */
  precioSobreLevaduraCop?: number | null;
  /** Dónde se vende: "taproom" (IVA, por defecto) o "bar" (impuesto al consumo de bares en lugar del IVA). */
  canalVenta?: CanalVenta;
  /** Impuesto nacional al consumo de bares y restaurantes, en %. Por defecto 8 (ET art. 512-11). */
  impuestoBarPct?: number;
  // ── Agua (área agua; opcionales) ──
  /** Cloruro de calcio que tiene el cervecero. Por defecto, dihidrato. */
  presentacionCaCl2?: "dihidrato" | "anhidro";
  /** Versión del significado de `sales` (ver ESQUEMA_AGUA_ACTUAL en agua.ts). Sin valor = esquema viejo. */
  esquemaAgua?: number;
  /**
   * % del agua del lote que es ósmosis o destilada (0–100), la misma mezcla en empaste y lavado.
   * Sin valor o 0 = solo tu agua. Lo fija el cervecero (la app solo lo propone): ver ajuste-agua.ts.
   */
  osmosisPct?: number;
  // ── Botella 750 ml y cierre de lote / inventario para Hola Negocios ──
  /** Costo de empaque (botella, tapa o corcho y etiqueta) para presentación de 750 ml. */
  costoEmpaqueUnidad750Cop?: number;
  /** Precio al público con impuestos de la botella de 750 ml. null = sugerido. */
  precioBotella750PublicoCop?: number | null;
  cierreBarriles20?: number;
  cierreBarriles30?: number;
  cierreBarriles50?: number;
  cierreBarriles60?: number;
  cierreUsados20?: number;
  cierreUsados30?: number;
  cierreUsados50?: number;
  cierreUsados60?: number;
  cierreFormatoEstimado?: FormatoBotellaEstimado;
  cierreBotellas330Reales?: number | null;
  cierreBotellas750Reales?: number | null;
}

export type FormatoBotellaEstimado = "330" | "750";
export type AzucarPriming = "sacarosa" | "dextrosa" | "panela" | "miel";
export type IdTuboChopera = "vinilo-3-16" | "vinilo-1-4" | "vinilo-5-16" | "vinilo-3-8";
export type ModoCostoOperativo = "lote" | "litro";
export type FormatoLevadura = "sobre" | "ladrillo";
export type CanalVenta = "taproom" | "bar";

export const ID_LEVADURA_PROPIA = "propia";
export type FamiliaLevaduraPropia = "ale" | "lager" | "kveik";

export interface LevaduraPropia {
  nombre: string;
  familia: FamiliaLevaduraPropia;
  atenuacionPct: number;
  tempMinC: number;
  tempMaxC: number;
}

export interface RecetaCervecera extends CamposRecetaD21 {
  id: string;
  nombre: string;
  subtitulo: string;
  estiloId: string;
  estiloNombre: string;
  zonaId: IdZonaColombia;
  altitudManualM: number;
  tempAmbienteManualC: number;
  volumenFinalLitros: number;
  eficienciaBrewhousePct: number;
  tiempoHervorMin: number;
  relacionEmpasteLkg: number;
  tempMaceracionObjetivoC: number;
  tempGranoPersonalizadaC: number | null; // null = sincronizada con clima de la zona
  equipoMacerador: TipoEquipoMacerador;
  absorcionGranoLkg: number;
  espacioMuertoLitros: number;
  tasaEvaporacionBaseLh: number;
  perdidaTrubLitros: number;
  fermentables: ItemFermentableReceta[];
  lupulos: ItemLupuloReceta[];
  levaduraId: string;
  /** Datos de una cepa fuera del catálogo cuando `levaduraId === "propia"`. */
  levaduraPropia?: LevaduraPropia;
  sobresLevadura: number;
  formaVasoOverride: FormaVaso | "auto";
  notasCervecero: string;
  actualizadaEn: string;
  /** Temperatura del reposo de whirlpool (°C). Por defecto 85. */
  tempWhirlpoolC?: number;
  /** Gramos originales de cada carga antes de compensar por altitud (para deshacer). */
  compensacionAltitud?: Record<string, number> | null;
  planta?: Partial<AjustesPlanta>;
  /** Minutos de reposo caliente (whirlpool / hop stand) antes de enfriar. Las adiciones de hervor siguen isomerizando. Por defecto 0. */
  minutosWhirlpool?: number;
  /** "lavado" (por defecto) o "sin-lavado" (BIAB / volumen completo: todo el agua va al empaste). */
  modoMacerado?: ModoMacerado;
  /** Masa del macerador en kg (para keggle y nevera). Por defecto 10 kg de acero o 2.25 kg de plástico. */
  masaMaceradorKg?: number;
  /** true si el macerador entra precalentado: no roba calor al empaste. */
  maceradorPrecalentado?: boolean;
  /** Cerveza que retiene el dry hop, en L por kg de pellets. Por defecto 10 (rango típico 6–14). */
  absorcionDryHopLkg?: number;
  /** Minutos de macerado para el reloj del día de olla. Por defecto 60. No cambia los cálculos. */
  minutosMacerado?: number;
  /** false si el cervecero no mide pH: el día de olla no le pide medirlo. Por defecto true. */
  midePh?: boolean;
  /** Otras adiciones del hervor (clarificante, nutriente…). Solo para el cronómetro. */
  adicionesHervor?: AdicionHervor[];
  /** Correcciones del día de olla (rescates). Se anotan aquí y NO cambian la receta. */
  correccionesLote?: CorreccionLote[];
  /** Versión del esquema con que se guardó (ver lib/brewing/normalizar.ts). */
  esquema?: number;
  /** Área receta: foto del último escalado, para que ida y vuelta deje la receta igual (ver escalarReceta). */
  escalado?: EscaladoReceta | null;
}

/** Valores que escala `escalarReceta`, a un volumen dado. Listas en el orden de la receta. */
export interface FotoEscalado {
  volumenFinalLitros: number;
  perdidaTrubLitros: number;
  espacioMuertoLitros: number;
  tasaEvaporacionBaseLh: number;
  masaMaceradorKg: number | null;
  sobresLevadura: number;
  fermentables: { id: string; kg: number }[];
  lupulos: { id: string; gramos: number }[];
  compensacionAltitud: { id: string; gramos: number }[] | null;
  litrosEmbotellar: number | null;
  sales: { clave: string; valor: number }[] | null;
}

/** `base`: valores sin redondeo acumulado al volumen base; `resultado`: lo que dejó el último escalado. */
export interface EscaladoReceta {
  base: FotoEscalado;
  resultado: FotoEscalado;
}

export type ModoMacerado = "lavado" | "sin-lavado";

/** Unidad de una adición del hervor que no es lúpulo. */
export type UnidadAdicion = "g" | "ml" | "unidad";

/**
 * Otra cosa que se echa en el hervor: clarificante, nutriente, el enfriador para sanitizarlo…
 * Solo la usa el cronómetro para avisar; no entra en ningún cálculo.
 */
export interface AdicionHervor {
  id: string;
  nombre: string;
  /** 0 = sin cantidad (por ejemplo, meter el enfriador). */
  cantidad: number;
  unidad: UnidadAdicion;
  /** Minutos antes de apagar, como los lúpulos. */
  minutos: number;
}

export interface CorreccionLote {
  id: string;
  fecha: string;
  texto: string;
}

export interface SalesAguaGramos {
  yesoCaSO4: number;
  cloruroCaCl2: number;
  epsomMgSO4: number;
  bicarbonatoNaHCO3: number;
  /** ml (o g si es cítrico) del ácido elegido en AjustesPlanta.acidoId. Desde esquemaAgua 2: solo el del empaste. */
  acidoMl: number;
}
