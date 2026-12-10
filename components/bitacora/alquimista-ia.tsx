"use client";

import { useState } from "react";
import { ArrowRight, Check, LifeBuoy, NotebookPen, RefreshCw, Search, Trash2 } from "lucide-react";
import {
  calcularRescateDensidadPreHervor,
  calcularRescateTemperaturaMaceracion,
  SUSTITUCIONES_LUPULOS_IA,
  SUSTITUCIONES_MALTAS_IA,
  type SustitucionMaltaIA,
} from "@/lib/brewing/alquimista-datos";
import {
  capacidadTermicaMacerador,
  corregirDensimetroPorTemperatura,
  densidadDesdeBrix,
  type ResultadoMetricasReceta,
  type ResultadoTermodinamicaAgua,
} from "@/lib/brewing/calculos";
import { CATALOGO_FERMENTABLES } from "@/lib/brewing/catalogo-insumos";
import type {
  CorreccionLote,
  FisicaAltitud,
  ItemFermentableReceta,
  RecetaCervecera,
} from "@/lib/brewing/types";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";

interface PropsAlquimistaIA {
  receta: RecetaCervecera;
  fisica: FisicaAltitud;
  agua: ResultadoTermodinamicaAgua;
  metricas: ResultadoMetricasReceta;
  busquedaInicial: string;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

/** WCF guardado en la receta (el mismo del refractómetro de la pestaña Planta) o 1.04. */
function wcfDe(receta: RecetaCervecera): number {
  const v = receta.planta?.factorWcf;
  return typeof v === "number" && Number.isFinite(v) ? Math.min(1.1, Math.max(0.98, v)) : 1.04;
}

/** °Brix que marcaría el refractómetro para una densidad (para arrancar el campo en el plan). */
function brixDeDensidad(sg: number, wcf: number): number {
  const plato = -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg * sg * sg;
  return Number.isFinite(plato) ? Number(Math.max(0, plato * wcf).toFixed(1)) : 0;
}

/** Identificador único para insumos agregados desde este módulo. */
const idUnico = (prefijo: string) => `${prefijo}-${Date.now()}`;

const ETIQUETAS_RAPIDAS = [
  "Maris Otter",
  "Golden Promise",
  "Victory",
  "Special B",
  "Honey Malt",
  "Pale Chocolate",
  "Galaxy",
  "Simcoe",
];

export function AlquimistaIA({
  receta,
  fisica,
  agua,
  metricas,
  busquedaInicial,
  alCambiarReceta,
}: PropsAlquimistaIA) {
  const [consulta, setConsulta] = useState(busquedaInicial);
  const [kgASustituir, setKgASustituir] = useState(5);
  const [mensaje, setMensaje] = useState<string | null>(null);

  // Rescate de densidad: arranca sincronizado con la receta
  const [densidadLeida, setDensidadLeida] = useState(metricas.densidadPreHervor);
  const [tempMuestraC, setTempMuestraC] = useState(20);
  const [volumenMedidoL, setVolumenMedidoL] = useState(agua.volumenPreHervorLitros);
  const [tempMashMedidaC, setTempMashMedidaC] = useState(receta.tempMaceracionObjetivoC);
  const [correccionAnotada, setCorreccionAnotada] = useState<string | null>(null);
  // Lectura con densímetro (densidad + temperatura) o con refractómetro (°Brix + WCF)
  const [instrumento, setInstrumento] = useState<"densimetro" | "refractometro">("densimetro");
  const wcf = wcfDe(receta);
  const [brixLeido, setBrixLeido] = useState(() => brixDeDensidad(metricas.densidadPreHervor, wcf));
  const conRefractometro = instrumento === "refractometro";
  // Una lectura nueva reemplaza el aviso de «corrección anotada»
  const cambiarLectura = <T,>(fijar: (v: T) => void) => (v: T) => {
    fijar(v);
    setCorreccionAnotada(null);
  };

  const texto = consulta.trim().toLowerCase();
  const coincide = (campos: readonly string[]) =>
    !texto || campos.some((c) => c.toLowerCase().includes(texto));

  const maltas = SUSTITUCIONES_MALTAS_IA.filter((m) =>
    coincide([m.nombreBuscado, m.perfilOriginal, ...m.aliases])
  );
  const lupulos = SUSTITUCIONES_LUPULOS_IA.filter((l) =>
    coincide([l.nombreBuscado, l.perfilOriginal, ...l.aliases])
  );

  const densidadCorregida = conRefractometro
    ? densidadDesdeBrix(brixLeido, wcf)
    : corregirDensimetroPorTemperatura(densidadLeida, tempMuestraC);
  // El objetivo sale del plan: densidad pre-hervor solo de grano y litros en olla de la receta
  const rescateDensidad = calcularRescateDensidadPreHervor(
    densidadCorregida,
    metricas.densidadPreHervor,
    volumenMedidoL,
    receta.tasaEvaporacionBaseLh,
    metricas.og,
    agua.volumenPreHervorLitros,
    agua.volumenEnOllaPostHervorLitros
  );
  const eficienciaSugerida = Math.round(
    (receta.eficienciaBrewhousePct * rescateDensidad.extractoVsPlanPct) / 100
  );
  const correcciones = receta.correccionesLote ?? [];

  const equipoConCalor =
    receta.equipoMacerador === "olla-acero" || receta.equipoMacerador === "all-in-one";
  const rescateTemp = calcularRescateTemperaturaMaceracion(
    tempMashMedidaC,
    receta.tempMaceracionObjetivoC,
    agua.pesoTotalGranoKg,
    agua.aguaEmpasteLitros,
    fisica.puntoEbullicionC,
    fisica.tempAmbienteGrados,
    equipoConCalor,
    // Precalentado o con fuego, sus paredes también suben de temperatura durante el rescate
    capacidadTermicaMacerador({ ...receta, maceradorPrecalentado: false }),
    agua.sinLavado
  );

  const agregarAReceta = (items: ItemFermentableReceta[], aviso: string) => {
    alCambiarReceta({ fermentables: [...receta.fermentables, ...items] });
    setMensaje(aviso);
  };

  const insertarSustitucion = (s: SustitucionMaltaIA, opcion: "directa" | "ensamble") => {
    const sello = idUnico("sust");
    const categoriaDe = (insumoId: string) =>
      CATALOGO_FERMENTABLES.find((f) => f.id === insumoId)?.categoria ?? "base";

    if (opcion === "directa") {
      const insumo = CATALOGO_FERMENTABLES.find((f) => f.id === s.reemplazoDirecto.insumoCatalogoId);
      if (!insumo) return;
      const kg = Number((kgASustituir * (s.reemplazoDirecto.factorPeso ?? 1)).toFixed(2));
      agregarAReceta(
        [
          {
            id: sello,
            insumoId: insumo.id,
            nombre: insumo.nombre,
            categoria: insumo.categoria,
            kg,
            ppg: insumo.ppg,
            lovibond: insumo.lovibond,
            costoKgCop: insumo.costoKgCop,
          },
        ],
        `Se agregaron ${kg} kg de ${insumo.nombre}. Quita de la receta la malta que reemplaza.`
      );
      return;
    }

    agregarAReceta(
      s.ensamblePrecision.componentes.map((comp, idx) => ({
        id: `${sello}-${idx}`,
        insumoId: comp.insumoCatalogoId,
        nombre: comp.nombreColombia,
        categoria: categoriaDe(comp.insumoCatalogoId),
        kg: Number(((kgASustituir * comp.porcentaje) / 100).toFixed(2)),
        ppg: comp.ppg,
        lovibond: comp.lovibond,
        costoKgCop: comp.costoKgCop,
      })),
      `Se agregó la mezcla equivalente a ${kgASustituir} kg de ${s.nombreBuscado}. Quita de la receta la malta que reemplaza.`
    );
  };

  /**
   * El rescate se anota en el lote y NO entra en la receta: así el plan (y el objetivo del rescate)
   * no se mueve con cada corrección. Después la lectura queda en el valor corregido.
   */
  const anotarCorreccion = (texto: string, volumenFinalOlla: number) => {
    const fecha = new Date().toLocaleDateString("es-CO");
    const nueva: CorreccionLote = { id: idUnico("corr"), fecha, texto };
    alCambiarReceta({ correccionesLote: [...correcciones, nueva] });
    setDensidadLeida(metricas.densidadPreHervor);
    setBrixLeido(brixDeDensidad(metricas.densidadPreHervor, wcf));
    setTempMuestraC(20);
    setVolumenMedidoL(Number(volumenFinalOlla.toFixed(1)));
    setCorreccionAnotada(texto);
  };

  const lecturaTexto = `${densidadCorregida.toFixed(3)}${conRefractometro ? ` (${brixLeido} °Bx, WCF ${wcf})` : ""} en ${volumenMedidoL} L (plan ${metricas.densidadPreHervor.toFixed(3)} en ${agua.volumenPreHervorLitros} L)`;
  const anotarPanela = () => {
    const g = rescateDensidad.gramosPanelaNecesarios;
    if (g <= 0) return;
    const hervir =
      rescateDensidad.minutosHervorExtraConAzucar > 0
        ? ` y +${rescateDensidad.minutosHervorExtraConAzucar} min de hervor`
        : "";
    anotarCorreccion(
      `Pre-hervor ${lecturaTexto}: ${g} g de panela en el hervor${hervir}.`,
      Math.min(volumenMedidoL, agua.volumenPreHervorLitros)
    );
  };
  const anotarHervorExtra = () => {
    const sinPerdida = rescateDensidad.causa === "agua-de-mas";
    anotarCorreccion(
      `Pre-hervor ${lecturaTexto}: +${rescateDensidad.minutosHervorExtra} min de hervor${
        sinPerdida ? " (sobraba agua)" : `, ${rescateDensidad.litrosPerdidosConcentrando} L menos al fermentador`
      }.`,
      volumenMedidoL * ((densidadCorregida - 1) / Math.max(0.001, metricas.densidadPreHervor - 1))
    );
  };
  const anotarDilucion = () => {
    anotarCorreccion(
      `Pre-hervor ${lecturaTexto}: +${rescateDensidad.litrosAguaDilucion} L de agua.`,
      volumenMedidoL + rescateDensidad.litrosAguaDilucion
    );
  };
  const borrarCorreccion = (id: string) =>
    alCambiarReceta({ correccionesLote: correcciones.filter((c) => c.id !== id) });

  return (
    <section aria-labelledby="titulo-alquimista" className="th-papel th-hoja p-4 md:p-5">
      <h2 id="titulo-alquimista" className="sr-only">
        Sustituciones y rescate
      </h2>

      {mensaje && (
        <div role="status" className="th-aviso mb-3" data-tono="ok">
          <Check className="w-5 h-5 shrink-0 text-[color:var(--th-tinta-verde)]" />
          <span className="flex-1">{mensaje}</span>
          <button type="button" className="font-bold underline" onClick={() => setMensaje(null)}>
            Cerrar
          </button>
        </div>
      )}

      {/* RESCATE EN VIVO: va primero porque es lo urgente en día de olla */}
      <h3 className="th-titulo-seccion">
        <LifeBuoy className="w-5 h-5 text-[color:var(--th-acento-papel)]" />
        Rescate en día de olla
      </h3>

      <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Densidad pre-hervor */}
        <div className="th-fila space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="th-nombre font-extrabold">Densidad antes de hervir</h4>
            <button
              type="button"
              onClick={() => {
                setDensidadLeida(metricas.densidadPreHervor);
                setBrixLeido(brixDeDensidad(metricas.densidadPreHervor, wcf));
                setTempMuestraC(20);
                setVolumenMedidoL(agua.volumenPreHervorLitros);
                setCorreccionAnotada(null);
              }}
              className="min-h-[44px] text-sm font-bold underline inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Volver a los valores de la receta
            </button>
          </div>

          <div className="th-segmento" role="group" aria-label="Con qué mediste">
            <button
              type="button"
              aria-pressed={!conRefractometro}
              onClick={() => {
                setInstrumento("densimetro");
                setCorreccionAnotada(null);
              }}
            >
              Densímetro
            </button>
            <button
              type="button"
              aria-pressed={conRefractometro}
              onClick={() => {
                setInstrumento("refractometro");
                setCorreccionAnotada(null);
              }}
            >
              Refractómetro (°Brix)
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 items-end">
            {conRefractometro ? (
              <>
                <CampoConEtiqueta etiqueta="Lectura">
                  <CampoNumero
                    id="input-brix-pre-hervor"
                    etiqueta="Lectura del refractómetro en grados Brix"
                    valor={brixLeido}
                    alCambiar={cambiarLectura(setBrixLeido)}
                    min={0}
                    max={40}
                    decimales={1}
                    unidad="°Bx"
                  />
                </CampoConEtiqueta>
                <CampoConEtiqueta etiqueta="WCF">
                  <CampoNumero
                    id="input-wcf-rescate"
                    etiqueta="Factor del mosto (WCF)"
                    valor={wcf}
                    alCambiar={(v) => {
                      alCambiarReceta({ planta: { ...receta.planta, factorWcf: v } });
                      setCorreccionAnotada(null);
                    }}
                    min={0.98}
                    max={1.1}
                    decimales={2}
                  />
                </CampoConEtiqueta>
              </>
            ) : (
              <>
                <CampoConEtiqueta etiqueta="Lectura">
                  <CampoNumero
                    id="input-sg-medida"
                    etiqueta="Densidad leída"
                    valor={densidadLeida}
                    alCambiar={cambiarLectura(setDensidadLeida)}
                    min={1}
                    max={1.15}
                    decimales={3}
                  />
                </CampoConEtiqueta>
                <CampoConEtiqueta etiqueta="Muestra a">
                  <CampoNumero
                    id="input-temp-muestra"
                    etiqueta="Temperatura de la muestra"
                    valor={tempMuestraC}
                    alCambiar={cambiarLectura(setTempMuestraC)}
                    min={5}
                    max={100}
                    decimales={0}
                    unidad="°C"
                  />
                </CampoConEtiqueta>
              </>
            )}
            <CampoConEtiqueta etiqueta="Litros en olla">
              <CampoNumero
                id="input-vol-pre-medido"
                etiqueta="Litros en olla"
                valor={volumenMedidoL}
                alCambiar={cambiarLectura(setVolumenMedidoL)}
                min={1}
                max={5000}
                decimales={1}
                unidad="L"
              />
            </CampoConEtiqueta>
          </div>
          {conRefractometro && (
            <p className="th-ayuda">
              WCF (factor del mosto): corrige la diferencia entre refractómetro y densímetro; suele
              estar entre 1.02 y 1.06. Si no lo has calibrado, deja 1.04. Sin compensación automática
              (ATC), mide la gota a unos 20 °C.
            </p>
          )}

          <div className="th-dato-nota">
            {conRefractometro ? "Equivale a densidad" : "Corregida a 20 °C:"}{" "}
            <strong>{densidadCorregida.toFixed(3)}</strong> · El plan espera{" "}
            <strong>{metricas.densidadPreHervor.toFixed(3)}</strong> en {agua.volumenPreHervorLitros} L
            {metricas.puntosAzucaresOlla > 0 && " (solo grano: los azúcares de la receta van después)"}
            {!conRefractometro && tempMuestraC > 30 && " · Con densímetro, enfría la muestra: en caliente lee de menos."}
          </div>

          {correccionAnotada && rescateDensidad.estado === "exacta" ? (
            <div role="status" className="th-aviso" data-tono="ok">
              <Check className="w-5 h-5 shrink-0 text-[color:var(--th-tinta-verde)]" />
              <span>
                Corrección anotada en el lote. Con ella, la densidad esperada es{" "}
                {metricas.densidadPreHervor.toFixed(3)}: vuelve a medir y escribe la lectura nueva.
              </span>
            </div>
          ) : (
            <p className="font-semibold text-sm">{rescateDensidad.diagnostico}</p>
          )}

          {rescateDensidad.estado === "baja" && rescateDensidad.causa === "agua-de-mas" && (
            <>
              <div className="th-dato" data-estado="ok">
                <div className="th-dato-etiqueta">Hervir más · sobra agua</div>
                <div className="th-dato-valor">+{rescateDensidad.minutosHervorExtra} min</div>
                <div className="th-dato-nota">
                  antes de la primera carga de lúpulo. No pierdes cerveza: esos litros eran agua de más.
                  No agregues azúcar: terminarías con más litros que el plan.
                </div>
              </div>
              <button type="button" onClick={anotarHervorExtra} className="th-btn-secundario w-full">
                <NotebookPen className="w-4 h-4" />
                Anotar en el lote: +{rescateDensidad.minutosHervorExtra} min de hervor
              </button>
            </>
          )}

          {rescateDensidad.estado === "baja" && rescateDensidad.causa === "falta-extracto" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="th-dato">
                  <div className="th-dato-etiqueta">Opción 1 · Añadir al hervor</div>
                  <div className="th-dato-valor">{rescateDensidad.gramosDmeNecesarios} g</div>
                  <div className="th-dato-nota">
                    de extracto seco, o {rescateDensidad.gramosPanelaNecesarios} g de panela, o{" "}
                    {rescateDensidad.gramosDextrosaNecesarios} g de dextrosa.
                    {rescateDensidad.minutosHervorExtraConAzucar > 0
                      ? ` Hierve además ${rescateDensidad.minutosHervorExtraConAzucar} min para evaporar los ${rescateDensidad.litrosFrenteAlPlan} L de agua de más.`
                      : rescateDensidad.litrosFrenteAlPlan < -0.5
                        ? ` Llegas a la densidad del plan, pero con ${Math.abs(rescateDensidad.litrosFrenteAlPlan)} L menos de mosto: saldrá algo menos de cerveza.`
                        : " Mantiene el volumen."}
                  </div>
                </div>
                <div className="th-dato">
                  <div className="th-dato-etiqueta">Opción 2 · Hervir más</div>
                  <div className="th-dato-valor">+{rescateDensidad.minutosHervorExtra} min</div>
                  <div className="th-dato-nota">
                    antes de la primera carga de lúpulo.{" "}
                    {rescateDensidad.litrosPerdidosConcentrando > 0
                      ? `Llegan ${rescateDensidad.litrosPerdidosConcentrando} L menos al fermentador que en el plan.`
                      : "Llegas al volumen del plan."}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button type="button" onClick={anotarPanela} className="th-btn-secundario w-full">
                  <NotebookPen className="w-4 h-4" />
                  Anotar: eché {rescateDensidad.gramosPanelaNecesarios} g de panela
                </button>
                <button type="button" onClick={anotarHervorExtra} className="th-btn-secundario w-full">
                  <NotebookPen className="w-4 h-4" />
                  Anotar: herví +{rescateDensidad.minutosHervorExtra} min
                </button>
              </div>
              <p className="th-ayuda">
                El rescate se anota en el lote, no en la receta: la receta sigue siendo el plan. Si te
                pasa seguido, baja la eficiencia de la receta a ~{eficienciaSugerida} %.
              </p>
            </>
          )}

          {rescateDensidad.estado === "alta" && (
            <>
              <div className="th-dato">
                <div className="th-dato-etiqueta">
                  {rescateDensidad.causa === "falta-agua" ? "Completa con agua" : "Diluir en la olla"}
                </div>
                <div className="th-dato-valor">+{rescateDensidad.litrosAguaDilucion} L de agua</div>
                <div className="th-dato-nota">
                  Confirma que caben en la olla y en el fermentador. Los IBU bajan en la misma
                  proporción.
                </div>
              </div>
              <button type="button" onClick={anotarDilucion} className="th-btn-secundario w-full">
                <NotebookPen className="w-4 h-4" />
                Anotar en el lote: +{rescateDensidad.litrosAguaDilucion} L de agua
              </button>
            </>
          )}

          {correcciones.length > 0 && (
            <div className="pt-2 border-t border-[color:color-mix(in_oklch,var(--th-texto-papel)_14%,transparent)]">
              <div className="th-etiqueta">Correcciones de este lote</div>
              <ul className="mt-1 space-y-1 text-sm">
                {correcciones.map((c) => (
                  <li key={c.id} className="flex items-start gap-2">
                    <span className="flex-1">
                      <span className="th-tenue tabular-nums">{c.fecha}</span> · {c.texto}
                    </span>
                    <button
                      type="button"
                      className="th-btn-icono"
                      aria-label="Borrar esta corrección"
                      onClick={() => borrarCorreccion(c.id)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Temperatura de empaste */}
        <div className="th-fila space-y-3">
          <h4 className="th-nombre font-extrabold">Temperatura del empaste</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <CampoConEtiqueta etiqueta="Medida en el macerador">
              <CampoNumero
                id="input-temp-mash-real"
                etiqueta="Temperatura medida en el macerador"
                valor={tempMashMedidaC}
                alCambiar={setTempMashMedidaC}
                min={30}
                max={90}
                pasoBoton={0.5}
                decimales={1}
                unidad="°C"
              />
            </CampoConEtiqueta>
            <div className="th-dato">
              <div className="th-dato-etiqueta">Objetivo</div>
              <div className="th-dato-valor">{receta.tempMaceracionObjetivoC.toFixed(1)} °C</div>
            </div>
          </div>

          <div className="th-dato" data-estado={rescateTemp.estado === "exacta" ? "ok" : "alerta"}>
            <div className="th-dato-valor text-xl">
              {rescateTemp.estado === "fria" &&
                `+${rescateTemp.litrosAguaHirviendoLocal} L de agua hirviendo`}
              {rescateTemp.estado === "caliente" &&
                `+${rescateTemp.litrosAguaFriaAmbiente} L de agua fría`}
              {rescateTemp.estado === "exacta" && "En el blanco"}
            </div>
            <div className="th-dato-nota">{rescateTemp.instruccion}</div>
          </div>
          <p className="th-ayuda">
            A {fisica.altitudMetros} m el agua hirviendo está a {fisica.puntoEbullicionC} °C, no a
            100 °C: hace falta más volumen que en calculadoras hechas para nivel del mar.
          </p>
        </div>
      </div>

      {/* SUSTITUCIONES */}
      <div className="mt-5 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion">
          <Search className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          Sustituciones con insumos locales
        </h3>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="input-buscar-sustitucion" className="th-etiqueta block">
              Malta o lúpulo que pide la receta
            </label>
            <input
              id="input-buscar-sustitucion"
              type="search"
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              placeholder="Maris Otter, Special B, Galaxy…"
              className="th-input font-semibold"
            />
          </div>
          <CampoConEtiqueta etiqueta="Kilos a reemplazar">
            <CampoNumero
              id="input-kg-sustituir"
              etiqueta="Kilos a reemplazar"
              valor={kgASustituir}
              alCambiar={setKgASustituir}
              min={0.05}
              max={2000}
              decimales={2}
              unidad="kg"
            />
          </CampoConEtiqueta>
        </div>

        <div className="mt-2 flex flex-wrap gap-2">
          {ETIQUETAS_RAPIDAS.map((etiqueta) => (
            <button
              key={etiqueta}
              type="button"
              aria-pressed={consulta === etiqueta}
              onClick={() => setConsulta(consulta === etiqueta ? "" : etiqueta)}
              className="th-btn-secundario min-h-[44px] py-1 px-3"
            >
              {etiqueta}
            </button>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
          {maltas.map((item) => {
            const directaRecomendada = item.recomendada === "directa";
            const kgDirecto = String(Number((kgASustituir * (item.reemplazoDirecto.factorPeso ?? 1)).toFixed(2)));
            return (
              <article key={item.id} className="th-fila space-y-2">
                <div>
                  <h4 className="th-nombre text-lg font-extrabold">{item.nombreBuscado}</h4>
                  <p className="text-sm th-tenue">
                    {item.lovibondOriginal} °L · {item.perfilOriginal}
                  </p>
                </div>

                <div
                  className={`p-2.5 rounded bg-[color:var(--th-papel)] text-sm ${
                    directaRecomendada ? "border-2 border-[color:var(--th-tinta-verde)]" : ""
                  }`}
                >
                  <div className="font-bold">
                    {directaRecomendada && (
                      <span className="estampa-sello estampa-sello-verde mr-2">Recomendada</span>
                    )}
                    Una sola malta: {kgDirecto} kg de {item.reemplazoDirecto.nombre}
                  </div>
                  <p className="th-tenue mt-1">{item.reemplazoDirecto.nota}</p>
                  <button
                    type="button"
                    onClick={() => insertarSustitucion(item, "directa")}
                    className="th-btn-secundario w-full mt-2"
                  >
                    Agregar a la receta
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <div
                  className={`p-2.5 rounded bg-[color:var(--th-papel)] text-sm ${
                    directaRecomendada ? "" : "border-2 border-[color:var(--th-tinta-verde)]"
                  }`}
                >
                  <div className="font-bold">
                    {!directaRecomendada && (
                      <span className="estampa-sello estampa-sello-verde mr-2">Recomendada</span>
                    )}
                    Mezcla de dos maltas
                  </div>
                  <ul className="mt-1 tabular-nums">
                    {item.ensamblePrecision.componentes.map((comp) => (
                      <li key={comp.insumoCatalogoId} className="flex justify-between gap-2">
                        <span>
                          {comp.porcentaje} % {comp.nombreColombia}
                        </span>
                        <strong>{Number(((kgASustituir * comp.porcentaje) / 100).toFixed(2))} kg</strong>
                      </li>
                    ))}
                  </ul>
                  <p className="th-tenue mt-1">{item.ensamblePrecision.explicacionAlquimista}</p>
                  <button
                    type="button"
                    onClick={() => insertarSustitucion(item, "ensamble")}
                    className="th-btn-secundario w-full mt-2"
                  >
                    Agregar a la receta
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </article>
            );
          })}

          {lupulos.map((lup) => (
            <article key={lup.id} className="th-fila space-y-1 text-sm">
              <h4 className="th-nombre text-lg font-extrabold">{lup.nombreBuscado}</h4>
              <p className="th-tenue">
                {lup.alfaOriginal} % AA · {lup.perfilOriginal}
              </p>
              <div className="p-2.5 rounded bg-[color:var(--th-papel)] font-bold">
                {lup.reemplazoColombia.nombre} ({lup.reemplazoColombia.alfaColombia} % AA)
              </div>
              <p className="th-tenue">{lup.reemplazoColombia.explicacion}</p>
            </article>
          ))}
        </div>

        {maltas.length === 0 && lupulos.length === 0 && (
          <p className="th-ayuda">
            No hay una sustitución guardada para «{consulta}». La lista tiene{" "}
            {SUSTITUCIONES_MALTAS_IA.length} maltas y {SUSTITUCIONES_LUPULOS_IA.length} lúpulos.
          </p>
        )}
        <p className="th-ayuda">
          Las sustituciones agregan insumos; no quitan la malta original de la receta. Igualar el
          color no garantiza el mismo sabor: prueba en un lote pequeño.
        </p>
      </div>
    </section>
  );
}
