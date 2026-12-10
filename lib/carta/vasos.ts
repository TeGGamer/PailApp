import { normalizarEstilo } from "./color";

export const FORMAS_VASO = ["pilsner", "pinta", "nonic", "tulipa", "weizen"] as const;
export type FormaVaso = (typeof FORMAS_VASO)[number];

export const NOMBRES_VASO: Record<FormaVaso, string> = {
  pinta: "Pinta Shaker",
  nonic: "Pinta Nonic Inglesa",
  pilsner: "Copa Pilsner",
  tulipa: "Copa Tulipa",
  weizen: "Vaso Weizen",
};

export interface VasoCerveza {
  forma: FormaVaso;
  srm: number;
  aproximado: boolean;
}

const FORMAS_POR_ESTILO: readonly [RegExp, FormaVaso][] = [
  [/\b(?:doble|double|imperial)\b.*\bipa\b|\bdipa\b/, "tulipa"],
  [/\b(?:belga|belgas|belgian)\b|\btripel\b|\bdubbel\b|\bsaison\b/, "tulipa"],
  [/\bstout\b|\bporter\b|\bbrown\b/, "nonic"],
  [/\btrigo\b|\bwheat\b|\b(?:hefe)?weizen\b|\bweissbier\b|\bwit(?:bier)?\b/, "weizen"],
  [/\bpils(?:ner|en)?\b|\blager\b|\bhelles\b|\bmarzen\b|\bschwarzbier\b|\bindia pale lager\b/, "pilsner"],
];

export function formaVasoPorEstilo(estilo: string | undefined): FormaVaso {
  const texto = normalizarEstilo(estilo);
  return FORMAS_POR_ESTILO.find(([patron]) => patron.test(texto))?.[1] ?? "pinta";
}
