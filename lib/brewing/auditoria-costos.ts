/**
 * Auditoría de precios opcionales de la receta.
 *
 * El precio nunca es obligatorio para diseñar o cocinar una receta; este módulo detecta
 * los insumos usados cuyo precio sigue en 0 para avisar y permitir completarlos en Costos
 * cuando el cervecero quiere saber cómo va ganando frente a sus costos de producción.
 */
import { levaduraEfectivaDe } from "./catalogo-insumos";
import { ID_LEVADURA_PROPIA, type RecetaCervecera } from "./types";
import { usaPreciosCatalogo, type AjustesRegion } from "../regiones/region";

export interface InsumoSinPrecio {
  tipo: "fermentable" | "lupulo" | "levadura";
  id: string;
  nombre: string;
  cantidadTexto: string;
}

export function auditarPreciosReceta(receta: RecetaCervecera, region: AjustesRegion): InsumoSinPrecio[] {
  const faltantes: InsumoSinPrecio[] = [];

  for (const f of receta.fermentables) {
    if (f.kg > 0 && !(f.costoKgCop > 0)) {
      faltantes.push({
        tipo: "fermentable",
        id: f.id,
        nombre: f.nombre.trim() || "Malta",
        cantidadTexto: `${f.kg} kg`,
      });
    }
  }

  for (const l of receta.lupulos) {
    if (l.gramos > 0 && !(l.costoKgCop > 0)) {
      faltantes.push({
        tipo: "lupulo",
        id: l.id,
        nombre: l.nombre.trim() || "Lúpulo",
        cantidadTexto: `${l.gramos} g`,
      });
    }
  }

  if (receta.sobresLevadura > 0) {
    const pl = receta.planta ?? {};
    const lev = levaduraEfectivaDe(receta);
    if (pl.formatoLevadura === "ladrillo") {
      const precioLadrillo =
        typeof pl.precioLadrillo500gCop === "number" && Number.isFinite(pl.precioLadrillo500gCop)
          ? pl.precioLadrillo500gCop
          : usaPreciosCatalogo(region)
            ? 380_000
            : 0;
      if (!(precioLadrillo > 0)) {
        faltantes.push({
          tipo: "levadura",
          id: "levadura-ladrillo",
          nombre: lev.nombre,
          cantidadTexto: "ladrillo 500 g",
        });
      }
    } else {
      const escrito =
        typeof pl.precioSobreLevaduraCop === "number" &&
        Number.isFinite(pl.precioSobreLevaduraCop) &&
        pl.precioSobreLevaduraCop >= 0
          ? pl.precioSobreLevaduraCop
          : null;
      const efectivo =
        escrito ?? (receta.levaduraId === ID_LEVADURA_PROPIA ? 0 : usaPreciosCatalogo(region) ? lev.costoSobreCop : 0);
      if (!(efectivo > 0)) {
        faltantes.push({
          tipo: "levadura",
          id: "levadura-sobre",
          nombre: lev.nombre,
          cantidadTexto: `${receta.sobresLevadura} ${receta.sobresLevadura === 1 ? "sobre" : "sobres"}`,
        });
      }
    }
  }

  return faltantes;
}
