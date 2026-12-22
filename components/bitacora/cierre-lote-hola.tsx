"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AlertTriangle, Check, Copy, Download, PackageCheck, Send, Trash2 } from "lucide-react";
import { calcularCierreLote } from "@/lib/brewing/cierre-lote";
import type { ResultadoMetricasReceta } from "@/lib/brewing/calculos";
import type { ParametrosCosteo } from "@/lib/brewing/planta";
import type { AjustesPlanta, FormatoBotellaEstimado, RecetaCervecera } from "@/lib/brewing/types";
import {
  apartarCierresDanados,
  borrarCierreHola,
  CONEXION_HOLA_DEFECTO,
  construirPaqueteHola,
  ENVIO_HOLA_NO_DISPONIBLE,
  envioHolaDisponible,
  enviarPaqueteAHola,
  cierreCongelado,
  confirmarOperacionHola,
  CLAVE_LOTES_HOLA,
  guardarConexionHola,
  diagnosticarCierresHola,
  leerApartadosHola,
  marcarApartadosRevisados,
  CLAVE_LOTES_HOLA_DANADOS,
  leerTextoCierresHola,
  leerConexionHola,
  prepararCierreHola,
  recuperarCierresHola,
  PRESENTACIONES_HOLA,
  urlHolaValida,
  URL_HOLA_NO_VALIDA,
  type ClavePresentacionHola,
  type ConexionHola,
  type PaqueteProduccionHola,
  type RegistroCierreHola,
} from "@/lib/hola/puente-hola";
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

// La disponibilidad de Web Locks es fija durante la vida de la página.
const suscribirEntorno = () => () => {};
const VACIO_CIERRES = { validos: [] as RegistroCierreHola[], danados: 0, jsonIlegible: false };
const oyentesCierres = new Set<() => void>();
let cacheCierres: typeof VACIO_CIERRES | null = null;
const SIN_APARTADOS = { hasta: 0, recetas: [] as string[], sinReceta: 0 };
let cacheApartados: typeof SIN_APARTADOS | null = null;

function leerCierresStore() {
  try {
    return cacheCierres ??= diagnosticarCierresHola();
  } catch {
    return VACIO_CIERRES;
  }
}

function leerApartadosStore() {
  try {
    return cacheApartados ??= leerApartadosHola();
  } catch {
    return SIN_APARTADOS;
  }
}

function refrescarCierresStore() {
  cacheCierres = null;
  cacheApartados = null;
  oyentesCierres.forEach((f) => f());
}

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

export function descargarTexto(texto: string, nombre: string) {
  const blob = new Blob([texto], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  // Revocar en el acto rompe la descarga en Safari de iOS.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function textoApartados({ recetas, sinReceta }: typeof SIN_APARTADOS) {
  const resto = sinReceta ? `${sinReceta} ${sinReceta === 1 ? "cierre" : "cierres"} sin receta` : "";
  return [recetas.join(", "), resto].filter(Boolean).join(" y ");
}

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

function ultimoStock(lista: RegistroCierreHola[], actual: RegistroCierreHola, clave: ClavePresentacionHola) {
  const destino = actual.paquete.operacionesApiHola.find((o) => o.presentacionClave === clave);
  if (!destino?.body.itemId) return null;
  return lista.flatMap((r) => {
    const api = r.paquete.operacionesApiHola.find((o) => o.presentacionClave === clave);
    if (api?.ruta !== destino.ruta || api.body.itemId !== destino.body.itemId ||
        (actual.apiUrl && r.apiUrl !== actual.apiUrl)) return [];
    return r.operaciones.filter((o) => o.presentacionClave === clave && o.estado === "exito" && o.currentStock != null);
  }).sort((a, b) => (b.confirmadoEn ?? "").localeCompare(a.confirmadoEn ?? ""))[0]?.currentStock;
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

  const sinWebLocks = useSyncExternalStore(suscribirEntorno, () => !navigator.locks, () => false);
  const { validos: cierres, danados, jsonIlegible } = useSyncExternalStore(
    suscribirCierres, leerCierresStore, () => VACIO_CIERRES
  );
  const apartados = useSyncExternalStore(suscribirCierres, leerApartadosStore, () => SIN_APARTADOS);
  const [apartando, setApartando] = useState(false);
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

  useEffect(() => {
    const actualizar = (evento: StorageEvent) => {
      if (evento.key === CLAVE_LOTES_HOLA || evento.key === CLAVE_LOTES_HOLA_DANADOS || evento.key === null) {
        refrescarCierresStore();
      }
    };
    window.addEventListener("storage", actualizar);
    recuperarCierresHola(refrescarCierresStore).then(refrescarCierresStore).catch(() => {
      refrescarCierresStore();
      if (leerCierresStore().danados) return;
      setEstadoAccion({ tipo: "error", texto: "No se pudo recuperar el historial de Hola. Revisa el almacenamiento local." });
    });
    return () => window.removeEventListener("storage", actualizar);
  }, []);

  const activo = cierres.find((r) => r.paquete.cerveza.recetaId === receta.id);
  const congelado = activo && cierreCongelado(activo);
  const entrada = { receta, metricas, cierre, costeo: costeoReal, moneda: region.moneda, conexion };
  const paqueteVista = congelado ? activo.paquete : construirPaqueteHola({
    ...entrada, loteId: "vista", operacionesPrevias: activo?.paquete.operacionesApiHola,
  });

  async function ejecutar(accion: () => Promise<string>) {
    setEstadoAccion(null);
    try {
      const texto = await accion();
      setEstadoAccion({ tipo: "ok", texto });
    } catch (error) {
      setEstadoAccion({ tipo: "error", texto: error instanceof Error ? error.message : "No se pudo guardar el cierre." });
    } finally {
      refrescarCierresStore();
    }
  }

  const bloqueado = enviando || apartando || danados > 0;
  const envioDisponible = envioHolaDisponible(conexion.apiUrl);

  const descargarCopia = () => ejecutar(async () => {
    descargarTexto(leerTextoCierresHola(), "paila-hola-historial-original.json");
    return "Copia del historial descargada.";
  });

  async function apartar() {
    setEstadoAccion(null);
    try {
      const crudo = leerTextoCierresHola();
      if (!window.confirm("¿Apartar los registros dañados y revisar los movimientos en Hola a mano? Se conservará una copia local.")) return;
      setApartando(true);
      await apartarCierresDanados(crudo);
      await recuperarCierresHola(refrescarCierresStore);
    } catch (error) {
      setEstadoAccion({ tipo: "error", texto: error instanceof Error ? error.message : "No se pudo apartar el historial." });
    } finally {
      setApartando(false);
      refrescarCierresStore();
    }
  }

  function preparar() {
    if (congelado) return activo.paquete;
    if (!cierre.validoParaHola) throw new Error("Corrige los excesos o registra al menos un barril o botella.");
    return prepararCierreHola(entrada);
  }

  const descargarJson = () => ejecutar(async () => {
    const paquete = await preparar();
    descargarTexto(JSON.stringify(paquete, null, 2), nombreArchivoHola(paquete.cerveza.nombre, paquete.fechaProduccion));
    return "Cierre guardado y descargado.";
  });

  const copiarJson = () => ejecutar(async () => {
    const paquete = await preparar();
    try {
      await navigator.clipboard.writeText(JSON.stringify(paquete, null, 2));
      return "Paquete JSON para Hola copiado al portapapeles.";
    } catch {
      throw new Error("No se pudo acceder al portapapeles. Usa Descargar JSON.");
    }
  });

  const subirAHola = (anterior?: PaqueteProduccionHola) => ejecutar(async () => {
    setEnviando(true);
    try {
      const paquete = anterior ?? await preparar();
      const res = await enviarPaqueteAHola(paquete, conexion, bearerToken);
      if (!res.ok) throw new Error(res.errores.join(" "));
      return res.enviados ? `Movimientos registrados en Hola: ${res.enviados}.` : "Este cierre ya se envió.";
    } finally {
      setEnviando(false);
    }
  });

  const iniciarCierre = () => ejecutar(async () => {
    await prepararCierreHola(entrada, true);
    return "Nuevo cierre creado. Ajusta las cantidades antes de enviar.";
  });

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

      {danados > 0 && (
        <div className="th-aviso mt-3 flex-wrap" role="alert">
          <div>
            <strong>Registro dañado</strong>
            <p>{jsonIlegible ? "No se pudo leer el archivo. Se apartará el historial completo." :
              `Registros dañados: ${danados}. Cierres que se conservarán activos: ${cierres.length}.`}</p>
            <p>Los envíos están pausados. Puedes descargar el original antes de apartar los datos dañados.</p>
            {estadoAccion && <p>{estadoAccion.texto}</p>}
          </div>
          <button type="button" className="th-btn-secundario" onClick={descargarCopia}>
            Descargar copia
          </button>
          <button type="button" className="th-btn-primario" disabled={enviando || apartando} onClick={apartar}>
            Apartar y revisar en Hola a mano
          </button>
        </div>
      )}
      {(apartados.recetas.length > 0 || apartados.sinReceta > 0) && (
        <div className="th-aviso mt-3 flex-wrap" role="alert">
          <p>Antes de un cierre nuevo de estas recetas, verifica en Hola qué llegó: {textoApartados(apartados)}</p>
          <button type="button" className="th-btn-secundario" disabled={enviando || apartando}
            onClick={() => ejecutar(async () => {
              await marcarApartadosRevisados(apartados.hasta);
              return "Aviso cerrado.";
            })}>
            Ya lo revisé
          </button>
        </div>
      )}

      {activo && (
        <div className="th-aviso mt-3 flex-wrap">
          <div className="min-w-0">
            <strong>Cierre actual · {activo.fechaProduccion}</strong>
            <p className="th-ayuda break-all">{activo.loteId}</p>
            {congelado && <p>Las cantidades quedaron fijas desde el primer intento. Revisa el resumen guardado abajo.</p>}
          </div>
          <button type="button" className="th-btn-secundario" disabled={bloqueado}
            onClick={iniciarCierre}>
            Nuevo cierre para otra producción
          </button>
        </div>
      )}

      {/* 1. EMBARRILADO */}
      <fieldset disabled={enviando || congelado} className="min-w-0 mt-3">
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
      </fieldset>

      {/* 2. BARRILES A ENVASE */}
      <fieldset disabled={enviando || congelado} className="min-w-0 mt-4 pt-3 border-t border-[color:var(--th-filete-papel)]">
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
      </fieldset>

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
          <button type="button" className="th-btn-primario" disabled={bloqueado} onClick={descargarJson}>
            <Download className="w-4 h-4" aria-hidden />
            Descargar cierre para Hola (.json)
          </button>
          <button type="button" className="th-btn-secundario" disabled={bloqueado} onClick={copiarJson}>
            <Copy className="w-4 h-4" aria-hidden />
            Copiar JSON
          </button>
        </div>

        {sinWebLocks && (
          <p className="th-aviso mt-3" role="status">
            <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden />
            Usa una sola pestaña para enviar a Hola
          </p>
        )}

        <details className="th-plegable mt-3">
          <summary>Conexión directa a Hola Negocios API{conexion.apiUrl && ` (${conexion.apiUrl})`}</summary>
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
                  placeholder="https://"
                />
                {conexion.apiUrl.trim() && !urlHolaValida(conexion.apiUrl) && (
                  <p className="th-ayuda" role="alert">{URL_HOLA_NO_VALIDA} Se conserva la última URL válida.</p>
                )}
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
              disabled={!envioDisponible || bloqueado ||
                (congelado && !activo.operaciones.some((o) => o.estado === "pendiente"))}
              onClick={() => subirAHola()}
            >
              <Send className="w-4 h-4" aria-hidden />
              {enviando ? "Subiendo a Hola Negocios..." : activo?.enviadoEn ? "Producción ya enviada" :
                congelado ? "Enviar pendientes" : "Subir producción a Hola Negocios"}
            </button>
            {!envioDisponible && <p className="th-ayuda">{ENVIO_HOLA_NO_DISPONIBLE}.</p>}
          </div>
        </details>

        {!danados && estadoAccion && (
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
            <div className="mt-1 space-y-3 max-h-96 overflow-y-auto">
              {cierres.map((reg) => (
                <div key={reg.loteId} className="th-fila flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <strong>{reg.paquete.cerveza.nombre}</strong> ({reg.fechaProduccion}) ·{" "}
                    {f1(reg.paquete.rendimiento.litrosVendiblesTotales)} L netos ·{" "}
                    {reg.enviadoEn ? "Subido a Hola" : "Revisar operaciones"}
                    <div className="th-ayuda break-all">{reg.loteId}</div>
                    {reg.operaciones.map((op) => (
                      <div key={op.operacionId} className="mt-2">
                        {PRESENTACIONES_HOLA[op.presentacionClave].etiqueta} × {op.quantityDelta} ·{" "}
                        {op.estado === "exito" ? "Recibido" : op.estado}
                        {op.ultimoError && <p className="th-ayuda">{op.ultimoError}</p>}
                        {op.estado === "dudosa" && (
                          <div className="mt-1">
                            <p className="th-ayuda">
                              Último stock confirmado en Hola para esta presentación:{" "}
                              {ultimoStock(cierres, reg, op.presentacionClave) ?? "sin datos"}.
                            </p>
                            <p className="th-ayuda">Verifica el movimiento en Hola antes de decidir.</p>
                            {[true, false].map((llego) => (
                              <button key={String(llego)} type="button" className="th-btn-secundario mr-2 mt-1"
                                disabled={bloqueado}
                                onClick={() => ejecutar(async () => {
                                  await confirmarOperacionHola(reg.loteId, op.operacionId, llego);
                                  return llego ? "Recepción confirmada." : "Quedó pendiente. Envíala cuando estés listo.";
                                })}>
                                {llego ? "Llegó" : "No llegó"}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    {reg !== activo && reg.paquete.cerveza.recetaId === receta.id &&
                      reg.operaciones.some((op) => op.estado === "pendiente") && (
                      <>
                        <button type="button" className="th-btn-secundario mt-2"
                          disabled={!envioDisponible || bloqueado} onClick={() => subirAHola(reg.paquete)}>
                          Enviar pendientes de este cierre
                        </button>
                        {!envioDisponible && <p className="th-ayuda">{ENVIO_HOLA_NO_DISPONIBLE}.</p>}
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    className="th-btn-icono"
                    aria-label={`Borrar cierre ${reg.loteId}`}
                    disabled={bloqueado || reg.operaciones.some((o) => o.estado === "enviando" || o.estado === "dudosa")}
                    onClick={() => ejecutar(async () => {
                      await borrarCierreHola(reg.loteId);
                      return "Cierre borrado.";
                    })}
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
