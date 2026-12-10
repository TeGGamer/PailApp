"use client";

import { AlertTriangle, Flame, RotateCcw, Thermometer } from "lucide-react";
import { cambioDeMetodo } from "@/lib/brewing/eficiencia";
import {
  MASA_MACERADOR_DEFECTO_KG,
  maceradorRobaCalor,
  RELACION_EMPASTE_AVISO_LKG,
  type ResultadoMetricasReceta,
  type ResultadoTermodinamicaAgua,
} from "@/lib/brewing/calculos";
import type { FisicaAltitud, RecetaCervecera, TipoEquipoMacerador } from "@/lib/brewing/types";
import { esLaboratorio, esPlanta, type ModoBitacora } from "./niveles";
import { BloqueAfinar } from "./afinar";
import {
  desvioMaceradoPorGrano,
  RANGO_RAZONABLE,
  seNota,
  strikeConOtroGrano,
  UMBRAL_PERCEPTIBLE,
} from "@/lib/brewing/afinar";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";
import { ABSORCION_BIAB_LKG } from "@/lib/brewing/receta-nueva";

interface PropsCalculadoraMaceracion {
  receta: RecetaCervecera;
  fisica: FisicaAltitud;
  agua: ResultadoTermodinamicaAgua;
  metricas: ResultadoMetricasReceta;
  modo: ModoBitacora;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

const EQUIPOS_MACERADOR: readonly { id: TipoEquipoMacerador; nombre: string }[] = [
  { id: "olla-acero", nombre: "Olla a fuego directo (el agua se calienta ahí mismo)" },
  { id: "all-in-one", nombre: "Eléctrico todo en uno (el agua se calienta ahí mismo)" },
  { id: "nevera-aislada", nombre: "Nevera o termo aislado (entra frío)" },
  { id: "keggle", nombre: "Barril de acero / keggle (entra frío)" },
];

const ATAJOS_MACERACION = [
  { temp: 64, nombre: "64 °C", nota: "Más seca" },
  { temp: 66, nombre: "66 °C", nota: "Equilibrada" },
  { temp: 68, nombre: "68 °C", nota: "Más cuerpo" },
] as const;

/** Absorción típica del grano en BIAB con la bolsa escurrida (L/kg). */

export function CalculadoraMaceracion({
  receta,
  fisica,
  agua,
  metricas,
  modo,
  alCambiarReceta,
}: PropsCalculadoraMaceracion) {
  const pro = esPlanta(modo);
  const lab = esLaboratorio(modo);
  const sinLavado = agua.sinLavado;
  const robaCalor = maceradorRobaCalor(receta.equipoMacerador);
  // PP4: a la ebullición local o más, el agua no llega a esa temperatura: no es un dato, es un error de equipo
  const strikeImposible = agua.tempStrikeWaterC >= fisica.puntoEbullicionC;
  const culpaMacerador = robaCalor && !receta.maceradorPrecalentado && agua.ajusteEquipoC >= 3;
  const masaActual = receta.masaMaceradorKg ?? MASA_MACERADOR_DEFECTO_KG[receta.equipoMacerador];
  // Masa típica para este lote: la del macerador casero por defecto (pensado para 20 L), en proporción
  const masaTipica = Number(
    ((MASA_MACERADOR_DEFECTO_KG[receta.equipoMacerador] * Math.max(5, receta.volumenFinalLitros)) / 20).toFixed(1)
  );

  // Laboratorio: qué cambia con la temperatura del grano frente a la de la zona
  const deltaGrano = agua.tempGranoC - fisica.tempAmbienteGrados;
  const desvioCon = (delta: number) =>
    desvioMaceradoPorGrano({
      relacionLkg: agua.relacionEfectivaLkg,
      capacidadMaceradorKcalC: agua.capacidadMaceradorKcalC,
      aguaEmpasteLitros: agua.aguaEmpasteLitros,
      deltaGranoC: delta,
    });
  const veredicto = (desvio: number) =>
    seNota(desvio, UMBRAL_PERCEPTIBLE.maceradoC) ? "se nota" : "no se nota (menos de 1 °C)";
  const efectoGrano =
    receta.tempGranoPersonalizadaC !== null && Math.abs(deltaGrano) >= 0.05 ? (
      <>
        Con tu dato: agua de empaste a{" "}
        {strikeConOtroGrano(agua.tempStrikeWaterC, agua.relacionEfectivaLkg, -deltaGrano).toFixed(1)} →{" "}
        {agua.tempStrikeWaterC.toFixed(1)} °C. Sin él, el macerado habría quedado a{" "}
        {(receta.tempMaceracionObjetivoC + desvioCon(deltaGrano)).toFixed(1)} °C en vez de{" "}
        {receta.tempMaceracionObjetivoC} °C: {veredicto(desvioCon(deltaGrano))}.
      </>
    ) : (
      <>
        Sin tu dato se usa la temperatura de la zona ({fisica.tempAmbienteGrados} °C). Si tu grano está{" "}
        {RANGO_RAZONABLE.granoC} °C más frío o más caliente, el macerado se corre ±
        {Math.abs(desvioCon(RANGO_RAZONABLE.granoC)).toFixed(1)} °C: {veredicto(desvioCon(RANGO_RAZONABLE.granoC))}.
      </>
    );

  const balance = (
    <table className="th-tabla">
      <tbody>
        <tr>
          <td>Agua de empaste</td>
          <td>{agua.aguaEmpasteLitros} L</td>
        </tr>
        <tr>
          <td>− Se queda en el grano ({receta.absorcionGranoLkg} L/kg)</td>
          <td>−{agua.absorcionGranoLitros} L</td>
        </tr>
        <tr>
          <td>− Fondo del macerador</td>
          <td>−{receta.espacioMuertoLitros} L</td>
        </tr>
        <tr data-total>
          <td>= Primer mosto</td>
          <td>{agua.primerMostoLitros} L</td>
        </tr>
        {!sinLavado && (
          <tr>
            <td>+ Agua de lavado</td>
            <td>{agua.aguaLavadoLitros} L</td>
          </tr>
        )}
        <tr data-total>
          <td>= En olla antes de hervir</td>
          <td>{agua.volumenPreHervorLitros} L</td>
        </tr>
        <tr>
          <td>
            − Evaporación ({receta.tasaEvaporacionBaseLh} L/h × {receta.tiempoHervorMin} min)
          </td>
          <td>−{agua.evaporacionRealLitros} L</td>
        </tr>
        <tr>
          <td>− Contracción al enfriar (4 %)</td>
          <td>−{agua.contraccionEnfriamientoLitros} L</td>
        </tr>
        <tr>
          <td>− Trub y fondo de olla</td>
          <td>−{receta.perdidaTrubLitros} L</td>
        </tr>
        <tr data-total>
          <td>= Al fermentador</td>
          <td>{receta.volumenFinalLitros} L</td>
        </tr>
      </tbody>
    </table>
  );
  const notaBalance = (
    <p className="th-ayuda">
      El empaste (agua + grano) ocupa ~{agua.volumenEmpasteLitros} L: confirma que cabe en el
      macerador. Los litros de olla son en caliente y el agua se mide fría; si tus volúmenes no
      cuadran, ajusta la absorción con lo que mides.
    </p>
  );

  // Receta en blanco: sin grano no hay agua ni temperatura que calcular
  if (!pro && agua.pesoTotalGranoKg <= 0) {
    return (
      <section aria-labelledby="titulo-termodinamica-agua" className="th-papel th-hoja p-4 md:p-5">
        <h2 id="titulo-termodinamica-agua" className="th-titulo-seccion">
          <Thermometer className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          {pro ? "Macerado y agua" : "Día de cocción"}
        </h2>
        <p className="th-ayuda mt-2">
          Agrega las maltas en «Receta» y aquí aparecen los litros de agua y a cuántos grados calentarla.
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="titulo-termodinamica-agua" className="th-papel th-hoja p-4 md:p-5">
      <h2 id="titulo-termodinamica-agua" className="th-titulo-seccion">
        <Thermometer className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        {pro ? "Macerado y agua" : "Día de cocción"}
      </h2>

      {/* El número del día: a cuánto calentar el agua */}
      <div className="th-faja mt-3" data-estado={strikeImposible ? "imposible" : undefined}>
        <div>
          <div className="text-sm font-semibold opacity-85">Calienta el agua de empaste a</div>
          {strikeImposible ? (
            <div className="text-2xl font-extrabold leading-tight">
              Imposible: el agua hierve a {fisica.puntoEbullicionC.toFixed(1)} °C
            </div>
          ) : (
            <div className="text-4xl font-extrabold tabular-nums">
              {agua.tempStrikeWaterC.toFixed(1)} °C
            </div>
          )}
          <div className="text-sm opacity-85 tabular-nums">
            {agua.aguaEmpasteLitros} L para {agua.pesoTotalGranoKg} kg de grano a{" "}
            {agua.tempGranoC.toFixed(1)} °C
            {strikeImposible
              ? ` · la cuenta pide ${agua.tempStrikeWaterC.toFixed(1)} °C`
              : agua.ajusteEquipoC > 0 && ` · incluye +${agua.ajusteEquipoC} °C por macerador frío`}
          </div>
        </div>
        <Flame className="w-8 h-8 shrink-0" aria-hidden="true" />
      </div>

      {strikeImposible && (
        <div role="alert" className="th-aviso mt-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span className="flex-1">
            {culpaMacerador
              ? `El macerador de ${masaActual} kg entra frío y roba +${agua.ajusteEquipoC} °C a ${agua.aguaEmpasteLitros} L de agua. ¿Es la masa de tu macerador? Pon la real o caliéntalo antes.`
              : "Con tan poca agua por kilo de grano no se alcanza el macerado. Sube la relación agua/grano."}
          </span>
          {culpaMacerador && (
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                className="th-btn-secundario"
                onClick={() => alCambiarReceta({ maceradorPrecalentado: true })}
              >
                Entra precalentado
              </button>
              {masaTipica > 0 && masaTipica < masaActual && (
                <button
                  type="button"
                  className="th-btn-secundario"
                  onClick={() => alCambiarReceta({ masaMaceradorKg: masaTipica })}
                >
                  Usar {masaTipica} kg
                </button>
              )}
            </span>
          )}
        </div>
      )}
      {agua.alertaEbullicionStrike && !strikeImposible && (
        <div role="alert" className="th-aviso mt-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span>
            Esa temperatura roza el punto de ebullición local ({fisica.puntoEbullicionC.toFixed(1)} °C). Sube la
            relación agua/grano o precalienta el macerador.
          </span>
        </div>
      )}
      {agua.sobranteSinLavadoLitros > 0 && (
        <div role="alert" className="th-aviso mt-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span>
            Con esa relación sale más mosto del que cabe en el hervor: sobran{" "}
            {agua.sobranteSinLavadoLitros} L y no hay lavado. Baja la relación agua/grano o pasa a
            «Sin lavado».
          </span>
        </div>
      )}

      {sinLavado && agua.relacionEfectivaLkg > RELACION_EMPASTE_AVISO_LKG && (
        <div role="alert" className="th-aviso mt-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span>
            Sin lavado el empaste queda a {agua.relacionEfectivaLkg} L/kg, muy diluido: el pH sube y la
            conversión es más lenta. Mide el pH y alarga el macerado; confirma que caben{" "}
            {agua.volumenEmpasteLitros} L en el macerador.
          </span>
        </div>
      )}

      {/* Modo de macerado (en Sencillo va con los datos de la receta) */}
      {pro && (
      <div className="mt-4">
        <div className="th-etiqueta">Lavado del grano</div>
        <div className="mt-1 grid grid-cols-2 gap-2 max-w-xl">
          <button
            type="button"
            aria-pressed={!sinLavado}
            onClick={() => alCambiarReceta(cambioDeMetodo(receta, "lavado"))}
            className="th-btn-secundario flex-col gap-0 py-1 leading-tight"
          >
            <span>Con lavado</span>
            <span className="text-xs font-normal">Empaste + agua de lavado</span>
          </button>
          <button
            type="button"
            aria-pressed={sinLavado}
            onClick={() => alCambiarReceta(cambioDeMetodo(receta, "sin-lavado"))}
            className="th-btn-secundario flex-col gap-0 py-1 leading-tight"
          >
            <span>Sin lavado</span>
            <span className="text-xs font-normal">BIAB o volumen completo</span>
          </button>
        </div>
        {sinLavado && receta.absorcionGranoLkg > ABSORCION_BIAB_LKG + 0.1 && (
          <p className="th-ayuda">
            Con bolsa escurrida el grano retiene ~{ABSORCION_BIAB_LKG} L/kg (hoy: {receta.absorcionGranoLkg}).{" "}
            <button
              type="button"
              className="font-bold underline"
              onClick={() => alCambiarReceta({ absorcionGranoLkg: ABSORCION_BIAB_LKG })}
            >
              Usar {ABSORCION_BIAB_LKG} L/kg
            </button>
          </p>
        )}
      </div>
      )}

      {/* Entradas: solo Pro (Sencillo usa la temperatura de macerado de la receta, 66 °C por defecto) */}
      {pro && (
      <>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <CampoConEtiqueta etiqueta="Temperatura de macerado">
          <CampoNumero
            id="input-temp-mash"
            etiqueta="Temperatura de macerado"
            valor={receta.tempMaceracionObjetivoC}
            alCambiar={(v) => alCambiarReceta({ tempMaceracionObjetivoC: v })}
            min={55}
            max={76}
            pasoBoton={0.5}
            decimales={1}
            unidad="°C"
          />
          <div className="mt-1.5 flex gap-1.5">
            {ATAJOS_MACERACION.map((atajo) => (
              <button
                key={atajo.temp}
                type="button"
                aria-pressed={Math.abs(receta.tempMaceracionObjetivoC - atajo.temp) < 0.2}
                onClick={() => alCambiarReceta({ tempMaceracionObjetivoC: atajo.temp })}
                className="th-btn-secundario flex-1 flex-col gap-0 px-1 py-1 min-h-[44px] leading-tight"
              >
                <span className="tabular-nums">{atajo.nombre}</span>
                <span className="text-xs font-normal">{atajo.nota}</span>
              </button>
            ))}
          </div>
        </CampoConEtiqueta>

        {sinLavado ? (
          <div className="th-dato">
            <div className="th-dato-etiqueta">Agua por kilo de grano</div>
            <div className="th-dato-valor">{agua.relacionEfectivaLkg.toFixed(1)} L/kg</div>
            <div className="th-dato-nota">Sale del volumen: todo el agua va al empaste</div>
          </div>
        ) : (
          <CampoConEtiqueta etiqueta="Agua por kilo de grano">
            <CampoNumero
              id="input-relacion-empaste"
              etiqueta="Relación agua/grano"
              valor={receta.relacionEmpasteLkg}
              alCambiar={(v) => alCambiarReceta({ relacionEmpasteLkg: v })}
              min={1.8}
              max={6}
              pasoBoton={0.1}
              decimales={1}
              unidad="L/kg"
            />
          </CampoConEtiqueta>
        )}

        <CampoConEtiqueta etiqueta="Tiempo de hervor">
          <CampoNumero
            id="input-tiempo-hervor"
            etiqueta="Tiempo de hervor"
            valor={receta.tiempoHervorMin}
            alCambiar={(v) => alCambiarReceta({ tiempoHervorMin: v })}
            min={15}
            max={180}
            pasoBoton={5}
            decimales={0}
            unidad="min"
          />
        </CampoConEtiqueta>
      </div>
      {/* La temperatura del grano mueve el macerado menos de 1 °C (lib/brewing/afinar.ts): Laboratorio */}
      {lab ? (
        <BloqueAfinar id="grano" titulo="Temperatura del grano" efecto={efectoGrano}>
          <CampoConEtiqueta etiqueta="Temperatura del grano" className="max-w-xs">
            <CampoNumero
              id="input-temp-grano"
              etiqueta="Temperatura del grano"
              valor={agua.tempGranoC}
              alCambiar={(v) => alCambiarReceta({ tempGranoPersonalizadaC: v })}
              min={2}
              max={40}
              pasoBoton={1}
              decimales={1}
              unidad="°C"
            />
            {receta.tempGranoPersonalizadaC !== null && (
              <button
                type="button"
                onClick={() => alCambiarReceta({ tempGranoPersonalizadaC: null })}
                className="mt-1 min-h-[44px] text-sm underline font-semibold inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Usar la de la zona ({fisica.tempAmbienteGrados} °C)
              </button>
            )}
          </CampoConEtiqueta>
        </BloqueAfinar>
      ) : (
        <p className="th-ayuda" data-grano-supuesto>
          Calculado con el grano a {agua.tempGranoC} °C (
          {receta.tempGranoPersonalizadaC !== null ? "lo pusiste en Laboratorio" : "la temperatura de la zona"}). Se afina en
          Laboratorio.
        </p>
      )}
      </>
      )}

      {/* Resultados clave */}
      <div className={`mt-4 grid grid-cols-2 gap-2 ${pro ? "lg:grid-cols-4" : ""}`}>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Agua de empaste</div>
          <div className="th-dato-valor">{agua.aguaEmpasteLitros} L</div>
          <div className="th-dato-nota">
            {strikeImposible ? "a una temperatura imposible" : `a ${agua.tempStrikeWaterC.toFixed(1)} °C`}
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Agua de lavado</div>
          <div className="th-dato-valor">{sinLavado ? "Sin lavado" : `${agua.aguaLavadoLitros} L`}</div>
          <div className="th-dato-nota">{sinLavado ? `${agua.aguaTotalLitros} L en total` : "a 76.0 °C"}</div>
        </div>
        {pro && (
        <>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Antes de hervir</div>
          <div className="th-dato-valor">{agua.volumenPreHervorLitros} L</div>
          <div className="th-dato-nota">
            densidad {metricas.densidadPreHervor.toFixed(3)}
            {metricas.puntosAzucaresOlla > 0 && " (solo grano)"}
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Al fermentador</div>
          <div className="th-dato-valor">{receta.volumenFinalLitros} L</div>
          <div className="th-dato-nota">densidad {metricas.og.toFixed(3)}</div>
        </div>
        </>
        )}
      </div>

      {pro ? (
        <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <h3 className="th-titulo-seccion text-lg mb-1">Balance de agua</h3>
            {balance}
            {notaBalance}
          </div>

          <div>
            <h3 className="th-titulo-seccion text-lg mb-1">Perfil de equipo</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label htmlFor="select-equipo-mash" className="th-etiqueta block">
                  Macerador
                </label>
                <select
                  id="select-equipo-mash"
                  value={receta.equipoMacerador}
                  onChange={(e) =>
                    alCambiarReceta({ equipoMacerador: e.target.value as TipoEquipoMacerador })
                  }
                  className="th-select"
                >
                  {EQUIPOS_MACERADOR.map((eq) => (
                    <option key={eq.id} value={eq.id}>
                      {eq.nombre}
                    </option>
                  ))}
                </select>
              </div>
              {robaCalor && (
                <>
                  <CampoConEtiqueta etiqueta="Masa del macerador">
                    <CampoNumero
                      etiqueta="Masa del macerador"
                      valor={receta.masaMaceradorKg ?? MASA_MACERADOR_DEFECTO_KG[receta.equipoMacerador]}
                      alCambiar={(v) => alCambiarReceta({ masaMaceradorKg: v })}
                      min={0}
                      max={3000}
                      decimales={1}
                      unidad="kg"
                    />
                  </CampoConEtiqueta>
                  <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer min-h-[44px] self-end">
                    <input
                      type="checkbox"
                      checked={Boolean(receta.maceradorPrecalentado)}
                      onChange={(e) => alCambiarReceta({ maceradorPrecalentado: e.target.checked })}
                      className="w-5 h-5 accent-[color:var(--th-texto-papel)]"
                    />
                    Entra precalentado
                  </label>
                </>
              )}
              <CampoConEtiqueta etiqueta="Evaporación medida">
                <CampoNumero
                  etiqueta="Evaporación medida"
                  valor={receta.tasaEvaporacionBaseLh}
                  alCambiar={(v) => alCambiarReceta({ tasaEvaporacionBaseLh: v })}
                  min={0}
                  max={200}
                  decimales={1}
                  unidad="L/h"
                />
              </CampoConEtiqueta>
              <CampoConEtiqueta etiqueta="Trub y fondo de olla">
                <CampoNumero
                  etiqueta="Trub y fondo de olla"
                  valor={receta.perdidaTrubLitros}
                  alCambiar={(v) => alCambiarReceta({ perdidaTrubLitros: v })}
                  min={0}
                  max={500}
                  decimales={1}
                  unidad="L"
                />
              </CampoConEtiqueta>
              <CampoConEtiqueta etiqueta="Absorción del grano">
                <CampoNumero
                  etiqueta="Absorción del grano"
                  valor={receta.absorcionGranoLkg}
                  alCambiar={(v) => alCambiarReceta({ absorcionGranoLkg: v })}
                  min={0.4}
                  max={1.6}
                  decimales={2}
                  unidad="L/kg"
                />
              </CampoConEtiqueta>
              <CampoConEtiqueta etiqueta="Fondo del macerador">
                <CampoNumero
                  etiqueta="Fondo del macerador"
                  valor={receta.espacioMuertoLitros}
                  alCambiar={(v) => alCambiarReceta({ espacioMuertoLitros: v })}
                  min={0}
                  max={200}
                  decimales={1}
                  unidad="L"
                />
              </CampoConEtiqueta>
            </div>
            <p className="th-ayuda">
              La evaporación es la que mides en tu olla; no se corrige por altitud.
              {robaCalor &&
                ` El macerador absorbe ${agua.capacidadMaceradorKcalC} kcal/°C (acero 0.12 y plástico 0.4 kcal/kg·°C): en planta, pon la masa real del tanque.`}
            </p>
          </div>
        </div>
      ) : (
        <p className="th-ayuda mt-2">
          Para macerar a {receta.tempMaceracionObjetivoC} °C durante una hora. La temperatura de macerado, el
          agua por kilo y el balance completo se ajustan en Planta.
        </p>
      )}
    </section>
  );
}
