"use client";

import { useState, useSyncExternalStore } from "react";
import { AlertTriangle, Check, Copy, Download, PackageCheck, Send, Trash2 } from "lucide-react";
import { calcularCierreLote } from "@/lib/brewing/cierre-lote";
import type { ResultadoMetricasReceta } from "@/lib/brewing/calculos";
import type { ParametrosCosteo } from "@/lib/brewing/planta";
import type { AjustesPlanta, FormatoBotellaEstimado, RecetaCervecera } from "@/lib/brewing/types";
import {
  borrarCierreHola,
  CONEXION_HOLA_DEFECTO,
  construirPaqueteHola,
  enviarPaqueteAHola,
  guardarCierreHola,
  guardarConexionHola,
  leerCierresHola,
  leerConexionHola,
  marcarCierreEnviado,
  PRESENTACIONES_HOLA,
  type ClavePresentacionHola,
  type ConexionHola,
  type PaqueteProduccionHola,
  type RegistroCierreHola,
} from "@/lib/hola/puente-hola";
import type { Memoria } from "@/lib/receta-propia";
import { costearLoteEnMoneda } from "@/lib/regiones/costeo-moneda";
import { dinero, type AjustesRegion } from "@/lib/regiones/region";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";

interface PropsCierreLoteHola {
  receta: RecetaCervecera;
  metricas: Pick<ResultadoMetricasReceta, "abv" | "ibuRealAltura" | "srm" | "og" | "fg">;
  litrosDisponibles: number;
  parametrosCosteoBase: ParametrosCosteo;
  region: AjustesRegion;
  precioSobreLevaduraCop: number | null;
  alCambiarPlanta: (parcial: Partial<AjustesPlanta>) => void;
}

const VACIO_CIERRES: RegistroCierreHola[] = [];
const oyentesCierres = new Set<() => void>();
let cacheCierres: RegistroCierreHola[] | null = null;

function leerCierresStore(): RegistroCierreHola[] {
  if (typeof window === "undefined") return VACIO_CIERRES;
  if (cacheCierres === null) cacheCierres = leerCierresHola();
  return cacheCierres;
}

function refrescarCierresStore(lista: RegistroCierreHola[]) {
  cacheCierres = lista;
  oyentesCierres.forEach((f) => f());
}

/** Los cierres cambiaron por fuera (id propio de la receta). */
export const memoriaCierres: Memoria = {
  asentar: () => true,
  recargar() {
    cacheCierres = null;
    oyentesCierres.forEach((f) => f());
  },
};

function suscribirCierres(f: () => void) {
  oyentesCierres.add(f);
  return () => {
    oyentesCierres.delete(f);
  };
}

const oyentesConexion = new Set<() => void>();
let cacheConexion: ConexionHola | null = null;

function leerConexionStore(): ConexionHola {
  if (typeof window === "undefined") return CONEXION_HOLA_DEFECTO;
  if (cacheConexion === null) cacheConexion = leerConexionHola();
  return cacheConexion;
}

function guardarConexionStore(c: ConexionHola) {
  cacheConexion = c;
  guardarConexionHola(c);
  oyentesConexion.forEach((f) => f());
}

function suscribirConexion(f: () => void) {
  oyentesConexion.add(f);
  return () => {
    oyentesConexion.delete(f);
  };
}

const entero = (v: unknown, def = 0): number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : def;

const enteroOpc = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;

const f1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "0.0");

function nombreArchivoHola(nombre: string, fecha: string): string {
  const slug = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `paila-hola-${slug || "lote"}-${fecha}.json`;
}

export function CierreLoteHola({
  receta,
  metricas,
  litrosDisponibles,
  parametrosCosteoBase,
  region,
  precioSobreLevaduraCop,
  alCambiarPlanta,
}: PropsCierreLoteHola) {
  const fmt = (n: number) => dinero(n, region);
  const pl = receta.planta ?? {};

  const b20 = entero(pl.cierreBarriles20);
  const b30 = entero(pl.cierreBarriles30);
  const b50 = entero(pl.cierreBarriles50);
  const b60 = entero(pl.cierreBarriles60);
  const u20 = entero(pl.cierreUsados20);
  const u30 = entero(pl.cierreUsados30);
  const u50 = entero(pl.cierreUsados50);
  const u60 = entero(pl.cierreUsados60);
  const formatoEstimado: FormatoBotellaEstimado = pl.cierreFormatoEstimado === "750" ? "750" : "330";
  const real330 = enteroOpc(pl.cierreBotellas330Reales);
  const real750 = enteroOpc(pl.cierreBotellas750Reales);

  const cierre = calcularCierreLote({
    litrosLote: litrosDisponibles,
    barriles20: b20,
    barriles30: b30,
    barriles50: b50,
    barriles60: b60,
    usados20: u20,
    usados30: u30,
    usados50: u50,
    usados60: u60,
    mermaLlenadoPct: parametrosCosteoBase.mermaEnvasadoPct,
    formatoEstimado,
    botellas330Reales: real330,
    botellas750Reales: real750,
  });

  const cierres = useSyncExternalStore(suscribirCierres, leerCierresStore, () => VACIO_CIERRES);
  const conexion = useSyncExternalStore(suscribirConexion, leerConexionStore, () => CONEXION_HOLA_DEFECTO);
  const [mostrarBarril50, setMostrarBarril50] = useState(b50 > 0 || u50 > 0);
  const [bearerToken, setBearerToken] = useState("");
  const [estadoAccion, setEstadoAccion] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  const litrosParaCosteo = cierre.litrosVendiblesTotales > 0 ? cierre.litrosVendiblesTotales : litrosDisponibles;
  const costeoReal = costearLoteEnMoneda(
    receta,
    {
      ...parametrosCosteoBase,
      litrosParaEnvasar: Math.max(litrosDisponibles, litrosParaCosteo),
      litrosEnvasadosMedidos: cierre.litrosVendiblesTotales > 0 ? cierre.litrosVendiblesTotales : null,
    },
    region,
    precioSobreLevaduraCop
  );

  const fechaBase = receta.actualizadaEn ? receta.actualizadaEn.slice(0, 10) : "2026-12-16";
  const paqueteVista: PaqueteProduccionHola = construirPaqueteHola({
    receta,
    metricas,
    cierre,
    costeo: costeoReal,
    moneda: region.moneda,
    conexion,
    loteId: `paila-${receta.id}-${fechaBase}`,
    fechaProduccion: fechaBase,
    cerradoEn: `${fechaBase}T00:00:00.000Z`,
  });

  const construirPaqueteReal = (): PaqueteProduccionHola => {
    const ahora = new Date().toISOString();
    return construirPaqueteHola({
      receta,
      metricas,
      cierre,
      costeo: costeoReal,
      moneda: region.moneda,
      conexion,
      fechaProduccion: ahora.slice(0, 10),
      cerradoEn: ahora,
    });
  };

  const descargarJson = () => {
    if (!cierre.validoParaHola) {
      setEstadoAccion({ tipo: "error", texto: "Corrige los excesos o registra al menos un barril o botella antes de exportar." });
      return;
    }
    const paquete = construirPaqueteReal();
    refrescarCierresStore(guardarCierreHola(paquete, null));
    const contenido = JSON.stringify(paquete, null, 2);
    const blob = new Blob([contenido], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.download = nombreArchivoHola(receta.nombre, paquete.fechaProduccion);
    enlace.click();
    URL.revokeObjectURL(url);
    setEstadoAccion({ tipo: "ok", texto: `Cierre guardado y descargado (${paquete.lineasInventario.length} presentaciones listas para Hola).` });
  };

  const copiarJson = async () => {
    if (!cierre.validoParaHola) {
      setEstadoAccion({ tipo: "error", texto: "Corrige los excesos o registra al menos un barril o botella antes de copiar." });
      return;
    }
    const paquete = construirPaqueteReal();
    try {
      await navigator.clipboard.writeText(JSON.stringify(paquete, null, 2));
      refrescarCierresStore(guardarCierreHola(paquete, null));
      setEstadoAccion({ tipo: "ok", texto: "Paquete JSON para Hola copiado al portapapeles." });
    } catch {
      setEstadoAccion({ tipo: "error", texto: "No se pudo acceder al portapapeles; usa Descargar JSON." });
    }
  };

  const subirAHola = async () => {
    if (!cierre.validoParaHola) {
      setEstadoAccion({ tipo: "error", texto: "El cierre tiene errores o está vacío." });
      return;
    }
    setEnviando(true);
    setEstadoAccion(null);
    const paquete = construirPaqueteReal();
    refrescarCierresStore(guardarCierreHola(paquete, null));
    const res = await enviarPaqueteAHola(paquete, conexion, bearerToken);
    setEnviando(false);
    if (res.ok) {
      refrescarCierresStore(marcarCierreEnviado(paquete.loteId));
      setEstadoAccion({
        tipo: "ok",
        texto: `Producción subida a Hola Negocios (${res.enviados} movimientos de inventario registrados).`,
      });
    } else {
      setEstadoAccion({
        tipo: "error",
        texto: res.errores.join(" "),
      });
    }
  };

  const actualizarItemId = (clave: ClavePresentacionHola, valor: string) => {
    guardarConexionStore({
      ...conexion,
      itemIds: {
        ...conexion.itemIds,
        [clave]: valor.trim(),
      },
    });
  };

  const modoReal = cierre.modoConteo === "real";

  return (
    <div id="seccion-cierre-hola" className="mt-5 pt-4 th-filete-doble">
      <h3 className="th-titulo-seccion">
        <PackageCheck className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Cierre de lote e inventario para Hola Negocios
      </h3>
      <p className="th-ayuda">
        Anota cuántos barriles salieron de los {f1(litrosDisponibles)} L disponibles, cuántos pasaste a botella (330 ml o 750 ml) y sube el inventario neto al panel de Hola Negocios.
      </p>

      {/* 1. EMBARRILADO */}
      <div className="mt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="th-etiqueta">1. Barriles llenados del lote</div>
          <button
            type="button"
            className="th-ayuda underline min-h-[44px]"
            onClick={() => setMostrarBarril50((v) => !v)}
          >
            {mostrarBarril50 ? "Ocultar barril de 50 L" : "Incluir barril de 50 L"}
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          <CampoConEtiqueta etiqueta="Barriles de 20 L">
            <CampoNumero
              id="input-cierre-b20"
              etiqueta="Barriles de 20 litros llenados"
              valor={b20}
              alCambiar={(v) => alCambiarPlanta({ cierreBarriles20: Math.round(v) })}
              min={0}
              max={5000}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
          <CampoConEtiqueta etiqueta="Barriles de 30 L">
            <CampoNumero
              id="input-cierre-b30"
              etiqueta="Barriles de 30 litros llenados"
              valor={b30}
              alCambiar={(v) => alCambiarPlanta({ cierreBarriles30: Math.round(v) })}
              min={0}
              max={5000}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
          <CampoConEtiqueta etiqueta="Barriles de 60 L">
            <CampoNumero
              id="input-cierre-b60"
              etiqueta="Barriles de 60 litros llenados"
              valor={b60}
              alCambiar={(v) => alCambiarPlanta({ cierreBarriles60: Math.round(v) })}
              min={0}
              max={5000}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
          {mostrarBarril50 && (
            <CampoConEtiqueta etiqueta="Barriles de 50 L">
              <CampoNumero
                id="input-cierre-b50"
                etiqueta="Barriles de 50 litros llenados"
                valor={b50}
                alCambiar={(v) => alCambiarPlanta({ cierreBarriles50: Math.round(v) })}
                min={0}
                max={5000}
                pasoBoton={1}
                decimales={0}
              />
            </CampoConEtiqueta>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="th-dato">
            <div className="th-dato-etiqueta">Litros embarrilados</div>
            <div className="th-dato-valor">{f1(cierre.litrosEmbarrilados)} L</div>
            <div className="th-dato-nota">de {f1(cierre.litrosLote)} L tras fermentación</div>
          </div>
          <div className="th-dato" data-estado={cierre.excesoEmbarrilado ? "alerta" : "ok"}>
            <div className="th-dato-etiqueta">Pérdida en fermentador</div>
            <div className="th-dato-valor">
              {cierre.excesoEmbarrilado
                ? `+${f1(Math.abs(cierre.mermaFermentadorLitros))} L de más`
                : `${f1(cierre.mermaFermentadorLitros)} L`}
            </div>
            <div className="th-dato-nota">
              {cierre.excesoEmbarrilado
                ? "Embarrilaste más litros de los disponibles del lote"
                : `${f1(cierre.mermaFermentadorPct)} % en trub, levadura y purgas`}
            </div>
          </div>
          <div className="th-dato">
            <div className="th-dato-etiqueta">Rendimiento neto vendible</div>
            <div className="th-dato-valor">{f1(cierre.litrosVendiblesTotales)} L</div>
            <div className="th-dato-nota">
              {f1(cierre.rendimientoTotalPct)} % aprovechado · merma total {f1(cierre.mermaTotalLitros)} L
            </div>
          </div>
        </div>
      </div>

      {/* 2. BARRILES A ENVASE */}
      <div className="mt-4 pt-3 border-t border-[color:var(--th-filete-papel)]">
        <div className="th-etiqueta">2. Barriles abiertos para embotellar</div>
        <p className="th-ayuda">
          Indica si abriste barriles para envasar en botella. Se descuentan de los barriles netos y se calcula cuántas botellas salen.
        </p>

        <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          <CampoConEtiqueta etiqueta={`Usados de 20 L (máx ${b20})`}>
            <CampoNumero
              id="input-cierre-u20"
              etiqueta="Barriles de 20 L abiertos para embotellar"
              valor={u20}
              alCambiar={(v) => alCambiarPlanta({ cierreUsados20: Math.round(v) })}
              min={0}
              max={Math.max(0, b20)}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
          <CampoConEtiqueta etiqueta={`Usados de 30 L (máx ${b30})`}>
            <CampoNumero
              id="input-cierre-u30"
              etiqueta="Barriles de 30 L abiertos para embotellar"
              valor={u30}
              alCambiar={(v) => alCambiarPlanta({ cierreUsados30: Math.round(v) })}
              min={0}
              max={Math.max(0, b30)}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
          <CampoConEtiqueta etiqueta={`Usados de 60 L (máx ${b60})`}>
            <CampoNumero
              id="input-cierre-u60"
              etiqueta="Barriles de 60 L abiertos para embotellar"
              valor={u60}
              alCambiar={(v) => alCambiarPlanta({ cierreUsados60: Math.round(v) })}
              min={0}
              max={Math.max(0, b60)}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
          {mostrarBarril50 && (
            <CampoConEtiqueta etiqueta={`Usados de 50 L (máx ${b50})`}>
              <CampoNumero
                id="input-cierre-u50"
                etiqueta="Barriles de 50 L abiertos para embotellar"
                valor={u50}
                alCambiar={(v) => alCambiarPlanta({ cierreUsados50: Math.round(v) })}
                min={0}
                max={Math.max(0, b50)}
                pasoBoton={1}
                decimales={0}
              />
            </CampoConEtiqueta>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <div className="th-etiqueta mb-1">Formato principal de botella</div>
            <div className="th-segmento" role="group" aria-label="Formato estimado de botella">
              <button
                type="button"
                aria-pressed={formatoEstimado === "330"}
                onClick={() => alCambiarPlanta({ cierreFormatoEstimado: "330" })}
              >
                330 ml ({cierre.botellas330Estimadas} est.)
              </button>
              <button
                type="button"
                aria-pressed={formatoEstimado === "750"}
                onClick={() => alCambiarPlanta({ cierreFormatoEstimado: "750" })}
              >
                750 ml ({cierre.botellas750Estimadas} est.)
              </button>
            </div>
          </div>
          <CampoConEtiqueta
            etiqueta="Botellas 330 ml reales (opcional)"
            ayuda={modoReal ? "Conteo manual activo" : `Estimado: ${cierre.botellas330Estimadas} uds`}
          >
            <CampoNumero
              id="input-cierre-real-330"
              etiqueta="Botellas de 330 ml tapadas realmente"
              valor={real330 ?? 0}
              alCambiar={(v) => alCambiarPlanta({ cierreBotellas330Reales: Math.round(v) })}
              min={0}
              max={200000}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
          <CampoConEtiqueta
            etiqueta="Botellas 750 ml reales (opcional)"
            ayuda={modoReal ? "Conteo manual activo" : `Estimado: ${cierre.botellas750Estimadas} uds`}
          >
            <CampoNumero
              id="input-cierre-real-750"
              etiqueta="Botellas de 750 ml tapadas realmente"
              valor={real750 ?? 0}
              alCambiar={(v) => alCambiarPlanta({ cierreBotellas750Reales: Math.round(v) })}
              min={0}
              max={200000}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
        </div>

        {modoReal && (
          <button
            type="button"
            className="th-btn-secundario mt-2"
            onClick={() => alCambiarPlanta({ cierreBotellas330Reales: null, cierreBotellas750Reales: null })}
          >
            Volver al estimado automático ({cierre.mermaLlenadoPct} % de merma)
          </button>
        )}

        {(cierre.excesoEmbarrilado || cierre.excesoBarrilesUsados || cierre.excesoBotellas) && (
          <div role="alert" className="th-aviso mt-3">
            <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
            <span>
              {cierre.excesoEmbarrilado && "Los litros embarrilados superan el volumen disponible del lote. "}
              {cierre.excesoBarrilesUsados && "Abriste más barriles de los que llenaste. "}
              {cierre.excesoBotellas && "Las botellas anotadas suman más litros que los barriles abiertos."}
            </span>
          </div>
        )}
      </div>

      {/* 3. RESUMEN NETO PARA HOLA NEGOCIOS */}
      <div className="mt-4 pt-3 border-t border-[color:var(--th-filete-papel)]">
        <div className="th-etiqueta">3. Stock neto listo para Hola Negocios</div>
        {paqueteVista.lineasInventario.length === 0 ? (
          <p className="th-ayuda">Registra al menos 1 barril o botella para generar el paquete de inventario.</p>
        ) : (
          <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
            {paqueteVista.lineasInventario.map((linea) => (
              <div key={linea.presentacionClave} className="th-dato">
                <div className="th-dato-etiqueta">{linea.etiqueta}</div>
                <div className="th-dato-valor">
                  {linea.cantidad} {linea.unidadHola === "keg" ? "barriles" : "uds"}
                </div>
                <div className="th-dato-nota">
                  {f1(linea.litrosTotales)} L · costo {fmt(linea.costoUnitario)}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="th-btn-primario" onClick={descargarJson}>
            <Download className="w-4 h-4" aria-hidden />
            Descargar cierre para Hola (.json)
          </button>
          <button type="button" className="th-btn-secundario" onClick={copiarJson}>
            <Copy className="w-4 h-4" aria-hidden />
            Copiar JSON
          </button>
        </div>

        <details className="th-plegable mt-3">
          <summary>Conexión directa a Hola Negocios API ({conexion.apiUrl})</summary>
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="hola-api-url" className="th-etiqueta block">
                  URL de la API de Hola
                </label>
                <input
                  id="hola-api-url"
                  type="url"
                  className="th-input"
                  value={conexion.apiUrl}
                  onChange={(e) => guardarConexionStore({ ...conexion, apiUrl: e.target.value })}
                  placeholder="https://api.holatienda.co"
                />
              </div>
              <div>
                <label htmlFor="hola-bearer-token" className="th-etiqueta block">
                  Token de sesión (Bearer, solo en esta sesión)
                </label>
                <input
                  id="hola-bearer-token"
                  type="password"
                  className="th-input"
                  value={bearerToken}
                  onChange={(e) => setBearerToken(e.target.value)}
                  placeholder="Pega tu token JWT de Supabase / Hola"
                />
              </div>
              <div>
                <label htmlFor="hola-business-id" className="th-etiqueta block">
                  Business ID (UUID del negocio en Hola)
                </label>
                <input
                  id="hola-business-id"
                  type="text"
                  className="th-input"
                  value={conexion.businessId}
                  onChange={(e) => guardarConexionStore({ ...conexion, businessId: e.target.value.trim() })}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                />
              </div>
              <div>
                <label htmlFor="hola-section-id" className="th-etiqueta block">
                  Section ID (UUID de la sede/planta en Hola)
                </label>
                <input
                  id="hola-section-id"
                  type="text"
                  className="th-input"
                  value={conexion.sectionId}
                  onChange={(e) => guardarConexionStore({ ...conexion, sectionId: e.target.value.trim() })}
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                />
              </div>
            </div>

            {paqueteVista.lineasInventario.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {paqueteVista.lineasInventario.map((linea) => (
                  <div key={linea.presentacionClave}>
                    <label htmlFor={`hola-item-${linea.presentacionClave}`} className="th-etiqueta block">
                      Item ID en Hola para {linea.etiqueta}
                    </label>
                    <input
                      id={`hola-item-${linea.presentacionClave}`}
                      type="text"
                      className="th-input"
                      value={conexion.itemIds[linea.presentacionClave] ?? ""}
                      onChange={(e) => actualizarItemId(linea.presentacionClave, e.target.value)}
                      placeholder={`UUID de ${PRESENTACIONES_HOLA[linea.presentacionClave].etiqueta}`}
                    />
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              className="th-btn-primario"
              disabled={enviando}
              onClick={subirAHola}
            >
              <Send className="w-4 h-4" aria-hidden />
              {enviando ? "Subiendo a Hola Negocios..." : "Subir producción a Hola Negocios"}
            </button>
          </div>
        </details>

        {estadoAccion && (
          <div role="status" className="th-aviso mt-3">
            {estadoAccion.tipo === "ok" ? (
              <Check className="w-5 h-5 shrink-0 text-[color:var(--th-tinta-verde)]" />
            ) : (
              <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
            )}
            <span>{estadoAccion.texto}</span>
          </div>
        )}

        {cierres.length > 0 && (
          <div className="mt-3">
            <div className="th-etiqueta">Últimos cierres registrados ({cierres.length})</div>
            <div className="mt-1 space-y-1.5">
              {cierres.slice(0, 5).map((reg) => (
                <div key={reg.loteId} className="th-fila flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <strong>{reg.paquete.cerveza.nombre}</strong> ({reg.fechaProduccion}) ·{" "}
                    {f1(reg.paquete.rendimiento.litrosVendiblesTotales)} L netos ·{" "}
                    {reg.enviadoEn ? "Subido a Hola" : "Listo para subir"}
                  </div>
                  <button
                    type="button"
                    className="th-btn-icono"
                    aria-label={`Borrar cierre ${reg.loteId}`}
                    onClick={() => refrescarCierresStore(borrarCierreHola(reg.loteId))}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
