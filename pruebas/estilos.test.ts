/**
 * Catálogo de estilos (BJCP 2021 + modernos) y consejos para quedar dentro del estilo (23-nov-2026).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularTodoEnTs } from "../lib/brewing/calculos";
import { ESTILOS_BJCP } from "../lib/brewing/catalogo-insumos";
import { consejosDeEstilo, maceradoDelEstilo } from "../lib/brewing/consejos-estilo";
import { crearRecetaNueva, ID_SIN_ESTILO, nombreSinRepetir } from "../lib/brewing/receta-nueva";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { PERFILES_AGUA_OBJETIVO } from "../lib/brewing/zonas-colombia";
import type { RecetaCervecera } from "../lib/brewing/types";

const estilo = (id: string) => {
  const e = ESTILOS_BJCP.find((x) => x.id === id);
  assert.ok(e, `falta el estilo ${id}`);
  return e;
};

test("El catálogo trae el BJCP 2021 completo, los locales y los modernos, sin ids repetidos", () => {
  assert.ok(ESTILOS_BJCP.length >= 130, `${ESTILOS_BJCP.length} estilos`);
  const ids = ESTILOS_BJCP.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  // Los ids que ya usaban las recetas guardadas siguen existiendo
  for (const id of ["american-ipa", "hazy-pale", "oatmeal-stout", "hoppy-pils", "amber-red", "american-pale-ale", "blonde-ale", "german-pils", "american-porter", "saison", "hazy-ipa"]) {
    estilo(id);
  }
  // Toda la familia IPA que se pidió
  for (const id of ["brut-ipa", "belgian-ipa", "black-ipa", "white-ipa", "rye-ipa", "red-ipa", "brown-ipa", "double-ipa", "hazy-double-ipa", "triple-ipa", "hazy-triple-ipa", "session-ipa", "west-coast-ipa", "cold-ipa", "english-ipa"]) {
    estilo(id);
  }
  // Stouts y locales
  for (const id of ["irish-stout", "sweet-stout", "tropical-stout", "foreign-extra-stout", "american-stout", "imperial-stout", "catharina-sour", "new-zealand-pilsner", "west-coast-pils"]) {
    estilo(id);
  }
  assert.equal(estilo("brut-ipa").codigoBjcp, "21B");
  assert.equal(estilo("hazy-ipa").codigoBjcp, "21C");
  assert.equal(estilo("double-ipa").codigoBjcp, "22A");
  assert.equal(ESTILOS_BJCP[0].id, ID_SIN_ESTILO, "el respaldo de un estilo desconocido es «sin estilo»");
});

test("Rangos coherentes y perfil de agua válido en cada estilo con números", () => {
  const perfiles = new Set(PERFILES_AGUA_OBJETIVO.map((p) => p.id));
  for (const e of ESTILOS_BJCP) {
    assert.ok(perfiles.has(e.perfilAguaObjetivoId), `${e.id}: perfil ${e.perfilAguaObjetivoId}`);
    assert.ok(e.categoria.length > 0 && e.fuente.length > 0, e.id);
    if (e.sinRangos) continue;
    for (const [a, b, n] of [[e.ogMin, e.ogMax, "OG"], [e.fgMin, e.fgMax, "FG"], [e.ibuMin, e.ibuMax, "IBU"], [e.srmMin, e.srmMax, "SRM"], [e.abvMin, e.abvMax, "ABV"]] as const) {
      assert.ok(a <= b, `${e.id}: ${n} ${a}–${b}`);
    }
    assert.ok(e.ogMin > 1 && e.ogMax < 1.14 && e.fgMin >= 0.99 && e.fgMax < 1.05, e.id);
    assert.ok(e.fuente !== "referencia" || e.nota, `${e.id}: un estilo sin guía oficial explica de dónde salen sus números`);
  }
  // Números del BJCP 2021 que se verificaron a mano
  const brut = estilo("brut-ipa");
  assert.deepEqual([brut.ogMin, brut.ogMax, brut.fgMin, brut.fgMax, brut.ibuMin, brut.ibuMax], [1.046, 1.057, 0.99, 1.004, 20, 30]);
  const catharina = estilo("catharina-sour");
  assert.deepEqual([catharina.ogMin, catharina.ogMax, catharina.ibuMin, catharina.ibuMax], [1.039, 1.048, 2, 8]);
});

test("Receta desde cero: sin estilo y con nombre que no se repite", () => {
  const r = crearRecetaNueva(undefined, { vacia: true, id: "n" });
  assert.equal(r.estiloId, ID_SIN_ESTILO);
  assert.deepEqual(consejosDeEstilo(r, estilo(ID_SIN_ESTILO)), []);
  assert.equal(nombreSinRepetir("Receta nueva", ["Receta nueva", "receta nueva 2", "Otra"]), "Receta nueva 3");
  assert.equal(nombreSinRepetir("Receta nueva", ["Otra"]), "Receta nueva");
  // La plantilla (Pale Ale) sale dentro de su estilo
  const plantilla = crearRecetaNueva(undefined, { id: "p" });
  assert.deepEqual(consejosDeEstilo(plantilla, estilo(plantilla.estiloId)), []);
});

test("West Coast Pils con 25 IBU: propone llegar al mínimo (30) o al máximo del estilo", () => {
  const base = RECETAS_EJEMPLO[3];
  const wcp = estilo("west-coast-pils");
  // Se baja el lúpulo de amargor hasta ~25 IBU
  const amargor = base.lupulos.find((l) => l.uso === "hervor" && l.minutos >= 60)!;
  let receta: RecetaCervecera = { ...base, estiloId: wcp.id };
  for (let g = amargor.gramos; g > 0; g--) {
    receta = { ...base, estiloId: wcp.id, lupulos: base.lupulos.map((l) => (l.id === amargor.id ? { ...l, gramos: g } : l)) };
    if (calcularTodoEnTs(receta).metricas.ibuRealAltura <= 25) break;
  }
  assert.ok(calcularTodoEnTs(receta).metricas.ibuRealAltura <= 25);
  const ibu = consejosDeEstilo(receta, wcp).find((c) => c.id === "ibu");
  assert.ok(ibu, "debe aconsejar el IBU");
  assert.equal(ibu.acciones.length, 2);
  const [alMinimo, alMaximo] = ibu.acciones.map((a) => calcularTodoEnTs({ ...receta, ...a.cambios }).metricas.ibuRealAltura);
  // Un 10 % hacia adentro del rango (30–50 → ~32 y ~48), para que el cambio siguiente no lo saque
  assert.ok(alMinimo >= wcp.ibuMin + 1 && alMinimo <= wcp.ibuMin + 4, `cerca del mínimo da ${alMinimo}`);
  assert.ok(alMaximo <= wcp.ibuMax - 1 && alMaximo >= wcp.ibuMax - 4, `cerca del máximo da ${alMaximo}`);
  assert.match(ibu.acciones[0].etiqueta, /cerca del mínimo/);
});

test("Cada consejo, al aplicarlo, deja ese número dentro del estilo (todas las recetas × todos los estilos)", () => {
  const recetas = [...RECETAS_EJEMPLO, crearRecetaNueva(undefined, { id: "p" })];
  const metrica = {
    og: (r: RecetaCervecera) => calcularTodoEnTs(r).metricas.og,
    ibu: (r: RecetaCervecera) => calcularTodoEnTs(r).metricas.ibuRealAltura,
    srm: (r: RecetaCervecera) => calcularTodoEnTs(r).metricas.srm,
    fg: (r: RecetaCervecera) => calcularTodoEnTs(r).metricas.fg,
  } as const;
  let revisadas = 0;
  for (const e of ESTILOS_BJCP) {
    if (e.sinRangos) continue;
    const rango = { og: [e.ogMin, e.ogMax], ibu: [e.ibuMin, e.ibuMax], srm: [e.srmMin, e.srmMax], fg: [e.fgMin, e.fgMax] } as const;
    for (const r of recetas) {
      for (const c of consejosDeEstilo(r, e)) {
        if (!(c.id in metrica)) continue;
        const id = c.id as keyof typeof metrica;
        for (const a of c.acciones) {
          const v = metrica[id]({ ...r, ...a.cambios });
          const [lo, hi] = rango[id];
          if (/Pilsner Alemana|lo más cerca/.test(a.etiqueta)) {
            // Acciones de «lo mejor posible»: no siempre entran, pero siempre acercan
            const dist = (x: number) => (x < lo ? lo - x : x > hi ? x - hi : 0);
            assert.ok(dist(v) < dist(metrica[id](r)), `${e.id} / ${r.id} / ${a.etiqueta}: no acerca (${v})`);
          } else {
            assert.ok(v >= lo - 1e-9 && v <= hi + 1e-9, `${e.id} / ${r.id} / ${a.etiqueta}: ${v}`);
          }
          revisadas++;
        }
      }
    }
  }
  assert.ok(revisadas > 300, `${revisadas} acciones revisadas`);
});

test("Receta vacía con estilo: propone la malta base para el centro de la OG", () => {
  const r = crearRecetaNueva(undefined, { vacia: true, id: "v" });
  const neipa = estilo("hazy-double-ipa");
  const [inicio] = consejosDeEstilo(r, neipa);
  assert.equal(inicio.id, "inicio");
  const og = calcularTodoEnTs({ ...r, ...inicio.acciones[0].cambios }).metricas.og;
  assert.ok(Math.abs(og - (neipa.ogMin + neipa.ogMax) / 2) < 0.002, `OG ${og}`);
});

test("Macerado sugerido según lo seco del estilo", () => {
  assert.deepEqual(maceradoDelEstilo(estilo("brut-ipa")), [63, 65]);
  assert.deepEqual(maceradoDelEstilo(estilo("saison")), [63, 65]);
  const sweet = maceradoDelEstilo(estilo("sweet-stout"))!;
  assert.ok(sweet[0] >= 67, `sweet stout ${sweet}`);
  assert.equal(maceradoDelEstilo(estilo(ID_SIN_ESTILO)), null);
});

test("Siguiendo siempre el primer botón, ningún estilo entra en bucle y casi todos quedan dentro", () => {
  let dentro = 0;
  const trabados: string[] = [];
  for (const e of ESTILOS_BJCP) {
    if (e.sinRangos) continue;
    let r: RecetaCervecera = { ...crearRecetaNueva(undefined, { vacia: true, id: "v" }), estiloId: e.id };
    let pasos = 0;
    for (; pasos < 14; pasos++) {
      const c = consejosDeEstilo(r, e);
      if (c.length === 0) {
        dentro++;
        break;
      }
      const conBoton = c.find((x) => x.acciones.length > 0);
      if (!conBoton) {
        trabados.push(e.id);
        break;
      }
      r = { ...r, ...conBoton.acciones[0].cambios };
    }
    assert.ok(pasos < 14, `${e.id}: los consejos no convergen`);
  }
  // Los que quedan sin botón lo explican (enzima, Brett, levadura poco atenuante…): son límites reales
  assert.ok(trabados.length <= 8, `trabados: ${trabados.join(", ")}`);
  assert.ok(dentro >= 100, `${dentro} estilos quedan dentro`);
});
