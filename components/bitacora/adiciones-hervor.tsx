"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { AdicionHervor, RecetaCervecera, UnidadAdicion } from "@/lib/brewing/types";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";

/** Sugerencias comunes: no son fermentables (los azúcares van en Fermentables para que cuenten). */
const SUGERENCIAS: readonly { nombre: string; cantidad: number; unidad: UnidadAdicion; minutos: number }[] = [
  { nombre: "Whirlfloc (clarificante)", cantidad: 1, unidad: "unidad", minutos: 10 },
  { nombre: "Musgo irlandés (clarificante)", cantidad: 5, unidad: "g", minutos: 15 },
  { nombre: "Nutriente de levadura", cantidad: 2, unidad: "g", minutos: 10 },
  { nombre: "Enfriador de inmersión (para sanitizarlo)", cantidad: 0, unidad: "unidad", minutos: 15 },
  { nombre: "Sal marina", cantidad: 10, unidad: "g", minutos: 5 },
  { nombre: "Semilla de cilantro", cantidad: 15, unidad: "g", minutos: 5 },
  { nombre: "Cáscara de naranja", cantidad: 15, unidad: "g", minutos: 5 },
];

const UNIDADES: readonly { id: UnidadAdicion; nombre: string }[] = [
  { id: "g", nombre: "g" },
  { id: "ml", nombre: "ml" },
  { id: "unidad", nombre: "unidades" },
];

/**
 * Otras cosas que se echan en el hervor. No entran en los cálculos: el cronómetro las avisa en su
 * minuto, junto con los lúpulos.
 */
export function EditorAdiciones({
  receta,
  alCambiarReceta,
}: {
  receta: RecetaCervecera;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}) {
  const adiciones = receta.adicionesHervor ?? [];
  const [sugerencia, setSugerencia] = useState(SUGERENCIAS[0].nombre);
  const fijar = (lista: AdicionHervor[]) => alCambiarReceta({ adicionesHervor: lista });
  const cambiar = (id: string, parcial: Partial<AdicionHervor>) =>
    fijar(adiciones.map((a) => (a.id === id ? { ...a, ...parcial } : a)));
  const agregar = () => {
    const s = SUGERENCIAS.find((x) => x.nombre === sugerencia) ?? { nombre: "Otra adición", cantidad: 0, unidad: "g" as const, minutos: 15 };
    fijar([...adiciones, { id: `adic-${Date.now()}`, ...s, minutos: Math.min(s.minutos, receta.tiempoHervorMin) }]);
  };

  return (
    <details className="th-plegable mt-3" open={adiciones.length > 0 || undefined}>
      <summary className="font-bold min-h-[44px] flex items-center">
        Otras adiciones del hervor{adiciones.length > 0 ? ` (${adiciones.length})` : ""}: clarificante, nutriente…
      </summary>
      <p className="th-ayuda">
        El cronómetro las avisa en su minuto, con los lúpulos. No cambian ningún cálculo: los azúcares y la lactosa van en
        Fermentables para que cuenten en la densidad.
      </p>
      <div className="space-y-2 mt-2">
        {adiciones.map((a) => (
          <div key={a.id} className="th-fila grid grid-cols-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-end">
            <CampoConEtiqueta etiqueta="Qué" className="col-span-2 sm:col-span-1">
              <input
                type="text"
                value={a.nombre}
                maxLength={80}
                onChange={(e) => cambiar(a.id, { nombre: e.target.value })}
                className="th-input"
              />
            </CampoConEtiqueta>
            <CampoConEtiqueta etiqueta="Cantidad">
              <CampoNumero
                etiqueta={`Cantidad de ${a.nombre || "la adición"}`}
                valor={a.cantidad}
                alCambiar={(cantidad) => cambiar(a.id, { cantidad })}
                min={0}
                max={100000}
                decimales={1}
              />
            </CampoConEtiqueta>
            <CampoConEtiqueta etiqueta="Unidad">
              <select
                value={a.unidad}
                onChange={(e) => cambiar(a.id, { unidad: e.target.value as UnidadAdicion })}
                className="th-select"
                aria-label={`Unidad de ${a.nombre || "la adición"}`}
              >
                {UNIDADES.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
              </select>
            </CampoConEtiqueta>
            <CampoConEtiqueta etiqueta="A falta de">
              <CampoNumero
                etiqueta={`Minutos antes de apagar: ${a.nombre || "la adición"}`}
                valor={a.minutos}
                alCambiar={(minutos) => cambiar(a.id, { minutos })}
                min={0}
                max={receta.tiempoHervorMin}
                decimales={0}
                unidad="min"
              />
            </CampoConEtiqueta>
            <button
              type="button"
              className="th-btn-icono justify-self-end"
              aria-label={`Quitar ${a.nombre || "la adición"}`}
              onClick={() => fijar(adiciones.filter((x) => x.id !== a.id))}
            >
              <Trash2 className="w-5 h-5" />
            </button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-col sm:flex-row gap-2 th-solo-pantalla">
        <select
          aria-label="Adición para agregar"
          value={sugerencia}
          onChange={(e) => setSugerencia(e.target.value)}
          className="th-select flex-1"
        >
          {SUGERENCIAS.map((x) => (
            <option key={x.nombre} value={x.nombre}>
              {x.nombre}
            </option>
          ))}
          <option value="">Otra (escribe el nombre)</option>
        </select>
        <button type="button" onClick={agregar} className="th-btn-secundario">
          <Plus className="w-4 h-4" aria-hidden /> Agregar adición
        </button>
      </div>
    </details>
  );
}
