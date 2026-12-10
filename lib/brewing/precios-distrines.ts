/**
 * Lista de precios de Distrines (Bogotá, Medellín y Cali; distrines.com), IVA incluido, puestos en sus
 * bodegas. Tomada del PDF «Lista de precios insumos Medellín» y cargada el 10-dic-2026.
 *
 * Cuando llegue una lista nueva se cambia solo este archivo: el catálogo toma de aquí el precio al detal
 * (una prueba avisa si quedan distintos). Las llaves son los id del catálogo de insumos.
 */

export interface TramoPrecio {
  /** Cuánto se compra: «1–24 kg», «100 g», «5 kg o más». */
  cantidad: string;
  /** Pesos colombianos por kilo (maltas y azúcares) o por bolsa (lúpulos, hasta 1 kg). */
  cop: number;
}

export interface PrecioTienda {
  /** Nombre del producto tal como sale en la lista de la tienda. */
  producto: string;
  /** «kg»: cada tramo es el precio por kilo; «bolsa»: el precio de la bolsa de esa cantidad. */
  unidad: "kg" | "bolsa";
  tramos: readonly TramoPrecio[];
}

export const LISTA_DISTRINES = {
  tienda: "Distrines",
  ciudades: "Bogotá, Medellín y Cali",
  web: "distrines.com",
  cargada: "2026-12-10",
} as const;

const malta = (producto: string, ...cop: number[]): PrecioTienda => ({
  producto,
  unidad: "kg",
  tramos: cop.map((c, i) => ({ cantidad: ["1–24 kg", "25–499 kg", "500 kg o más"][i], cop: c })),
});

/** Bolsas de 100 g, 250 g, 500 g y 1 kg; el último tramo es el precio por kilo desde 5 kg. */
const lupulo = (producto: string, g100: number, g250: number, g500: number, kg1: number, kg5: number): PrecioTienda => ({
  producto,
  unidad: "bolsa",
  tramos: [
    { cantidad: "100 g", cop: g100 },
    { cantidad: "250 g", cop: g250 },
    { cantidad: "500 g", cop: g500 },
    { cantidad: "1 kg", cop: kg1 },
    { cantidad: "5 kg o más (el kilo)", cop: kg5 },
  ],
});

export const PRECIOS_DISTRINES: Readonly<Record<string, PrecioTienda>> = {
  // Maltas danesas Fuglsang
  "fuglsang-pilsen": malta("Fuglsang pilsen", 6800, 6300, 5800),
  "fuglsang-pale": malta("Fuglsang pale", 6900, 6400, 5900),
  // Maltas alemanas Bestmalz
  "pilsner-alemana": malta("Malta Pilsen - Bestmalz", 8200, 7700, 7200),
  "pale-ale-2row": malta("Malta Pale Ale - Bestmalz", 8400, 7900, 7400),
  vienna: malta("Malta Vienna - Bestmalz", 8500, 8000, 7500),
  "munich-i": malta("Malta Munich - Bestmalz", 8600, 8100, 7600),
  "munich-oscura": malta("Malta Munich Oscura - Bestmalz", 8700, 8200),
  "trigo-malteado": malta("Malta Trigo - Bestmalz", 8200, 7700, 7200),
  "trigo-oscuro": malta("Malta Trigo Oscuro - Bestmalz", 8500, 8200),
  carapils: malta("Malta Caramel Pils - Bestmalz", 8800, 8300),
  "red-x": malta("Malta Red X - Bestmalz", 9300, 8800),
  melanoidin: malta("Malta Melano - Bestmalz", 9000, 8500),
  "caramel-amber": malta("Malta Caramel Amber - Bestmalz", 9200, 8700),
  "carahell-c15": malta("Malta Caramel Hell - Bestmalz", 9200, 8700),
  "caramel-aromatic": malta("Malta Caramel Aromatic - Bestmalz", 9200, 8700),
  "caramel-munich-i": malta("Malta Caramel Munich I - Bestmalz", 9300, 8800),
  "caramunich-ii": malta("Malta Caramel Munich II - Bestmalz", 9500, 9000),
  "caramelo-60": malta("Malta Caramel Munich III - Bestmalz", 9600, 9100),
  "caraaroma-c120": malta("Malta Special X - Bestmalz", 10400, 9900),
  centeno: malta("Malta de Centeno - Bestmalz", 11000, 10500),
  biscuit: malta("Malta Biscuit - Bestmalz", 10800, 10300),
  "chocolate-malt": malta("Malta Chocolate - Bestmalz", 10900, 10400),
  "negra-extra": malta("Malta Negra Extra - Bestmalz", 11100, 10600),
  acidulada: malta("Malta Acida - Bestmalz", 13600, 13100),
  ahumada: malta("Malta Ahumada - Bestmalz", 13600, 13100),
  "cebada-tostada": malta("Cebada Tostada - Bestmalz", 13800, 13300),
  "avena-malteada": malta("Malta de Avena - Bestmalz", 20800, 20300),
  // Azúcares (la lista los vende por bolsa: aquí, el precio por kilo de cada bolsa)
  "candi-clara": { producto: "Azucar candi clara", unidad: "kg", tramos: [{ cantidad: "bolsa de 500 g", cop: 46000 }] },
  "candi-oscura": { producto: "Azucar candi oscura", unidad: "kg", tramos: [{ cantidad: "bolsa de 500 g", cop: 46000 }] },
  maltodextrina: {
    producto: "Maltodextrina",
    unidad: "kg",
    tramos: [
      { cantidad: "bolsa de 500 g", cop: 10000 },
      { cantidad: "bolsa de 1 kg", cop: 9000 },
      { cantidad: "bulto de 25 kg", cop: 8000 },
    ],
  },
  dextrosa: {
    producto: "Cerelose - dextrosa",
    unidad: "kg",
    tramos: [
      { cantidad: "bolsa de 500 g", cop: 14000 },
      { cantidad: "bolsa de 1 kg", cop: 12000 },
      { cantidad: "bulto de 25 kg", cop: 10800 },
    ],
  },
  // Lúpulos de Estados Unidos
  amarillo: lupulo("Lúpulo amarillo", 23000, 55000, 105000, 200000, 190000),
  bravo: lupulo("Lúpulo bravo", 18000, 42500, 80000, 150000, 140000),
  cascade: lupulo("Lúpulo cascade", 17000, 40000, 75000, 140000, 130000),
  centennial: lupulo("Lúpulo centennial", 18000, 42500, 80000, 150000, 140000),
  chinook: lupulo("Lúpulo chinook", 18000, 42500, 80000, 150000, 140000),
  citra: lupulo("Lúpulo citra", 24000, 57500, 110000, 210000, 200000),
  ctz: lupulo("Lúpulo ctz", 16000, 37500, 70000, 130000, 120000),
  elani: lupulo("Lupulo elani", 19000, 45000, 85000, 160000, 150000),
  "el-dorado": lupulo("Lúpulo el dorado", 20000, 47500, 90000, 170000, 160000),
  "idaho-7": lupulo("Lúpulo idaho 7", 22000, 52500, 100000, 190000, 180000),
  mosaic: lupulo("Lúpulo mosaic", 24000, 57500, 110000, 210000, 200000),
  nugget: lupulo("Lúpulo nugget", 16000, 37500, 70000, 130000, 120000),
  sabro: lupulo("Lúpulo sabro", 25000, 60000, 115000, 220000, 210000),
  simcoe: lupulo("Lúpulo simcoe", 25000, 60000, 115000, 220000, 210000),
  summit: lupulo("Lúpulo summit", 17000, 40000, 75000, 140000, 130000),
  warrior: lupulo("Lúpulo warrior", 18000, 42500, 80000, 150000, 140000),
  willamette: lupulo("Lúpulo willamette", 20000, 47500, 90000, 170000, 160000),
  // Alemania
  "hallertau-tradition": lupulo("Lúpulo hallertau tradition", 17000, 40000, 75000, 140000, 130000),
  herkules: lupulo("Lúpulo herkules", 20000, 47500, 90000, 170000, 160000),
  magnum: lupulo("Lúpulo magnum", 17000, 40000, 75000, 140000, 130000),
  "mandarina-bavaria": lupulo("Lúpulo mandarina bavaria", 16000, 37500, 70000, 130000, 120000),
  "northern-brewer": lupulo("Lúpulo northern brewer", 18000, 42500, 80000, 150000, 140000),
  perle: lupulo("Lúpulo perle", 18000, 42500, 80000, 150000, 140000),
  // Reino Unido, Australia, Nueva Zelanda y República Checa
  "east-kent-goldings": lupulo("Lúpulo east kent golding", 25000, 60000, 115000, 220000, 210000),
  fuggle: lupulo("Lúpulo fuggle", 26000, 62500, 120000, 230000, 220000),
  galaxy: lupulo("Lúpulo galaxy", 27000, 65000, 125000, 240000, 230000),
  motueka: lupulo("Lúpulo motueka", 17000, 40000, 75000, 140000, 130000),
  "nelson-sauvin": lupulo("Lúpulo nelson sauvin", 18000, 42500, 80000, 150000, 140000),
  rakau: lupulo("Lúpulo rakaw", 20000, 47500, 90000, 170000, 160000),
  saaz: lupulo("Lúpulo saaz", 20000, 47500, 90000, 170000, 160000),
};

/**
 * Precio por kilo al detal, el que va en la receta: el primer tramo de las maltas y azúcares, y la
 * bolsa de 100 g llevada a kilo en los lúpulos (en casa se compra por 100 g).
 */
export function precioDetalKg(p: PrecioTienda): number {
  return p.unidad === "kg" ? p.tramos[0].cop : p.tramos[0].cop * 10;
}
