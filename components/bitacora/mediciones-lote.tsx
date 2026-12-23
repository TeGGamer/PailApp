"use client";

import { useEffect, useState } from "react";
import { Check, Gauge, RotateCcw, Trash2 } from "lucide-react";
import type { ResultadoMetricasReceta, ResultadoTermodinamicaAgua } from "@/lib/brewing/calculos";
import {
  diagnosticoCoccion,
  eficienciaAprendida,
  eficienciaDe,
  eficienciaValida,
  metodoDe,
  type CoccionRegistrada,
  type PuntoMedicion,
} from "@/lib/brewing/eficiencia";
import type { RecetaCervecera } from "@/lib/brewing/types";
import {
  anotarEnCoccion,
  borrarCoccion,
  camposDe,
  coccionesDeHoy,
  empezarCoccion,
  numeroEnSuDia,
  releerCampos,
  restaurarCoccion,
  turnoDeCampos,
  useCocciones,
  useVecesGuardado,
  vecesGuardado,
} from "@/lib/historial-cocciones";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";

const NOMBRE_METODO = { lavado: "con lavado", "sin-lavado": "sin lavado" } as const;

const NO_GUARDO = "El navegador no pudo guardar el cambio.";

/** Un aviso de `NO_GUARDO`: se olvida con el siguiente guardado que salga bien, no vuelve después. */
function useAvisoGuardar() {
  const guardados = useVecesGuardado();
  const [falloEn, setFalloEn] = useState<number | null>(null);
  return [falloEn === guardados, (ok: boolean) => setFalloEn(ok ? null : vecesGuardado())] as const;
}

const PUNTOS: readonly { punto: PuntoMedicion; titulo: string; dice: string; caliente: boolean; opcional?: boolean }[] = [
  { punto: "prehervor", titulo: "Antes de hervir", dice: "Eficiencia de macerado", caliente: true },
  { punto: "apagar", titulo: "Al apagar", dice: "Al apagar", caliente: true, opcional: true },
  { punto: "fermentador", titulo: "En el fermentador", dice: "Eficiencia a fermentador", caliente: false },
];

/** Una medición (litros y densidad) en un punto del día de olla. Se anota, se corrige o se quita. */
function FormPunto({
  receta,
  ogPlan,
  punto,
  titulo,
  dice,
  calienteDefecto,
  opcional,
  litrosEsperados,
  densidadEsperada,
  coccion,
}: {
  receta: RecetaCervecera;
  ogPlan: number;
  punto: PuntoMedicion;
  titulo: string;
  dice: string;
  calienteDefecto: boolean;
  opcional?: boolean;
  litrosEsperados: number;
  densidadEsperada: number;
  coccion: CoccionRegistrada | undefined;
}) {
  const previa = coccion?.[punto];
  const [campos, setCampos] = useState(() => camposDe(previa, calienteDefecto));
  const alDia = releerCampos(campos, previa, calienteDefecto);
  if (alDia !== campos) setCampos(alDia);
  const { litros, densidad, caliente } = alDia;
  const escribir = (cambio: Partial<typeof campos>) => setCampos((c) => ({ ...c, ...cambio }));
  const [sinGuardar, anotarGuardado] = useAvisoGuardar();
  const eficiencia = coccion ? eficienciaDe(coccion, punto) : null;
  const falta = litros === null && densidad === null ? "los litros y la densidad"
    : litros === null ? "los litros" : densidad === null ? "la densidad" : null;
  const anotar = () => {
    if (litros === null || densidad === null) return;
    anotarGuardado(anotarEnCoccion(receta, ogPlan, punto, coccion, { litros, densidad, caliente }));
  };
  const quitar = () => anotarGuardado(anotarEnCoccion(receta, ogPlan, punto, coccion, null));
  return (
    <div className="th-dato space-y-2" role="group" aria-label={titulo}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-bold">
          {titulo}
          {opcional && <span className="th-tenue font-normal text-sm"> (opcional)</span>}
        </h3>
        {eficiencia !== null && (
          <span className="text-sm font-extrabold tabular-nums">
            {dice}: {Math.round(eficiencia)} %
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <CampoConEtiqueta etiqueta="Litros" ayuda={`Esperado: ${litrosEsperados.toFixed(1).replace(".", ",")} L`}>
          <CampoNumero admiteVacio etiqueta={`Litros ${titulo.toLowerCase()}`} valor={litros} alCambiar={(v) => escribir({ litros: v })} min={1} max={5000} pasoBoton={0.5} decimales={1} unidad="L" />
        </CampoConEtiqueta>
        <CampoConEtiqueta etiqueta="Densidad" ayuda={`Esperado: ${densidadEsperada.toFixed(3)}`}>
          <CampoNumero admiteVacio etiqueta={`Densidad ${titulo.toLowerCase()}`} valor={densidad} alCambiar={(v) => escribir({ densidad: v })} min={1} max={1.2} pasoBoton={0.001} decimales={3} />
        </CampoConEtiqueta>
      </div>
      {punto !== "fermentador" && (
        <label className="flex items-center gap-2 text-sm min-h-[44px]">
          <input
            type="checkbox"
            className="w-5 h-5 shrink-0 accent-[color:var(--th-texto-papel)]"
            checked={caliente}
            onChange={(e) => escribir({ caliente: e.target.checked })}
          />
          Medí los litros en caliente (la app descuenta el 4 % que se encoge al enfriar)
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="th-btn-primario" onClick={anotar} disabled={falta !== null}>
          <Check className="w-4 h-4" aria-hidden /> {previa ? "Actualizar" : "Anotar"}
        </button>
        {previa && (
          <button type="button" className="th-btn-secundario" onClick={quitar}>
            Quitar
          </button>
        )}
      </div>
      {falta && <p className="th-ayuda">Falta escribir {falta}.</p>}
      {sinGuardar && <p className="text-sm font-bold text-[color:var(--th-acento-papel)]">{NO_GUARDO}</p>}
    </div>
  );
}

interface PropsMediciones {
  receta: RecetaCervecera;
  agua: ResultadoTermodinamicaAgua;
  metricas: ResultadoMetricasReceta;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

/**
 * Densidad y eficiencia del lote: tres puntos de medición, lo que dicen, tu eficiencia aprendida
 * de las cocciones guardadas y el historial (se puede borrar con «Deshacer»).
 */
export function MedicionesLote({ receta, agua, metricas, alCambiarReceta }: PropsMediciones) {
  const historial = useCocciones();
  const deEsteDia = coccionesDeHoy(historial, receta.id);
  // Para corregir una anterior; sin elegir, la actual.
  const [elegida, setElegida] = useState<string | null>(null);
  const actual = deEsteDia.at(-1);
  const coccion = deEsteDia.find((c) => c.id === elegida) ?? actual;
  const [campos, setCampos] = useState<{ id: string | undefined; turno: number }>({ id: coccion?.id, turno: 0 });
  if (campos.id !== coccion?.id) setCampos(turnoDeCampos(campos, coccion?.id));
  const metodo = metodoDe(receta);
  const aprendida = eficienciaAprendida(historial, metodo);
  const deHoy = coccion ? eficienciaValida(coccion) : null;
  const notas = coccion ? diagnosticoCoccion(coccion) : [];
  /** `falloEn`: el borrado o el «Deshacer» no se guardó (cuántos guardados iban). */
  const [borrada, setBorrada] = useState<{ coccion: CoccionRegistrada; falloEn: number | null } | null>(null);
  const guardados = useVecesGuardado();
  // «Empezar otra» con la memoria llena: se ve en pantalla, pero al recargar no está.
  const [falloOtra, anotarOtra] = useAvisoGuardar();

  // «Deshacer» dura 10 segundos; si algo no se pudo guardar, espera a que se reintente.
  useEffect(() => {
    if (!borrada || borrada.falloEn !== null) return;
    const id = window.setTimeout(() => setBorrada(null), 10_000);
    return () => window.clearTimeout(id);
  }, [borrada]);

  const esperados: Record<PuntoMedicion, { litros: number; densidad: number }> = {
    prehervor: { litros: agua.volumenPreHervorLitros, densidad: metricas.densidadPreHervor },
    apagar: { litros: agua.volumenEnOllaPostHervorLitros, densidad: metricas.og },
    fermentador: { litros: receta.volumenFinalLitros, densidad: metricas.og },
  };

  return (
    <section id="mediciones-lote" aria-labelledby="titulo-mediciones" className="th-papel th-hoja p-4 md:p-5 th-solo-pantalla">
      <details className="th-plegable" open={coccion !== undefined || undefined}>
        <summary className="min-h-[44px] flex items-center">
          <h2 id="titulo-mediciones" className="th-titulo-seccion">
            <Gauge className="w-5 h-5 text-[color:var(--th-tinta-verde)]" aria-hidden /> Densidad y eficiencia del lote
          </h2>
        </summary>
        <p className="th-ayuda">
          Mide litros y densidad (muestra fría) en estos puntos: la app calcula dónde se va el azúcar y aprende tu
          eficiencia. Con 3 cocciones ya es confiable.
        </p>

        {deEsteDia.length > 1 && coccion && (
          <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Cocciones de hoy">
            <strong className="text-sm">Cocción {numeroEnSuDia(historial, coccion)} de hoy</strong>
            {deEsteDia.map((c, i) => (
              <button
                key={c.id}
                type="button"
                className={c.id === coccion.id ? "th-btn-primario" : "th-btn-secundario"}
                aria-pressed={c.id === coccion.id}
                onClick={() => setElegida(c.id)}
              >
                Cocción {i + 1}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
          {PUNTOS.map((p) => (
            <FormPunto
              key={`${receta.id}-${campos.turno}-${p.punto}`}
              receta={receta}
              ogPlan={metricas.og}
              punto={p.punto}
              titulo={p.titulo}
              dice={p.dice}
              calienteDefecto={p.caliente}
              opcional={p.opcional}
              litrosEsperados={esperados[p.punto].litros}
              densidadEsperada={esperados[p.punto].densidad}
              coccion={coccion}
            />
          ))}
        </div>

        {actual && (actual.prehervor || actual.apagar || actual.fermentador) && (
          <button
            type="button"
            className="th-btn-secundario mt-3"
            onClick={() => {
              anotarOtra(empezarCoccion(receta, metricas.og));
              setElegida(null);
            }}
          >
            Empezar otra cocción
          </button>
        )}
        {falloOtra && (
          <p role="status" className="text-sm font-bold text-[color:var(--th-acento-papel)] mt-2">{NO_GUARDO}</p>
        )}

        {(notas.length > 0 || deHoy !== null) && (
          <div className="th-dato mt-3" aria-live="polite">
            <div className="th-dato-etiqueta">Lo que dice este lote</div>
            <ul className="text-sm mt-1 space-y-1 list-disc pl-5">
              {notas.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            {deHoy !== null && Math.round(deHoy) !== receta.eficienciaBrewhousePct && (
              <button
                type="button"
                className="th-btn-secundario mt-2"
                onClick={() => alCambiarReceta({ eficienciaBrewhousePct: Math.min(92, Math.max(45, Math.round(deHoy))) })}
              >
                Usar {Math.round(deHoy)} % en esta receta
              </button>
            )}
          </div>
        )}

        <div className="th-dato mt-3">
          <div className="th-dato-etiqueta">Tu eficiencia ({NOMBRE_METODO[metodo]})</div>
          {aprendida ? (
            <p className="text-sm mt-1">
              <strong className="text-lg tabular-nums">{aprendida.pct} %</strong>{" "}
              {aprendida.confiable ? "confiable" : "aproximada"}, de {aprendida.n} cocción{aprendida.n === 1 ? "" : "es"}. Las
              recetas nuevas arrancan con ella.
            </p>
          ) : (
            <p className="text-sm mt-1">
              Todavía no hay cocciones con el fermentador medido. Mientras tanto se usa {metodo === "lavado" ? 72 : 65} %, la base
              usual.
            </p>
          )}
        </div>

        {historial.length > 0 && (
          <details className="th-plegable mt-3">
            <summary className="font-bold min-h-[44px] flex items-center">Historial de cocciones ({historial.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {historial.map((c) => {
                const e = eficienciaValida(c);
                const numero = numeroEnSuDia(historial, c);
                return (
                  <li key={c.id} className="th-fila flex items-center gap-2">
                    <span className="flex-1 min-w-0 text-sm">
                      <strong>{c.fecha}</strong> · {c.recetaNombre}
                      {numero !== null && ` · cocción ${numero}`} · {NOMBRE_METODO[c.metodo]}
                      <span className="block th-tenue">
                        {e !== null ? `A fermentador: ${Math.round(e)} %` : "Sin el fermentador medido: no cuenta todavía"}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="th-btn-icono shrink-0"
                      aria-label={`Borrar la cocción${numero === null ? "" : ` ${numero}`} del ${c.fecha} (${c.recetaNombre})`}
                      onClick={() => {
                        setBorrada({ coccion: c, falloEn: borrarCoccion(c.id) ? null : vecesGuardado() });
                      }}
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
        {borrada && (borrada.falloEn === null || borrada.falloEn === guardados) && (
          <div role="status" className="th-aviso mt-3">
            <span className="flex-1">
              Se borró la cocción del {borrada.coccion.fecha} ({borrada.coccion.recetaNombre}).
              {borrada.falloEn !== null && <span className="block font-bold text-[color:var(--th-acento-papel)]">{NO_GUARDO}</span>}
            </span>
            <button
              type="button"
              className="th-btn-secundario shrink-0"
              onClick={() => {
                setBorrada(restaurarCoccion(borrada.coccion) ? null : { ...borrada, falloEn: vecesGuardado() });
              }}
            >
              <RotateCcw className="w-4 h-4" aria-hidden /> Deshacer
            </button>
          </div>
        )}
      </details>
    </section>
  );
}

/** Debajo del campo de eficiencia: qué poner si no la sabes y, si ya hay cocciones, la tuya. */
export function AyudaEficiencia({
  receta,
  alCambiarReceta,
}: {
  receta: RecetaCervecera;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}) {
  const historial = useCocciones();
  const aprendida = eficienciaAprendida(historial, metodoDe(receta));
  if (!aprendida) {
    return (
      <p className="th-ayuda">
        ¿No sabes tu eficiencia? Déjala así: la app la aprende cuando midas litros y densidad en el día de olla.
      </p>
    );
  }
  return (
    <p className="th-ayuda">
      Tu eficiencia: <strong>{aprendida.pct} %</strong> ({aprendida.confiable ? "confiable" : "aproximada"}, {aprendida.n}{" "}
      cocción{aprendida.n === 1 ? "" : "es"}).{" "}
      {aprendida.pct !== receta.eficienciaBrewhousePct && (
        <button
          type="button"
          className="font-bold underline min-h-[44px]"
          onClick={() => alCambiarReceta({ eficienciaBrewhousePct: Math.min(92, Math.max(45, aprendida.pct)) })}
        >
          Usarla aquí
        </button>
      )}
    </p>
  );
}
