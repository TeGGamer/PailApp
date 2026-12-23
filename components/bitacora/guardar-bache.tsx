"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Archive } from "lucide-react";
import { tieneIdFijo, type BacheLocal } from "@/lib/almacen-baches";
import { leerCerveceriaVisible } from "@/lib/almacen-cerveceria";
import { nuevoIdLocal } from "@/lib/almacen-insumos-propios";
import {
  coccionElegida, coccionesSinBache, fechaCorta, fraseYaHayUno, guardarBache, leerBachesVisibles, nombreBache,
  SIN_MEDICIONES, textoLitros, textoMedido, type Resultado,
} from "@/lib/baches-pantalla";
import type { ResultadoMetricasReceta } from "@/lib/brewing/calculos";
import type { RecetaCervecera } from "@/lib/brewing/types";
import type { BaseLocal } from "@/lib/db/base-local";
import { litrosAMl } from "@/lib/db/unidades";
import { hoyIso, numeroEnSuDia, obtenerCocciones, useCocciones } from "@/lib/historial-cocciones";
import { idDeCoccion } from "@/lib/receta-propia";
import { CampoConEtiqueta } from "./campo-numero";
import { useRegion } from "./region";

interface Props {
  receta: RecetaCervecera;
  metricas: ResultadoMetricasReceta;
  base: BaseLocal;
  /** Le da un id propio a la receta inicial o de ejemplo; null si no cupo (y no cambió nada). */
  alPrepararReceta: (recetaId: string) => RecetaCervecera | null;
  alAbrir: (localId: string, conFraseDosCocciones: boolean) => void;
}

interface Formulario {
  operacionId: string;
  recetaId: string;
  fecha: string;
  notas: string;
  coccionId: string | null;
  /** La que se veía al abrirlo; sin ninguna todavía, se guarda en la que haya. */
  cerveceria?: string;
}

const SIN_ESPACIO = "No hay espacio en el dispositivo: no se guardó nada.";

/** El formulario sigue aunque se cambie de pestaña (el componente se desmonta), con su mismo id. */
interface EnEspera {
  form: Formulario | null;
  guardando: boolean;
  guardado: { recetaId: string; bache: BacheLocal } | null;
}
const VACIO: EnEspera = { form: null, guardando: false, guardado: null };
let enEspera = VACIO;
const oyentes = new Set<() => void>();
const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
};
function poner(cambio: Partial<EnEspera>) {
  enEspera = { ...enEspera, ...cambio };
  oyentes.forEach((f) => f());
}

/** «Guardar como bache»: el día de olla pasa a la lista de baches de este equipo. */
export function GuardarBache({ receta, metricas, base, alPrepararReceta, alAbrir }: Props) {
  const { region } = useRegion();
  const historial = useCocciones();
  const { form, guardando, guardado } = useSyncExternalStore(suscribir, () => enEspera, () => VACIO);
  /** null: todavía no se han leído. */
  const [baches, setBaches] = useState<BacheLocal[] | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  /** «Fue al Bache #N»: se explica antes de abrirlo. */
  const [alMismo, setAlMismo] = useState<BacheLocal | null>(null);

  // Al volver con el formulario abierto, la lista se lee otra vez.
  useEffect(() => {
    if (!enEspera.form) return;
    let vivo = true;
    leerBachesVisibles(base).then(
      (lista) => { if (vivo) setBaches(lista); },
      () => { if (vivo) setBaches([]); }
    );
    return () => { vivo = false; };
  }, [base]);

  // Al cambiar de receta el formulario de la otra no se ve.
  const abierto = form?.recetaId === receta.id ? form : null;
  const opciones = coccionesSinBache(historial, baches ?? [], receta.id);
  const coccion = coccionElegida(opciones, abierto?.coccionId ?? null);
  const sinMedir = abierto?.coccionId === SIN_MEDICIONES;
  const hoy = hoyIso();

  const cerrar = () => {
    poner({ form: null });
    setResultado(null);
    setAlMismo(null);
  };

  const abrir = async () => {
    cerrar();
    setBaches(null);
    poner({
      guardado: null,
      form: { operacionId: nuevoIdLocal(), recetaId: receta.id, fecha: hoyIso(), notas: "", coccionId: null },
    });
    try {
      const cerveceria = (await leerCerveceriaVisible(base))?.clave;
      if (enEspera.form) poner({ form: { ...enEspera.form, cerveceria } });
      setBaches(await leerBachesVisibles(base));
    } catch {
      // Al guardar se vuelve a leer y se dice qué pasa.
      setBaches([]);
    }
  };

  const escribir = (cambio: Partial<Formulario>) => {
    if (enEspera.form) poner({ form: { ...enEspera.form, ...cambio } });
    // Lo que se preguntó era sobre lo de antes.
    setResultado(null);
    setAlMismo(null);
  };

  const guardar = async (vistos: readonly string[]) => {
    if (!abierto || enEspera.guardando) return;
    poner({ guardando: true });
    let actual = receta;
    let elegida = coccion;
    if (tieneIdFijo(receta.id)) {
      // Sin esperas en medio: la lista, las cocciones y los relojes cambian a la vez.
      const propia = alPrepararReceta(receta.id);
      if (!propia) {
        setResultado({ que: "error", motivo: SIN_ESPACIO, recargar: false });
        poner({ guardando: false });
        return;
      }
      const id = elegida && idDeCoccion(elegida.id, receta.id, propia.id);
      elegida = obtenerCocciones().find((c) => c.id === id);
      actual = propia;
      poner({ form: { ...abierto, recetaId: propia.id, coccionId: elegida?.id ?? (sinMedir ? SIN_MEDICIONES : null) } });
    }
    const r = await guardarBache(base, region.moneda, {
      operacionId: abierto.operacionId, receta: actual, metricas, coccion: elegida, fecha: abierto.fecha,
      hoy: hoyIso(), notas: abierto.notas, cerveceria: abierto.cerveceria, vistos,
    });
    if (r.que === "guardado") {
      // También con la pantalla cerrada: un formulario que quedara reusaría el id y el siguiente no se crearía.
      const elMismo = enEspera.form?.operacionId === abierto.operacionId;
      poner({ guardando: false, guardado: { recetaId: actual.id, bache: r.bache }, ...(elMismo && { form: null }) });
      setResultado(null);
      setAlMismo(null);
    } else {
      poner({ guardando: false });
      setResultado(r);
    }
  };

  const vistos = resultado?.que === "fermentador" || resultado?.que === "parecidos" ? resultado.vistos : [];

  return (
    <section aria-labelledby="titulo-guardar-bache" className="th-papel th-hoja p-4 md:p-5 th-solo-pantalla">
      <h2 id="titulo-guardar-bache" className="th-titulo-seccion">
        <Archive className="w-5 h-5 text-[color:var(--th-tinta-verde)]" aria-hidden /> Guardar como bache
      </h2>

      {guardado?.recetaId === receta.id && (
        <p role="status" className="mt-2 flex flex-wrap items-center gap-2 font-bold">
          Guardado: {nombreBache(guardado.bache)}
          <button type="button" className="th-btn-secundario" onClick={() => alAbrir(guardado.bache.localId, false)}>
            Ver
          </button>
        </p>
      )}

      {!abierto && (
        <>
          <p className="th-ayuda">Al terminar el día de olla: queda con su número, lo medido y los ingredientes de hoy.</p>
          <button type="button" className="th-btn-primario mt-2" onClick={() => void abrir()}>
            Guardar como bache
          </button>
        </>
      )}

      {abierto && !baches && <p className="th-ayuda">Leyendo tus baches…</p>}

      {abierto && baches && (
        <div className="mt-2 space-y-3">
          <p>
            <strong>{receta.nombre.trim() || "Sin nombre"}</strong> · {textoLitros(litrosAMl(receta.volumenFinalLitros))}
          </p>

          {opciones.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Qué cocción">
              {opciones.map((c) => {
                const n = numeroEnSuDia(historial, c);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={c.id === coccion?.id ? "th-btn-primario" : "th-btn-secundario"}
                    aria-pressed={c.id === coccion?.id}
                    onClick={() => escribir({ coccionId: c.id })}
                  >
                    {fechaCorta(c.fecha)}{n ? ` · cocción ${n}` : ""}
                  </button>
                );
              })}
              <button
                type="button"
                className={sinMedir ? "th-btn-primario" : "th-btn-secundario"}
                aria-pressed={sinMedir}
                onClick={() => escribir({ coccionId: SIN_MEDICIONES })}
              >
                Sin mediciones
              </button>
            </div>
          )}

          {coccion ? (
            <p>
              Fecha: <strong>{fechaCorta(coccion.fecha)}</strong>
              {coccion.fecha !== hoy && <span className="th-ayuda block">No es de hoy: se guarda la receta como está ahora.</span>}
            </p>
          ) : (
            <CampoConEtiqueta etiqueta="Fecha de cocción">
              <input
                type="date"
                aria-label="Fecha de cocción"
                className="th-input w-full max-w-[14rem]"
                value={abierto.fecha}
                max={hoy}
                onChange={(e) => escribir({ fecha: e.target.value })}
              />
            </CampoConEtiqueta>
          )}
          <p>Medido: {textoMedido(coccion)}</p>

          <CampoConEtiqueta etiqueta="Notas">
            <textarea
              aria-label="Notas del bache"
              className="th-input w-full min-h-[5rem] font-normal"
              rows={3}
              readOnly={guardando}
              value={abierto.notas}
              onChange={(e) => poner({ form: { ...abierto, notas: e.target.value } })}
            />
          </CampoConEtiqueta>

          {resultado?.que === "error" && (
            <div role="alert" className="th-aviso">
              <p>{resultado.motivo}</p>
              {resultado.recargar && (
                <button type="button" className="th-btn-secundario mt-2" onClick={() => window.location.reload()}>
                  Volver a cargar
                </button>
              )}
            </div>
          )}

          {resultado?.que === "ya_es" && (
            <div role="alert" className="th-aviso flex flex-wrap items-center gap-2">
              <span>Esta cocción ya es el {nombreBache(resultado.bache, false)}.</span>
              <button type="button" className="th-btn-secundario" onClick={() => alAbrir(resultado.bache.localId, false)}>
                Abrir
              </button>
            </div>
          )}

          {resultado?.que === "fermentador" && !alMismo && (
            <div role="alert" className="th-aviso">
              {resultado.baches.map((b) => (
                <p key={b.localId}>{fraseYaHayUno(b, historial, (c) => numeroEnSuDia(historial, c), hoy)}</p>
              ))}
              <p className="font-bold">¿Esta cocción fue a otro fermentador?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="th-btn-primario" disabled={guardando} onClick={() => void guardar(vistos)}>
                  Sí, es otro bache
                </button>
                {resultado.baches.map((b) => (
                  <button key={b.localId} type="button" className="th-btn-secundario" onClick={() => setAlMismo(b)}>
                    Fue al {nombreBache(b, false)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {resultado?.que === "fermentador" && alMismo && (
            <div role="alert" className="th-aviso">
              <p>Paila todavía no junta dos cocciones en un bache.</p>
              <p>Las mediciones de esta quedan en tu historial.</p>
              <p>Los ingredientes del {nombreBache(alMismo, false)} son los de una sola cocción.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="th-btn-primario"
                  onClick={() => {
                    alAbrir(alMismo.localId, true);
                    cerrar();
                  }}
                >
                  Abrir el {nombreBache(alMismo, false)} y anotarlo
                </button>
                <button type="button" className="th-btn-secundario" onClick={cerrar}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {resultado?.que === "parecidos" && (
            <div role="alert" className="th-aviso">
              <p className="font-bold">Hay baches parecidos:</p>
              <ul className="mt-1">
                {resultado.candidatos.map((b) => (
                  <li key={b.localId}>
                    {nombreBache(b)} · {b.nombreReceta} · {fechaCorta(b.fechaCoccion)} · {textoLitros(b.litrosPlanMl)}
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="th-btn-primario" disabled={guardando} onClick={() => void guardar(vistos)}>
                  Es otro bache
                </button>
                <button type="button" className="th-btn-secundario" onClick={cerrar}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {(!resultado || resultado.que === "error") && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="th-btn-primario" disabled={guardando} onClick={() => void guardar([])}>
                Guardar bache
              </button>
              <button type="button" className="th-btn-secundario" onClick={cerrar}>
                Cancelar
              </button>
            </div>
          )}
          {resultado?.que === "ya_es" && (
            <button type="button" className="th-btn-secundario" onClick={cerrar}>
              Cerrar
            </button>
          )}
        </div>
      )}
    </section>
  );
}
