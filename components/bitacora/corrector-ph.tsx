"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Droplets, RotateCcw } from "lucide-react";
import type { ResultadoMetricasReceta, ResultadoTermodinamicaAgua } from "@/lib/brewing/calculos";
import { aguaDeLoteDe } from "@/lib/brewing/ajuste-agua";
import { ajustesPlantaDe } from "@/lib/brewing/ajustes-planta";
import {
  ACIDOS,
  ACIDOS_CONCENTRADOS,
  PH_EMPASTE_SANO_MAX,
  PH_EMPASTE_SANO_MIN,
  acidezDelGrano,
  cantidadDeAcido,
  corregirPhMedido,
  platoDeDensidad,
  type ContextoPh,
  type IdAcido,
} from "@/lib/brewing/ph";
import { fmtDosis } from "@/lib/brewing/dia-olla";
import { CLAVE_CORRECTOR_PH } from "@/lib/receta-propia";
import type { RecetaCervecera } from "@/lib/brewing/types";
import { esPlanta, type ModoBitacora } from "./niveles";
import { CampoConEtiqueta, CampoNumero, QueEs } from "./campo-numero";

interface PropsCorrectorPh {
  receta: RecetaCervecera;
  agua: ResultadoTermodinamicaAgua;
  metricas: ResultadoMetricasReceta;
  modo: ModoBitacora;
}

/** Lo que el cervecero escribe. null = tomarlo de la receta activa. */
interface EstadoCorrector {
  contexto: ContextoPh;
  acidoId: IdAcido | null;
  phMedido: Record<ContextoPh, number>;
  phObjetivo: Record<ContextoPh, number>;
  tempMuestraC: number;
  /** Receta a la que pertenecen los kilos, litros, densidad y alcalinidad fijados. */
  recetaId: string | null;
  kgGrano: number | null;
  litros: Record<"mosto" | "agua", number | null>;
  platoMosto: number | null;
  alcalinidadPpm: number | null;
}

const ESTADO_INICIAL: EstadoCorrector = {
  contexto: "empaste",
  acidoId: null,
  phMedido: { empaste: 5.5, mosto: 5.5, agua: 7.2 },
  phObjetivo: { empaste: 5.3, mosto: 5.2, agua: 5.6 },
  tempMuestraC: 25,
  recetaId: null,
  kgGrano: null,
  litros: { mosto: null, agua: null },
  platoMosto: null,
  alcalinidadPpm: null,
};

const FIJADOS_VACIOS = {
  kgGrano: null,
  litros: { mosto: null, agua: null },
  platoMosto: null,
  alcalinidadPpm: null,
} satisfies Partial<EstadoCorrector>;

const CONTEXTOS: readonly { id: ContextoPh; nombre: string; ayuda: string }[] = [
  {
    id: "empaste",
    nombre: "Empaste",
    ayuda: `Macerado con el grano. Rango sano ${PH_EMPASTE_SANO_MIN}–${PH_EMPASTE_SANO_MAX} (medido en frío); lo usual es buscar 5.3.`,
  },
  { id: "mosto", nombre: "Mosto", ayuda: "Ya sin grano, antes o al final del hervor. Meta usual 5.0–5.2 al final." },
  { id: "agua", nombre: "Agua de lavado", ayuda: "Agua sola. Meta usual 5.5–6.0 para no extraer taninos." },
];

/** Número finito dentro de [min, max]; si no, el valor por defecto. */
function numero(v: unknown, min: number, max: number, defecto: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : defecto;
}
function numeroONulo(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
}
function objeto(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/**
 * Valida campo por campo lo guardado (versiones viejas, archivos dañados, cambios de esquema):
 * lo que no sirve se reemplaza por el valor por defecto, nunca tumba la app.
 */
export function normalizarEstadoCorrector(crudo: unknown): EstadoCorrector {
  const g = objeto(crudo);
  const contexto = CONTEXTOS.some((c) => c.id === g.contexto) ? (g.contexto as ContextoPh) : ESTADO_INICIAL.contexto;
  const acidoId = ACIDOS.some((a) => a.id === g.acidoId) ? (g.acidoId as IdAcido) : null;
  const porContexto = (v: unknown, defecto: Record<ContextoPh, number>) => {
    const o = objeto(v);
    return {
      empaste: numero(o.empaste, 0, 14, defecto.empaste),
      mosto: numero(o.mosto, 0, 14, defecto.mosto),
      agua: numero(o.agua, 0, 14, defecto.agua),
    };
  };
  const litros = objeto(g.litros);
  return {
    contexto,
    acidoId,
    phMedido: porContexto(g.phMedido, ESTADO_INICIAL.phMedido),
    phObjetivo: porContexto(g.phObjetivo, ESTADO_INICIAL.phObjetivo),
    tempMuestraC: numero(g.tempMuestraC, 0, 100, ESTADO_INICIAL.tempMuestraC),
    recetaId: typeof g.recetaId === "string" ? g.recetaId : null,
    kgGrano: numeroONulo(g.kgGrano, 0, 5000),
    litros: { mosto: numeroONulo(litros.mosto, 0, 50000), agua: numeroONulo(litros.agua, 0, 50000) },
    platoMosto: numeroONulo(g.platoMosto, 0, 40),
    alcalinidadPpm: numeroONulo(g.alcalinidadPpm, 0, 1000),
  };
}

function leerEstado(): EstadoCorrector {
  try {
    const raw = window.localStorage.getItem(CLAVE_CORRECTOR_PH);
    if (!raw) return ESTADO_INICIAL;
    return normalizarEstadoCorrector(JSON.parse(raw));
  } catch {
    return ESTADO_INICIAL;
  }
}

/** Misma regla de decimales que la pestaña Agua y el día de olla (antes: 2 decimales hasta 10 ml). */
const fmt = fmtDosis;

export function CorrectorPh({ receta, agua, metricas, modo }: PropsCorrectorPh) {
  const pro = esPlanta(modo);
  const [estado, setEstado] = useState<EstadoCorrector>(leerEstado);

  // Los kilos, litros, densidad y alcalinidad fijados son de una receta: en otra se toman de la receta
  const propios = estado.recetaId === receta.id;
  const fijados = propios ? estado : { ...estado, ...FIJADOS_VACIOS };

  const cambiar = (parcial: Partial<EstadoCorrector>) => {
    const nuevo = { ...fijados, ...parcial, recetaId: receta.id };
    setEstado(nuevo);
    try {
      window.localStorage.setItem(CLAVE_CORRECTOR_PH, JSON.stringify(nuevo));
    } catch {
      // Sin almacenamiento: sigue en memoria
    }
  };

  const planta = ajustesPlantaDe(receta);
  // Lote 4: la alcalinidad es la del agua del lote (tu agua con su ósmosis)
  const origen = aguaDeLoteDe(receta);
  const acidez = acidezDelGrano(receta.fermentables);
  const { contexto } = estado;

  // Valores de la receta como punto de partida
  const kgReceta = agua.pesoTotalGranoKg;
  const litrosReceta = contexto === "agua" ? agua.aguaLavadoLitros : agua.volumenPreHervorLitros;
  const platoReceta = Number(platoDeDensidad(metricas.densidadPreHervor).toFixed(1));
  const alcalinidadReceta = Math.round((origen.hco3 * 50) / 61.02);

  const kgGrano = fijados.kgGrano ?? kgReceta;
  const litrosFijados = contexto === "empaste" ? null : fijados.litros[contexto];
  const litros = litrosFijados ?? litrosReceta;
  const platoMosto = fijados.platoMosto ?? platoReceta;
  const alcalinidadPpm = fijados.alcalinidadPpm ?? alcalinidadReceta;
  const acidoId = estado.acidoId ?? planta.acidoId;
  const phMedido = estado.phMedido[contexto];
  const phObjetivo = estado.phObjetivo[contexto];

  const r = corregirPhMedido({
    contexto,
    phMedido,
    phObjetivo,
    tempMuestraC: estado.tempMuestraC,
    acidoId,
    kgGrano,
    tamponKgPh: acidez.tamponMedioMeqKgPh,
    litros,
    platoMosto,
    alcalinidadPpmCaCO3: alcalinidadPpm,
  });

  const usaReceta =
    fijados.kgGrano === null &&
    fijados.litros.mosto === null &&
    fijados.litros.agua === null &&
    fijados.platoMosto === null &&
    fijados.alcalinidadPpm === null;

  const hayDosis = r.direccion === "bajar" || r.direccion === "subir";
  const ayudaContexto = CONTEXTOS.find((c) => c.id === contexto)?.ayuda ?? "";
  // Resultado para el lector de pantalla: se dice con calma (800 ms después del último cambio)
  const textoResultado =
    r.direccion === "bajar"
      ? `Echa ${fmt(r.cantidad)} ${r.acido.unidad} de ${r.acido.nombre.toLowerCase()}.`
      : r.direccion === "subir"
        ? `Echa ${r.bicarbonatoGramos} g de bicarbonato de sodio.`
        : r.direccion === "en-rango" || r.direccion === "sin-alcalinidad"
          ? "No hace falta corregir."
          : (r.mensaje ?? "");
  const regionResultado = useRef<HTMLDivElement | null>(null);
  const primeraVez = useRef(true);
  useEffect(() => {
    if (primeraVez.current) {
      primeraVez.current = false;
      return;
    }
    const id = window.setTimeout(() => {
      if (regionResultado.current) regionResultado.current.textContent = textoResultado;
    }, 800);
    return () => window.clearTimeout(id);
  }, [textoResultado]);
  const concentrado = ACIDOS_CONCENTRADOS.has(r.acido.id);

  return (
    <section aria-labelledby="titulo-corrector-ph" className="th-papel th-hoja p-4 md:p-5">
      <h2 id="titulo-corrector-ph" className="th-titulo-seccion">
        <Droplets className="w-5 h-5 text-[color:var(--th-tinta-verde)]" aria-hidden />
        <span className="th-solo-pantalla">Corregir un pH medido</span>
        <span className="th-solo-impresion">pH del empaste</span>
      </h2>
      <div ref={regionResultado} className="sr-only" aria-live="polite" aria-atomic="true" />
      <p className="th-ayuda mt-1 th-solo-pantalla">
        Mediste y no te dio: escribe el pH que leíste y el que buscas, y te dice cuánto ácido echar.
      </p>

      <div className="th-solo-pantalla">
      <div className="mt-3 th-segmento" role="group" aria-label="Qué mediste">
        {CONTEXTOS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={contexto === c.id}
            onClick={() => cambiar({ contexto: c.id })}
          >
            {c.nombre}
          </button>
        ))}
      </div>
      <p className="th-ayuda">{ayudaContexto}</p>

      <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <CampoConEtiqueta etiqueta="pH medido">
          <CampoNumero
            id="input-ph-medido"
            etiqueta="pH medido"
            valor={phMedido}
            alCambiar={(v) => cambiar({ phMedido: { ...estado.phMedido, [contexto]: v } })}
            min={0}
            max={14}
            pasoBoton={0.05}
            decimales={2}
          />
        </CampoConEtiqueta>
        <CampoConEtiqueta etiqueta="pH que buscas">
          <CampoNumero
            id="input-ph-objetivo"
            etiqueta="pH que buscas"
            valor={phObjetivo}
            alCambiar={(v) => cambiar({ phObjetivo: { ...estado.phObjetivo, [contexto]: v } })}
            min={0}
            max={14}
            pasoBoton={0.05}
            decimales={2}
          />
        </CampoConEtiqueta>

        {contexto === "empaste" ? (
          <CampoConEtiqueta etiqueta="Grano en el macerador">
            <CampoNumero
              id="input-ph-kg"
              etiqueta="Kilos de grano en el macerador"
              valor={kgGrano}
              alCambiar={(v) => cambiar({ kgGrano: v })}
              min={0}
              max={5000}
              decimales={1}
              unidad="kg"
            />
          </CampoConEtiqueta>
        ) : (
          <CampoConEtiqueta etiqueta={contexto === "agua" ? "Litros de agua" : "Litros de mosto"}>
            <CampoNumero
              id="input-ph-litros"
              etiqueta={contexto === "agua" ? "Litros de agua" : "Litros de mosto"}
              valor={litros}
              alCambiar={(v) => cambiar({ litros: { ...fijados.litros, [contexto]: v } })}
              min={0}
              max={50000}
              decimales={1}
              unidad="L"
            />
          </CampoConEtiqueta>
        )}

        {contexto === "mosto" && (
          <CampoConEtiqueta etiqueta="Densidad del mosto" ayuda="En grados Plato (°P), casi igual a los °Brix del refractómetro. 12 °P ≈ 1.048">
            <CampoNumero
              id="input-ph-plato"
              etiqueta="Densidad del mosto en grados Plato"
              valor={platoMosto}
              alCambiar={(v) => cambiar({ platoMosto: v })}
              min={2}
              max={35}
              decimales={1}
              unidad="°P"
            />
          </CampoConEtiqueta>
        )}
        {contexto === "agua" && (
          <CampoConEtiqueta etiqueta="Alcalinidad del agua" ayuda={`Del reporte, como CaCO₃ (${origen.nombre})`}>
            <CampoNumero
              id="input-ph-alcalinidad"
              etiqueta="Alcalinidad del agua en ppm como CaCO3"
              valor={alcalinidadPpm}
              alCambiar={(v) => cambiar({ alcalinidadPpm: v })}
              min={0}
              max={1000}
              decimales={0}
              unidad="ppm"
            />
          </CampoConEtiqueta>
        )}
        {contexto === "empaste" && (
          <CampoConEtiqueta etiqueta="Temperatura de la muestra">
            <CampoNumero
              id="input-ph-temp"
              etiqueta="Temperatura de la muestra"
              valor={estado.tempMuestraC}
              alCambiar={(v) => cambiar({ tempMuestraC: v })}
              min={5}
              max={80}
              decimales={0}
              unidad="°C"
            />
          </CampoConEtiqueta>
        )}
      </div>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="select-acido-corrector" className="th-etiqueta block">
            Ácido que vas a usar
          </label>
          <select
            id="select-acido-corrector"
            value={acidoId}
            onChange={(e) => cambiar({ acidoId: e.target.value as IdAcido })}
            className="th-select"
          >
            {ACIDOS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </select>
        </div>
        {contexto === "mosto" && (
          <CampoConEtiqueta etiqueta="Temperatura de la muestra">
            <CampoNumero
              id="input-ph-temp-mosto"
              etiqueta="Temperatura de la muestra"
              valor={estado.tempMuestraC}
              alCambiar={(v) => cambiar({ tempMuestraC: v })}
              min={5}
              max={80}
              decimales={0}
              unidad="°C"
            />
          </CampoConEtiqueta>
        )}
      </div>

      {!usaReceta && (
        <button
          type="button"
          onClick={() => cambiar(FIJADOS_VACIOS)}
          className="mt-2 min-h-[44px] text-sm underline font-semibold inline-flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Tomar kilos, litros y densidad de la receta
        </button>
      )}

      {/* Resultado */}
      {r.direccion === "bajar" && (
        <>
          <div className="th-faja mt-4">
            <div>
              <div className="text-sm font-semibold opacity-85">
                Para bajar de {r.phMedidoA25C.toFixed(2)} a {phObjetivo.toFixed(2)} echa
              </div>
              <div className="text-4xl font-extrabold tabular-nums">
                {fmt(r.cantidad)} {r.acido.unidad}
              </div>
              <div className="text-sm opacity-85">
                de {r.acido.nombre.toLowerCase()} · primero {fmt(r.cantidadPrimeraTanda)} {r.acido.unidad}, mezcla
                5 minutos, vuelve a medir y completa
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
            {ACIDOS.filter((a) => a.id !== r.acido.id)
              .slice(0, pro ? 5 : 3)
              .map((a) => (
                <div key={a.id} className="th-dato">
                  <div className="th-dato-etiqueta">{a.nombre}</div>
                  <div className="th-dato-valor text-xl">
                    {fmt(cantidadDeAcido(a, r.meq, phObjetivo))} {a.unidad}
                  </div>
                </div>
              ))}
            {r.maltaAciduladaKg !== null && (
              <div className="th-dato">
                <div className="th-dato-etiqueta">O malta acidulada</div>
                <div className="th-dato-valor text-xl">{fmt(r.maltaAciduladaKg)} kg</div>
                <div className="th-dato-nota">para el próximo lote, molida con el resto del grano</div>
              </div>
            )}
          </div>
        </>
      )}

      {r.direccion === "subir" && (
        <div className="th-faja mt-4">
          <div>
            <div className="text-sm font-semibold opacity-85">
              Para subir de {r.phMedidoA25C.toFixed(2)} a {phObjetivo.toFixed(2)} echa
            </div>
            <div className="text-4xl font-extrabold tabular-nums">{r.bicarbonatoGramos} g</div>
            <div className="text-sm opacity-85">
              de bicarbonato de sodio, disuelto en un poco de agua · primero 2/3, mezcla y vuelve a medir
            </div>
          </div>
        </div>
      )}

      {(r.direccion === "en-rango" || r.direccion === "sin-alcalinidad") && (
        <div className="th-dato mt-4" data-estado="ok">
          <div className="th-dato-valor text-xl">No hace falta corregir</div>
          <div className="th-dato-nota">{r.mensaje}</div>
        </div>
      )}

      {(r.direccion === "revisar" || r.direccion === "sin-datos") && (
        <div className="th-dato mt-4" data-estado="alerta" role="status">
          <div className="th-dato-valor text-xl">
            {r.direccion === "revisar" ? "Revisa antes de echar nada" : "Faltan datos"}
          </div>
          <div className="th-dato-nota">{r.mensaje}</div>
        </div>
      )}

      {r.avisos.map((aviso) => (
        <div key={aviso} role="note" className="th-aviso mt-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span>{aviso}</span>
        </div>
      ))}

      <p className="th-ayuda">
        {contexto === "empaste" &&
          (pro
            ? `Se calcula con el tampón del grano: ~${Math.round(acidez.tamponMedioMeqKgPh)} mEq por kilo y por unidad de pH${hayDosis ? ` (${r.tamponTotal} mEq/pH en total)` : ""}. `
            : "Se calcula con lo que tu grano resiste al ácido (cuanto más grano, más ácido hace falta). ")}
        {contexto === "mosto" &&
          (pro
            ? `El mosto amortigua menos que el empaste${hayDosis ? `: ~${r.tamponTotal} mEq por unidad de pH en ${litros} L` : ""}. `
            : "El mosto sin grano resiste menos al ácido que el empaste: la dosis es menor. ")}
        {contexto === "agua" &&
          (pro
            ? `Neutraliza la alcalinidad del agua${hayDosis ? ` (${r.meq} mEq en total)` : ""}. Con agua de ósmosis no hace falta ácido. `
            : "Neutraliza la alcalinidad del agua (lo que la hace resistir al ácido). Con agua de ósmosis no hace falta ácido. ")}
        Mide siempre con la muestra a temperatura ambiente y el pH-metro calibrado.
        {concentrado &&
          " Ácido concentrado: guantes y gafas, y dilúyelo echando el ácido sobre agua, nunca al revés."}
      </p>
      {pro && (
        <QueEs termino="un mEq">
          Miliequivalente: una cantidad fija de acidez. 1 ml de ácido láctico al 88 % trae ~11.8 mEq. El «tampón» dice
          cuántos mEq hacen falta para mover el pH una unidad.
        </QueEs>
      )}
      </div>

      {/* En papel no se imprime el ejemplo del corrector (parecería una instrucción): se deja para anotar */}
      <div className="th-solo-impresion">
        <p className="text-sm">
          Mide el pH del empaste a los 10 minutos, con la muestra fría. Rango sano {PH_EMPASTE_SANO_MIN}–
          {PH_EMPASTE_SANO_MAX}. Si no da, calcula la dosis en la app con lo que mediste.
        </p>
        <p className="th-linea-anotar">
          pH medido: <span /> → ácido echado: <span /> {r.acido.unidad} de {r.acido.nombre.toLowerCase()} · pH final:{" "}
          <span />
        </p>
      </div>
    </section>
  );
}
