"use client";

import { LoaderCircle, LocateFixed, Mountain } from "lucide-react";
import { useState } from "react";
import type { FisicaAltitud, RecetaCervecera } from "@/lib/brewing/types";
import { obtenerZonaPorId } from "@/lib/brewing/zonas-colombia";
import {
  ALTITUD_MAX_M,
  ALTITUD_MIN_M,
  ciudadDeReceta,
  ciudadesPorPais,
  destinoDeCiudad,
  formatearMetros,
  limitarAltitud,
  obtenerCiudad,
  parcialAltitud,
  RADIO_CIUDAD_KM,
  resolverUbicacion,
  type DestinoAltitud,
} from "@/lib/regiones/altitud";
import { obtenerPais } from "@/lib/regiones/paises";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";
import { useRegion } from "./region";

const ID_INPUT_ALTITUD = "input-altitud-planta";
const OPCION_NIVEL_MAR = "nivel-del-mar";
const OPCION_ESCRIBIR = "escribir-metros";

interface PropsAltitud {
  receta: RecetaCervecera;
  fisica: FisicaAltitud;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

/** Nombre del lugar de la receta: su zona de Colombia, una ciudad de la lista o nada (metros sueltos). */
export function lugarDeReceta(receta: RecetaCervecera, pais: Parameters<typeof ciudadDeReceta>[1]): string | null {
  if (receta.zonaId !== "manual") return obtenerZonaPorId(receta.zonaId).nombre;
  return ciudadDeReceta(receta, pais)?.nombre ?? null;
}

/* ───────── Botón «Usar mi ubicación» (Pro y Sencillo) ───────── */

type EstadoUbicacion =
  | { fase: "quieto" }
  | { fase: "buscando" }
  | { fase: "listo"; texto: string }
  | { fase: "aviso"; texto: string; pedirMetros: boolean };

interface PropsUbicacion extends PropsAltitud {
  /** Sin altitud ni ciudad cerca: cómo pedir los metros (enfocar el campo o abrir Pro). */
  alPedirMetros: () => void;
  compacto?: boolean;
}

/**
 * Pide la ubicación SOLO al tocar el botón. Del resultado se guardan los metros: las coordenadas
 * se usan para buscar la ciudad más cercana y se descartan.
 */
export function BotonUbicacion({ receta, fisica, alCambiarReceta, alPedirMetros, compacto }: PropsUbicacion) {
  const { region } = useRegion();
  const locale = obtenerPais(region.pais).locale;
  const m = (x: number) => formatearMetros(x, locale);
  const [estado, setEstado] = useState<EstadoUbicacion>({ fase: "quieto" });

  const avisar = (texto: string, pedirMetros = false) => setEstado({ fase: "aviso", texto, pedirMetros });

  const usarUbicacion = () => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      avisar("Este navegador no da la ubicación. Elige tu ciudad o escribe los metros.", true);
      return;
    }
    if (typeof window !== "undefined" && !window.isSecureContext) {
      avisar(
        "El navegador solo da la ubicación en páginas seguras (https) o en la app instalada. Elige tu ciudad o escribe los metros.",
        true
      );
      return;
    }
    setEstado({ fase: "buscando" });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const r = resolverUbicacion({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          altitud: pos.coords.altitude,
        });
        if (r.fuente === "gps") {
          alCambiarReceta(parcialAltitud(receta, fisica, { tipo: "metros", metros: r.metros }));
          setEstado({
            fase: "listo",
            texto: `Listo: ${m(r.metros)} según tu teléfono${r.cerca ? ` (cerca de ${r.cerca.nombre})` : ""}.`,
          });
        } else if (r.fuente === "ciudad") {
          alCambiarReceta(parcialAltitud(receta, fisica, destinoDeCiudad(r.ciudad)));
          setEstado({
            fase: "listo",
            texto: `≈ ${m(r.ciudad.altitudM)} (cerca de ${r.ciudad.nombre}). Tu teléfono no dio la altitud: se tomó la de la ciudad.`,
          });
        } else {
          avisar(`No hay ciudades de la lista a menos de ${RADIO_CIUDAD_KM} km. Escribe los metros de tu bodega.`, true);
        }
      },
      (error) => {
        if (error.code === 1) avisar("No diste permiso de ubicación. Elige tu ciudad o escribe los metros.", true);
        else avisar("No se pudo leer la ubicación. Prueba otra vez, elige tu ciudad o escribe los metros.", true);
      },
      // Alta precisión: la altitud solo llega del GPS. Sirve una lectura de hasta 2 min.
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 }
    );
  };

  const buscando = estado.fase === "buscando";
  return (
    <div className={compacto ? "mt-2" : "mt-3"} data-ubicacion={estado.fase}>
      <button
        type="button"
        onClick={usarUbicacion}
        disabled={buscando}
        aria-busy={buscando}
        className={`${compacto ? "th-btn-secundario min-h-[44px]!" : "th-btn-primario w-full sm:w-auto"} gap-2`}
      >
        {buscando ? (
          <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden="true" />
        ) : (
          <LocateFixed className="w-5 h-5" aria-hidden="true" />
        )}
        {buscando ? "Buscando tu ubicación…" : "Usar mi ubicación"}
      </button>
      <p role="status" aria-live="polite" className="th-ayuda mt-1">
        {estado.fase === "listo" || estado.fase === "aviso"
          ? estado.texto
          : compacto
            ? null
            : "Se pide permiso solo al tocar. Se guardan los metros, no tu ubicación."}
      </p>
      {estado.fase === "aviso" && estado.pedirMetros && (
        <button type="button" className="font-bold underline min-h-[44px]" onClick={alPedirMetros}>
          Escribir los metros
        </button>
      )}
    </div>
  );
}

/* ───────── Pestaña Pro «Altitud y clima» ───────── */

export function SelectorZona({ receta, fisica, alCambiarReceta }: PropsAltitud) {
  const { region } = useRegion();
  const locale = obtenerPais(region.pais).locale;
  const m = (x: number) => formatearMetros(x, locale);
  const zonaActiva = obtenerZonaPorId(receta.zonaId);
  const perdidaPct = Math.round((1 - fisica.factorIsomerizacionLupulo) * 100);
  const extraPct =
    fisica.factorIsomerizacionLupulo > 0
      ? Math.round((1 / fisica.factorIsomerizacionLupulo - 1) * 100)
      : 0;
  const compensada = Boolean(receta.compensacionAltitud);

  const ir = (destino: DestinoAltitud) => alCambiarReceta(parcialAltitud(receta, fisica, destino));
  const enfocarAltitud = () => {
    const el = document.getElementById(ID_INPUT_ALTITUD);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  };

  const ciudad = ciudadDeReceta(receta, region.pais);
  const valorLista =
    ciudad?.id ??
    (receta.zonaId === "manual" && limitarAltitud(receta.altitudManualM) === 0 ? OPCION_NIVEL_MAR : OPCION_ESCRIBIR);

  const alElegir = (valor: string) => {
    if (valor === OPCION_ESCRIBIR) return enfocarAltitud();
    if (valor === OPCION_NIVEL_MAR) return ir({ tipo: "metros", metros: 0 });
    const elegida = obtenerCiudad(valor);
    if (elegida) ir(destinoDeCiudad(elegida));
  };

  return (
    <section aria-labelledby="titulo-zona-altitud" className="th-papel th-hoja p-4 md:p-5">
      <h2 id="titulo-zona-altitud" className="th-titulo-seccion">
        <Mountain className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Altitud y clima
      </h2>
      <p className="th-ayuda">
        La altitud cambia el hervor, el amargor, el priming y el agua de empaste. Va activa en toda la receta.
      </p>

      <BotonUbicacion receta={receta} fisica={fisica} alCambiarReceta={alCambiarReceta} alPedirMetros={enfocarAltitud} />

      <div className="mt-4">
        <label htmlFor="select-ciudad-altitud" className="th-etiqueta block">
          O elige tu ciudad
        </label>
        <select
          id="select-ciudad-altitud"
          value={valorLista}
          onChange={(e) => alElegir(e.target.value)}
          className="th-select"
        >
          <option value={OPCION_ESCRIBIR}>
            {valorLista === OPCION_ESCRIBIR ? `Mis metros (${m(fisica.altitudMetros)})` : "Escribir metros a mano"}
          </option>
          <option value={OPCION_NIVEL_MAR}>Nivel del mar (0 m)</option>
          {ciudadesPorPais(region.pais).map((g) => (
            <optgroup key={g.pais} label={g.nombre}>
              {g.ciudades.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nombre} · {m(x.altitudM)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <CampoConEtiqueta etiqueta="Altitud de la bodega">
          <CampoNumero
            id={ID_INPUT_ALTITUD}
            etiqueta="Altitud de la bodega"
            valor={fisica.altitudMetros}
            alCambiar={(v) => ir({ tipo: "metros", metros: v })}
            min={ALTITUD_MIN_M}
            max={ALTITUD_MAX_M}
            pasoBoton={100}
            decimales={0}
            unidad="m"
          />
        </CampoConEtiqueta>
        <CampoConEtiqueta etiqueta="Temperatura ambiente (y del grano)">
          <CampoNumero
            id="input-temp-ambiente"
            etiqueta="Temperatura ambiente"
            valor={fisica.tempAmbienteGrados}
            alCambiar={(v) => ir({ tipo: "metros", metros: fisica.altitudMetros, tempC: v })}
            min={2}
            max={40}
            pasoBoton={1}
            decimales={1}
            unidad="°C"
          />
        </CampoConEtiqueta>
      </div>

      <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="th-dato">
          <div className="th-dato-etiqueta">El agua hierve a</div>
          <div className="th-dato-valor">{fisica.puntoEbullicionC.toFixed(1)} °C</div>
          <div className="th-dato-nota">
            {(100 - fisica.puntoEbullicionC).toFixed(1)} °C menos que a nivel del mar
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Presión atmosférica</div>
          <div className="th-dato-valor">{fisica.presionKpa} kPa</div>
          <div className="th-dato-nota">
            {fisica.presionPsiAbs} PSI · el regulador marca +{fisica.deltaPsiManometro} PSI
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Amargor de 60 min</div>
          <div className="th-dato-valor">
            {perdidaPct > 0 ? `−${perdidaPct} %` : "Sin pérdida"}
          </div>
          <div className="th-dato-nota">
            {perdidaPct > 0
              ? `Pide ${extraPct} % más lúpulo. Las adiciones tardías pierden más.`
              : "Igual que a nivel del mar."}
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Grano en bodega</div>
          <div className="th-dato-valor">{fisica.tempAmbienteGrados.toFixed(1)} °C</div>
          <div className="th-dato-nota">Base para el agua de empaste</div>
        </div>
      </div>

      {compensada && (
        <p className="th-ayuda">
          El amargor está compensado para {m(fisica.altitudMetros)}. Si cambias de altitud se devuelven
          los gramos originales y puedes compensar de nuevo en Receta.
        </p>
      )}
      <p className="th-ayuda">
        {receta.zonaId === "manual"
          ? "Mide la temperatura con un termómetro en el bulto de malta."
          : zonaActiva.notaTermica}{" "}
        La presión real suele ser algo mayor que la de la tabla estándar (sobre todo en los Andes): tu agua
        puede hervir 0.2–0.5 °C más caliente.
      </p>
    </section>
  );
}
