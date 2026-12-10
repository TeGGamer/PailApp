"use client";

import { useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { buscarFermentables, buscarLupulos, type Resultado } from "@/lib/brewing/buscar-insumos";
import { LISTA_DISTRINES, PRECIOS_DISTRINES } from "@/lib/brewing/precios-distrines";
import type { CategoriaFermentable, InsumoFermentableCatalogo, InsumoLupuloCatalogo } from "@/lib/brewing/types";
import { dinero, usaPreciosCatalogo } from "@/lib/regiones/region";
import { useRegion } from "./region";

const NOMBRE_CATEGORIA: Record<CategoriaFermentable, string> = {
  base: "Base",
  caramelo: "Caramelo",
  tostada: "Tostada",
  adjunto: "Adjunto",
  azucar: "Azúcar (a la olla)",
};

type Insumo = InsumoFermentableCatalogo | InsumoLupuloCatalogo;

/**
 * Caja para agregar una malta o un lúpulo escribiendo: filtra mientras se teclea (ver buscar-insumos.ts)
 * y agrega con un toque o con Enter. Si no está en el catálogo, ofrece buscar un sustituto.
 */
export function BuscadorInsumo({
  tipo,
  alElegir,
  alNoEncontrar,
}: {
  tipo: "fermentable" | "lupulo";
  alElegir: (insumoId: string) => void;
  alNoEncontrar?: (texto: string) => void;
}) {
  const { region } = useRegion();
  const conPrecios = usaPreciosCatalogo(region);
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [anuncio, setAnuncio] = useState("");
  const idLista = useId();
  const esMalta = tipo === "fermentable";

  const resultados: Resultado<Insumo>[] = useMemo(
    () => (esMalta ? buscarFermentables(texto) : buscarLupulos(texto)),
    [esMalta, texto]
  );
  const parecidos = resultados.length > 0 && !resultados[0].exacto;
  const vacio = texto.trim().length > 0 && resultados.length === 0;

  const elegir = (insumo: Insumo) => {
    alElegir(insumo.id);
    setAnuncio(`Agregaste ${insumo.nombre}.`);
    setTexto("");
    setActivo(0);
    setAbierto(false);
  };

  const precio = (insumo: Insumo): string | null => {
    if (!conPrecios) return null;
    const lista = PRECIOS_DISTRINES[insumo.id];
    if (!lista) return esMalta ? `≈ ${dinero(insumo.costoKgCop, region)}/kg` : `≈ ${dinero(insumo.costoKgCop / 10, region)} los 100 g`;
    const [primero, segundo] = lista.tramos;
    if (lista.unidad === "bolsa") return `Distrines: ${dinero(primero.cop, region)} los ${primero.cantidad}`;
    // «25–499 kg» → «25 kg+»: cabe en una línea del celular
    const masivo = segundo ? ` · ${segundo.cantidad.replace(/–\d+ kg$/, " kg+")}: ${dinero(segundo.cop, region)}` : "";
    return `Distrines: ${dinero(primero.cop, region)}/kg${masivo}`;
  };

  const detalle = (insumo: Insumo): string => {
    if ("lovibond" in insumo) {
      const fermenta = insumo.noFermentable ? " · no fermenta (queda en la FG)" : "";
      return `${NOMBRE_CATEGORIA[insumo.categoria]} · ${Number(insumo.lovibond.toFixed(1))} °L${fermenta}`;
    }
    return `${insumo.origen} · ${insumo.alfaAcidos} % AA · ${insumo.perfil}`;
  };

  const alTeclear = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAbierto(true);
      setActivo((a) => Math.min(a + 1, resultados.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActivo((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      const r = resultados[activo];
      if (abierto && r) {
        e.preventDefault();
        elegir(r.insumo);
      }
    } else if (e.key === "Escape") {
      setAbierto(false);
    }
  };

  const etiqueta = esMalta ? "Agregar malta o fermentable" : "Agregar lúpulo";
  const visible = abierto && (resultados.length > 0 || vacio);

  return (
    <div className="mt-2 th-solo-pantalla">
      <label htmlFor={`${idLista}-caja`} className="th-etiqueta block">
        {etiqueta}
      </label>
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none opacity-60" aria-hidden />
        <input
          id={`${idLista}-caja`}
          type="search"
          role="combobox"
          aria-expanded={visible}
          aria-controls={idLista}
          aria-autocomplete="list"
          aria-activedescendant={visible && resultados[activo] ? `${idLista}-${resultados[activo].insumo.id}` : undefined}
          autoComplete="off"
          value={texto}
          placeholder={esMalta ? "munich, cara 40, trigo, bestmalz…" : "citra, maracuyá, alemán, amargor…"}
          onChange={(e) => {
            setTexto(e.target.value);
            setActivo(0);
            setAbierto(true);
          }}
          onFocus={() => setAbierto(true)}
          onBlur={() => setAbierto(false)}
          onKeyDown={alTeclear}
          className="th-input pl-9!"
        />
      </div>

      {visible && (
        <div className="mt-1 rounded-[var(--th-radio-control)] border-[1.5px] border-[color:var(--th-filete-papel)] bg-[color:var(--th-papel)]">
          {parecidos && (
            <p className="th-ayuda px-3 pt-2 mt-0!">
              No encontré «{texto.trim()}» tal cual. Lo más parecido:
            </p>
          )}
          {vacio ? (
            <div className="px-3 py-2">
              <p className="text-sm font-semibold">«{texto.trim()}» no está en el catálogo.</p>
              <p className="th-ayuda">
                Agrega una parecida y cámbiale {esMalta ? "el color y el rendimiento" : "el % de alfa"} en su fila.
              </p>
              {alNoEncontrar && (
                <button
                  type="button"
                  className="th-btn-secundario mt-2"
                  // Sin perder el foco antes del toque (el blur cerraría la lista)
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => alNoEncontrar(texto.trim())}
                >
                  Buscar un sustituto de «{texto.trim()}»
                </button>
              )}
            </div>
          ) : (
            <ul id={idLista} role="listbox" aria-label={etiqueta} className="max-h-80 overflow-y-auto py-1">
              {resultados.map((r, i) => {
                const p = precio(r.insumo);
                return (
                  <li
                    key={r.insumo.id}
                    id={`${idLista}-${r.insumo.id}`}
                    role="option"
                    aria-selected={i === activo}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => elegir(r.insumo)}
                    onMouseEnter={() => setActivo(i)}
                    className={`px-3 py-2 min-h-[44px] cursor-pointer ${
                      i === activo ? "bg-[color:color-mix(in_oklch,var(--th-acento-papel)_12%,transparent)]" : ""
                    }`}
                  >
                    <span className="block text-sm font-bold break-words">{r.insumo.nombre}</span>
                    <span className="block text-xs th-tenue break-words">
                      {detalle(r.insumo)}
                      {p && <> · {p}</>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {conPrecios && (
        <p className="th-ayuda">
          Precios de {LISTA_DISTRINES.tienda} ({LISTA_DISTRINES.ciudades}), IVA incluido. Cada fila se puede ajustar a lo
          que pagaste.
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {anuncio}
      </p>
    </div>
  );
}
