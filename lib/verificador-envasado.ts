import type { EnvaseParaCerrar, ResultadoVerificacionEnvasado } from "./db/tipos-bd";
import { clavePresentacion, litrosAMl } from "./db/unidades";

export interface EntradaEnvasado {
  litrosLote: number;
  mermaFermentadorLitros: number;
  envases: readonly EnvaseParaCerrar[];
  umbralPct: string;
  confirmarUmbral?: boolean;
}

const enteroPositivo = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647;

/** Validación previa a cerrar_envasado. Una caja se expresa por el volumen de una unidad. */
export function verificarEnvasado(entrada: EntradaEnvasado): ResultadoVerificacionEnvasado {
  const bloqueos: string[] = [];
  const { umbralPct, envases } = entrada;
  let litrosLoteMl = 0;
  let mermaFermentadorMl = 0;
  let envasadoMl = 0;
  try {
    litrosLoteMl = litrosAMl(entrada.litrosLote);
    mermaFermentadorMl = litrosAMl(entrada.mermaFermentadorLitros);
    if (!enteroPositivo(litrosLoteMl)) bloqueos.push("Volumen de lote fuera de rango.");
  } catch {
    bloqueos.push("Revisa el volumen del lote y la merma del fermentador.");
  }
  if (!envases.length) bloqueos.push("Faltan envases.");
  for (const e of envases) {
    const caja = e.tipo === "caja";
    const unidad = e.tipo === "caja" ? e.unidadEnCaja : e.tipo;
    const porCaja = caja ? e.unidadesPorCaja : 1;
    if (!unidad || !["botella", "lata", "barril"].includes(unidad) ||
        (caja && unidad === "barril") || (!caja && (e.unidadEnCaja !== null || e.unidadesPorCaja !== null)) ||
        !porCaja || !enteroPositivo(porCaja) || !enteroPositivo(e.cantidad) || !enteroPositivo(e.volumenMl)) {
      bloqueos.push("Revisa el tipo, volumen y cantidad de cada envase o caja.");
      continue;
    }
    const ml = e.volumenMl * porCaja * e.cantidad;
    if (!enteroPositivo(envasadoMl + ml)) {
      bloqueos.push(`Volumen fuera de rango para ${clavePresentacion(unidad, e.volumenMl)}.`);
      continue;
    }
    envasadoMl += ml;
  }
  const mermaEnvasadoMl = litrosLoteMl - mermaFermentadorMl - envasadoMl;
  if (mermaEnvasadoMl < 0) bloqueos.push("Merma de envasado negativa. Revisa el lote y los envases.");

  const [entero, fraccion = ""] = umbralPct.split(".");
  const centesimas = Number(entero) * 100 + Number(fraccion.padEnd(2, "0"));
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(umbralPct) || centesimas > 10_000) {
    bloqueos.push("El umbral debe estar entre 0 y 100 %.");
  }
  // Comparar antes del redondeo del resumen. La igualdad no requiere confirmación.
  const perdida = litrosLoteMl - envasadoMl;
  const requiereConfirmacion = !bloqueos.length && !entrada.confirmarUmbral &&
    perdida * 10_000 > litrosLoteMl * centesimas;
  return {
    ok: !bloqueos.length && !requiereConfirmacion, bloqueos, requiereConfirmacion,
    resumen: {
      litrosLoteMl, envasadoMl, mermaFermentadorMl, mermaEnvasadoMl, umbralPct,
      mermaTotalPct: litrosLoteMl ? (perdida * 100 / litrosLoteMl).toFixed(2) : "0.00",
    },
  };
}
