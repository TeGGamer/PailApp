/**
 * Monedas de la Bitácora.
 *
 * El motor de cálculo (TS y Rust) no sabe de monedas: suma y multiplica «unidades» y redondea las
 * cifras de plata a unidades enteras, como si fueran pesos. Para monedas con centavos eso pierde
 * precisión, así que `costeo-moneda.ts` le pasa los precios multiplicados por `factorMotor`:
 * con USD (factor 1000) un costo de 2.371 USD viaja como 2371 y vuelve exacto.
 *
 * `factorMotor` sale de `redondeoPrecio`: el motor sube el precio sugerido al público al múltiplo
 * de 500 unidades siguiente, que en pesos son $500. Con factor = 500 / redondeo, ese múltiplo
 * queda en una cifra natural de cada moneda (0.50 USD, 5 MXN, 100 CLP…).
 */

export type CodigoMoneda =
  | "COP"
  | "MXN"
  | "PEN"
  | "USD"
  | "BOB"
  | "CLP"
  | "ARS"
  | "UYU"
  | "GTQ"
  | "CRC"
  | "EUR";

export interface Moneda {
  codigo: CodigoMoneda;
  nombre: string;
  /** Decimales que se muestran y se dejan escribir en los precios. */
  decimales: number;
  /** A qué múltiplo se redondea el precio sugerido al público. */
  redondeoPrecio: number;
}

export const MONEDAS: readonly Moneda[] = [
  { codigo: "COP", nombre: "Peso colombiano", decimales: 0, redondeoPrecio: 500 },
  { codigo: "MXN", nombre: "Peso mexicano", decimales: 2, redondeoPrecio: 5 },
  { codigo: "PEN", nombre: "Sol peruano", decimales: 2, redondeoPrecio: 0.5 },
  { codigo: "USD", nombre: "Dólar estadounidense", decimales: 2, redondeoPrecio: 0.5 },
  { codigo: "BOB", nombre: "Boliviano", decimales: 2, redondeoPrecio: 1 },
  { codigo: "CLP", nombre: "Peso chileno", decimales: 0, redondeoPrecio: 100 },
  { codigo: "ARS", nombre: "Peso argentino", decimales: 0, redondeoPrecio: 100 },
  { codigo: "UYU", nombre: "Peso uruguayo", decimales: 0, redondeoPrecio: 10 },
  { codigo: "GTQ", nombre: "Quetzal", decimales: 2, redondeoPrecio: 1 },
  { codigo: "CRC", nombre: "Colón costarricense", decimales: 0, redondeoPrecio: 100 },
  { codigo: "EUR", nombre: "Euro", decimales: 2, redondeoPrecio: 0.5 },
];

/** Múltiplo al que el motor redondea el precio sugerido (ver `precioPublicoSugerido` en planta.ts). */
export const MULTIPLO_PRECIO_MOTOR = 500;

export function esCodigoMoneda(x: unknown): x is CodigoMoneda {
  return typeof x === "string" && MONEDAS.some((m) => m.codigo === x);
}

export function obtenerMoneda(codigo: CodigoMoneda): Moneda {
  return MONEDAS.find((m) => m.codigo === codigo) ?? MONEDAS[0];
}

/** Cuántas unidades del motor vale una unidad de la moneda (COP: 1). */
export function factorMotor(codigo: CodigoMoneda): number {
  return MULTIPLO_PRECIO_MOTOR / obtenerMoneda(codigo).redondeoPrecio;
}

const formateadores = new Map<string, Intl.NumberFormat>();

function formateador(locale: string, codigo: CodigoMoneda): Intl.NumberFormat {
  const clave = `${locale}|${codigo}`;
  let f = formateadores.get(clave);
  if (!f) {
    const { decimales } = obtenerMoneda(codigo);
    try {
      f = new Intl.NumberFormat(locale, {
        style: "currency",
        currency: codigo,
        currencyDisplay: "narrowSymbol",
        minimumFractionDigits: decimales,
        maximumFractionDigits: decimales,
      });
    } catch {
      // Navegador sin ese idioma o sin «narrowSymbol»: el formato del español básico
      f = new Intl.NumberFormat("es", {
        style: "currency",
        currency: codigo,
        minimumFractionDigits: decimales,
        maximumFractionDigits: decimales,
      });
    }
    formateadores.set(clave, f);
  }
  return f;
}

/**
 * Plata con el formato del país: «$ 7.421» en Colombia, «$12,345.68» en México, «S/ 15.50» en
 * Perú. El signo menos va adelante y es el de matemáticas («−$ 500»), como en el resto de la app.
 */
export function formatearDinero(n: number, codigo: CodigoMoneda, locale: string): string {
  const valor = Number.isFinite(n) ? n : 0;
  const texto = formateador(locale, codigo).format(Math.abs(valor));
  const { decimales } = obtenerMoneda(codigo);
  // Un −0.004 que se muestra como «$0.00» no lleva signo
  const esNegativo = valor < 0 && Math.abs(valor) >= 0.5 * 10 ** -decimales;
  return esNegativo ? `−${texto}` : texto;
}
