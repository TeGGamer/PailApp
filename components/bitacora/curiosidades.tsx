"use client";

import { FlaskConical } from "lucide-react";
import { alcoholBallingHall, type ResultadoMetricasReceta, type ResultadoTermodinamicaAgua } from "@/lib/brewing/calculos";
import { ajustesPlantaDe } from "@/lib/brewing/ajustes-planta";
import { ESTILOS_BJCP } from "@/lib/brewing/catalogo-insumos";
import { platoDeDensidad } from "@/lib/brewing/ph";
import { corregirRefractometro, volumenesCo2EnEquilibrio } from "@/lib/brewing/planta";
import type { FisicaAltitud, RecetaCervecera } from "@/lib/brewing/types";

/**
 * Pestaña «Curiosidades» del Laboratorio: otras formas de mirar los mismos números. No hay
 * cálculo nuevo ni nada que llenar: todo sale del motor (Balling/Hall, ASBC, Morey, deLange, Terrill).
 */
export function Curiosidades({
  receta,
  fisica,
  metricas,
}: {
  receta: RecetaCervecera;
  fisica: FisicaAltitud;
  agua: ResultadoTermodinamicaAgua;
  metricas: ResultadoMetricasReceta;
}) {
  const { og, fg } = metricas;
  const hayMosto = og > 1.001;
  const hall = alcoholBallingHall(og, fg);
  const platoOg = platoDeDensidad(og);
  const platoFg = platoDeDensidad(fg);
  const abvSimple = (og - fg) * 131.25;
  const atenuacionAparente = hayMosto ? ((og - fg) / (og - 1)) * 100 : 0;
  const atenuacionReal = platoOg > 0 ? ((platoOg - hall.extractoRealP) / platoOg) * 100 : 0;
  const estilo = ESTILOS_BJCP.find((e) => e.id === receta.estiloId);
  const planta = ajustesPlantaDe(receta);
  const co2Residual = volumenesCo2EnEquilibrio(fisica.presionPsiAbs, planta.tempMaxFermentacionC);
  const conBrix = planta.brixOriginal > 0 && planta.brixActual > 0 && planta.brixActual < planta.brixOriginal;
  const refractometro = conBrix ? corregirRefractometro(planta.brixOriginal, planta.brixActual, planta.factorWcf) : null;

  const grupos: { titulo: string; filas: [string, string][]; nota: string }[] = [
    {
      titulo: "Densidad en °Plato",
      filas: [
        [`Original (OG ${og.toFixed(3)})`, `${platoOg.toFixed(1)} °P`],
        [`Final (FG ${fg.toFixed(3)})`, `${platoFg.toFixed(1)} °P`],
      ],
      nota: "°Plato es el porcentaje de azúcar del mosto en peso. Es la unidad de las cervecerías y de los refractómetros.",
    },
    {
      titulo: "Alcohol",
      filas: [
        ["Balling/Hall (el que usa la app)", `${metricas.abv.toFixed(1)} %`],
        ["Fórmula corta (OG − FG) × 131.25", `${abvSimple.toFixed(1)} %`],
        ["En peso (ABW)", `${hall.abw.toFixed(1)} %`],
      ],
      nota: "Las dos fórmulas coinciden hasta OG 1.070; arriba la corta se queda corta.",
    },
    {
      titulo: "Atenuación",
      filas: [
        ["Aparente (lo que marca el densímetro)", `${atenuacionAparente.toFixed(0)} %`],
        ["Real (sin el engaño del alcohol)", `${atenuacionReal.toFixed(0)} %`],
        ["Extracto real que queda", `${hall.extractoRealP.toFixed(1)} °P`],
      ],
      nota: "El alcohol pesa menos que el agua y hace marcar al densímetro menos azúcar de la que queda: por eso la real es menor.",
    },
    {
      titulo: "Amargor y balance",
      filas: [
        [`IBU en tu altura (${fisica.altitudMetros} m)`, metricas.ibuRealAltura.toFixed(0)],
        ["IBU que daría a nivel del mar", metricas.ibuNivelMar.toFixed(0)],
        [
          "BU:GU (amargor ÷ densidad)",
          `${metricas.bugu.toFixed(2)}${estilo && estilo.buguIdeal > 0 ? ` · estilo ${estilo.buguIdeal.toFixed(2)}` : ""}`,
        ],
      ],
      nota: `${metricas.etiquetaBalanceBugu}. Arriba de 1 se siente más amarga que dulce.`,
    },
    {
      titulo: "Color y calorías",
      filas: [
        ["MCU (color de las maltas sumado)", metricas.mcu.toFixed(1)],
        ["SRM (Morey)", metricas.srm.toFixed(1)],
        ["EBC", metricas.ebc.toFixed(0)],
        ["Calorías por 330 ml (ASBC)", `~${metricas.caloriasPor330Ml} kcal`],
      ],
      nota: "Morey convierte el MCU en el color que se ve: no sube en línea recta porque el vaso se satura.",
    },
    {
      titulo: "Física de tu zona",
      filas: [
        ["Hierve a", `${fisica.puntoEbullicionC.toFixed(1)} °C`],
        ["Presión del aire", `${fisica.presionKpa.toFixed(1)} kPa`],
        [`CO₂ que queda tras fermentar a ${planta.tempMaxFermentacionC} °C`, `${co2Residual.toFixed(2)} vol`],
      ],
      nota: "En altura el aire empuja menos: el agua hierve antes, el lúpulo amarga menos y la cerveza retiene menos CO₂ (deLange).",
    },
  ];
  if (refractometro) {
    grupos.push({
      titulo: "Refractómetro",
      filas: [
        ["FG con la cúbica de Terrill (la que usa la app)", refractometro.fgCorregida.toFixed(3)],
        ["FG con la lineal de Terrill", refractometro.fgLinealTerrill.toFixed(3)],
      ],
      nota: `Con tus lecturas de ${planta.brixOriginal} y ${planta.brixActual} °Brix. Si difieren más de 0.004, confirma con densímetro.`,
    });
  }

  return (
    <section aria-labelledby="titulo-curiosidades" className="th-papel th-hoja p-4 md:p-5" data-curiosidades>
      <h2 id="titulo-curiosidades" className="th-titulo-seccion">
        <FlaskConical className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Curiosidades de esta receta
      </h2>
      <p className="th-ayuda">
        Otras formas de mirar los mismos números. Nada de esto cambia tu cerveza ni hay que llenarlo.
      </p>
      {!hayMosto ? (
        <p className="mt-3 font-semibold">Agrega maltas a la receta para ver sus curiosidades.</p>
      ) : (
        <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-4">
          {grupos.map((g) => (
            <div key={g.titulo}>
              <h3 className="th-titulo-seccion text-lg mb-1">{g.titulo}</h3>
              <table className="th-tabla">
                <tbody>
                  {g.filas.map(([dato, valor]) => (
                    <tr key={dato}>
                      <td>{dato}</td>
                      <td>{valor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="th-ayuda">{g.nota}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
