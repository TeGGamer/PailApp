"use client";

import { useSyncExternalStore } from "react";
import { lineaNube, textoPorDecidir } from "@/lib/decisiones-pantalla";
import type { AppCuenta } from "@/lib/nube/app-cuenta";
import { abrirCuenta } from "./cuenta";

/** La línea de encima de la lista: si lo guardado subió, y lo que espera una decisión. */
export function EstadoNube({ app, porDecidir, alDecidir }: {
  app: AppCuenta;
  porDecidir: number;
  /** null: ya hay una abierta. */
  alDecidir: (() => void) | null;
}) {
  const estado = useSyncExternalStore(app.sincronizacion.alCambiar, app.sincronizacion.estado, app.sincronizacion.estado);
  const linea = lineaNube(estado);
  if (!linea && !porDecidir) return null;

  return (
    <div role="status" className="mt-2 flex flex-wrap items-center gap-2">
      {linea && <span className="font-bold">{linea.texto}</span>}
      {linea?.entrar && (
        <button type="button" className="th-btn-secundario" onClick={abrirCuenta}>
          Entrar
        </button>
      )}
      {porDecidir > 0 && (
        <button type="button" className="th-btn-primario" disabled={!alDecidir} onClick={alDecidir ?? undefined}>
          {textoPorDecidir(porDecidir)}
        </button>
      )}
    </div>
  );
}
