"use client";

import { MapPin } from "lucide-react";
import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { MONEDAS, obtenerMoneda, type CodigoMoneda } from "@/lib/regiones/monedas";
import { obtenerPais, PAISES, paisSugerido, type CodigoPais } from "@/lib/regiones/paises";
import {
  CLAVE_STORAGE_REGION,
  dinero,
  leerRegionTexto,
  REGION_DEFECTO,
  usaPreciosCatalogo,
  type AjustesRegion,
} from "@/lib/regiones/region";

/* ───────── Lo guardado: una región por dispositivo, compartida entre Sencillo y Pro ───────── */

const oyentes = new Set<() => void>();
/** Si el navegador no deja guardar (modo privado lleno), la elección vive en memoria. */
let enMemoria: string | null = null;
let cacheTexto: string | null | undefined;
let cacheRegion: AjustesRegion | null = null;

function leerGuardado(): string | null {
  try {
    return window.localStorage.getItem(CLAVE_STORAGE_REGION) ?? enMemoria;
  } catch {
    return enMemoria;
  }
}

function instantanea(): AjustesRegion | null {
  const texto = leerGuardado();
  if (texto !== cacheTexto) {
    cacheTexto = texto;
    cacheRegion = leerRegionTexto(texto);
  }
  return cacheRegion;
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  // Otra pestaña (la otra página) cambió la región
  const alCambiar = (e: StorageEvent) => {
    if (e.key === null || e.key === CLAVE_STORAGE_REGION) oyente();
  };
  window.addEventListener("storage", alCambiar);
  return () => {
    oyentes.delete(oyente);
    window.removeEventListener("storage", alCambiar);
  };
}

export function guardarRegion(r: AjustesRegion) {
  const texto = JSON.stringify(r);
  enMemoria = texto;
  try {
    window.localStorage.setItem(CLAVE_STORAGE_REGION, texto);
  } catch {
    // Queda en memoria para esta visita
  }
  oyentes.forEach((f) => f());
}

const sinSuscripcion = () => () => {};

/* ───────── Contexto ───────── */

interface ValorRegion {
  /** La elegida o, mientras no se elige, Colombia con pesos y sin impuestos. */
  region: AjustesRegion;
  elegida: boolean;
  cambiar: (parcial: Partial<AjustesRegion>) => void;
  abrir: () => void;
}

const ContextoRegion = createContext<ValorRegion>({
  region: REGION_DEFECTO,
  elegida: false,
  cambiar: () => {},
  abrir: () => {},
});

export const useRegion = () => useContext(ContextoRegion);

/** Región fija, sin guardar ni preguntar (pruebas y vistas de muestra). */
export function RegionFija({ region, children }: { region: AjustesRegion; children?: React.ReactNode }) {
  return (
    <ContextoRegion.Provider value={{ region, elegida: true, cambiar: () => {}, abrir: () => {} }}>
      {children}
    </ContextoRegion.Provider>
  );
}

export function ProveedorRegion({ children }: { children: React.ReactNode }) {
  const guardada = useSyncExternalStore(suscribir, instantanea, () => null);
  const hidratado = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  const [abierto, setAbierto] = useState(false);
  const region = guardada ?? REGION_DEFECTO;
  const valor: ValorRegion = {
    region,
    elegida: guardada !== null,
    cambiar: (parcial) => guardarRegion({ ...region, ...parcial }),
    abrir: () => setAbierto(true),
  };
  return (
    <ContextoRegion.Provider value={valor}>
      {children}
      {hidratado && (guardada === null || abierto) && (
        <DialogoRegion
          guardada={guardada}
          alGuardar={(r) => {
            guardarRegion(r);
            setAbierto(false);
          }}
          alCerrar={guardada ? () => setAbierto(false) : undefined}
        />
      )}
    </ContextoRegion.Provider>
  );
}

/* ───────── «¿Dónde cocinas?» ───────── */

function idiomasNavegador(): readonly string[] {
  try {
    return navigator.languages?.length ? navigator.languages : [navigator.language];
  } catch {
    return [];
  }
}

function DialogoRegion({
  guardada,
  alGuardar,
  alCerrar,
}: {
  guardada: AjustesRegion | null;
  alGuardar: (r: AjustesRegion) => void;
  alCerrar?: () => void;
}) {
  const id = useId();
  const [pais, setPais] = useState<CodigoPais | null>(() => guardada?.pais ?? paisSugerido(idiomasNavegador()));
  const [moneda, setMoneda] = useState<CodigoMoneda>(() => guardada?.moneda ?? (pais ? obtenerPais(pais).moneda : "COP"));
  const [vendo, setVendo] = useState(guardada?.vendo ?? false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    caja.current?.querySelector<HTMLElement>("[aria-pressed='true'], button")?.focus();
  }, []);
  useEffect(() => {
    if (!alCerrar) return;
    const alTecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") alCerrar();
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [alCerrar]);

  const elegirPais = (p: CodigoPais) => {
    setPais(p);
    setMoneda(obtenerPais(p).moneda);
  };
  const propuesta: AjustesRegion | null = pais ? { pais, moneda, vendo } : null;
  const cambiaMoneda = guardada !== null && guardada.moneda !== moneda;

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-black/60 p-3 th-solo-pantalla" data-dialogo-region>
      <div className="min-h-full grid place-items-center">
        <div
          ref={caja}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${id}-titulo`}
          className="th-papel th-hoja p-4 sm:p-5 w-full max-w-md space-y-4"
        >
          <div>
            <h2 id={`${id}-titulo`} className="th-titulo-seccion">
              <MapPin className="w-5 h-5 text-[color:var(--th-tinta-verde)]" aria-hidden />
              ¿Dónde cocinas?
            </h2>
            <p className="th-ayuda mt-1">
              Así la app usa tu moneda y, si vendes, tus impuestos. Lo cambias cuando quieras desde el pie de la página.
            </p>
          </div>

          <div role="group" aria-label="País" className="grid grid-cols-2 gap-2">
            {PAISES.map((p) => (
              <button
                key={p.codigo}
                type="button"
                className="th-btn-secundario justify-start! px-3!"
                aria-pressed={pais === p.codigo}
                onClick={() => elegirPais(p.codigo)}
              >
                {p.nombre}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor={`${id}-moneda`} className="th-etiqueta block">
              Moneda
            </label>
            <select
              id={`${id}-moneda`}
              className="th-select w-full font-bold"
              value={moneda}
              onChange={(e) => setMoneda(e.target.value as CodigoMoneda)}
            >
              {MONEDAS.map((m) => (
                <option key={m.codigo} value={m.codigo}>
                  {m.codigo} · {m.nombre}
                </option>
              ))}
            </select>
            {propuesta && (
              <p className="th-ayuda mt-1" data-nota-precios>
                {usaPreciosCatalogo(propuesta)
                  ? "Con Colombia vienen precios de referencia de maltas, lúpulos y levaduras en pesos. Los editas con tu factura."
                  : pais === "CO"
                    ? "Con otra moneda el catálogo no trae precios: pones los tuyos."
                    : "Fuera de Colombia el catálogo no trae precios: pones los tuyos."}{" "}
                Así se ve: {dinero(1234.5, propuesta)}.
              </p>
            )}
            {cambiaMoneda && (
              <p role="alert" className="th-ayuda mt-1 font-semibold">
                Los precios que ya escribiste no se convierten de {obtenerMoneda(guardada.moneda).codigo} a {moneda}:
                revísalos.
              </p>
            )}
          </div>

          <label className="flex items-start gap-2 text-sm font-semibold cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={vendo}
              onChange={(e) => setVendo(e.target.checked)}
              className="w-5 h-5 mt-0.5 shrink-0 accent-[color:var(--th-texto-papel)]"
            />
            <span>
              Vendo mi cerveza
              <span className="block th-ayuda font-normal">
                Calcula impuestos y precio al público en Costos. Si solo cocinas para ti, déjalo sin marcar.
              </span>
            </span>
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="th-btn-primario flex-1"
              disabled={!propuesta}
              aria-disabled={!propuesta}
              onClick={() => propuesta && alGuardar(propuesta)}
            >
              {propuesta ? "Listo" : "Elige tu país"}
            </button>
            {alCerrar && (
              <button type="button" className="th-btn-secundario" onClick={alCerrar}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Botón del pie: muestra la región y abre la pregunta para cambiarla. */
export function BotonRegion() {
  const { region, elegida, abrir } = useRegion();
  if (!elegida) return null;
  return (
    <button type="button" className="th-btn-secundario min-h-[44px]! py-1! text-sm" onClick={abrir} data-boton-region>
      <MapPin className="w-4 h-4" aria-hidden />
      {obtenerPais(region.pais).nombre} · {region.moneda}
      <span className="th-tenue font-normal">· cambiar</span>
    </button>
  );
}
