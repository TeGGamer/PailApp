/** Sin tildes ni mayúsculas, para comparar estilos por palabras clave. */
export function normalizarEstilo(estilo: string | undefined): string {
  return (estilo ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const COLORES_SRM: readonly [number, readonly [number, number, number]][] = [
  [1, [248, 233, 161]],
  [3, [239, 192, 65]],
  [8, [205, 129, 35]],
  [12, [171, 91, 29]],
  [18, [115, 57, 27]],
  [30, [61, 34, 24]],
  [40, [36, 26, 23]],
  [80, [24, 21, 20]],
];

/** Convierte un valor de color SRM (1–80) al color hex real del líquido en vaso. */
export function srmAColor(srm: number): string {
  const valor = Math.max(1, Math.min(80, srm));
  const superior = COLORES_SRM.findIndex(([limite]) => limite >= valor);
  const [fin, colorFin] = COLORES_SRM[superior];
  const [inicio, colorInicio] = COLORES_SRM[Math.max(0, superior - 1)];
  const fraccion = fin === inicio ? 0 : (valor - inicio) / (fin - inicio);
  return `#${colorInicio
    .map((canal, i) =>
      Math.round(canal + (colorFin[i] - canal) * fraccion)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

/**
 * Color para la muestra de una malta en la receta. Hasta 18 °L, el de la malta. Más oscuro se
 * estira en escala logarítmica hasta 600 °L: antes todo lo de 40 °L para arriba salía negro y el
 * caramelo 120, la chocolate y la negra se veían iguales.
 */
export function colorMuestraMalta(lovibond: number): string {
  const l = Math.max(2, Number.isFinite(lovibond) ? lovibond : 2);
  if (l <= 18) return srmAColor(l);
  const t = Math.min(1, Math.log(l / 18) / Math.log(600 / 18));
  return srmAColor(18 + 22 * t ** 1.6);
}

export function descripcionColorSrm(srm: number): string {
  if (srm < 3) return "Pajizo pálido";
  if (srm < 4.5) return "Dorado claro";
  if (srm < 7) return "Dorado profundo";
  if (srm < 10) return "Ámbar cobrizo claro";
  if (srm < 15) return "Ámbar cobrizo";
  if (srm < 20) return "Cobre rojizo / Marrón claro";
  if (srm < 28) return "Marrón oscuro";
  if (srm < 36) return "Ébano / Rubí opaco";
  return "Negro petróleo";
}
