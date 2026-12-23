"use client";

import { createContext, useContext, useId, useState } from "react";

/** Id de la ayuda de un CampoConEtiqueta: el CampoNumero de adentro la enlaza con aria-describedby. */
const AyudaDelCampo = createContext<string | undefined>(undefined);

type PropsCampoNumero = PropsComunes & (
  | { admiteVacio?: false; valor: number; alCambiar: (valor: number) => void }
  /** El campo puede quedar sin número: `null`. Sin número, − y + no hacen nada. */
  | { admiteVacio: true; valor: number | null; alCambiar: (valor: number | null) => void }
);

interface PropsComunes {
  id?: string;
  /** Nombre accesible del campo (también se usa en los botones de paso). */
  etiqueta: string;
  min?: number;
  max?: number;
  /** Si se indica, muestra botones − / + que suman o restan esta cantidad. */
  pasoBoton?: number;
  decimales?: number;
  unidad?: string;
  /** Aplica el valor solo al salir del campo (para cambios que recalculan todo, como escalar). */
  confirmarAlSalir?: boolean;
  deshabilitado?: boolean;
  className?: string;
}

export interface ContextoNumero {
  min?: number;
  max?: number;
  /** Decimales que admite el campo: decide cómo leer "1.050" (ver abajo). */
  decimales?: number;
}

const GRUPOS_DE_MIL = /^\d{1,3}(?:\.\d{3})+$/;

/**
 * Lee un número como lo escribe un cervecero en Colombia.
 *
 * - Coma decimal: "5,2" = 5.2. Punto decimal también: "5.2" = 5.2, "5.50" = 5.5.
 * - Con punto y coma, el último es el decimal: "1.234,5" = 1234.5 y "1,234.5" = 1234.5.
 * - Puntos de miles: "12.500" = 12500 y "1.234.567" = 1234567.
 * - Ambiguo ("1.050", "1.500": un solo punto con 3 cifras detrás) se decide por el campo:
 *   si solo una de las dos lecturas cabe en el rango, gana esa (densidad 1.050 → 1.05; litros
 *   1.000 con mínimo 5 → 1000); si caben ambas, son miles salvo que el campo use 3 o más decimales.
 * - Rechaza exponentes (1e3), hexadecimal (0x10), Infinity y cualquier otra cosa: devuelve null.
 */
export function interpretarNumero(texto: string, contexto: ContextoNumero = {}): number | null {
  const { min = -Infinity, max = Infinity, decimales = 2 } = contexto;
  const limpio = texto.replace(/[\s $]/g, "");
  const m = /^([-−]?)([\d.,]+)$/.exec(limpio);
  if (!m) return null;
  const signo = m[1] ? -1 : 1;
  const cuerpo = m[2];
  if (!/\d/.test(cuerpo)) return null;

  const ultimoPunto = cuerpo.lastIndexOf(".");
  const ultimaComa = cuerpo.lastIndexOf(",");
  let entero: string;
  let fraccion = "";

  if (ultimoPunto >= 0 && ultimaComa >= 0) {
    // Ambos: el último separador es el decimal; el otro, de miles (en grupos de 3)
    const sepDecimal = ultimoPunto > ultimaComa ? "." : ",";
    const sepMiles = sepDecimal === "." ? "," : ".";
    const i = cuerpo.lastIndexOf(sepDecimal);
    entero = cuerpo.slice(0, i);
    fraccion = cuerpo.slice(i + 1);
    if (entero.includes(sepDecimal) || !/^\d+$/.test(fraccion)) return null;
    if (!new RegExp(`^\\d{1,3}(?:\\${sepMiles}\\d{3})+$`).test(entero)) return null;
    entero = entero.split(sepMiles).join("");
  } else if (ultimaComa >= 0) {
    const partes = cuerpo.split(",");
    if (partes.length === 2) {
      [entero, fraccion] = partes;
      if (entero === "") entero = "0";
      if (!/^\d+$/.test(entero) || !/^\d*$/.test(fraccion)) return null;
    } else {
      // "1,234,567": comas de miles (formato en inglés)
      if (!/^\d{1,3}(?:,\d{3})+$/.test(cuerpo)) return null;
      entero = partes.join("");
    }
  } else if (ultimoPunto >= 0) {
    const partes = cuerpo.split(".");
    if (partes.length > 2) {
      if (!GRUPOS_DE_MIL.test(cuerpo)) return null;
      entero = partes.join("");
    } else {
      [entero, fraccion] = partes;
      if (entero === "") entero = "0";
      if (!/^\d+$/.test(entero) || !/^\d*$/.test(fraccion)) return null;
      if (GRUPOS_DE_MIL.test(cuerpo)) {
        const comoMiles = signo * Number(entero + fraccion);
        const comoDecimal = signo * Number(`${entero}.${fraccion}`);
        const cabe = (n: number) => n >= min && n <= max;
        if (cabe(comoMiles) && !cabe(comoDecimal)) return comoMiles;
        if (cabe(comoDecimal) && !cabe(comoMiles)) return comoDecimal;
        return decimales >= 3 ? comoDecimal : comoMiles;
      }
    }
  } else {
    entero = cuerpo;
  }

  const n = signo * Number(fraccion ? `${entero}.${fraccion}` : entero);
  return Number.isFinite(n) ? n : null;
}

/**
 * Texto en reposo: miles con punto en los campos enteros (pesos, metros, gramos grandes).
 * En pesos se agrupa desde 1.000 («$ 1.450», como en las tarjetas); en lo demás desde 10.000
 * (un «1.495» de altitud o gramos se confunde con una densidad).
 */
export function textoEnReposo(valor: number, decimales: number, unidad?: string): string {
  if (!Number.isFinite(valor)) return "";
  const desde = unidad === "$" ? 1_000 : 10_000;
  if (decimales === 0 && Math.abs(valor) >= desde) {
    return new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(valor);
  }
  return String(valor);
}

/** Lo que se pasa mientras se escribe: `null`, quedó vacío; `undefined`, todavía no es un valor. */
export function valorEscrito(texto: string, admiteVacio: boolean, contexto: ContextoNumero): number | null | undefined {
  if (admiteVacio && texto.trim() === "") return null;
  const { min = -Infinity, max = Infinity, decimales = 2 } = contexto;
  const n = interpretarNumero(texto, contexto);
  return n !== null && n >= min && n <= max ? Number(n.toFixed(decimales)) : undefined;
}

/**
 * Campo numérico de planta: se puede borrar y reescribir sin que salte a un valor por defecto,
 * entiende el formato colombiano (ver interpretarNumero), selecciona todo al tocarlo, marca en rojo
 * lo que no se puede leer y limita el rango al salir.
 * En columnas angostas (< 11 rem) los botones − / + bajan debajo del número para que se lea entero.
 */
export function CampoNumero({
  id,
  etiqueta,
  valor,
  alCambiar,
  admiteVacio = false,
  min = -Infinity,
  max = Infinity,
  pasoBoton,
  decimales = 2,
  unidad,
  confirmarAlSalir = false,
  deshabilitado = false,
  className = "",
}: PropsCampoNumero) {
  const [texto, setTexto] = useState<string | null>(null);
  /** Lo escrito estaba fuera del rango y se ajustó al salir: se dice el límite. */
  const [limite, setLimite] = useState<string | null>(null);
  const base = useId();
  const idMensaje = `${base}-mensaje`;
  const idUnidad = `${base}-unidad`;
  const idAyuda = useContext(AyudaDelCampo);

  const ajustar = (n: number) => Number(Math.min(max, Math.max(min, n)).toFixed(decimales));
  const leer = (t: string) => interpretarNumero(t, { min, max, decimales });
  const enEdicion = texto !== null && texto.trim() !== "";
  const leido = enEdicion ? leer(texto) : null;
  const invalido = enEdicion && leido === null;
  // Muestra cómo se entendió lo escrito cuando cambia la magnitud ("12.500" → 12500)
  const ingenuo = enEdicion ? Number(texto.replace(",", ".").trim()) : NaN;
  const interpretacion =
    enEdicion && leido !== null && ingenuo !== leido
      ? `= ${String(leido)}${unidad && unidad !== "$" ? ` ${unidad}` : ""}`
      : null;
  const prefijo = unidad === "$";
  const conPasos = pasoBoton !== undefined;
  const conUnidad = (n: number) =>
    prefijo ? `$${textoEnReposo(n, decimales, unidad)}` : `${textoEnReposo(n, decimales, unidad)}${unidad ? ` ${unidad}` : ""}`;
  const hayMensaje = invalido || interpretacion !== null || limite !== null;

  const botonPaso = (signo: -1 | 1) => (
    <button
      type="button"
      className={`th-btn-paso ${conPasos ? (signo < 0 ? "order-2 flex-1 @min-[11rem]:order-1 @min-[11rem]:flex-none" : "order-3 flex-1 @min-[11rem]:flex-none") : ""}`}
      aria-label={`${signo < 0 ? "Restar" : "Sumar"} ${pasoBoton} a ${etiqueta}`}
      disabled={deshabilitado || valor === null}
      onClick={() => {
        if (valor === null) return;
        setLimite(null);
        alCambiar(ajustar(valor + signo * (pasoBoton ?? 0)));
      }}
    >
      {signo < 0 ? "−" : "+"}
    </button>
  );

  return (
    <div className={`${conPasos ? "@container" : ""} min-w-0 ${className}`}>
      <div className={`th-campo ${conPasos ? "flex-wrap @min-[11rem]:flex-nowrap" : ""}`}>
        {conPasos && botonPaso(-1)}
        <div className={`relative flex-1 min-w-0 ${conPasos ? "order-1 basis-full @min-[11rem]:order-2 @min-[11rem]:basis-auto" : ""}`}>
          <input
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-label={etiqueta}
            aria-invalid={invalido || undefined}
            aria-describedby={[hayMensaje ? idMensaje : null, unidad ? idUnidad : null, idAyuda ?? null]
              .filter(Boolean)
              .join(" ") || undefined}
            disabled={deshabilitado}
            value={texto ?? (valor === null ? "" : textoEnReposo(valor, decimales, unidad))}
            onFocus={(e) => {
              setLimite(null);
              setTexto(valor === null ? "" : String(valor));
              e.target.select();
            }}
            onChange={(e) => {
              const nuevo = e.target.value;
              setTexto(nuevo);
              if (confirmarAlSalir) return;
              const n = valorEscrito(nuevo, admiteVacio, { min, max, decimales });
              if (n !== undefined) (alCambiar as (valor: number | null) => void)(n);
            }}
            onBlur={() => {
              const n = texto === null ? null : leer(texto);
              if (n !== null) {
                const final = ajustar(n);
                // Fuera de rango: se ajusta al límite y se dice cuál es (antes se corregía sin avisar)
                setLimite(n < min ? `El mínimo es ${conUnidad(min)}: quedó en ese valor.` : n > max ? `El máximo es ${conUnidad(max)}: quedó en ese valor.` : null);
                if (final !== valor) alCambiar(final);
              }
              setTexto(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            style={invalido ? { borderColor: "var(--th-acento-papel)", outlineColor: "var(--th-acento-papel)" } : undefined}
            className={`th-input text-center font-bold disabled:opacity-50 ${conPasos ? "px-1!" : ""} ${
              unidad && !prefijo ? "th-input-con-unidad" : ""
            } ${prefijo ? "pl-6!" : ""}`}
          />
          {unidad && (
            <span id={idUnidad} className="th-unidad" style={prefijo ? { left: "0.625rem", right: "auto" } : undefined}>
              {unidad}
            </span>
          )}
        </div>
        {conPasos && botonPaso(1)}
      </div>
      {/* Siempre montada: los lectores de pantalla ignoran una región viva que nace con el texto */}
      <div
        id={idMensaje}
        className={hayMensaje ? "th-ayuda mt-0.5! text-center" : "sr-only"}
        aria-live="polite"
      >
        {invalido ? (
          <span className="font-bold text-[color:var(--th-acento-papel)]">No se entiende ese número. Usa cifras y una coma o un punto.</span>
        ) : limite && !enEdicion ? (
          <span className="font-bold text-[color:var(--th-acento-papel)]">{limite}</span>
        ) : (
          interpretacion
        )}
      </div>
    </div>
  );
}

/** Etiqueta + campo, apilados. */
export function CampoConEtiqueta({
  etiqueta,
  ayuda,
  children,
  className = "",
}: {
  etiqueta: string;
  ayuda?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const idAyuda = useId();
  return (
    <div className={className}>
      <div className="th-etiqueta">{etiqueta}</div>
      <AyudaDelCampo.Provider value={ayuda ? idAyuda : undefined}>{children}</AyudaDelCampo.Provider>
      {ayuda && (
        <div id={idAyuda} className="th-ayuda">
          {ayuda}
        </div>
      )}
    </div>
  );
}

/**
 * «¿Qué es?» desplegable de una línea para la jerga cervecera (mEq, alcalinidad, °P…).
 * Se imprime cerrado: en papel no sale.
 */
export function QueEs({ termino, children }: { termino: string; children: React.ReactNode }) {
  return (
    <details className="th-que-es">
      <summary>
        ¿Qué es {termino}?
      </summary>
      <p>{children}</p>
    </details>
  );
}
