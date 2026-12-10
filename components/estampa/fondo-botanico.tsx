import { cn } from "@/lib/utils";

export interface PropsFondoBotanico {
  className?: string;
  /** El lab ya separa cada texto con su propio papel o velo. */
  velo?: boolean;
}

/** Fondo decorativo extraído de lab.css; imagen y escala vienen de Estampa. */
export function FondoBotanico({ className, velo = true }: PropsFondoBotanico) {
  return (
    <div className={cn("estampa-fondo", className)} aria-hidden="true">
      <div className="estampa-fondo-imagen" />
      {velo && <div className="estampa-fondo-velo" />}
    </div>
  );
}
