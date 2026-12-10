import type { CSSProperties } from "react";

export interface FondoIlustrado {
  src: string;
  tamano: number | "cover";
  desenfoque: number;
}

/** Identidad del sitio: Estampa G, con tinta negra fija (spec 007). */
export const TOKENS_ESTAMPA = {
  "espacio-32": "2rem",
  "espacio-40": "2.5rem",
  fondo: "oklch(0.155 0.03 160)",
  superficie: "oklch(0.215 0.034 160)",
  "superficie-glass": "oklch(0.925 0.04 96 / 0.08)",
  "borde-glass": "oklch(0.925 0.04 96 / 0.2)",
  texto: "oklch(0.95 0.028 100)",
  "texto-tenue": "oklch(0.83 0.04 135)",
  acento: "oklch(0.76 0.15 35)",
  "texto-sobre-acento": "oklch(0.17 0.03 160)",
  "acento-2": "oklch(0.84 0.09 135)",
  velo: "oklch(0.155 0.03 160 / 0.88)",
  // Vidrio esmerilado (spec 050): solo para lo que flota encima de todo (cabecera fija y barra de telemetría).
  "vidrio-fondo": "oklch(0.155 0.03 160 / 0.62)",
  "vidrio-tinta": "oklch(0.22 0.012 65 / 0.84)",
  "vidrio-borde": "oklch(0.95 0.028 100 / 0.16)",
  "tinta-fondo": "oklch(0.47 0.05 150)",
  papel: "oklch(0.925 0.04 96)",
  "papel-hundido": "oklch(0.885 0.046 94)",
  "tinta-negra": "oklch(0.22 0.012 65)",
  "tinta-verde": "oklch(0.22 0.04 160)",
  "texto-papel": "oklch(0.22 0.012 65)",
  "texto-tenue-papel": "oklch(0.39 0.012 65)",
  "acento-papel": "oklch(0.45 0.15 30)",
  "tinta-marca-verde": "oklch(0.470 0.050 149.6)",
  "tinta-marca-petroleo": "oklch(0.432 0.060 201.5)",
  "tinta-marca-prusia": "oklch(0.395 0.072 248.3)",
  "tinta-marca-anil": "oklch(0.403 0.117 276.8)",
  "tinta-marca-ciruela": "oklch(0.402 0.103 337.3)",
  "tinta-marca-oliva": "oklch(0.443 0.085 120.4)",
  "tinta-marca-ocre": "oklch(0.446 0.085 82.7)",
  "tinta-marca-grafito": "oklch(0.365 0.003 164.9)",
  acero: "#b8bebc",
  "acero-oscuro": "#4b5553",
  "acero-1": "#303f49",
  "acero-2": "#657984",
  "acero-3": "#a1b0ba",
  "acero-4": "#d1dde2",
  "acero-5": "#f4f8fa",
  caucho: "#1b2328",
  "luz-nevera": "#e7f5ff",
  "nevera-fondo": "#0c171e",
  "nevera-costado": "#354854",
  "nevera-escarcha": "#d5e7ec",
  cinta: "#e8dcba",
  "cinta-tinta": "#252b2c",
  "vidrio-reflejo": "#fffdf4",
  condensacion: "#f3fbfc",
  "vidrio-espuma": "#f4ead5",
  "vidrio-ambar-1": "#170d06",
  "vidrio-ambar-2": "#38210d",
  "vidrio-ambar-3": "#62421a",
  "vidrio-ambar-4": "#b18a43",
  "vidrio-verde-1": "#081d10",
  "vidrio-verde-2": "#1b4524",
  "vidrio-verde-3": "#40713c",
  "vidrio-verde-4": "#8dba72",
  "vidrio-transparente-1": "#172c25",
  "vidrio-transparente-2": "#708c80",
  "vidrio-transparente-3": "#e0e6d1",
  "vidrio-transparente-4": "#eff3e5",
  "aluminio-1": "#424e54",
  "aluminio-2": "#818e94",
  "aluminio-3": "#b9c4c9",
  "aluminio-4": "#e5ecef",
  "aluminio-5": "#fcfdfd",
  "cromo-1": "#101c1c",
  "cromo-2": "#485c59",
  "cromo-3": "#9caaa4",
  "cromo-4": "#d3ded8",
  "cromo-5": "#fffefa",
  carton: "#b58a54",
  "carton-sombra": "#6c492c",
  "carton-luz": "#d4b17c",
  "carton-fibra": "#ead3ac",
  "medalla-oro": "oklch(0.76 0.13 86)",
  "medalla-plata": "oklch(0.79 0.015 165)",
  "medalla-bronce": "oklch(0.68 0.11 55)",
} as const;

export const ESTAMPA = {
  tokens: TOKENS_ESTAMPA,
  tipografia: {
    display: {
      familia: "Besley",
      variable: "--font-besley",
      uso: "Solo titulares y nombres. Slab de grabado y etiqueta, sin itálica.",
    },
    texto: {
      familia: "Libre Franklin",
      variable: "--font-libre-franklin",
      uso: "Texto y controles. Grotesca de imprenta para cifras y párrafos.",
    },
  },
  radioTarjeta: 18,
  radioControl: "10px",
  fondoIlustrado: {
    src: "/estampa/fondo-botanico.svg",
    tamano: 560,
    desenfoque: 0,
  } satisfies FondoIlustrado,
  brillo: [
    "oklch(0.87 0.09 350)",
    "oklch(0.93 0.11 105)",
    "oklch(0.9 0.07 165)",
  ],
} as const;

/** Variables globales; los componentes solo consumen estos tokens. */
export function variablesEstampa(): CSSProperties {
  const variables: Record<string, string> = {};
  for (const [nombre, valor] of Object.entries(ESTAMPA.tokens)) {
    variables[`--th-${nombre}`] = valor;
  }
  variables["--th-fuente-display"] = `var(${ESTAMPA.tipografia.display.variable})`;
  variables["--th-fuente-texto"] = `var(${ESTAMPA.tipografia.texto.variable})`;
  variables["--th-radio"] = `${ESTAMPA.radioTarjeta}px`;
  variables["--th-radio-control"] = ESTAMPA.radioControl;
  ESTAMPA.brillo.forEach((tono, indice) => {
    variables[`--th-brillo-${indice + 1}`] = tono;
  });
  const { src, tamano, desenfoque }: FondoIlustrado = ESTAMPA.fondoIlustrado;
  const patron = typeof tamano === "number";
  variables["--th-fondo-ilustrado"] = `url("${src}")`;
  variables["--th-fondo-tamano"] = patron ? `${tamano}px` : tamano;
  variables["--th-fondo-tamano-movil"] = patron ? `${Math.round(tamano * 0.72)}px` : tamano;
  variables["--th-fondo-repetir"] = patron ? "repeat" : "no-repeat";
  variables["--th-fondo-desenfoque"] = `${desenfoque}px`;
  return variables as CSSProperties;
}
