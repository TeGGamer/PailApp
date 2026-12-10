import type { ReactNode } from "react";
import { FlaskConical } from "lucide-react";

/**
 * Bloque «Afinar» del Laboratorio: un ajuste que afina la predicción sin cambiar la cerveza (ver
 * lib/brewing/afinar.ts). Debajo del campo dice, en unidades reales, qué cambia con el dato.
 */
export function BloqueAfinar({
  id,
  titulo,
  efecto,
  children,
}: {
  id: string;
  titulo: string;
  efecto: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="mt-3 p-3 rounded-[var(--th-radio-control)] border-[1.5px] border-dashed border-[color:var(--th-filete-papel)]"
      data-afinar={id}
    >
      <p className="th-etiqueta flex items-center gap-1.5">
        <FlaskConical className="w-4 h-4 shrink-0" aria-hidden /> Afinar · {titulo}
      </p>
      <p className="th-ayuda mt-0!">Afina la predicción; tu cerveza es la misma.</p>
      <div className="mt-2">{children}</div>
      <p className="th-ayuda" data-efecto>
        {efecto}
      </p>
    </div>
  );
}
