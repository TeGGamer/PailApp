/**
 * Ronda 2 · área interfaz: hervor (PP12, N6, VA3, VA21), campo numérico (VA13, miles en pesos),
 * agua (PP8, N3), corrector (N3, VA8) y hoja impresa / capas fijas / alto contraste (estampa.css).
 * Correr con: npx tsx --test pruebas/interfaz-2.test.ts
 */
import { borradorNuevo, FormularioAgua, TuAgua } from "../components/bitacora/tu-agua";
import { reporteDesdePerfil } from "../lib/brewing/tu-agua";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import type { RecetaCervecera } from "../lib/brewing/types";
import { CampoConEtiqueta, CampoNumero, textoEnReposo } from "../components/bitacora/campo-numero";
import {
  anuncioHervor,
  arrancarHervor,
  CronometroHervor,
  duracionHervorSeg,
  eventosDeHervor,
  faseHervor,
  HERVOR_DETENIDO,
  marcarEchado,
  MotorHervor,
  pausarHervor,
  restanteDeFase,
  resumenHervor,
} from "../components/bitacora/cronometro-hervor";
import {
  alcalinidadDeBicarbonato,
  bicarbonatoDeAlcalinidad,
  QuimicaAgua,
} from "../components/bitacora/quimica-agua";
import { CorrectorPh } from "../components/bitacora/corrector-ph";

const machete = RECETAS_EJEMPLO[0];
// La Machete trae whirlpool; para las pruebas del hervor «a secas» se quita la fase de reposo
const macheteSinReposo = { ...machete, minutosWhirlpool: 0, lupulos: machete.lupulos.filter((l) => l.uso !== "whirlpool") };
const conReposo: RecetaCervecera = { ...machete, minutosWhirlpool: 20 };
const T0 = 1_000_000;
const css = readFileSync(new URL("../components/estampa/estampa.css", import.meta.url), "utf8");
const fuenteCronometro = readFileSync(new URL("../components/bitacora/cronometro-hervor.tsx", import.meta.url), "utf8");

function modulo(r: RecetaCervecera) {
  const fisica = calcularFisicaAltitud(r);
  const agua = calcularTermodinamicaYAgua(r, fisica);
  const metricas = calcularMetricasReceta(r, fisica, agua);
  return { receta: r, fisica, agua, metricas };
}

/** Bloque @media print completo (hasta la llave que lo cierra). */
function bloqueImpresion(): string {
  const i = css.indexOf("@media print");
  assert.ok(i >= 0, "hay hoja impresa");
  let nivel = 0;
  for (let j = css.indexOf("{", i); j < css.length; j++) {
    if (css[j] === "{") nivel++;
    if (css[j] === "}" && --nivel === 0) return css.slice(i, j + 1);
  }
  return css.slice(i);
}

/* ───────── PP12: el reposo del whirlpool entra en el cronómetro ───────── */

test("PP12: con 20 min de whirlpool, el cronómetro cuenta el reposo y avisa al final para enfriar", () => {
  const eventos = eventosDeHervor(conReposo);
  const ultimo = eventos[eventos.length - 1];
  assert.equal(ultimo.id, "reposo");
  assert.equal(ultimo.segundo, (60 + 20) * 60);
  assert.match(ultimo.detalle, /Enfría/);
  const fin = eventos.find((e) => e.id === "fin")!;
  assert.equal(fin.segundo, 60 * 60);
  assert.match(fin.detalle, /deja reposar 20 min/);
  assert.equal(duracionHervorSeg(conReposo), 80 * 60);

  const e = arrancarHervor(conReposo, HERVOR_DETENIDO, T0);
  assert.equal(faseHervor(conReposo, e, 30 * 60), "hervor");
  assert.equal(faseHervor(conReposo, e, 65 * 60), "reposo");
  assert.equal(faseHervor(conReposo, e, 80 * 60), "terminado");
  // El reloj grande: lo que falta del fuego y, ya apagado, lo que falta del reposo
  assert.equal(restanteDeFase(conReposo, 50 * 60), 10 * 60);
  assert.equal(restanteDeFase(conReposo, 65 * 60), 15 * 60);
});

test("PP12: sin minutos de whirlpool no hay fase de reposo (como antes)", () => {
  const eventos = eventosDeHervor(macheteSinReposo);
  assert.equal(eventos[eventos.length - 1].id, "fin");
  assert.equal(duracionHervorSeg(macheteSinReposo), 60 * 60);
  // Con lúpulo de whirlpool el reposo sale del lúpulo aunque los minutos estén en 0
  assert.equal(duracionHervorSeg({ ...machete, minutosWhirlpool: 0 }), 80 * 60);
});

test("VA23: el fin del hervor ya no dice «apaga el fuego: Baja» (dos puntos dobles y mayúscula)", () => {
  const fin = eventosDeHervor(machete).find((e) => e.id === "fin")!;
  assert.equal(fin.titulo, "Fin del hervor");
  assert.ok(!fin.titulo.includes(":"));
  assert.match(fin.detalle, /^Apaga el fuego, baja a \d+ °C/);
});

/* ───────── VA3: la región viva solo habla en los hitos ───────── */

test("VA3: entre segundos sin hitos no se anuncia nada (antes la barra hablaba cada segundo)", () => {
  const eventos = eventosDeHervor(machete);
  const e = marcarEchado(arrancarHervor(machete, HERVOR_DETENIDO, T0), eventos[0].items.map((i) => i.id));
  let previo = resumenHervor(machete, eventos, e, 100);
  for (let s = 101; s < 160; s++) {
    const actual = resumenHervor(machete, eventos, e, s);
    assert.equal(anuncioHervor(previo, actual, eventos, machete.nombre), null, `segundo ${s}`);
    previo = actual;
  }
});

test("VA3: sí se anuncian arranque, 5 min antes, la carga (urgente), la pausa, el fin y el cierre", () => {
  const eventos = eventosDeHervor(macheteSinReposo);
  const detenido = resumenHervor(macheteSinReposo, eventos, HERVOR_DETENIDO, 0);
  let e = marcarEchado(arrancarHervor(macheteSinReposo, HERVOR_DETENIDO, T0), eventos[0].items.map((i) => i.id));
  const r1 = resumenHervor(macheteSinReposo, eventos, e, 1);
  assert.match(anuncioHervor(detenido, r1, eventos, machete.nombre)!.texto, /Arrancó el hervor/);

  const antes = resumenHervor(macheteSinReposo, eventos, e, 39 * 60);
  const cinco = resumenHervor(macheteSinReposo, eventos, e, 40 * 60 + 5);
  assert.match(anuncioHervor(antes, cinco, eventos, machete.nombre)!.texto, /En 5 min o menos: .*Citra/);

  const carga = resumenHervor(macheteSinReposo, eventos, e, 45 * 60 + 1);
  const a = anuncioHervor(cinco, carga, eventos, machete.nombre)!;
  assert.equal(a.urgente, true);
  assert.match(a.texto, /Toca echar .*Citra/);

  e = pausarHervor(e, T0 + 46 * 60_000);
  const pausa = resumenHervor(macheteSinReposo, eventos, e, 46 * 60);
  assert.match(anuncioHervor(carga, pausa, eventos, machete.nombre)!.texto, /pausa/);

  const fin = resumenHervor(macheteSinReposo, eventos, { ...e, echados: eventos.flatMap((x) => x.items.map((i) => i.id)) }, 60 * 60);
  const casi = resumenHervor(macheteSinReposo, eventos, { ...e, echados: eventos.flatMap((x) => x.items.map((i) => i.id)) }, 59 * 60);
  assert.match(anuncioHervor(casi, fin, eventos, machete.nombre)!.texto, /Hervor terminado/);
  assert.equal(anuncioHervor(fin, detenido, eventos, machete.nombre)!.texto, "Hervor cerrado.");
});

test("VA3: la barra del hervor es una región (no role=status) y hay regiones vivas aparte, siempre montadas", () => {
  assert.doesNotMatch(fuenteCronometro, /role="status" aria-label="Hervor en curso"/);
  assert.match(fuenteCronometro, /role="region"\s+aria-label="Hervor en curso"/);
  const html = renderToStaticMarkup(h(MotorHervor, { receta: null, alIrAlHervor: () => {} }));
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /aria-live="assertive"/);
});

/* ───────── N6 / VA21: hervor terminado ───────── */

test("N6/VA21: la tarjeta sin hervor no muestra «Pausar»; el hervor terminado no se confunde con uno en marcha", () => {
  const html = renderToStaticMarkup(h(CronometroHervor, { receta: conReposo, alIrAReceta: () => {} }));
  assert.ok(!html.includes("Pausar"));
  assert.match(html, /Hervor de 60 min \+ 20 min de reposo/);
  // Fin y reposo se confirman con «Listo»
  assert.match(fuenteCronometro, /esCierre\(e\) \? "Listo" : "Echado"/);
  // «Pausar» solo si corre y no ha terminado
  assert.match(fuenteCronometro, /\{terminado \? null : corriendo \? \(/);
  const e = arrancarHervor(conReposo, HERVOR_DETENIDO, T0);
  assert.equal(faseHervor(conReposo, e, duracionHervorSeg(conReposo) + 10), "terminado");
});

test("N6: el hervor ajeno terminado no deshabilita «Arrancó el hervor» (otro = en marcha y no terminado)", () => {
  assert.match(fuenteCronometro, /const otro = hayOtro && !otroTerminado;/);
  assert.match(fuenteCronometro, /CIERRE_AUTOMATICO_MS/);
});

test("Impresión: la tarjeta trae casillas para anotar lo medido y esconde el reloj y la ayuda de pantalla", () => {
  const html = renderToStaticMarkup(h(CronometroHervor, { receta: machete, alIrAReceta: () => {} }));
  assert.match(html, /Anotaciones del lote/);
  assert.match(html, /th-faja mt-3 th-solo-pantalla/);
  assert.match(html, /th-ayuda th-solo-pantalla">Toca «Arrancó el hervor»/);
});

/* ───────── VA13: errores y ayudas enlazados al campo ───────── */

test("VA13: el campo numérico enlaza su unidad y la ayuda de la etiqueta con aria-describedby; el mensaje vive siempre montado", () => {
  const html = renderToStaticMarkup(
    h(CampoConEtiqueta, {
      etiqueta: "Yeso",
      ayuda: "Más seca y amarga",
      children: h(CampoNumero, { etiqueta: "Yeso", valor: 3, alCambiar: () => {}, unidad: "g" }),
    })
  );
  const describedby = /aria-describedby="([^"]+)"/.exec(html)?.[1];
  assert.ok(describedby, "el input tiene aria-describedby");
  for (const id of describedby.split(" ")) assert.ok(html.includes(`id="${id}"`), `existe ${id}`);
  const idAyuda = new RegExp(`id="([^"]+)" class="th-ayuda">Más seca y amarga`).exec(html)?.[1];
  assert.ok(idAyuda && describedby.includes(idAyuda), "la ayuda describe el campo");
  assert.match(html, /class="sr-only" aria-live="polite"/);
});

test("Miles en pesos desde 1.000 («$ 1.450»); en los demás campos enteros, desde 10.000", () => {
  assert.equal(textoEnReposo(1450, 0, "$"), "1.450");
  assert.equal(textoEnReposo(999, 0, "$"), "999");
  assert.equal(textoEnReposo(1495, 0), "1495");
  assert.equal(textoEnReposo(1495, 0, "m"), "1495");
  assert.equal(textoEnReposo(18000, 0, "$"), "18.000");
});

/* ───────── PP8: alcalinidad como CaCO₃ en el reporte propio ───────── */

test("PP8: 180 ppm de alcalinidad como CaCO₃ son ~220 ppm de bicarbonato (y vuelta)", () => {
  assert.ok(Math.abs(bicarbonatoDeAlcalinidad(180) - 219.67) < 0.05);
  assert.ok(Math.abs(alcalinidadDeBicarbonato(bicarbonatoDeAlcalinidad(137)) - 137) < 1e-9);
});

test("PP8: con «Mi reporte» el formulario pregunta cómo viene la alcalinidad (CaCO₃ por defecto)", () => {
  // Desde el lote 3 el reporte se edita en «Tu agua» (formulario guiado), no dentro de Sales y ácido
  const r: RecetaCervecera = {
    ...machete,
    planta: { ...machete.planta, perfilOrigenId: "propia", aguaPropia: { id: "propia", nombre: "Mi reporte de agua", descripcion: "", ca: 40, mg: 8, na: 10, so4: 30, cl: 20, hco3: 219.67, phBase: 7.4 } } as RecetaCervecera["planta"],
  };
  const panel = renderToStaticMarkup(h(TuAgua, { receta: r, modo: "pro", alCambiarReceta: () => {} }));
  assert.match(panel, /Mi reporte de agua \(guardada en esta receta\)/);
  assert.match(panel, /Guardar en Mis aguas/);
  const inicial = { ...borradorNuevo(), nombre: "Mi reporte", reporte: reporteDesdePerfil(r.planta!.aguaPropia!) };
  const html = renderToStaticMarkup(h(FormularioAgua, { inicial, editando: false, alGuardar: () => {}, alCancelar: () => {} }));
  assert.match(html, /<option value="caco3" selected="">Alcalinidad total \(como CaCO₃\)<\/option>/);
  assert.match(html, /Bicarbonato \(HCO₃\)/);
  // El valor que se muestra es la alcalinidad (180), no el bicarbonato guardado (220)
  assert.match(html, /aria-label="Alcalinidad total como CaCO3 \(mg\/L\)"[^>]*value="180"/);
});

/* ───────── N3: jerga en Sencillo y rangos de pH unificados ───────── */

test("N3: en Sencillo el agua explica la alcalinidad (¿Qué es?) y no muestra las tres tarjetas sueltas", () => {
  const m = modulo(machete);
  const html = renderToStaticMarkup(h(QuimicaAgua, { receta: machete, agua: m.agua, modo: "sencillo", alCambiarReceta: () => {} }));
  assert.match(html, /¿Qué es la alcalinidad\?/);
  assert.match(html, /como CaCO₃/);
  assert.ok(!html.includes("Alcalinidad del lavado"), "las tarjetas de alcalinidad quedan en Pro");
  assert.ok(!/-\d+ ppm/.test(html), "signo menos tipográfico, no guion");
  assert.ok(!html.includes("grist"));
});

test("N3: el corrector en Sencillo no habla de mEq ni de grist, y usa el mismo rango sano que Sales (5.2–5.6)", () => {
  const m = modulo(machete);
  const sencillo = renderToStaticMarkup(h(CorrectorPh, { receta: machete, agua: m.agua, metricas: m.metricas, modo: "sencillo" }));
  assert.ok(!sencillo.includes("mEq"));
  assert.ok(!sencillo.includes("grist"));
  assert.match(sencillo, /Rango sano 5\.2–5\.6/);
  assert.ok(!sencillo.includes("Meta usual 5.2–5.5"));
  const pro = renderToStaticMarkup(h(CorrectorPh, { receta: machete, agua: m.agua, metricas: m.metricas, modo: "pro" }));
  assert.match(pro, /¿Qué es un mEq\?/);
});

test("VA13: el corrector tiene una región viva propia, montada desde el inicio, para decir la dosis", () => {
  const m = modulo(machete);
  const html = renderToStaticMarkup(h(CorrectorPh, { receta: machete, agua: m.agua, metricas: m.metricas, modo: "sencillo" }));
  assert.match(html, /<div class="sr-only" aria-live="polite" aria-atomic="true"><\/div>/);
});

test("VA8: en papel el corrector no imprime el ejemplo como instrucción: línea para anotar lo medido", () => {
  const m = modulo(machete);
  const html = renderToStaticMarkup(h(CorrectorPh, { receta: machete, agua: m.agua, metricas: m.metricas, modo: "sencillo" }));
  assert.match(html, /th-solo-impresion/);
  assert.match(html, /pH medido: <span><\/span> → ácido echado/);
  // El resultado (faja con la dosis de ejemplo) va dentro del bloque solo de pantalla
  const i = html.indexOf('<div class="th-solo-pantalla">');
  const j = html.indexOf("Para bajar de");
  assert.ok(i >= 0 && j > i, "la dosis está en el bloque de pantalla");
});

/* ───────── estampa.css: capas fijas, texto grande, alto contraste e impresión ───────── */

test("VA2: scroll-padding con las alturas reales de cabecera, alarma y barra del hervor", () => {
  assert.match(css, /scroll-padding-top:\s*calc\(max\(var\(--th-alto-cabecera, 0px\), var\(--th-alto-alarma, 0px\)\)/);
  assert.match(css, /scroll-padding-bottom:\s*calc\(var\(--th-alto-abajo, 0px\)/);
  for (const v of ["--th-alto-cabecera", "--th-alto-alarma", "--th-alto-abajo"]) assert.ok(fuenteCronometro.includes(`"${v}"`), v);
});

test("VA5/VA10: cabecera que envuelve, suelta en ventanas bajas; lúpulos 2×2 con texto grande; select con sitio para la flecha", () => {
  assert.match(css, /\.estampa-cabecera dl \{\s*flex-wrap: wrap;/);
  assert.match(css, /@media \(max-height: 32em\) \{\s*\.estampa-cabecera \{\s*position: static;/);
  assert.match(css, /@media \(max-width: 21em\) \{\s*\.th-rejilla-lupulo \{\s*grid-template-columns: 1fr 1fr;/);
  assert.match(css, /\.th-fila \.th-select \{[^}]*padding-right: 1\.75rem;/);
});

test("VA9: en colores forzados el elegido se marca con Highlight y ✓, y la alarma lleva borde real", () => {
  const i = css.indexOf("@media (forced-colors: active)");
  assert.ok(i >= 0);
  const bloque = css.slice(i, i + 1200);
  assert.match(bloque, /\[aria-pressed="true"\]/);
  assert.match(bloque, /background-color: Highlight;/);
  assert.match(bloque, /content: "✓ ";/);
  assert.match(bloque, /\.th-alarma-borde \{\s*border: 3px solid CanvasText;/);
  assert.ok(!fuenteCronometro.includes('boxShadow: "0 0 0 3px var(--th-acento-papel)'), "sin borde hecho con sombra");
});

test("VA14/VA15/VA16: anillo claro en las fajas, bordes de campo a ≥3:1, filas echadas sin opacidad .62", () => {
  assert.match(css, /\.th-faja :focus-visible \{\s*outline-color: var\(--th-papel\);/);
  assert.ok(!/\.th-input \{[^}]*28%/.test(css));
  assert.match(css, /\.th-fila\[data-hecho\] \{\s*opacity: 0\.8;/);
});

test("VA6/VA7: hoja impresa sin formularios, sin fondos, cifras en negro y sin secciones enteras «break-inside: avoid»", () => {
  const p = bloqueImpresion();
  assert.match(p, /\.th-ayuda:not\(\.th-imprimir\)/);
  assert.match(p, /section\[aria-labelledby="titulo-calculos-planta"\]/, "sin costos ni impuestos");
  assert.match(p, /\.th-faja \{\s*background: none !important;\s*border: 2px solid #000;/);
  assert.match(p, /color: #000 !important;/);
  assert.match(p, /details\.th-plegable::details-content/, "el balance de agua sale en papel");
  assert.ok(!/\.th-papel \{[^}]*break-inside: avoid/.test(p), "las secciones pueden partirse");
  assert.match(css, /\.th-solo-impresion,\s*\.th-casilla-impresa \{\s*display: none !important;/);
});
