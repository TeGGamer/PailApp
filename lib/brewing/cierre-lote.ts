/**
 * CIERRE DE LOTE, EMBARRILADO Y FRACCIONAMIENTO A BOTELLAS (para inventario en Hola Negocios).
 *
 * Funciones puras (sin window ni DOM) portadas a Rust (`motor/src/cierre_lote.rs`).
 * Modela el flujo real de planta:
 *   1. Lote cocinado → barriles llenados (20 L, 30 L, 50 L, 60 L) + pérdida en fermentador.
 *   2. Barriles abiertos para embotellar → botellas estimadas (330 ml o 750 ml) o conteo real + merma de llenado.
 *   3. Inventario neto final (barriles netos + botellas netas) listo para subir a Hola Negocios.
 */
import { enrutar } from "./puente-motor";
import type { FormatoBotellaEstimado } from "./types";

export const LITROS_BARRIL_20 = 20;
export const LITROS_BARRIL_30 = 30;
export const LITROS_BARRIL_50 = 50;
export const LITROS_BARRIL_60 = 60;
export const LITROS_BOTELLA_330 = 0.33;
export const LITROS_BOTELLA_750 = 0.75;
export const MERMA_LLENADO_DEFECTO_PCT = 8;

export interface EntradaCierreLote {
  litrosLote: number;
  barriles20?: number;
  barriles30?: number;
  barriles50?: number;
  barriles60?: number;
  usados20?: number;
  usados30?: number;
  usados50?: number;
  usados60?: number;
  /** Merma estimada de llenado de barril a botella (0–40 %, defecto 8 %). */
  mermaLlenadoPct?: number;
  formatoEstimado?: FormatoBotellaEstimado;
  /** Conteo real de botellas de 330 ml tapadas (si se ingresa, sustituye el estimado). */
  botellas330Reales?: number | null;
  /** Conteo real de botellas de 750 ml tapadas (si se ingresa, sustituye el estimado). */
  botellas750Reales?: number | null;
}

export interface ResultadoCierreLote {
  litrosLote: number;
  barriles20: number;
  barriles30: number;
  barriles50: number;
  barriles60: number;
  usados20: number;
  usados30: number;
  usados50: number;
  usados60: number;
  barriles20Netos: number;
  barriles30Netos: number;
  barriles50Netos: number;
  barriles60Netos: number;
  litrosEmbarrilados: number;
  mermaFermentadorLitros: number;
  mermaFermentadorPct: number;
  litrosAEnvase: number;
  mermaLlenadoPct: number;
  botellas330Estimadas: number;
  botellas750Estimadas: number;
  modoConteo: "estimado" | "real";
  botellas330Netas: number;
  botellas750Netas: number;
  litrosEmbotellados: number;
  mermaEnvasadoLitros: number;
  mermaEnvasadoPct: number;
  litrosBarrilNetos: number;
  litrosVendiblesTotales: number;
  mermaTotalLitros: number;
  rendimientoTotalPct: number;
  excesoEmbarrilado: boolean;
  excesoBarrilesUsados: boolean;
  excesoBotellas: boolean;
  validoParaHola: boolean;
}

const finito = (n: unknown, defecto: number): number =>
  typeof n === "number" && Number.isFinite(n) ? n : defecto;

const enteroNoNeg = (n: unknown): number => Math.floor(Math.max(0, finito(n, 0)));

const enteroOpcional = (n: unknown): number | null =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;

const fijo = (x: number, d: number): number => {
  const v = Number(x.toFixed(d));
  return v === 0 ? 0 : v;
};

function calcularCierreLoteEnTs(entrada: EntradaCierreLote): ResultadoCierreLote {
  const litrosLote = fijo(Math.max(0, finito(entrada.litrosLote, 0)), 3);

  const b20 = enteroNoNeg(entrada.barriles20);
  const b30 = enteroNoNeg(entrada.barriles30);
  const b50 = enteroNoNeg(entrada.barriles50);
  const b60 = enteroNoNeg(entrada.barriles60);

  const u20Ped = enteroNoNeg(entrada.usados20);
  const u30Ped = enteroNoNeg(entrada.usados30);
  const u50Ped = enteroNoNeg(entrada.usados50);
  const u60Ped = enteroNoNeg(entrada.usados60);

  const excesoBarrilesUsados = u20Ped > b20 || u30Ped > b30 || u50Ped > b50 || u60Ped > b60;

  const u20 = Math.min(u20Ped, b20);
  const u30 = Math.min(u30Ped, b30);
  const u50 = Math.min(u50Ped, b50);
  const u60 = Math.min(u60Ped, b60);

  const litrosEmbarrilados =
    b20 * LITROS_BARRIL_20 + b30 * LITROS_BARRIL_30 + b50 * LITROS_BARRIL_50 + b60 * LITROS_BARRIL_60;

  const mermaFermentadorLitros = fijo(litrosLote - litrosEmbarrilados, 3);
  const excesoEmbarrilado = mermaFermentadorLitros < -0.001;
  const mermaFermentadorPct =
    litrosLote > 0 && mermaFermentadorLitros > 0
      ? fijo((mermaFermentadorLitros / litrosLote) * 100, 2)
      : 0;

  const litrosAEnvase =
    u20 * LITROS_BARRIL_20 + u30 * LITROS_BARRIL_30 + u50 * LITROS_BARRIL_50 + u60 * LITROS_BARRIL_60;

  const mermaLlenadoPct = fijo(
    Math.min(40, Math.max(0, finito(entrada.mermaLlenadoPct, MERMA_LLENADO_DEFECTO_PCT))),
    2
  );
  const litrosUtiles = litrosAEnvase * (1 - mermaLlenadoPct / 100);
  const botellas330Estimadas =
    litrosAEnvase > 0 ? Math.floor((litrosUtiles + 1e-9) / LITROS_BOTELLA_330) : 0;
  const botellas750Estimadas =
    litrosAEnvase > 0 ? Math.floor((litrosUtiles + 1e-9) / LITROS_BOTELLA_750) : 0;

  const real330 = enteroOpcional(entrada.botellas330Reales);
  const real750 = enteroOpcional(entrada.botellas750Reales);
  const modoConteo: "estimado" | "real" = real330 !== null || real750 !== null ? "real" : "estimado";
  const formato: FormatoBotellaEstimado = entrada.formatoEstimado === "750" ? "750" : "330";

  let botellas330Netas = 0;
  let botellas750Netas = 0;
  if (modoConteo === "real") {
    botellas330Netas = real330 ?? 0;
    botellas750Netas = real750 ?? 0;
  } else if (formato === "750") {
    botellas750Netas = botellas750Estimadas;
  } else {
    botellas330Netas = botellas330Estimadas;
  }

  const litrosEmbotellados = fijo(
    botellas330Netas * LITROS_BOTELLA_330 + botellas750Netas * LITROS_BOTELLA_750,
    3
  );
  const mermaEnvasadoLitros = fijo(litrosAEnvase - litrosEmbotellados, 3);
  const excesoBotellas = mermaEnvasadoLitros < -0.001;
  const mermaEnvasadoPct =
    litrosAEnvase > 0 && mermaEnvasadoLitros > 0
      ? fijo((mermaEnvasadoLitros / litrosAEnvase) * 100, 2)
      : 0;

  const barriles20Netos = b20 - u20;
  const barriles30Netos = b30 - u30;
  const barriles50Netos = b50 - u50;
  const barriles60Netos = b60 - u60;

  const litrosBarrilNetos =
    barriles20Netos * LITROS_BARRIL_20 +
    barriles30Netos * LITROS_BARRIL_30 +
    barriles50Netos * LITROS_BARRIL_50 +
    barriles60Netos * LITROS_BARRIL_60;

  const litrosVendiblesTotales = fijo(litrosBarrilNetos + litrosEmbotellados, 3);
  const mermaTotalLitros = fijo(Math.max(0, litrosLote - litrosVendiblesTotales), 3);
  const rendimientoTotalPct =
    litrosLote > 0 ? fijo((litrosVendiblesTotales / litrosLote) * 100, 2) : 0;

  const validoParaHola =
    litrosVendiblesTotales > 0 && !excesoEmbarrilado && !excesoBarrilesUsados && !excesoBotellas;

  return {
    litrosLote,
    barriles20: b20,
    barriles30: b30,
    barriles50: b50,
    barriles60: b60,
    usados20: u20,
    usados30: u30,
    usados50: u50,
    usados60: u60,
    barriles20Netos,
    barriles30Netos,
    barriles50Netos,
    barriles60Netos,
    litrosEmbarrilados,
    mermaFermentadorLitros,
    mermaFermentadorPct,
    litrosAEnvase,
    mermaLlenadoPct,
    botellas330Estimadas,
    botellas750Estimadas,
    modoConteo,
    botellas330Netas,
    botellas750Netas,
    litrosEmbotellados,
    mermaEnvasadoLitros,
    mermaEnvasadoPct,
    litrosBarrilNetos,
    litrosVendiblesTotales,
    mermaTotalLitros,
    rendimientoTotalPct,
    excesoEmbarrilado,
    excesoBarrilesUsados,
    excesoBotellas,
    validoParaHola,
  };
}

export const calcularCierreLote = enrutar("calcularCierreLote", ["entrada"], calcularCierreLoteEnTs);
