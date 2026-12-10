/**
 * Lote 2 del paso global: altitud y clima.
 * GPS → ciudad más cercana sin internet → metros a mano; se guardan los metros, no las coordenadas.
 * Correr con: npx tsx --test pruebas/altitud.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { calcularFisicaAltitud } from "../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { RecetaCervecera } from "../lib/brewing/types";
import { obtenerZonaPorId, ZONAS_COLOMBIA } from "../lib/brewing/zonas-colombia";
import {
  CIUDADES_ALTITUD,
  ciudadDeReceta,
  ciudadesPorPais,
  ciudadMasCercana,
  destinoDeCiudad,
  distanciaKm,
  formatearMetros,
  obtenerCiudad,
  parcialAltitud,
  resolverUbicacion,
} from "../lib/regiones/altitud";
import { esCodigoPais } from "../lib/regiones/paises";
import { BotonUbicacion, lugarDeReceta, SelectorZona } from "../components/bitacora/selector-zona";
import { RegionFija } from "../components/bitacora/region";
import type { AjustesRegion } from "../lib/regiones/region";

const machete = RECETAS_EJEMPLO[0];
const ciudad = (id: string) => {
  const c = obtenerCiudad(id);
  assert.ok(c, `falta ${id}`);
  return c;
};

test("lista: ids únicos, países válidos, altitudes y coordenadas en rango", () => {
  const ids = new Set(CIUDADES_ALTITUD.map((c) => c.id));
  assert.equal(ids.size, CIUDADES_ALTITUD.length);
  for (const c of CIUDADES_ALTITUD) {
    assert.ok(esCodigoPais(c.pais), c.id);
    assert.ok(c.altitudM >= 0 && c.altitudM <= 4500, c.id);
    if (c.coordenadas) {
      assert.ok(Math.abs(c.coordenadas.lat) <= 90 && Math.abs(c.coordenadas.lon) <= 180, c.id);
    }
  }
  // Las de una zona de Colombia tienen la altitud de esa zona (el motor Rust no se toca)
  for (const c of CIUDADES_ALTITUD.filter((x) => x.zonaId)) {
    assert.equal(c.altitudM, obtenerZonaPorId(c.zonaId!).altitudMetros, c.id);
  }
  // Todas las zonas de Colombia (menos «a mano») tienen su ciudad
  for (const z of ZONAS_COLOMBIA.filter((x) => x.id !== "manual")) {
    assert.ok(CIUDADES_ALTITUD.some((c) => c.zonaId === z.id), z.id);
  }
  // Las del plan
  for (const id of ["mx-cdmx", "ec-quito", "pe-cusco", "bo-la-paz", "us-denver", "es-madrid", "ar-buenos-aires"]) ciudad(id);
});

test("haversine: distancias conocidas", () => {
  const med = ciudad("co-medellin").coordenadas!;
  const bog = ciudad("co-bogota").coordenadas!;
  const d = distanciaKm(med, bog);
  assert.ok(d > 230 && d < 250, `Medellín–Bogotá ${d}`);
  assert.equal(distanciaKm(med, med), 0);
  const den = ciudad("us-denver").coordenadas!;
  const bou = ciudad("us-boulder").coordenadas!;
  const d2 = distanciaKm(den, bou);
  assert.ok(d2 > 35 && d2 < 40, `Denver–Boulder ${d2}`);
});

test("ciudad más cercana: dentro de 75 km sí, más lejos no", () => {
  // El Poblado (Medellín)
  assert.equal(ciudadMasCercana({ lat: 6.2087, lon: -75.5679 })?.ciudad.id, "co-medellin");
  // Envigado está más cerca de Medellín que de Santa Elena
  assert.equal(ciudadMasCercana({ lat: 6.1759, lon: -75.5917 })?.ciudad.id, "co-medellin");
  // Coyoacán → CDMX
  assert.equal(ciudadMasCercana({ lat: 19.35, lon: -99.162 })?.ciudad.id, "mx-cdmx");
  // Golden (Colorado) → Denver
  assert.equal(ciudadMasCercana({ lat: 39.7555, lon: -105.2211 })?.ciudad.id, "us-denver");
  // Mitad del Atlántico: nada
  assert.equal(ciudadMasCercana({ lat: 10, lon: -40 }), null);
  // Cartagena (Costa Caribe no tiene punto en el mapa): nada a 75 km
  assert.equal(ciudadMasCercana({ lat: 10.391, lon: -75.4794 }), null);
});

test("resolver: 1) altitud del teléfono, 2) ciudad cercana, 3) nada", () => {
  // 1. El teléfono da altitud: se usa (redondeada) y se dice cerca de qué ciudad
  const gps = resolverUbicacion({ lat: 6.2087, lon: -75.5679, altitud: 1538.6 });
  assert.deepEqual(gps.fuente === "gps" && [gps.metros, gps.cerca?.id], [1539, "co-medellin"]);
  // Altitud negativa razonable (Mar Muerto no, pero costa sí): queda en 0
  const costa = resolverUbicacion({ lat: 10.391, lon: -75.4794, altitud: -12 });
  assert.deepEqual(costa.fuente === "gps" && [costa.metros, costa.cerca], [0, null]);
  // 2. Sin altitud (computador), con altitud absurda, o 0 exacto: ciudad más cercana
  for (const altitud of [null, 9000, -400, 0, Number.NaN]) {
    const r = resolverUbicacion({ lat: 19.35, lon: -99.162, altitud });
    assert.equal(r.fuente === "ciudad" && r.ciudad.id, "mx-cdmx", String(altitud));
  }
  // Sobre los 4.500 m del motor pero razonable: se limita
  const alto = resolverUbicacion({ lat: -16.5, lon: -68.15, altitud: 4800 });
  assert.equal(alto.fuente === "gps" && alto.metros, 4500);
  // 3. Ni altitud ni ciudad cerca
  assert.deepEqual(resolverUbicacion({ lat: 10, lon: -40, altitud: null }), { fuente: "ninguna" });
});

test("parcial: ciudad con zona elige la zona; las demás escriben «manual» + metros, sin coordenadas", () => {
  const fisica = calcularFisicaAltitud(machete);
  const aBogota = parcialAltitud(machete, fisica, destinoDeCiudad(ciudad("co-bogota")));
  assert.equal(aBogota.zonaId, "bogota");
  assert.equal(aBogota.altitudManualM, 2600);

  const aQuito = parcialAltitud(machete, fisica, destinoDeCiudad(ciudad("ec-quito")));
  assert.deepEqual(
    { zonaId: aQuito.zonaId, altitudManualM: aQuito.altitudManualM, tempAmbienteManualC: aQuito.tempAmbienteManualC },
    { zonaId: "manual", altitudManualM: 2850, tempAmbienteManualC: fisica.tempAmbienteGrados }
  );
  // Nada de lat/lon en lo que se guarda
  const texto = JSON.stringify(parcialAltitud(machete, fisica, { tipo: "metros", metros: 1539.4 }));
  assert.ok(!/lat|lon|coord/i.test(texto), texto);

  // La física de la receta resultante usa esos metros (TS; Rust hace lo mismo con «manual»)
  const quito = { ...machete, ...aQuito } as RecetaCervecera;
  const f = calcularFisicaAltitud(quito);
  assert.equal(f.altitudMetros, 2850);
  assert.equal(f.puntoEbullicionC, Number((100 - 0.00332 * 2850).toFixed(1)));
});

test("parcial: al cambiar de altitud se devuelven los gramos compensados; sin cambio, no", () => {
  const original = machete.lupulos[0];
  const compensada: RecetaCervecera = {
    ...machete,
    zonaId: "bogota",
    lupulos: machete.lupulos.map((l, i) => (i === 0 ? { ...l, gramos: l.gramos + 30 } : l)),
    compensacionAltitud: { [original.id]: original.gramos },
  };
  const fisica = calcularFisicaAltitud(compensada);
  const otra = parcialAltitud(compensada, fisica, { tipo: "metros", metros: 1000 });
  assert.equal(otra.compensacionAltitud, null);
  assert.equal(otra.lupulos?.[0].gramos, original.gramos);
  const igual = parcialAltitud(compensada, fisica, { tipo: "zona", zonaId: "bogota" });
  assert.equal("lupulos" in igual, false);
});

test("ciudad de la receta y lista por país (el país elegido primero)", () => {
  assert.equal(ciudadDeReceta({ zonaId: "medellin", altitudManualM: 0 }, "MX")?.id, "co-medellin");
  assert.equal(ciudadDeReceta({ zonaId: "nivel-mar", altitudManualM: 0 }, "CO")?.id, "co-costa");
  assert.equal(ciudadDeReceta({ zonaId: "manual", altitudManualM: 2240 }, "MX")?.id, "mx-cdmx");
  // Puebla y Santa Fe están a 2.135 m: gana la del país elegido
  assert.equal(ciudadDeReceta({ zonaId: "manual", altitudManualM: 2135 }, "US")?.id, "us-santa-fe");
  assert.equal(ciudadDeReceta({ zonaId: "manual", altitudManualM: 2135 }, "MX")?.id, "mx-puebla");
  assert.equal(ciudadDeReceta({ zonaId: "manual", altitudManualM: 1777 }, "CO"), null);

  assert.equal(ciudadesPorPais("MX")[0].pais, "MX");
  assert.equal(ciudadesPorPais("CO")[0].pais, "CO");
  // Un país sin ciudades no rompe: Colombia queda primero (orden de la lista)
  assert.equal(ciudadesPorPais("UY")[0].pais, "CO");
  assert.equal(ciudadesPorPais("US").reduce((n, g) => n + g.ciudades.length, 0), CIUDADES_ALTITUD.length);
});

test("metros con el formato del país", () => {
  assert.equal(formatearMetros(1495, "es-CO"), "1.495 m");
  assert.equal(formatearMetros(2240, "es-MX"), "2,240 m");
  assert.equal(formatearMetros(25, "es-AR"), "25 m");
});

const conRegion = (region: AjustesRegion, hijo: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(createElement(RegionFija, { region }, hijo));

test("pantalla Pro: botón, lista de ciudades con el país primero y campos; no pide permiso al pintar", () => {
  const original = (globalThis as { navigator?: unknown }).navigator;
  let pedidas = 0;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { geolocation: { getCurrentPosition: () => pedidas++ } },
  });
  try {
    const receta: RecetaCervecera = { ...machete, zonaId: "manual", altitudManualM: 2240 };
    const html = conRegion(
      { pais: "MX", moneda: "MXN", vendo: false },
      createElement(SelectorZona, { receta, fisica: calcularFisicaAltitud(receta), alCambiarReceta: () => {} })
    );
    assert.match(html, /Altitud y clima/);
    assert.match(html, /Usar mi ubicación/);
    assert.match(html, /Se guardan los metros, no tu ubicación/);
    assert.ok(html.indexOf('label="México"') < html.indexOf('label="Colombia"'), "México va primero");
    assert.match(html, /<option value="mx-cdmx" selected="">Ciudad de México · 2,240 m<\/option>/);
    assert.match(html, /id="input-altitud-planta"/);
    assert.equal(pedidas, 0);
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: original });
  }
});

test("pantalla Pro: metros sueltos se ven como «Mis metros»; Colombia conserva sus zonas", () => {
  const suelta: RecetaCervecera = { ...machete, zonaId: "manual", altitudManualM: 1777 };
  const html = conRegion(
    { pais: "CO", moneda: "COP", vendo: false },
    createElement(SelectorZona, { receta: suelta, fisica: calcularFisicaAltitud(suelta), alCambiarReceta: () => {} })
  );
  assert.match(html, /<option value="escribir-metros" selected="">Mis metros \(1\.777 m\)<\/option>/);
  assert.match(html, /Rionegro \(Oriente Antioqueño\) · 2\.125 m/);
  assert.equal(lugarDeReceta(suelta, "CO"), null);
  assert.equal(lugarDeReceta(machete, "CO"), obtenerZonaPorId(machete.zonaId).nombre);
});

test("botón compacto (Sencillo): sin texto de ayuda hasta tocarlo", () => {
  const html = conRegion(
    { pais: "CO", moneda: "COP", vendo: false },
    createElement(BotonUbicacion, {
      compacto: true,
      receta: machete,
      fisica: calcularFisicaAltitud(machete),
      alCambiarReceta: () => {},
      alPedirMetros: () => {},
    })
  );
  assert.match(html, /Usar mi ubicación/);
  assert.match(html, /data-ubicacion="quieto"/);
  assert.doesNotMatch(html, /Se guardan los metros/);
});
