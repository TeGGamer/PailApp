import type { Metadata } from "next";
import { BitacoraApp } from "@/components/bitacora/bitacora-app";

export const metadata: Metadata = {
  title: "Bitácora de Olla · Laboratorio",
};

/** Laboratorio: todo lo de Planta, más los bloques «Afinar» y las curiosidades. Afina, no cambia la cerveza. */
export default function PaginaBitacoraLaboratorio() {
  return <BitacoraApp modo="laboratorio" />;
}
