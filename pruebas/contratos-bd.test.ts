/**
 * Contratos de la base de datos · Fase 0 (congelados el 2026-12-21).
 * Fija nombres, valores cerrados, la regla de redondeo de litros y las listas que solo pueden crecer.
 * Correr con: npx tsx --test pruebas/contratos-bd.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ESTILOS_BJCP } from "../lib/brewing/estilos-bjcp";
import { CLAVE_PRESENTACION_DESDE_LOTE_C, clavePresentacion, litrosAMl } from "../lib/db/unidades";
import {
  ALERGENOS_INICIALES,
  ALERGENOS_SIN_REVISAR,
  CLAVES_LOCALES,
  CULTIVO_PAPELES,
  CULTIVO_TIPOS,
  DIA_RELATIVO_MAX,
  ESTADOS_ALERGENOS,
  ESTILO_BASE_PROPIO_DEFECTO,
  ESTILO_SIN_ESTILO,
  ETAPA_DESDE_USO,
  ETAPAS_INSUMO,
  LIMITES_TEXTO,
  NOMBRES_RESERVADOS,
  RPC_FASE_0,
  TABLAS_OLA_1,
  TIPOS_INSUMO_PROPIO,
  TIPOS_LINEA_BACHE,
  UNIDADES_COSTO,
  USOS_LINEA,
  VERSION_ESQUEMA_RECETA_D21,
  VISTAS_OLA_1,
  MOTIVOS_RECHAZO_COLA,
  erroresAlergenos,
  type AlergenosEfectivosBache,
  type BacheRegistrado,
  type Cerveceria,
  type EnvioHolaRegistrado,
  type InsumoDeBache,
  type OperacionCola,
  type ParamsRegistrarBache,
  type UnidadCosto,
} from "../lib/db/tipos-bd";

// Comprobaciones de tipo (las corre `npm run typecheck`).
type No<K extends string, T> = K extends keyof T ? false : true;
type Si<K extends string, T> = K extends keyof T ? true : false;
type Igual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const verificacionesDeTipo: [
  No<"embedding", BacheRegistrado>,
  No<"ownerUserId", Cerveceria>,
  No<"holaStoreId", Cerveceria>,
  No<"holaApiUrl", Cerveceria>,
  Si<"holaNegocioId", EnvioHolaRegistrado>,
  Si<"holaSeccionId", EnvioHolaRegistrado>,
  Si<"vinculoId", EnvioHolaRegistrado>,
  Si<"breweryId", OperacionCola>,
  Si<"recipeLocalId", ParamsRegistrarBache["bache"]>,
  No<"recipeId", ParamsRegistrarBache["bache"]>,
  Si<"customIngredientLocalId", ParamsRegistrarBache["insumos"][number]>,
  No<"customIngredientId", ParamsRegistrarBache["insumos"][number]>,
  Si<"creadoPorNombre", EnvioHolaRegistrado>,
  Si<"detallesOtros", AlergenosEfectivosBache>,
  Si<"localId", Cerveceria>,
  Si<"fundadaEn", Cerveceria>,
  Igual<InsumoDeBache["unidadCosto"], UnidadCosto | null>,
  Igual<ParamsRegistrarBache["insumos"][number]["unidadCosto"], UnidadCosto | null>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true];

/** Ids del catálogo de estilos al congelar. Se pueden agregar ids; nunca quitar ni renombrar. */
const IDS_ESTILOS_CONGELADOS = [
  "sin-estilo", "american-light-lager", "american-lager", "cream-ale", "american-wheat-beer",
  "international-pale-lager", "international-amber-lager", "international-dark-lager",
  "czech-pale-lager", "czech-premium-pale-lager", "czech-amber-lager", "czech-dark-lager",
  "munich-helles", "festbier", "helles-bock", "german-leichtbier", "kolsch",
  "german-helles-exportbier", "german-pils", "marzen", "rauchbier", "dunkles-bock", "vienna-lager",
  "altbier", "munich-dunkel", "schwarzbier", "doppelbock", "eisbock", "baltic-porter", "weissbier",
  "dunkles-weissbier", "weizenbock", "ordinary-bitter", "best-bitter", "strong-bitter",
  "british-golden-ale", "australian-sparkling-ale", "english-ipa", "dark-mild",
  "british-brown-ale", "english-porter", "scottish-light", "scottish-heavy", "scottish-export",
  "irish-red-ale", "irish-stout", "irish-extra-stout", "sweet-stout", "oatmeal-stout",
  "tropical-stout", "foreign-extra-stout", "british-strong-ale", "old-ale", "wee-heavy",
  "english-barley-wine", "blonde-ale", "american-pale-ale", "amber-red", "california-common",
  "american-brown-ale", "american-porter", "american-stout", "imperial-stout", "american-ipa",
  "belgian-ipa", "black-ipa", "brown-ipa", "red-ipa", "rye-ipa", "white-ipa", "brut-ipa",
  "hazy-ipa", "double-ipa", "american-strong-ale", "american-barleywine", "wheatwine",
  "berliner-weisse", "flanders-red-ale", "oud-bruin", "lambic", "gueuze", "fruit-lambic", "gose",
  "witbier", "belgian-pale-ale", "biere-de-garde", "belgian-blond-ale", "saison",
  "belgian-golden-strong-ale", "belgian-single", "belgian-dubbel", "belgian-tripel",
  "belgian-dark-strong-ale", "kellerbier", "kentucky-common", "lichtenhainer", "london-brown-ale",
  "piwo-grodziskie", "pre-prohibition-lager", "pre-prohibition-porter", "roggenbier", "sahti",
  "brett-beer", "mixed-fermentation-sour-beer", "wild-specialty-beer", "straight-sour-beer",
  "fruit-beer", "fruit-and-spice-beer", "specialty-fruit-beer", "grape-ale",
  "spice-herb-or-vegetable-beer", "autumn-seasonal-beer", "winter-seasonal-beer",
  "specialty-spice-beer", "alternative-grain-beer", "alternative-sugar-beer",
  "classic-style-smoked-beer", "specialty-smoked-beer", "wood-aged-beer",
  "specialty-wood-aged-beer", "commercial-specialty-beer", "mixed-style-beer", "experimental-beer",
  "dorada-pampeana", "ipa-argenta", "catharina-sour", "new-zealand-pilsner", "west-coast-ipa",
  "session-ipa", "hazy-double-ipa", "hazy-triple-ipa", "triple-ipa", "cold-ipa", "west-coast-pils",
  "italian-pils", "hazy-pale", "hoppy-pils"
];

test("litrosAMl: Math.round(litros × 1000), único punto de conversión", () => {
  assert.equal(litrosAMl(20), 20000);
  assert.equal(litrosAMl(0.33), 330);
  assert.equal(litrosAMl(0.75), 750);
  assert.equal(litrosAMl(1.5), 1500);
  assert.equal(litrosAMl(0.0006), 1);
  assert.equal(litrosAMl(0.0004), 0);
  assert.ok(Object.is(litrosAMl(-0), 0));
  for (const malo of [-0.001, -20, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 1e16]) {
    assert.throws(() => litrosAMl(malo), RangeError, String(malo));
  }
  assert.throws(() => litrosAMl("20" as unknown as number), RangeError);
});

test("los ids de estilo congelados siguen en el catálogo (D21.1)", () => {
  const actuales = new Set(ESTILOS_BJCP.map((e) => e.id));
  assert.equal(actuales.size, ESTILOS_BJCP.length, "ids repetidos en el catálogo");
  const faltan = IDS_ESTILOS_CONGELADOS.filter((id) => !actuales.has(id));
  assert.deepEqual(faltan, [], "un id de estilo no se borra ni se renombra: se marca retirado");
  assert.equal(new Set(IDS_ESTILOS_CONGELADOS).size, IDS_ESTILOS_CONGELADOS.length);
  assert.ok(actuales.has(ESTILO_BASE_PROPIO_DEFECTO));
  assert.equal(ESTILOS_BJCP.find((e) => e.id === ESTILO_BASE_PROPIO_DEFECTO)?.codigoBjcp, "34C");
  assert.notEqual(ESTILO_BASE_PROPIO_DEFECTO, ESTILO_SIN_ESTILO);
  assert.ok(actuales.has(ESTILO_SIN_ESTILO));
});

test("etapas (D21.3) y el mapeo fijo desde el uso", () => {
  assert.deepEqual(ETAPAS_INSUMO, [
    "macerado", "pre_hervor", "hervor", "whirlpool", "fermentacion", "maduracion", "envasado",
  ]);
  assert.deepEqual(USOS_LINEA, ["macerado", "hervor", "fwh", "whirlpool", "dryhop", "fermentacion"]);
  assert.deepEqual(ETAPA_DESDE_USO, {
    macerado: "macerado",
    fwh: "pre_hervor",
    hervor: "hervor",
    whirlpool: "whirlpool",
    dryhop: "fermentacion",
    fermentacion: "fermentacion",
  });
  for (const uso of USOS_LINEA) assert.ok(ETAPAS_INSUMO.includes(ETAPA_DESDE_USO[uso]));
  assert.equal(DIA_RELATIVO_MAX, 3650);
});

test("valores cerrados de insumos, cultivos y costos (D21.5, D21.6)", () => {
  assert.deepEqual(TIPOS_INSUMO_PROPIO, ["fermentable", "lupulo", "levadura", "libre"]);
  assert.deepEqual(TIPOS_LINEA_BACHE, ["fermentable", "lupulo", "levadura", "sal", "adicion", "libre"]);
  assert.deepEqual([...UNIDADES_COSTO].sort(), ["g", "kg", "ml", "sobre", "unidad"]);
  assert.deepEqual(CULTIVO_TIPOS, ["cerveza", "vino_uva", "kveik", "brett", "bacteria", "salvaje", "mezcla"]);
  assert.deepEqual(CULTIVO_PAPELES, ["primaria", "secundaria"]);
  assert.equal(VERSION_ESQUEMA_RECETA_D21, 3);
});

test("alérgenos: 12 códigos iniciales, 9 visibles; solo pueden agregarse (E-021)", () => {
  const congelados = [
    "gluten", "crustaceos", "huevo", "pescado", "mani", "soya", "leche", "nueces_arbol", "sulfitos",
    "moluscos", "sesamo", "otros",
  ];
  const codigos = ALERGENOS_INICIALES.map((a) => a.codigo);
  assert.equal(new Set(codigos).size, codigos.length, "códigos repetidos");
  assert.deepEqual(congelados.filter((c) => !codigos.includes(c)), [], "un código no se borra: se desactiva");
  assert.equal(ALERGENOS_INICIALES.find((a) => a.codigo === "otros")?.mostrarEnVitrina, false);
  assert.ok(ALERGENOS_INICIALES.find((a) => a.codigo === "gluten")?.mostrarEnVitrina);
  assert.deepEqual(ESTADOS_ALERGENOS, ["sin_revisar", "sin_alergenos", "con_alergenos"]);
});

test("alérgenos: forma válida según los CHECK (E-024)", () => {
  assert.deepEqual(erroresAlergenos(ALERGENOS_SIN_REVISAR), []);
  assert.deepEqual(erroresAlergenos({ estado: "sin_alergenos", codigos: [], detalleOtros: null }), []);
  assert.deepEqual(erroresAlergenos({ estado: "con_alergenos", codigos: ["mani"], detalleOtros: null }), []);
  assert.deepEqual(
    erroresAlergenos({ estado: "con_alergenos", codigos: ["otros"], detalleOtros: "mostaza" }),
    []
  );
  const malos = [
    { estado: "con_alergenos", codigos: [], detalleOtros: null },
    { estado: "sin_alergenos", codigos: ["mani"], detalleOtros: null },
    { estado: "sin_revisar", codigos: ["leche"], detalleOtros: null },
    { estado: "con_alergenos", codigos: ["mani", "mani"], detalleOtros: null },
    { estado: "con_alergenos", codigos: ["otros"], detalleOtros: "  " },
    { estado: "con_alergenos", codigos: ["mani"], detalleOtros: "sobra" },
    { estado: "con_alergenos", codigos: ["otros"], detalleOtros: "x".repeat(201) },
    { estado: "quizas", codigos: [], detalleOtros: null },
  ] as const;
  for (const a of malos) {
    assert.ok(erroresAlergenos(a as never).length > 0, JSON.stringify(a));
  }
  assert.ok(Object.isFrozen(ALERGENOS_SIN_REVISAR));
});

test("topes de largo de los textos libres (E-024)", () => {
  assert.deepEqual(LIMITES_TEXTO, {
    estiloPropioNombre: 80,
    nombreInsumo: 120,
    nota: 500,
    notasBache: 20000,
    alergenosDetalle: 200,
    trazasNota: 300,
    motivoCorreccionMin: 5,
    nombreMostrado: 80,
  });
});

test("nombres congelados de tablas, vistas, reservados, RPC y claves locales", () => {
  assert.deepEqual(TABLAS_OLA_1, [
    "cervecerias", "cerveceria_miembros", "alergenos", "insumos_propios", "recetas", "baches",
    "bache_insumos", "bache_envases", "bache_consecutivos", "envios_hola", "bache_alergeno_correcciones",
  ]);
  assert.deepEqual(VISTAS_OLA_1, ["bache_envases_neto", "bache_alergenos_efectivos"]);
  assert.deepEqual(NOMBRES_RESERVADOS, [
    "bache_memoria", "conexiones_hola", "barriles", "hola_items", "cerveceria_vinculos",
    "origen_pais", "origen_moneda",
  ]);
  for (const reservado of NOMBRES_RESERVADOS) {
    assert.ok(!(TABLAS_OLA_1 as readonly string[]).includes(reservado), reservado);
  }
  assert.deepEqual(RPC_FASE_0, [
    "es_miembro", "crear_cerveceria", "asignar_numero_bache", "registrar_bache", "buscar_baches_parecidos",
    "cerrar_envasado", "corregir_envasado", "consultar_bache_exacto", "historial_uso_insumo",
    "buscar_memoria_sensorial", "corregir_alergenos_bache",
  ]);
  assert.deepEqual(CLAVES_LOCALES, {
    insumos: "taphaus_bitacora_insumos_v1",
    baches: "taphaus_bitacora_baches_v1",
    cola: "taphaus_bitacora_outbox_v1",
  });
  assert.ok(verificacionesDeTipo.every(Boolean));
  assert.deepEqual(MOTIVOS_RECHAZO_COLA, ["sin_permiso", "archivada", "invalida"]);
});
test("clave canónica de presentación y traducción fija del Lote C (M4)", () => {
  assert.equal(clavePresentacion("barril", 20000), "barril-20000ml");
  assert.equal(clavePresentacion("botella", 330), "botella-330ml");
  assert.equal(clavePresentacion("lata", 473), "lata-473ml");
  assert.equal(clavePresentacion("barril", litrosAMl(19.5)), "barril-19500ml");
  for (const malo of [0, -1, 330.5, Number.NaN]) assert.throws(() => clavePresentacion("botella", malo), RangeError);
  assert.throws(() => clavePresentacion("caja" as never, 330), RangeError);
  assert.deepEqual(CLAVE_PRESENTACION_DESDE_LOTE_C, {
    "keg-20l": "barril-20000ml",
    "keg-30l": "barril-30000ml",
    "keg-50l": "barril-50000ml",
    "keg-60l": "barril-60000ml",
    "bottle-330ml": "botella-330ml",
    "bottle-750ml": "botella-750ml",
  });
});