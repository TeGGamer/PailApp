import type { Metadata } from "next";
import { BitacoraApp } from "@/components/bitacora/bitacora-app";

export const metadata: Metadata = {
  title: "Bitácora de Olla · Planta",
};

/** Planta (id «pro»): todo (zona, agua y sales, pH, equipo, envasado, costos, sustituciones y rescate). */
export default function PaginaBitacoraPro() {
  return <BitacoraApp modo="pro" />;
}
