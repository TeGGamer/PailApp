"use client";

import { AlertTriangle, Coins, Eye, Gauge, Receipt } from "lucide-react";
import {
  calcularCarbonatacionAltura,
  corregirRefractometro,
  FACTOR_AZUCAR_PRIMING,
  FECHA_PRECIOS_REFERENCIA,
  GRAMOS_POR_SOBRE_LEVADURA,
  IMPUESTO_CONSUMO_BARES_CO,
  IMPUESTOS_CERVEZA_CO,
  litrosEnvasadosDe,
  NOMBRE_AZUCAR_PRIMING,
  PRECIO_REFERENCIA_AZUCAR_KG_COP,
  TUBOS_CHOPERA,
  type DesglosePrecio,
  type ParametrosCosteo,
} from "@/lib/brewing/planta";
import { calcularMetricasReceta, type ResultadoTermodinamicaAgua } from "@/lib/brewing/calculos";
import { AJUSTES_PLANTA_DEFECTO, COSTO_EMPAQUE_750_DEFECTO_COP } from "@/lib/brewing/ajustes-planta";
import { auditarPreciosReceta } from "@/lib/brewing/auditoria-costos";
import { CierreLoteHola } from "./cierre-lote-hola";
import { levaduraEfectivaDe } from "@/lib/brewing/catalogo-insumos";
import { PAQUETE_COLOMBIA } from "@/lib/regiones/colombia";
import { costearLoteEnMoneda } from "@/lib/regiones/costeo-moneda";
import {
  defectosPlantaRegion,
  dinero,
  esColombia,
  monedaDe,
  REGION_DEFECTO,
  usaPreciosCatalogo,
  type AjustesRegion,
} from "@/lib/regiones/region";
import {
  ID_LEVADURA_PROPIA,
  type AjustesPlanta,
  type AzucarPriming,
  type CanalVenta,
  type FisicaAltitud,
  type FormatoLevadura,
  type IdTuboChopera,
  type ModoCostoOperativo,
  type RecetaCervecera,
} from "@/lib/brewing/types";
import { CampoConEtiqueta, CampoNumero, interpretarNumero } from "./campo-numero";
import { useRegion } from "./region";

interface PropsCalculosPlanta {
  receta: RecetaCervecera;
  fisica: FisicaAltitud;
  agua: ResultadoTermodinamicaAgua;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

const f1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "—");
const AZUCARES: AzucarPriming[] = ["sacarosa", "dextrosa", "panela", "miel"];

/* ───────── Lectura segura de lo guardado (R-04 / R-05) ───────── */

type CampoNumerico =
  | "volCo2Objetivo"
  | "tempCamaraFriaC"
  | "tempMaxFermentacionC"
  | "brixOriginal"
  | "brixActual"
  | "factorWcf"
  | "costoGasEnergiaCop"
  | "costoInsumosVariosCop"
  | "costoManoObraCop"
  | "costoEmpaqueUnidad330Cop"
  | "costoEmpaqueUnidad750Cop"
  | "mermaEnvasadoPct"
  | "alturaGrifoM"
  | "costosFijosMesCop"
  | "litrosEnvasadosMes"
  | "precioLadrillo500gCop"
  | "usosLevadura"
  | "precioCo2KgCop"
  | "precioAzucarPrimingKgCop"
  | "impuestoConsumoPct"
  | "ivaPct"
  | "impuestoBarPct"
  | "pctCostoObjetivo";
type CampoOpcional =
  | "litrosEmbotellar"
  | "tempBotellaC"
  | "precioPintaPublicoCop"
  | "precioBotellaPublicoCop"
  | "precioBotella750PublicoCop"
  | "precioSobreLevaduraCop";

/** Rango de cada campo (el mismo de su CampoNumero) y su defecto. */
const RANGOS: Record<CampoNumerico, { min: number; max: number; defecto: number; nombre: string; unidad?: string }> = {
  volCo2Objetivo: { min: 1.2, max: 4, defecto: AJUSTES_PLANTA_DEFECTO.volCo2Objetivo, nombre: "Volúmenes de CO₂" },
  tempCamaraFriaC: { min: -2, max: 25, defecto: AJUSTES_PLANTA_DEFECTO.tempCamaraFriaC, nombre: "Cuarto frío", unidad: "°C" },
  tempMaxFermentacionC: { min: 0, max: 40, defecto: AJUSTES_PLANTA_DEFECTO.tempMaxFermentacionC, nombre: "Temperatura tras fermentar", unidad: "°C" },
  brixOriginal: { min: 2, max: 35, defecto: AJUSTES_PLANTA_DEFECTO.brixOriginal, nombre: "Brix inicial" },
  brixActual: { min: 0, max: 35, defecto: AJUSTES_PLANTA_DEFECTO.brixActual, nombre: "Brix actual" },
  factorWcf: { min: 0.98, max: 1.1, defecto: AJUSTES_PLANTA_DEFECTO.factorWcf, nombre: "Factor del mosto" },
  costoGasEnergiaCop: { min: 0, max: 50_000_000, defecto: AJUSTES_PLANTA_DEFECTO.costoGasEnergiaCop, nombre: "Gas o energía", unidad: "$" },
  costoInsumosVariosCop: { min: 0, max: 50_000_000, defecto: AJUSTES_PLANTA_DEFECTO.costoInsumosVariosCop, nombre: "Agua, sales y limpieza", unidad: "$" },
  costoManoObraCop: { min: 0, max: 50_000_000, defecto: AJUSTES_PLANTA_DEFECTO.costoManoObraCop, nombre: "Mano de obra", unidad: "$" },
  costoEmpaqueUnidad330Cop: { min: 0, max: 100_000, defecto: AJUSTES_PLANTA_DEFECTO.costoEmpaqueUnidad330Cop, nombre: "Botella, tapa y etiqueta", unidad: "$" },
  costoEmpaqueUnidad750Cop: { min: 0, max: 200_000, defecto: COSTO_EMPAQUE_750_DEFECTO_COP, nombre: "Botella, tapa y etiqueta 750 ml", unidad: "$" },
  mermaEnvasadoPct: { min: 0, max: 40, defecto: AJUSTES_PLANTA_DEFECTO.mermaEnvasadoPct, nombre: "Merma al envasar", unidad: "%" },
  alturaGrifoM: { min: -3, max: 5, defecto: 0, nombre: "Altura del grifo", unidad: "m" },
  costosFijosMesCop: { min: 0, max: 1_000_000_000, defecto: 0, nombre: "Costos fijos del mes", unidad: "$" },
  litrosEnvasadosMes: { min: 1, max: 10_000_000, defecto: 200, nombre: "Litros al mes", unidad: "L" },
  precioLadrillo500gCop: { min: 0, max: 10_000_000, defecto: 380_000, nombre: "Ladrillo de levadura", unidad: "$" },
  usosLevadura: { min: 1, max: 20, defecto: 1, nombre: "Lotes con esa levadura" },
  precioCo2KgCop: { min: 0, max: 1_000_000, defecto: 10_000, nombre: "CO₂ por kg", unidad: "$" },
  precioAzucarPrimingKgCop: { min: 0, max: 1_000_000, defecto: 4500, nombre: "Azúcar por kg", unidad: "$" },
  impuestoConsumoPct: { min: 0, max: 100, defecto: IMPUESTOS_CERVEZA_CO.impuestoConsumoPct, nombre: "Impuesto al consumo", unidad: "%" },
  ivaPct: { min: 0, max: 50, defecto: IMPUESTOS_CERVEZA_CO.ivaPct, nombre: "IVA", unidad: "%" },
  impuestoBarPct: { min: 0, max: 100, defecto: IMPUESTO_CONSUMO_BARES_CO.pct, nombre: "Impuesto al consumo de bares", unidad: "%" },
  pctCostoObjetivo: { min: 5, max: 90, defecto: 24, nombre: "Costo sobre lo que te queda", unidad: "%" },
};
const RANGOS_OPCIONALES: Record<CampoOpcional, { min: number; max: number; nombre: string; unidad?: string }> = {
  litrosEmbotellar: { min: 0.5, max: 20_000, nombre: "Litros en el balde", unidad: "L" },
  tempBotellaC: { min: 0, max: 40, nombre: "Temperatura de las botellas", unidad: "°C" },
  precioPintaPublicoCop: { min: 0, max: 1_000_000, nombre: "Pinta al público", unidad: "$" },
  precioBotellaPublicoCop: { min: 0, max: 1_000_000, nombre: "Botella al público", unidad: "$" },
  precioBotella750PublicoCop: { min: 0, max: 2_000_000, nombre: "Botella 750 ml al público", unidad: "$" },
  precioSobreLevaduraCop: { min: 0, max: 1_000_000, nombre: "Sobre de levadura", unidad: "$" },
};

export interface AjusteGuardado {
  campo: keyof AjustesPlanta;
  nombre: string;
  antes: string;
  ahora: string;
}

export type PlantaSegura = Record<CampoNumerico, number> &
  Record<CampoOpcional, number | null> & {
    azucarPriming: AzucarPriming;
    tuboChopera: IdTuboChopera;
    modoCostosOperativos: ModoCostoOperativo;
    formatoLevadura: FormatoLevadura;
    canalVenta: CanalVenta;
  };

const textoCorto = (v: unknown) => {
  const t = typeof v === "string" ? `«${v}»` : String(v);
  return t.length > 24 ? `${t.slice(0, 23)}…` : t;
};

/** Número guardado → número usable: acepta texto en formato colombiano («1,5») y acota al rango. */
function leerNumero(v: unknown, min: number, max: number): number | null {
  const n =
    typeof v === "number" ? v : typeof v === "string" ? interpretarNumero(v, { min, max }) : null;
  if (n === null || !Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

/**
 * Lee los ajustes de planta tal como están guardados (pueden venir de otra versión, de otro
 * cervecero o de un archivo editado a mano) y devuelve valores que nunca tumban la pantalla:
 * enums desconocidos → su defecto, textos y NaN → número o defecto, absurdos → acotados.
 * `ajustes` lista lo que se cambió para avisarlo y poder guardarlo.
 */
export function lecturaSeguraPlanta(
  receta: RecetaCervecera,
  region: AjustesRegion = REGION_DEFECTO
): { p: PlantaSegura; ajustes: AjusteGuardado[] } {
  const crudo: Record<string, unknown> =
    typeof receta.planta === "object" && receta.planta !== null ? (receta.planta as Record<string, unknown>) : {};
  const ajustes: AjusteGuardado[] = [];
  const anotar = (campo: keyof AjustesPlanta, nombre: string, antes: unknown, ahora: string) =>
    ajustes.push({ campo, nombre, antes: textoCorto(antes), ahora });
  const conUnidad = (n: number, unidad?: string) =>
    unidad === "$" ? dinero(n, region) : `${Number(n.toFixed(4))}${unidad ? ` ${unidad}` : ""}`;
  // Fuera del paquete Colombia, plata e impuestos de ejemplo arrancan en 0
  const defectos = defectosPlantaRegion(region) as Partial<Record<CampoNumerico, number>>;

  const p = {} as PlantaSegura;
  for (const campo of Object.keys(RANGOS) as CampoNumerico[]) {
    const r = RANGOS[campo];
    const defecto = defectos[campo] ?? r.defecto;
    const v = crudo[campo];
    if (v === undefined) {
      p[campo] = defecto;
      continue;
    }
    const n = leerNumero(v, r.min, r.max);
    p[campo] = n ?? defecto;
    if (n === null || n !== v) anotar(campo, r.nombre, v, conUnidad(p[campo], r.unidad));
  }
  for (const campo of Object.keys(RANGOS_OPCIONALES) as CampoOpcional[]) {
    const r = RANGOS_OPCIONALES[campo];
    const v = crudo[campo];
    if (v === undefined || v === null) {
      p[campo] = null;
      continue;
    }
    const n = leerNumero(v, r.min, r.max);
    p[campo] = n;
    if (n === null || n !== v) anotar(campo, r.nombre, v, n === null ? "automático" : conUnidad(n, r.unidad));
  }

  const enumeracion = <T extends string>(campo: keyof AjustesPlanta, nombre: string, validos: readonly T[], defecto: T): T => {
    const v = crudo[campo];
    if (v === undefined) return defecto;
    if ((validos as readonly unknown[]).includes(v)) return v as T;
    anotar(campo, nombre, v, String(defecto));
    return defecto;
  };
  p.azucarPriming = enumeracion("azucarPriming", "Azúcar de priming", AZUCARES, "sacarosa");
  p.tuboChopera = enumeracion("tuboChopera", "Tubo de la línea", TUBOS_CHOPERA.map((t) => t.id), "vinilo-3-16");
  p.modoCostosOperativos = enumeracion("modoCostosOperativos", "Costos por lote o por litro", ["lote", "litro"] as const, "lote");
  p.formatoLevadura = enumeracion("formatoLevadura", "Formato de levadura", ["sobre", "ladrillo"] as const, "sobre");
  p.canalVenta = enumeracion("canalVenta", "Dónde vendes", ["taproom", "bar"] as const, "taproom");
  return { p, ajustes };
}

/* ───────── Litros del balde (PP3) y costos por lote ↔ por litro (PP11) ───────── */

/** Tolerancia sobre lo envasable antes de negarse a dar el azúcar del priming. */
export const TOLERANCIA_BALDE = 0.05;

/**
 * "auto": sin dato manual. "manual": litros escritos que cuadran con el lote.
 * "fuera": más litros de los que pueden salir del fermentador (lote tras dry hop, sin
 * restar la merma estimada, +5 %): no se da el azúcar (botellas bomba). Antes se comparaba
 * con el neto tras merma y un balde de 20 L medidos en un lote de 20 L quedaba bloqueado.
 */
export function revisarLitrosBalde(manual: number | null, envasables: number): "auto" | "manual" | "fuera" {
  if (manual === null || !(manual > 0)) return "auto";
  return manual > envasables * (1 + TOLERANCIA_BALDE) + 0.05 ? "fuera" : "manual";
}

export interface CostosOperativos {
  costoGasEnergiaCop: number;
  costoInsumosVariosCop: number;
  costoManoObraCop: number;
}

/**
 * Pasa gas, varios y mano de obra entre pesos por lote y pesos por litro. Por litro se guarda sin
 * redondear (18.000 / 800 L = 22.5 $/L) para que la vuelta devuelva el mismo valor por lote.
 */
export function convertirCostosOperativos(
  c: CostosOperativos,
  desde: ModoCostoOperativo,
  hacia: ModoCostoOperativo,
  litrosLote: number
): CostosOperativos {
  if (desde === hacia) return c;
  const litros = Math.max(1, Number.isFinite(litrosLote) ? litrosLote : 1);
  const pasar = (x: number) => (hacia === "litro" ? x / litros : Math.round(x * litros));
  return {
    costoGasEnergiaCop: pasar(c.costoGasEnergiaCop),
    costoInsumosVariosCop: pasar(c.costoInsumosVariosCop),
    costoManoObraCop: pasar(c.costoManoObraCop),
  };
}

/* ───────── Piezas de la pantalla ───────── */

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="th-aviso mt-3">
      <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
      <span>{children}</span>
    </div>
  );
}

/** Etiqueta + campo con la etiqueta pegada abajo: en una fila, todos los campos quedan alineados. */
function CampoAlineado({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col min-w-0">
      <div className="th-etiqueta flex-1 flex items-end">{etiqueta}</div>
      {children}
    </div>
  );
}

function TarjetaPrecio({ titulo, d, enBar }: { titulo: string; d: DesglosePrecio; enBar: boolean }) {
  const { region } = useRegion();
  const fmt = (n: number) => dinero(n, region);
  const colombia = esColombia(region);
  const impuestos = [
    d.impuestoConsumoCop !== 0 || colombia ? `${colombia ? "consumo cerveza" : "impuesto"} ${fmt(d.impuestoConsumoCop)}` : null,
    enBar ? `consumo bar ${fmt(d.impuestoBarCop)}` : `IVA ${fmt(d.ivaCop)}`,
  ].filter(Boolean);
  return (
    <div className="th-dato" data-estado={d.margenCop < 0 ? "alerta" : "ok"}>
      <div className="th-dato-etiqueta">{titulo}</div>
      <div className="th-dato-valor">{fmt(d.precioPublicoCop)}<span className="text-sm font-semibold th-tenue"> {region.moneda}</span></div>
      <div className="th-dato-nota">
        Te quedan {fmt(d.ingresoNetoCop)} · {impuestos.join(" · ")}
      </div>
      <div className="th-dato-nota">
        Costo {fmt(d.costoCop)} = {f1(d.pctCostoSobreNeto)} % de lo que te queda · margen{" "}
        {fmt(d.margenCop)}
      </div>
    </div>
  );
}

export function CalculosPlanta({ receta, fisica, agua, alCambiarReceta }: PropsCalculosPlanta) {
  const { region, cambiar: cambiarRegion } = useRegion();
  const fmt = (n: number) => dinero(n, region);
  const moneda = monedaDe(region);
  const conPrecios = usaPreciosCatalogo(region);
  const colombia = esColombia(region);
  const { p, ajustes } = lecturaSeguraPlanta(receta, region);
  const cambiarPlanta = (parcial: Partial<AjustesPlanta>) =>
    alCambiarReceta({ planta: { ...receta.planta, ...parcial } });
  const guardarAjustes = () =>
    cambiarPlanta(Object.fromEntries(ajustes.map((a) => [a.campo, p[a.campo as keyof PlantaSegura]])));

  const azucar = p.azucarPriming;
  const modoOperativo = p.modoCostosOperativos;
  // «Bar propio» (impuesto al consumo de bares en vez de IVA) es una regla de Colombia
  const enBar = colombia && p.canalVenta === "bar";
  const tempBotellaC = p.tempBotellaC ?? Math.max(25, fisica.tempAmbienteGrados);
  const volumenLote = Number.isFinite(receta.volumenFinalLitros) ? receta.volumenFinalLitros : 0;

  // El dry hop se queda con parte del lote: se envasa lo que sobrevive, menos la merma
  const litrosTrasDryHop = Math.max(0, Math.min(volumenLote, agua.volumenEnvasableLitros));
  const litrosDryHop = Math.max(0, volumenLote - litrosTrasDryHop);
  const litrosAuto = litrosEnvasadosDe(litrosTrasDryHop, p.mermaEnvasadoPct);
  const litrosManual = p.litrosEmbotellar;
  const estadoBalde = revisarLitrosBalde(litrosManual, litrosTrasDryHop);
  // Merma que implican los litros medidos (para el botón «tomar como reales»)
  // (solo si cae en el rango de la merma, 0–40 %; si no, el número escrito no es una merma)
  const mermaBruta =
    estadoBalde === "manual" && litrosManual !== null && litrosTrasDryHop > 0
      ? Math.round(Math.max(0, (1 - litrosManual / litrosTrasDryHop) * 100) * 10) / 10
      : null;
  const mermaMedidaPct = mermaBruta !== null && mermaBruta <= RANGOS.mermaEnvasadoPct.max ? mermaBruta : null;
  // Priming y costeo usan los mismos litros: los escritos si cuadran; si no, los del lote
  const litrosBalde = estadoBalde === "manual" && litrosManual !== null ? litrosManual : litrosAuto;
  const origenLitros =
    litrosDryHop > 0.05
      ? `Lote de ${volumenLote} L − ${f1(litrosDryHop)} L de dry hop − ${p.mermaEnvasadoPct} % de merma`
      : `Lote de ${volumenLote} L − ${p.mermaEnvasadoPct} % de merma`;

  const carbonatacion = calcularCarbonatacionAltura(
    p.volCo2Objetivo,
    p.tempCamaraFriaC,
    p.tempMaxFermentacionC,
    litrosBalde,
    fisica,
    { tempBotellaC, tubo: p.tuboChopera, alturaGrifoM: p.alturaGrifoM }
  );
  const gramosAzucar = carbonatacion.azucarCanaGramos * FACTOR_AZUCAR_PRIMING[azucar];
  const refractometro = corregirRefractometro(p.brixOriginal, p.brixActual, p.factorWcf);
  const metricas = calcularMetricasReceta(receta, fisica, agua);
  const parametrosCosteoBase: ParametrosCosteo = {
    litrosParaEnvasar: litrosTrasDryHop,
    litrosEnvasadosMedidos: estadoBalde === "manual" ? litrosManual : null,
    costoGasEnergiaCop: p.costoGasEnergiaCop,
    costoInsumosVariosCop: p.costoInsumosVariosCop,
    costoManoObraCop: p.costoManoObraCop,
    costoEmpaqueUnidad330Cop: p.costoEmpaqueUnidad330Cop,
    costoEmpaqueUnidad750Cop: p.costoEmpaqueUnidad750Cop,
    mermaEnvasadoPct: p.mermaEnvasadoPct,
    modoCostosOperativos: modoOperativo,
    costosFijosMesCop: p.costosFijosMesCop,
    litrosEnvasadosMes: p.litrosEnvasadosMes,
    formatoLevadura: p.formatoLevadura,
    precioLadrillo500gCop: p.precioLadrillo500gCop,
    usosLevadura: p.usosLevadura,
    precioCo2KgCop: p.precioCo2KgCop,
    gramosCo2PorLitroBarril: carbonatacion.gramosCo2PorLitroBarril,
    precioAzucarPrimingKgCop: p.precioAzucarPrimingKgCop,
    gramosAzucarPrimingPorLitro: litrosBalde > 0 ? gramosAzucar / litrosBalde : 0,
    impuestoConsumoPct: p.impuestoConsumoPct,
    ivaPct: p.ivaPct,
    canalVenta: enBar ? "bar" : "taproom",
    impuestoBarPct: p.impuestoBarPct,
    pctCostoObjetivo: p.pctCostoObjetivo,
    precioPintaPublicoCop: p.precioPintaPublicoCop,
    precioBotellaPublicoCop: p.precioBotellaPublicoCop,
    precioBotella750PublicoCop: p.precioBotella750PublicoCop,
  };
  const costeo = costearLoteEnMoneda(receta, parametrosCosteoBase, region, p.precioSobreLevaduraCop);
  const operativoSinTocar =
    receta.planta?.costoGasEnergiaCop === undefined &&
    receta.planta?.costoInsumosVariosCop === undefined;

  const porLitro = modoOperativo === "litro";
  const sufijoOperativo = porLitro ? " por litro" : " por lote";
  const decimalesOperativo = porLitro ? 4 : moneda.decimales;
  const cambiarModoOperativo = (modo: ModoCostoOperativo) => {
    if (modo === modoOperativo) return;
    cambiarPlanta({
      modoCostosOperativos: modo,
      ...convertirCostosOperativos(p, modoOperativo, modo, volumenLote),
    });
  };
  const sobres = Math.max(1, receta.sobresLevadura);
  const gramosSobres = Number((sobres * GRAMOS_POR_SOBRE_LEVADURA).toFixed(1));
  const esLevaduraPropia = receta.levaduraId === ID_LEVADURA_PROPIA;
  const levaduraCatalogo = levaduraEfectivaDe(receta);
  const precioSobre = p.precioSobreLevaduraCop ?? (!esLevaduraPropia && conPrecios ? levaduraCatalogo.costoSobreCop : 0);
  const insumosSinPrecio = auditarPreciosReceta(receta, region);
  const tarifasColombia = PAQUETE_COLOMBIA.impuestos;
  const conTarifasColombia =
    p.impuestoConsumoPct === tarifasColombia.impuestoConsumoPct &&
    p.ivaPct === tarifasColombia.ivaPct &&
    p.impuestoBarPct === tarifasColombia.impuestoBarPct;

  return (
    <section aria-labelledby="titulo-calculos-planta" className="th-papel th-hoja p-4 md:p-5">
      <h2 id="titulo-calculos-planta" className="sr-only">
        Carbonatación, refractómetro y costos
      </h2>

      {ajustes.length > 0 && (
        <div role="alert" className="th-aviso mb-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <div className="flex-1">
            <p>
              Algunos valores guardados no se podían usar y se ajustaron para calcular:{" "}
              {ajustes.map((a) => `${a.nombre} (${a.antes} → ${a.ahora})`).join(" · ")}.
            </p>
            <button type="button" className="th-btn-secundario mt-2" onClick={guardarAjustes}>
              Guardar los valores ajustados
            </button>
          </div>
        </div>
      )}

      {/* CARBONATACIÓN */}
      <h3 className="th-titulo-seccion">
        <Gauge className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Carbonatación a {fisica.altitudMetros} m
      </h3>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <CampoConEtiqueta etiqueta="Volúmenes de CO₂" ayuda="Ale 2.4 · Lager 2.6 · Inglesa 1.5–2.0">
          <CampoNumero
            id="input-vol-co2"
            etiqueta="Volúmenes de CO₂"
            valor={p.volCo2Objetivo}
            alCambiar={(v) => cambiarPlanta({ volCo2Objetivo: v })}
            min={1.2}
            max={4}
            pasoBoton={0.1}
            decimales={1}
          />
        </CampoConEtiqueta>
        <CampoConEtiqueta etiqueta="Temperatura del cuarto frío" ayuda="Para carbonatar en barril">
          <CampoNumero
            id="input-temp-camara"
            etiqueta="Temperatura del cuarto frío"
            valor={p.tempCamaraFriaC}
            alCambiar={(v) => cambiarPlanta({ tempCamaraFriaC: v })}
            min={-2}
            max={25}
            pasoBoton={0.5}
            decimales={1}
            unidad="°C"
          />
        </CampoConEtiqueta>
        <CampoConEtiqueta
          etiqueta="Temperatura más alta tras fermentar"
          ayuda={`CO₂ que ya trae la cerveza: ${carbonatacion.co2ResidualVol.toFixed(2)} vol`}
        >
          <CampoNumero
            id="input-temp-ferm-max"
            etiqueta="Temperatura más alta tras fermentar"
            valor={p.tempMaxFermentacionC}
            alCambiar={(v) => cambiarPlanta({ tempMaxFermentacionC: v })}
            min={0}
            max={40}
            pasoBoton={1}
            decimales={1}
            unidad="°C"
          />
        </CampoConEtiqueta>
      </div>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="th-faja flex-col items-start">
          <div className="text-sm font-semibold opacity-85">Regulador de CO₂</div>
          <div className="text-4xl font-extrabold tabular-nums">
            {f1(carbonatacion.psiManometroLocal)} PSI
          </div>
          <div className="text-sm opacity-85 tabular-nums">
            A nivel del mar serían {f1(carbonatacion.psiNivelMar)} PSI; en tu zona el aire empuja{" "}
            {f1(fisica.deltaPsiManometro)} PSI menos
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Línea de chopera</div>
          <div className="th-dato-valor">{f1(carbonatacion.largoLineaChoperaMetros)} m</div>
          <div className="th-dato-nota">
            Balance teórico {carbonatacion.largoLineaMinimoTeoricoMetros.toFixed(2)} m de{" "}
            {carbonatacion.tubo.nombre}
            {!carbonatacion.lineaCasiSinFreno &&
              carbonatacion.largoLineaChoperaMetros > carbonatacion.largoLineaMinimoTeoricoMetros + 0.05 &&
              " (la tabla supone servicio rápido; algo más de tubo sirve con menos espuma)"}
            . Si sirve lento, recorta de a 30 cm.
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">CO₂ por barril de 20 L</div>
          <div className="th-dato-valor">
            {Math.round((carbonatacion.gramosCo2PorLitroBarril * 20) / 10) * 10} g
          </div>
          <div className="th-dato-nota">Para carbonatar y empujar la cerveza, sin contar purgas.</div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="select-tubo-chopera" className="th-etiqueta block">
            Tubo de la línea
          </label>
          <select
            id="select-tubo-chopera"
            value={p.tuboChopera}
            onChange={(e) => cambiarPlanta({ tuboChopera: e.target.value as IdTuboChopera })}
            className="th-select"
          >
            {TUBOS_CHOPERA.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre} · {t.psiPorPie} psi/pie
              </option>
            ))}
          </select>
          <div className="th-ayuda">Resistencia de la tabla de la Homebrewers Association.</div>
        </div>
        <CampoConEtiqueta
          etiqueta="Altura del grifo sobre el barril"
          ayuda="Cada metro de subida resta 1.6 PSI. Negativo si el grifo está más abajo."
        >
          <CampoNumero
            id="input-altura-grifo"
            etiqueta="Altura del grifo sobre el barril"
            valor={p.alturaGrifoM}
            alCambiar={(v) => cambiarPlanta({ alturaGrifoM: v })}
            min={-3}
            max={5}
            pasoBoton={0.1}
            decimales={2}
            unidad="m"
          />
        </CampoConEtiqueta>
      </div>

      {carbonatacion.objetivoBajoParaTemperatura && (
        <Aviso>
          A {f1(p.tempCamaraFriaC)} °C la cerveza ya retiene{" "}
          {carbonatacion.volumenesConReguladorEnCero.toFixed(2)} vol con el regulador en 0. Para{" "}
          {f1(carbonatacion.volumenesObjetivo)} vol sirve más caliente o con mezcla de nitrógeno.
        </Aviso>
      )}
      {carbonatacion.lineaCasiSinFreno && !carbonatacion.objetivoBajoParaTemperatura && (
        <Aviso>
          Con {f1(carbonatacion.psiManometroLocal)} PSI la línea casi no frena: usa una línea corta
          de tubo más ancho o un grifo de picnic, o sirve por gravedad.
        </Aviso>
      )}
      {(carbonatacion.avisoTemperaturaAlta || carbonatacion.avisoPresionAlta) && (
        <Aviso>
          {carbonatacion.avisoPresionAlta
            ? `${f1(carbonatacion.psiManometroLocal)} PSI es mucha presión: muchos barriles tienen la válvula de alivio cerca de 50–60 PSI y la línea no se balancea bien.`
            : `A ${f1(p.tempCamaraFriaC)} °C la cerveza tarda más en tomar el gas y la presión sube rápido.`}{" "}
          Carbonata en frío (0–4 °C) y luego sube la temperatura si hace falta.
        </Aviso>
      )}

      {/* EMBOTELLADO */}
      <div className="mt-5 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion">Azúcar para embotellar</h3>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <CampoConEtiqueta
            etiqueta="Litros en el balde de embotellado"
            ayuda={
              estadoBalde === "auto"
                ? origenLitros
                : estadoBalde === "manual"
                  ? "Escrito a mano: el costo por litro usa estos litros"
                  : `No cuadra con el lote (salen ${f1(litrosTrasDryHop)} L del fermentador)`
            }
          >
            <CampoNumero
              id="input-litros-embotellar"
              etiqueta="Litros en el balde de embotellado"
              valor={Number((estadoBalde === "fuera" && litrosManual !== null ? litrosManual : litrosBalde).toFixed(1))}
              alCambiar={(v) => cambiarPlanta({ litrosEmbotellar: v })}
              min={0.5}
              max={20000}
              decimales={1}
              unidad="L"
            />
            {litrosManual !== null && Math.abs(litrosManual - litrosAuto) > 0.05 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {mermaMedidaPct !== null && Math.abs(mermaMedidaPct - p.mermaEnvasadoPct) >= 0.1 && (
                  <button
                    type="button"
                    className="th-btn-secundario"
                    onClick={() => cambiarPlanta({ mermaEnvasadoPct: mermaMedidaPct, litrosEmbotellar: null })}
                  >
                    Usar {Number(litrosManual.toFixed(1))} L reales (merma {mermaMedidaPct} %)
                  </button>
                )}
                <button
                  type="button"
                  className="th-btn-secundario"
                  onClick={() => cambiarPlanta({ litrosEmbotellar: null })}
                >
                  Usar {f1(litrosAuto)} L del lote
                </button>
              </div>
            )}
          </CampoConEtiqueta>
          <div>
            <label htmlFor="select-azucar-priming" className="th-etiqueta block">
              Azúcar que vas a usar
            </label>
            <select
              id="select-azucar-priming"
              value={azucar}
              onChange={(e) => {
                const nuevo = e.target.value as AzucarPriming;
                // El precio de referencia de cada azúcar es colombiano: fuera de Colombia se deja el tuyo
                cambiarPlanta({
                  azucarPriming: nuevo,
                  ...(conPrecios ? { precioAzucarPrimingKgCop: PRECIO_REFERENCIA_AZUCAR_KG_COP[nuevo] } : {}),
                });
              }}
              className="th-select"
            >
              {AZUCARES.map((a) => (
                <option key={a} value={a}>
                  {NOMBRE_AZUCAR_PRIMING[a]}
                </option>
              ))}
            </select>
            {azucar === "miel" && (
              <div className="th-ayuda">
                La miel varía con la floración y la humedad: es un estimado, quédate corto.
              </div>
            )}
          </div>
          <CampoConEtiqueta
            etiqueta="Temperatura más alta de las botellas"
            ayuda="Bodega, transporte o nevera: la peor que verán"
          >
            <CampoNumero
              id="input-temp-botella"
              etiqueta="Temperatura más alta de las botellas"
              valor={tempBotellaC}
              alCambiar={(v) => cambiarPlanta({ tempBotellaC: v })}
              min={0}
              max={40}
              pasoBoton={1}
              decimales={0}
              unidad="°C"
            />
          </CampoConEtiqueta>
        </div>

        {estadoBalde === "fuera" && litrosManual !== null && (
          <Aviso>
            <strong>Revisa los litros del balde.</strong> Escribiste {f1(litrosManual)} L, pero de este
            lote solo salen {f1(litrosTrasDryHop)} L del fermentador
            {litrosDryHop > 0.05 ? ` (${volumenLote} L − ${f1(litrosDryHop)} L que se queda el dry hop)` : ""}. No se
            calcula el azúcar: con {f1(litrosManual)} L echarías{" "}
            {litrosManual >= 2 * Math.max(0.1, litrosTrasDryHop)
              ? `unas ${Math.round(litrosManual / Math.max(0.1, litrosTrasDryHop))} veces la dosis`
              : `un ${Math.round((litrosManual / Math.max(0.1, litrosTrasDryHop) - 1) * 100)} % más de azúcar del que aguanta la cerveza`}{" "}
            y las botellas pueden estallar. Corrige el número o usa los {f1(litrosAuto)} L del lote.
          </Aviso>
        )}

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {estadoBalde === "fuera" ? (
            <div className="th-dato" data-estado="alerta">
              <div className="th-dato-etiqueta">{NOMBRE_AZUCAR_PRIMING[azucar]} para el balde</div>
              <div className="th-dato-valor">—</div>
              <div className="th-dato-nota">Corrige los litros del balde para ver los gramos.</div>
            </div>
          ) : (
            <div className="th-dato">
              <div className="th-dato-etiqueta">
                {NOMBRE_AZUCAR_PRIMING[azucar]} para {f1(carbonatacion.litrosEmbotellados)} L en el balde
              </div>
              <div className="th-dato-valor">{Math.round(gramosAzucar)} g</div>
              <div className="th-dato-nota">
                {(gramosAzucar / Math.max(0.1, carbonatacion.litrosEmbotellados)).toFixed(1)} g/L ·{" "}
                {(carbonatacion.gramosPorBotella330 * FACTOR_AZUCAR_PRIMING[azucar]).toFixed(1)} g por
                botella de 330 ml
              </div>
              <div className="th-dato-nota">
                Con otro azúcar:{" "}
                {AZUCARES.filter((a) => a !== azucar)
                  .map(
                    (a) =>
                      `${NOMBRE_AZUCAR_PRIMING[a].toLowerCase()} ${Math.round(carbonatacion.azucarCanaGramos * FACTOR_AZUCAR_PRIMING[a])} g`
                  )
                  .join(" · ")}
              </div>
            </div>
          )}
          <div
            className="th-dato"
            data-estado={carbonatacion.nivelPresionBotella === "normal" ? "ok" : "alerta"}
          >
            <div className="th-dato-etiqueta">Presión dentro de la botella a {tempBotellaC} °C</div>
            <div className="th-dato-valor">{Math.round(carbonatacion.psiBotella)} PSI</div>
            <div className="th-dato-nota">
              Sobre el aire de tu zona. Una botella normal va bien hasta unos 45 PSI.
            </div>
          </div>
        </div>
        {carbonatacion.nivelPresionBotella !== "normal" && (
          <Aviso>
            {carbonatacion.nivelPresionBotella === "extrema"
              ? `${Math.round(carbonatacion.psiBotella)} PSI en botella es peligroso aun en vidrio grueso. Baja los volúmenes o sirve en barril.`
              : `${Math.round(carbonatacion.psiBotella)} PSI en botella a ${tempBotellaC} °C: usa botella para alta presión (tipo belga o champaña). Las normales pueden estallar.`}
            {fisica.deltaPsiManometro > 1 && ` En altura el aire empuja menos: la misma cerveza carga ${f1(fisica.deltaPsiManometro)} PSI más sobre el vidrio que a nivel del mar.`}
          </Aviso>
        )}
      </div>

      {/* REFRACTÓMETRO */}
      <div className="mt-5 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion">
          <Eye className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          Refractómetro con alcohol
        </h3>
        <p className="th-ayuda">
          Brix inicial: el mosto antes de fermentar. Brix actual: durante o al final de la fermentación.
        </p>
        <div className="mt-3 grid grid-cols-3 gap-3 items-stretch">
          <CampoAlineado etiqueta="Brix inicial">
            <CampoNumero
              id="input-brix-og"
              etiqueta="Brix inicial"
              valor={p.brixOriginal}
              alCambiar={(v) => cambiarPlanta({ brixOriginal: v })}
              min={2}
              max={35}
              decimales={1}
            />
          </CampoAlineado>
          <CampoAlineado etiqueta="Brix actual">
            <CampoNumero
              id="input-brix-fg"
              etiqueta="Brix actual"
              valor={p.brixActual}
              alCambiar={(v) => cambiarPlanta({ brixActual: v })}
              min={0}
              max={35}
              decimales={1}
            />
          </CampoAlineado>
          <CampoAlineado etiqueta="Factor del mosto (WCF)">
            <CampoNumero
              id="input-wcf"
              etiqueta="Factor de corrección del mosto"
              valor={p.factorWcf}
              alCambiar={(v) => cambiarPlanta({ factorWcf: v })}
              min={0.98}
              max={1.1}
              decimales={2}
            />
          </CampoAlineado>
        </div>
        <p className="th-ayuda">
          El factor del mosto (WCF) corrige la diferencia entre el refractómetro y el densímetro; suele
          estar entre 1.02 y 1.06. Si no lo has calibrado, deja 1.04.
        </p>
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="th-dato">
            <div className="th-dato-etiqueta">Densidad inicial</div>
            <div className="th-dato-valor">{refractometro.ogCorregida.toFixed(3)}</div>
          </div>
          <div className="th-dato" data-estado={refractometro.lecturaDudosa ? "alerta" : "ok"}>
            <div className="th-dato-etiqueta">Densidad actual real</div>
            <div className="th-dato-valor">{refractometro.fgCorregida.toFixed(3)}</div>
          </div>
          <div className="th-dato">
            <div className="th-dato-etiqueta">Atenuación</div>
            <div className="th-dato-valor">{f1(refractometro.atenuacionAparentePct)} %</div>
          </div>
          <div className="th-dato">
            <div className="th-dato-etiqueta">Alcohol</div>
            <div className="th-dato-valor">{f1(refractometro.abvReal)} %</div>
          </div>
        </div>
        {refractometro.lecturaDudosa ? (
          <Aviso>Esa lectura no es creíble. Revisa los Brix o calibra el refractómetro con agua.</Aviso>
        ) : (
          refractometro.fueraDeRango && (
            <Aviso>
              Con mostos tan densos la corrección es incierta (otra fórmula da{" "}
              {refractometro.fgLinealTerrill.toFixed(3)}). Confirma la densidad final con densímetro.
            </Aviso>
          )
        )}
      </div>

      {/* COSTEO */}
      <div className="mt-5 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion">
          <Coins className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          Costo del lote
        </h3>
        <div className="mt-3 th-segmento" role="group" aria-label="Cómo ingresas los costos operativos">
          <button type="button" aria-pressed={!porLitro} onClick={() => cambiarModoOperativo("lote")}>
            Costos por lote
          </button>
          <button type="button" aria-pressed={porLitro} onClick={() => cambiarModoOperativo("litro")}>
            Costos por litro
          </button>
        </div>
        <p className="th-ayuda">
          {porLitro
            ? `Gas, varios y mano de obra en pesos por litro al fermentador: escalan con el volumen (${volumenLote} L).`
            : "Gas, varios y mano de obra en pesos por lote: no cambian si escalas la receta."}{" "}
          Mano de obra: horas × valor hora.
        </p>
        <div className="mt-3 grid grid-cols-2 lg:grid-cols-6 gap-3">
          <CampoAlineado etiqueta={`Gas o energía${sufijoOperativo}`}>
            <CampoNumero
              id="input-costo-gas"
              etiqueta={`Gas o energía${sufijoOperativo}`}
              valor={p.costoGasEnergiaCop}
              alCambiar={(v) => cambiarPlanta({ costoGasEnergiaCop: v })}
              min={0}
              max={50000000}
              decimales={decimalesOperativo}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta={`Agua, sales, limpieza${sufijoOperativo}`}>
            <CampoNumero
              id="input-costo-varios"
              etiqueta={`Agua, sales y limpieza${sufijoOperativo}`}
              valor={p.costoInsumosVariosCop}
              alCambiar={(v) => cambiarPlanta({ costoInsumosVariosCop: v })}
              min={0}
              max={50000000}
              decimales={decimalesOperativo}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta={`Mano de obra${sufijoOperativo}`}>
            <CampoNumero
              id="input-costo-mano-obra"
              etiqueta={`Mano de obra${sufijoOperativo}`}
              valor={p.costoManoObraCop}
              alCambiar={(v) => cambiarPlanta({ costoManoObraCop: v })}
              min={0}
              max={50000000}
              decimales={decimalesOperativo}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta="Botella + tapa + etiqueta 330 ml">
            <CampoNumero
              id="input-costo-botella"
              etiqueta="Botella, tapa y etiqueta de 330 ml"
              valor={p.costoEmpaqueUnidad330Cop}
              alCambiar={(v) => cambiarPlanta({ costoEmpaqueUnidad330Cop: v })}
              min={0}
              max={100000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta="Botella + tapa + etiqueta 750 ml">
            <CampoNumero
              id="input-costo-botella-750"
              etiqueta="Botella, tapa y etiqueta de 750 ml"
              valor={p.costoEmpaqueUnidad750Cop}
              alCambiar={(v) => cambiarPlanta({ costoEmpaqueUnidad750Cop: v })}
              min={0}
              max={200000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta="Merma al envasar">
            <CampoNumero
              id="input-merma"
              etiqueta="Merma al envasar"
              valor={p.mermaEnvasadoPct}
              alCambiar={(v) => cambiarPlanta({ mermaEnvasadoPct: v })}
              min={0}
              max={40}
              decimales={0}
              unidad="%"
            />
          </CampoAlineado>
        </div>

        <div className="mt-3 grid grid-cols-2 lg:grid-cols-5 gap-3">
          <CampoAlineado
            etiqueta={`Levadura (${sobres} ${sobres === 1 ? "sobre" : "sobres"} = ${gramosSobres} g)`}
          >
            <div className="th-segmento" role="group" aria-label="Cómo compras la levadura">
              <button
                type="button"
                aria-pressed={p.formatoLevadura !== "ladrillo"}
                onClick={() => cambiarPlanta({ formatoLevadura: "sobre" })}
              >
                Sobre
              </button>
              <button
                type="button"
                aria-pressed={p.formatoLevadura === "ladrillo"}
                onClick={() => cambiarPlanta({ formatoLevadura: "ladrillo" })}
              >
                Ladrillo
              </button>
            </div>
          </CampoAlineado>
          {p.formatoLevadura === "ladrillo" && (
            <CampoAlineado etiqueta="Ladrillo de 500 g">
              <CampoNumero
                id="input-precio-ladrillo"
                etiqueta="Precio del ladrillo de 500 g"
                valor={p.precioLadrillo500gCop}
                alCambiar={(v) => cambiarPlanta({ precioLadrillo500gCop: v })}
                min={0}
                max={10000000}
                decimales={moneda.decimales}
                unidad="$"
              />
            </CampoAlineado>
          )}
          {p.formatoLevadura !== "ladrillo" && (
            <CampoAlineado etiqueta={`Precio del sobre${!esLevaduraPropia && p.precioSobreLevaduraCop === null && conPrecios ? " (catálogo)" : ""}`}>
              <CampoNumero
                id="input-precio-sobre"
                etiqueta="Precio del sobre de levadura"
                valor={precioSobre}
                alCambiar={(v) => cambiarPlanta({ precioSobreLevaduraCop: v })}
                min={0}
                max={1000000}
                decimales={moneda.decimales}
                unidad="$"
              />
              {!esLevaduraPropia && conPrecios && p.precioSobreLevaduraCop !== null && (
                <button
                  type="button"
                  className="th-ayuda underline text-left min-h-[44px]"
                  onClick={() => cambiarPlanta({ precioSobreLevaduraCop: null })}
                >
                  Usar el del catálogo ({fmt(levaduraCatalogo.costoSobreCop)})
                </button>
              )}
            </CampoAlineado>
          )}
          <CampoAlineado etiqueta="Lotes con esa levadura (1 = sin reinocular)">
            <CampoNumero
              id="input-usos-levadura"
              etiqueta="Lotes que hace la misma levadura"
              valor={p.usosLevadura}
              alCambiar={(v) => cambiarPlanta({ usosLevadura: v })}
              min={1}
              max={20}
              decimales={0}
            />
          </CampoAlineado>
          <CampoAlineado etiqueta="CO₂ por kg">
            <CampoNumero
              id="input-precio-co2"
              etiqueta="Precio del CO₂ por kg"
              valor={p.precioCo2KgCop}
              alCambiar={(v) => cambiarPlanta({ precioCo2KgCop: v })}
              min={0}
              max={1000000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta={`${NOMBRE_AZUCAR_PRIMING[azucar]} por kg`}>
            <CampoNumero
              id="input-precio-azucar"
              etiqueta={`Precio de ${NOMBRE_AZUCAR_PRIMING[azucar].toLowerCase()} por kg`}
              valor={p.precioAzucarPrimingKgCop}
              alCambiar={(v) => cambiarPlanta({ precioAzucarPrimingKgCop: v })}
              min={0}
              max={1000000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <CampoAlineado etiqueta="Costos fijos del mes (arriendo, depreciación, servicios)">
            <CampoNumero
              id="input-fijos-mes"
              etiqueta="Costos fijos del mes"
              valor={p.costosFijosMesCop}
              alCambiar={(v) => cambiarPlanta({ costosFijosMesCop: v })}
              min={0}
              max={1000000000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta="Litros que envasas al mes (reparten los fijos)">
            <CampoNumero
              id="input-litros-mes"
              etiqueta="Litros que envasas al mes"
              valor={p.litrosEnvasadosMes}
              alCambiar={(v) => cambiarPlanta({ litrosEnvasadosMes: v })}
              min={1}
              max={10000000}
              decimales={0}
              unidad="L"
            />
          </CampoAlineado>
        </div>

        {costeo.operativoNoEscala && operativoSinTocar && conPrecios && (
          <Aviso>
            El gas y la limpieza siguen con los valores de ejemplo de un lote casero. Para{" "}
            {volumenLote} L escribe los tuyos o pásalos a costos por litro.
          </Aviso>
        )}

        <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="th-dato">
            <div className="th-dato-etiqueta">Lote completo</div>
            <div className="th-dato-valor">{fmt(costeo.costoTotalLoteCop)}<span className="text-sm font-semibold th-tenue"> {region.moneda}</span></div>
            <div className="th-dato-nota">
              Maltas {fmt(costeo.costoMaltasCop)} · Lúpulos {fmt(costeo.costoLupulosCop)} · Levadura{" "}
              {fmt(costeo.costoLevaduraCop)} · Operación {fmt(costeo.costoOperativoCop)}
              {costeo.costosFijosProrrateadosCop > 0 &&
                ` · Fijos ${fmt(costeo.costosFijosProrrateadosCop)}`}
            </div>
          </div>
          <div className="th-dato">
            <div className="th-dato-etiqueta">Por litro envasado</div>
            <div className="th-dato-valor">{fmt(costeo.costoPorLitroCop)}<span className="text-sm font-semibold th-tenue"> {region.moneda}</span></div>
            <div className="th-dato-nota">
              sobre {f1(costeo.litrosEnvasados)} L vendibles
              {estadoBalde === "manual" ? " (los del balde)" : ""} ·{" "}
              {costeo.costoManoObraCop + costeo.costosFijosProrrateadosCop > 0
                ? `${fmt(costeo.costoPorLitroSinManoObraCop)} sin mano de obra ni fijos`
                : "sin mano de obra ni fijos (están en 0)"}
            </div>
          </div>
          <div className="th-dato">
            <div className="th-dato-etiqueta">Barril de 20 L</div>
            <div className="th-dato-valor">{fmt(costeo.costoBarril20LCop)}<span className="text-sm font-semibold th-tenue"> {region.moneda}</span></div>
            <div className="th-dato-nota">
              30 L {fmt(costeo.costoBarril30LCop)} · 50 L {fmt(costeo.costoBarril50LCop)} · 60 L{" "}
              {fmt(costeo.costoBarril60LCop)} · con CO₂ ({fmt(costeo.costoCo2PorLitroCop)}/L)
            </div>
          </div>
          <div className="th-dato">
            <div className="th-dato-etiqueta">Botella de 330 ml</div>
            <div className="th-dato-valor">{fmt(costeo.costoBotella330Cop)}<span className="text-sm font-semibold th-tenue"> {region.moneda}</span></div>
            <div className="th-dato-nota">
              750 ml {fmt(costeo.costoBotella750Cop)} · con empaque y {fmt(costeo.costoPrimingBotellaCop)} de priming
            </div>
          </div>
        </div>
        <p className="th-ayuda">
          {conPrecios
            ? `Precios de referencia de ${FECHA_PRECIOS_REFERENCIA}, sin verificar con proveedor: edítalos con tu factura.`
            : `El catálogo no trae precios en ${moneda.codigo}: escribe los tuyos aquí.`}{" "}
          El de cada malta y lúpulo se edita en la pestaña Receta, abriendo el detalle de la fila.
        </p>

        {insumosSinPrecio.length > 0 && (
          <div className="th-fila mt-3 space-y-2" data-insumos-sin-precio>
            <div className="text-sm font-bold">
              Precios pendientes (opcionales para cocinar; complétalos aquí si quieres calcular tu costo real y ganancia):
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {insumosSinPrecio.map((item) => {
                if (item.tipo === "fermentable") {
                  const fila = receta.fermentables.find((f) => f.id === item.id);
                  if (!fila) return null;
                  return (
                    <CampoAlineado key={`pend-ferm-${item.id}`} etiqueta={`${item.nombre} (${moneda.codigo}/kg)`}>
                      <CampoNumero
                        etiqueta={`Precio por kilo de ${item.nombre}`}
                        valor={fila.costoKgCop}
                        alCambiar={(v) =>
                          alCambiarReceta({
                            fermentables: receta.fermentables.map((f) =>
                              f.id === item.id ? { ...f, costoKgCop: v } : f
                            ),
                          })
                        }
                        min={0}
                        max={500000}
                        decimales={moneda.decimales}
                        unidad="$"
                      />
                    </CampoAlineado>
                  );
                }
                if (item.tipo === "lupulo") {
                  const fila = receta.lupulos.find((l) => l.id === item.id);
                  if (!fila) return null;
                  return (
                    <CampoAlineado key={`pend-lup-${item.id}`} etiqueta={`${item.nombre} (${moneda.codigo}/kg)`}>
                      <CampoNumero
                        etiqueta={`Precio por kilo de ${item.nombre}`}
                        valor={fila.costoKgCop}
                        alCambiar={(v) =>
                          alCambiarReceta({
                            lupulos: receta.lupulos.map((l) =>
                              l.id === item.id ? { ...l, costoKgCop: v } : l
                            ),
                          })
                        }
                        min={0}
                        max={2000000}
                        decimales={moneda.decimales}
                        unidad="$"
                      />
                    </CampoAlineado>
                  );
                }
                const esLadrillo = p.formatoLevadura === "ladrillo";
                return (
                  <CampoAlineado
                    key={`pend-lev-${item.id}`}
                    etiqueta={`${item.nombre} (${esLadrillo ? `${moneda.codigo} / 500 g` : `${moneda.codigo} / sobre`})`}
                  >
                    <CampoNumero
                      etiqueta={`Precio de ${item.nombre}`}
                      valor={esLadrillo ? p.precioLadrillo500gCop : precioSobre}
                      alCambiar={(v) =>
                        cambiarPlanta(esLadrillo ? { precioLadrillo500gCop: v } : { precioSobreLevaduraCop: v })
                      }
                      min={0}
                      max={esLadrillo ? 10000000 : 1000000}
                      decimales={moneda.decimales}
                      unidad="$"
                    />
                  </CampoAlineado>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* PRECIO E IMPUESTOS */}
      <div className="mt-5 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion">
          <Receipt className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          Precio al público e impuestos
        </h3>
        {!region.vendo ? (
          <div data-sin-venta>
            <p className="th-ayuda mt-1">
              Si vendes tu cerveza, la app calcula los impuestos, el precio sugerido al público y tu margen
              {colombia ? " (con las tarifas de Colombia, que puedes cambiar)" : " con las tarifas que pongas"}.
            </p>
            <button type="button" className="th-btn-secundario mt-2" onClick={() => cambiarRegion({ vendo: true })}>
              <Coins className="w-4 h-4" aria-hidden /> Vendo mi cerveza
            </button>
          </div>
        ) : (
        <>
        {colombia && (
          <div className="mt-3 th-segmento" role="group" aria-label="Dónde vendes la cerveza">
            <button type="button" aria-pressed={!enBar} onClick={() => cambiarPlanta({ canalVenta: "taproom" })}>
              Taproom o tienda (IVA)
            </button>
            <button type="button" aria-pressed={enBar} onClick={() => cambiarPlanta({ canalVenta: "bar" })}>
              Bar propio (consumo {f1(p.impuestoBarPct).replace(/\.0$/, "")} %)
            </button>
          </div>
        )}
        <div className="mt-3 grid grid-cols-2 lg:grid-cols-6 gap-3">
          <CampoAlineado etiqueta={colombia ? "Impuesto al consumo de cerveza" : "Impuesto a la cerveza (si hay)"}>
            <CampoNumero
              id="input-impuesto-consumo"
              etiqueta={colombia ? "Impuesto al consumo de cerveza" : "Impuesto especial a la cerveza"}
              valor={p.impuestoConsumoPct}
              alCambiar={(v) => cambiarPlanta({ impuestoConsumoPct: v })}
              min={0}
              max={100}
              decimales={1}
              unidad="%"
            />
          </CampoAlineado>
          {enBar ? (
            <CampoAlineado etiqueta="Impuesto al consumo de bares">
              <CampoNumero
                id="input-impuesto-bar"
                etiqueta="Impuesto nacional al consumo de bares y restaurantes"
                valor={p.impuestoBarPct}
                alCambiar={(v) => cambiarPlanta({ impuestoBarPct: v })}
                min={0}
                max={100}
                decimales={1}
                unidad="%"
              />
            </CampoAlineado>
          ) : (
            <CampoAlineado etiqueta={colombia ? "IVA" : "IVA o impuesto a la venta"}>
              <CampoNumero
                id="input-iva"
                etiqueta={colombia ? "IVA" : "IVA o impuesto a la venta"}
                valor={p.ivaPct}
                alCambiar={(v) => cambiarPlanta({ ivaPct: v })}
                min={0}
                max={50}
                decimales={1}
                unidad="%"
              />
            </CampoAlineado>
          )}
          <CampoAlineado etiqueta="Costo sobre lo que te queda">
            <CampoNumero
              id="input-pct-costo"
              etiqueta="Costo como porcentaje del ingreso neto"
              valor={p.pctCostoObjetivo}
              alCambiar={(v) => cambiarPlanta({ pctCostoObjetivo: v })}
              min={5}
              max={90}
              decimales={0}
              unidad="%"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta={`Pinta al público (sugerida ${fmt(costeo.precioSugeridoPintaPublicoCop)})`}>
            <CampoNumero
              id="input-precio-pinta"
              etiqueta="Precio de la pinta al público con impuestos"
              valor={costeo.pinta.precioPublicoCop}
              alCambiar={(v) => cambiarPlanta({ precioPintaPublicoCop: v })}
              min={0}
              max={1000000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta={`Botella al público (sugerida ${fmt(costeo.precioSugeridoBotellaPublicoCop)})`}>
            <CampoNumero
              id="input-precio-botella"
              etiqueta="Precio de la botella al público con impuestos"
              valor={costeo.botella.precioPublicoCop}
              alCambiar={(v) => cambiarPlanta({ precioBotellaPublicoCop: v })}
              min={0}
              max={1000000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
          <CampoAlineado etiqueta={`Botella 750 ml (sugerida ${fmt(costeo.precioSugeridoBotella750PublicoCop)})`}>
            <CampoNumero
              id="input-precio-botella-750"
              etiqueta="Precio de la botella de 750 ml al público con impuestos"
              valor={costeo.botella750.precioPublicoCop}
              alCambiar={(v) => cambiarPlanta({ precioBotella750PublicoCop: v })}
              min={0}
              max={2000000}
              decimales={moneda.decimales}
              unidad="$"
            />
          </CampoAlineado>
        </div>
        {(p.precioPintaPublicoCop !== null || p.precioBotellaPublicoCop !== null || p.precioBotella750PublicoCop !== null) && (
          <button
            type="button"
            className="th-btn-secundario mt-2"
            onClick={() => cambiarPlanta({ precioPintaPublicoCop: null, precioBotellaPublicoCop: null, precioBotella750PublicoCop: null })}
          >
            Volver a los precios sugeridos
          </button>
        )}
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
          <TarjetaPrecio titulo={`Pinta de 473 ml en tu ${enBar ? "bar" : "taproom"}`} d={costeo.pinta} enBar={enBar} />
          <TarjetaPrecio titulo={`Botella de 330 ml en tu ${enBar ? "bar" : "taproom"}`} d={costeo.botella} enBar={enBar} />
          <TarjetaPrecio titulo={`Botella de 750 ml en tu ${enBar ? "bar" : "taproom"}`} d={costeo.botella750} enBar={enBar} />
        </div>
        {insumosSinPrecio.length > 0 && (
          <Aviso>
            Para saber cuánto vas ganando realmente frente a tus costos de producción, completa arriba el precio de:{" "}
            {insumosSinPrecio.map((i) => i.nombre).join(", ")} (hoy están en 0 {region.moneda}).
          </Aviso>
        )}
        {(costeo.pinta.margenCop < 0 || costeo.botella.margenCop < 0 || costeo.botella750.margenCop < 0) && (
          <Aviso>Con ese precio pierdes plata después de impuestos.</Aviso>
        )}
        {colombia ? (
        <p className="th-ayuda">
          Estimación, no asesoría tributaria: verifica con tu contador. Tarifas vigentes a{" "}
          {IMPUESTOS_CERVEZA_CO.vigentesA}: impuesto al consumo de cerveza{" "}
          {IMPUESTOS_CERVEZA_CO.impuestoConsumoPct} % ({IMPUESTOS_CERVEZA_CO.fuenteConsumo}).{" "}
          {enBar
            ? `En bar propio, la cerveza que se toma en el sitio no lleva IVA sino el impuesto nacional al consumo de bares y restaurantes, ${IMPUESTO_CONSUMO_BARES_CO.pct} % sobre el valor total del consumo (${IMPUESTO_CONSUMO_BARES_CO.fuente}); aquí se calcula sobre el precio con el impuesto de cerveza incluido. Si eres no responsable (ET art. 512-13) o estás en el régimen simple, cambia: pregúntale a tu contador.`
            : `IVA ${IMPUESTOS_CERVEZA_CO.ivaPct} % sobre el precio sin el impuesto al consumo (${IMPUESTOS_CERVEZA_CO.fuenteIva}). Supone venta directa en tu taproom o tienda; si vendes a un bar o distribuidor, la base es el precio que les facturas. Si la vendes para tomar en tu propio bar, elige «Bar propio».`}{" "}
          El proyecto de ley radicado en octubre de 2026 propone cambiar estos impuestos.
        </p>
        ) : (
          <p className="th-ayuda">
            Estimación, no asesoría tributaria. Pon las tarifas de tu país (el impuesto especial a la cerveza, si
            existe, y el IVA o impuesto a la venta) y verifícalas con tu contador. El precio al público las incluye.
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {colombia && !conTarifasColombia && (
            <button type="button" className="th-btn-secundario" onClick={() => cambiarPlanta({ ...tarifasColombia })}>
              Volver a las tarifas de Colombia
            </button>
          )}
          <button type="button" className="th-btn-secundario" onClick={() => cambiarRegion({ vendo: false })}>
            No vendo: quitar impuestos
          </button>
        </div>
        </>
        )}
      </div>
      <CierreLoteHola
        receta={receta}
        metricas={metricas}
        litrosDisponibles={litrosTrasDryHop}
        parametrosCosteoBase={parametrosCosteoBase}
        region={region}
        precioSobreLevaduraCop={p.precioSobreLevaduraCop}
        alCambiarPlanta={cambiarPlanta}
      />
    </section>
  );
}
