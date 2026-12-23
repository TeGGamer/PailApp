"use client";

import { iniciarMotorRust } from "@/lib/cargar-motor-rust";
import { Component, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, useMemo } from "react";
import { flushSync } from "react-dom";
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  Copy,
  Download,
  FilePlus2,
  Printer,
  RotateCcw,
  Save,
  Timer,
  Trash2,
  Upload,
  Wrench,
} from "lucide-react";
import { FondoBotanico } from "@/components/estampa/fondo-botanico";
import { Vaso } from "@/components/estampa/vaso";
import {
  apartarEnCuarentena,
  cargarRecetasIniciales,
  CLAVE_STORAGE_ACTIVA,
  CLAVE_STORAGE_CUARENTENA,
  CLAVE_STORAGE_MODO,
  CLAVE_STORAGE_RECETAS,
  escribir,
  leer,
  PREFIJO_STORAGE,
  quitar,
  SincronizadorRecetas,
  textoFusion,
  type AlmacenTexto,
  type Aviso,
  type ResultadoFusion,
} from "@/lib/almacen-recetas";
import {
  ABSORCION_DRY_HOP_DEFECTO_LKG,
  calcularFisicaAltitud,
  calcularMetricasReceta,
  calcularTermodinamicaYAgua,
} from "@/lib/brewing/calculos";
import { ESTILOS_BJCP } from "@/lib/brewing/catalogo-insumos";
import {
  FORMATO_EXPORTACION,
  interpretarArchivoImportado,
  type ResultadoImportacion,
  marcarNombresImportados,
  nombreArchivoReceta,
  normalizarListaRecetas,
  quitarEjemplosSinCambios,
  reponerEjemplos,
  VERSION_ESQUEMA_RECETA,
} from "@/lib/brewing/normalizar";
import { estadoMotor, suscribirMotor, type EstadoMotor } from "@/lib/brewing/puente-motor";
import { codificacionDeclarada, esBeerXml, recetasDeBeerXml } from "@/lib/brewing/beerxml";
import { crearRecetaNueva, esRecetaInicialSinTocar, nombreSinRepetir, recetasIniciales } from "@/lib/brewing/receta-nueva";
import { RECETAS_EJEMPLO } from "@/lib/brewing/recetas-ejemplo";
import type { EstiloBjcpReferencia, RecetaCervecera } from "@/lib/brewing/types";
import { FORMAS_VASO, formaVasoPorEstilo, type FormaVaso } from "@/lib/carta/vasos";
import { esTauri } from "@/lib/plataforma";
import { crearBaseLocal } from "@/lib/db/base-local";
import {
  AVISO_PENDIENTE, avisoCopiaSinRecetas, borrarBaseIlegible, borrarTodoLocal, conLimite, copiaConAviso, idsParaImportar,
  listaTrasFallar, recetasQueQuedan, restaurarConAviso, resumenParaBorrar, textoCambioAlBorrar, textoParaBorrar,
} from "@/lib/respaldo-local";
import { AlquimistaIA } from "./alquimista-ia";
import { CalculadoraMaceracion } from "./calculadora-maceracion";
import { CalculosPlanta } from "./calculos-planta";
import { ConstructorReceta } from "./constructor-receta";
import { CorrectorPh } from "./corrector-ph";
import {
  CronometroHervor,
  duracionHervorSeg,
  eventosDeHervor,
  FranjaAvisos,
  memoriaHervor,
  mmss,
  MotorHervor,
  transcurridoSeg,
  useEstadoHervor,
} from "./cronometro-hervor";
import { AguaObjetivo } from "./agua-objetivo";
import { QuimicaAgua } from "./quimica-agua";
import { TuAgua } from "./tu-agua";
import { memoriaMacerado, MotorMacerado, obtenerMaceradoId, RelojMacerado, useEstadoMacerado } from "./reloj-macerado";
import { MedicionesLote } from "./mediciones-lote";
import { EFICIENCIA_INICIAL, eficienciaAprendida, metodoDe } from "@/lib/brewing/eficiencia";
import { memoriaCocciones, obtenerCocciones } from "@/lib/historial-cocciones";
import { darIdPropio } from "@/lib/receta-propia";
import { memoriaCierres } from "./cierre-lote-hola";
import { GuardarBache } from "./guardar-bache";
import { BotonUbicacion, lugarDeReceta, SelectorZona } from "./selector-zona";
import { formatearMetros } from "@/lib/regiones/altitud";
import { obtenerPais } from "@/lib/regiones/paises";
import { BotonRegion, ProveedorRegion, useRegion } from "./region";
import { quitarPreciosNuevos, sinPreciosCatalogo, usaPreciosCatalogo } from "@/lib/regiones/region";
import { esLaboratorio, esModo, esPlanta, NIVELES, type ModoBitacora } from "./niveles";
import { Curiosidades } from "./curiosidades";
import { MisBaches, pedirAbrirBache } from "./mis-baches";
import { Cuenta, sinVueltasSiHayNube } from "./cuenta";
import { avisarCambioBaches } from "@/lib/baches-pantalla";

export type { ModoBitacora } from "./niveles";
type PestanaPro = "receta" | "maceracion" | "olla" | "baches" | "zona" | "planta" | "alquimista" | "curiosidades";

const PESTANAS_PRO: readonly { id: PestanaPro; label: string; corto: string }[] = [
  { id: "receta", label: "Receta", corto: "Receta" },
  { id: "maceracion", label: "Macerado y agua", corto: "Agua" },
  // «Hervor» y no «Olla»: Olla es el nombre del primer nivel
  { id: "olla", label: "Día de olla: pH y hervor", corto: "Hervor" },
  { id: "baches", label: "Baches", corto: "Baches" },
  { id: "zona", label: "Altitud y clima", corto: "Altitud" },
  { id: "planta", label: "Envasado, refractómetro y costos", corto: "Envasado" },
  { id: "alquimista", label: "Sustituciones y rescate", corto: "Rescate" },
  { id: "curiosidades", label: "Curiosidades", corto: "Curiosidades" },
];

/** Las pestañas de cada nivel: «Curiosidades» es solo del Laboratorio. */
const pestanasDe = (modo: ModoBitacora) => PESTANAS_PRO.filter((t) => t.id !== "curiosidades" || esLaboratorio(modo));

const ANCLAS_SENCILLO: readonly { id: string; label: string }[] = [
  { id: "seccion-receta", label: "Receta" },
  { id: "seccion-maceracion", label: "Cocción" },
  { id: "cronometro-hervor", label: "Hervor y notas" },
  { id: "mis-baches", label: "Baches" },
];

/** Herramientas de Pro que el novato necesita el día de olla (N4): llevan a su pestaña y campo. */
const HERRAMIENTAS_SENCILLO: readonly { pestana: PestanaPro; foco: string; label: string; detalle: string }[] = [
  { pestana: "alquimista", foco: "input-sg-medida", label: "Rescatar la densidad", detalle: "si antes de hervir mediste menos (o más) de lo esperado" },
  { pestana: "planta", foco: "input-brix-og", label: "Refractómetro", detalle: "pasar °Brix a densidad y calcular el alcohol" },
  { pestana: "planta", foco: "select-azucar-priming", label: "Azúcar para embotellar", detalle: "cuánta azúcar, panela o miel por botella" },
];

/** Espera antes de guardar mientras se teclea (R-11). Al cerrar o cambiar de pestaña se guarda ya. */
const ESPERA_GUARDADO_MS = 300;

const suscribirNoop = () => () => {};
const leerCliente = () => true;
const leerServidor = () => false;

function almacen(): AlmacenTexto | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const ahoraIso = () => new Date().toISOString();
/** Sello para ids nuevos (solo en manejadores de eventos). */
const sello = () => new Date().getTime();
const hoy = () => ahoraIso().slice(0, 10);

/* ───────── Recetas publicadas para lo que vive fuera del límite de error (el hervor) ───────── */

let recetasPublicadas: RecetaCervecera[] | null = null;
/** Baches e insumos propios. No abre nada hasta que se usa. */
const baseLocal = crearBaseLocal();
const oyentesRecetas = new Set<() => void>();
let irAlHervorEnApp: (() => void) | null = null;
/** Botón «Ir» y «Medir» del macerado (que viven fuera de la app). */
let irAlMaceradoEnApp: (() => void) | null = null;

function publicarRecetas(recetas: RecetaCervecera[]) {
  recetasPublicadas = recetas;
  oyentesRecetas.forEach((f) => f());
}
function suscribirRecetas(f: () => void) {
  oyentesRecetas.add(f);
  return () => {
    oyentesRecetas.delete(f);
  };
}

/** Estilos agrupados para el selector, en el orden del catálogo (BJCP 1–34, locales, modernos). */
const GRUPOS_ESTILO: readonly (readonly [string, readonly EstiloBjcpReferencia[]])[] = (() => {
  const grupos = new Map<string, EstiloBjcpReferencia[]>();
  for (const e of ESTILOS_BJCP) grupos.set(e.categoria, [...(grupos.get(e.categoria) ?? []), e]);
  return [...grupos.entries()];
})();

const CLAVE_PESTANA_SESION = "taphaus_bitacora_pestana_pro";

/** Valores del selector de recetas que son acciones (no pueden chocar con ids de receta). */
const OPCION_NUEVA_VACIA = "__accion-nueva-vacia";
const OPCION_CARGAR_EJEMPLOS = "__accion-cargar-ejemplos";

/** Si la app cayó antes de publicar sus recetas, se leen tal cual del almacenamiento (sin escribir nada). */
let guardadasSinTocar: RecetaCervecera[] | null = null;
function recetasParaElHervor(): RecetaCervecera[] {
  if (recetasPublicadas) return recetasPublicadas;
  if (guardadasSinTocar) return guardadasSinTocar;
  try {
    const raw = leer(almacen(), CLAVE_STORAGE_RECETAS);
    guardadasSinTocar = raw ? normalizarListaRecetas(JSON.parse(raw)).recetas : [];
  } catch {
    guardadasSinTocar = [];
  }
  return guardadasSinTocar;
}

/**
 * Lee el archivo como texto. Los BeerXML viejos (BeerSmith) suelen venir en ISO-8859-1: si el
 * prólogo declara otra codificación, se vuelve a leer con ella para no dañar las tildes.
 */
async function leerTextoArchivo(archivo: File): Promise<string> {
  const bytes = await archivo.arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  const declarada = codificacionDeclarada(utf8.slice(0, 200));
  if (declarada && declarada !== "utf-8" && declarada !== "utf8") {
    try {
      return new TextDecoder(declarada).decode(bytes);
    } catch {
      // Codificación que el navegador no conoce: se queda la lectura en UTF-8
    }
  }
  return utf8;
}

/** Descarga un JSON. Revoca la URL después (en Safari iOS revocar al instante rompe la descarga). */
function descargarJson(nombreArchivo: string, datos: unknown) {
  const blob = new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombreArchivo;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Respaldo completo, aunque los datos estén dañados: recetas legibles + todo lo guardado en crudo.
 * Con `enMemoria` las recetas salen de la pantalla (incluye lo que no se pudo guardar).
 * Devuelve lo que haya que avisar sobre los baches.
 */
async function exportarRespaldoCompleto(enMemoria?: readonly RecetaCervecera[]) {
  const crudo: Record<string, string> = {};
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PREFIJO_STORAGE)) crudo[k] = window.localStorage.getItem(k) ?? "";
    }
  } catch {
    // Sin acceso al almacenamiento
  }
  let recetas: unknown = enMemoria ?? [];
  if (!enMemoria) {
    try {
      recetas = JSON.parse(crudo[CLAVE_STORAGE_RECETAS] ?? "[]");
    } catch {
      recetas = [];
    }
  }
  const { copia, aviso } = await copiaConAviso(baseLocal);
  descargarJson(`bitacora-respaldo-${hoy()}.json`, {
    formato: FORMATO_EXPORTACION,
    version: VERSION_ESQUEMA_RECETA,
    exportadoEn: ahoraIso(),
    recetas: Array.isArray(recetas) ? recetas : [],
    almacenamientoCrudo: crudo,
    ...(copia && { almacenLocal: copia }),
  });
  return aviso;
}

/* ─────────────────────────── Hervor: vive fuera del límite de error (VA4) ─────────────────────────── */

/** Reloj de un segundo para la pantalla de error. */
function useSegundero(activo: boolean): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!activo) return;
    const id = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activo]);
  return ahora;
}

/** «El hervor de X sigue: 14:52 · próximo 80 g Citra». Lee el almacén del cronómetro. */
function AvisoHervorEnError() {
  const estado = useEstadoHervor();
  const ahora = useSegundero(estado.inicioMs !== null);
  if (estado.inicioMs === null) return null;
  let texto = `Hay un hervor en curso de «${estado.recetaNombre || "tu receta"}».`;
  try {
    const receta = recetasParaElHervor().find((r) => r.id === estado.recetaId);
    if (receta) {
      const total = duracionHervorSeg(receta);
      const seg = Math.min(total, transcurridoSeg(estado, ahora));
      const proximo = eventosDeHervor(receta).find((e) => e.segundo > seg && e.items.some((i) => !estado.echados.includes(i.id)));
      texto =
        seg >= total
          ? `El hervor de «${estado.recetaNombre}» ya terminó.`
          : `El hervor de «${estado.recetaNombre}» sigue${estado.pausadoEnSeg !== null ? " (en pausa)" : ""}: faltan ${mmss(total - seg)}` +
            (proximo ? ` · próximo: ${proximo.items.map((i) => i.texto).join(" · ")} en ${mmss(proximo.segundo - seg)}` : "") +
            ".";
    }
  } catch {
    // Si la receta del hervor es la dañada, queda el texto general
  }
  return (
    <div id="hervor-en-error" className="th-aviso" role="status">
      <Timer className="w-5 h-5 shrink-0" />
      <p>
        <strong>{texto}</strong> El cronómetro y sus alarmas siguen corriendo en la barra de abajo; no cierres esta página.
      </p>
    </div>
  );
}

/** Si el hervor mismo falla, no tumba nada más (la pantalla de error lo sigue mostrando). */
class LimiteSilencioso extends Component<{ children: ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? null : this.props.children;
  }
}

/**
 * Motores del día de olla (macerado y hervor) y su franja de avisos, montados fuera de la app:
 * si la app cae en la pantalla de error, siguen avisando.
 */
function MotorHervorAislado() {
  const hidratado = useSyncExternalStore(suscribirNoop, leerCliente, leerServidor);
  const publicadas = useSyncExternalStore(suscribirRecetas, () => recetasPublicadas, () => null);
  const estado = useEstadoHervor();
  const macerado = useEstadoMacerado();
  if (!hidratado || (estado.inicioMs === null && macerado.inicioMs === null)) return null;
  const recetas = publicadas ?? recetasParaElHervor();
  const receta = recetas.find((r) => r.id === estado.recetaId) ?? null;
  const recetaMacerado = recetas.find((r) => r.id === macerado.recetaId) ?? null;
  return (
    <>
      {macerado.inicioMs !== null && (
        <MotorMacerado
          receta={recetaMacerado}
          hervor={estado}
          alIrAlMacerado={() => irAlMaceradoEnApp?.()}
        />
      )}
      {estado.inicioMs !== null && (
        <MotorHervor
          receta={receta}
          alIrAlHervor={() => {
            if (irAlHervorEnApp) irAlHervorEnApp();
            else document.getElementById("hervor-en-error")?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
        />
      )}
      <FranjaAvisos />
    </>
  );
}

/* ─────────────────────────── Límite de error ─────────────────────────── */

interface EstadoLimite {
  error: Error | null;
  confirmarBorrado: boolean;
  /** Qué se pierde al borrar, o por qué no se borró. */
  aviso: string | null;
  baseIlegible: boolean;
  /** Lo que enseñó el primer toque: si cambió al confirmar, no se borra. */
  mostrado?: string;
}

class LimiteErrorBitacora extends Component<{ children: ReactNode }, EstadoLimite> {
  state: EstadoLimite = { error: null, confirmarBorrado: false, aviso: null, baseIlegible: false };

  static getDerivedStateFromError(error: Error) {
    return { error, confirmarBorrado: false, aviso: null, baseIlegible: false };
  }

  quitarRecetaAbierta = () => {
    const a = almacen();
    try {
      const activa = leer(a, CLAVE_STORAGE_ACTIVA);
      const lista: unknown = JSON.parse(leer(a, CLAVE_STORAGE_RECETAS) ?? "[]");
      if (Array.isArray(lista)) {
        const esActiva = (r: unknown) => typeof r === "object" && r !== null && (r as { id?: unknown }).id === activa;
        const idx = Math.max(0, lista.findIndex(esActiva));
        apartarEnCuarentena(a, lista.slice(idx, idx + 1));
        escribir(a, CLAVE_STORAGE_RECETAS, JSON.stringify(lista.filter((_, i) => i !== idx)));
      } else {
        apartarEnCuarentena(a, [lista]);
        quitar(a, CLAVE_STORAGE_RECETAS);
      }
      quitar(a, CLAVE_STORAGE_ACTIVA);
    } catch {
      quitar(a, CLAVE_STORAGE_RECETAS);
    }
    window.location.reload();
  };

  borrarTodo = async () => {
    if (!this.state.confirmarBorrado) {
      try {
        const resumen = await conLimite(resumenParaBorrar(baseLocal));
        const aviso = textoParaBorrar(resumen);
        this.setState({ confirmarBorrado: true, aviso, baseIlegible: false, mostrado: resumen.mostrado });
      } catch {
        this.setState({
          confirmarBorrado: true, baseIlegible: true,
          aviso: "No se pudieron leer los baches guardados. Si borras, se pierden.",
        });
      }
      return;
    }
    try {
      if (!this.state.baseIlegible) {
        const cambio = await sinVueltasSiHayNube(
          () => borrarTodoLocal(baseLocal, window.localStorage, this.state.mostrado, window.sessionStorage));
        if (cambio) {
          this.setState({ aviso: textoCambioAlBorrar(cambio), mostrado: cambio.mostrado });
          return;
        }
      } else if (await borrarBaseIlegible(
        baseLocal, window.localStorage, undefined, undefined, window.sessionStorage) === "pendiente") {
        this.setState({ aviso: AVISO_PENDIENTE });
        return;
      }
    } catch {
      this.setState({ confirmarBorrado: false, aviso: "No se pudo borrar: no se borró nada." });
      return;
    }
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="estampa-sitio pb-32">
        <main className="estampa-contenedor mt-5">
          <section role="alert" className="th-papel th-hoja p-5 space-y-3">
            <h1 className="th-titulo-seccion">
              <AlertTriangle className="w-6 h-6 text-[color:var(--th-acento-papel)]" />
              La Bitácora no pudo abrir esta receta
            </h1>
            <AvisoHervorEnError />
            <p>
              Algún dato guardado está dañado o es de otra versión. Tus recetas siguen guardadas en este dispositivo.
              Primero baja un respaldo; después quita la receta que falla.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="th-btn-primario"
                onClick={async () => {
                  const aviso = await exportarRespaldoCompleto(recetasPublicadas ?? undefined);
                  if (aviso) this.setState({ aviso });
                }}
              >
                <Download className="w-4 h-4" /> Exportar todo (respaldo)
              </button>
              <button type="button" className="th-btn-secundario" onClick={this.quitarRecetaAbierta}>
                <Trash2 className="w-4 h-4" /> Quitar la receta dañada
              </button>
              <button type="button" className="th-btn-secundario" onClick={() => this.setState({ error: null })}>
                <RotateCcw className="w-4 h-4" /> Reintentar
              </button>
              <button
                type="button"
                className={this.state.confirmarBorrado ? "th-btn-primario" : "th-btn-secundario"}
                onClick={this.borrarTodo}
              >
                <Trash2 className="w-4 h-4" />
                {this.state.confirmarBorrado ? "Toca otra vez: borra TODAS las recetas y los baches" : "Borrar todos los datos"}
              </button>
            </div>
            {this.state.aviso && <p role="status">{this.state.aviso}</p>}
            <p className="th-ayuda">
              «Quitar la receta dañada» la aparta (sigue en el respaldo). Detalle técnico: {this.state.error.message}
            </p>
          </section>
        </main>
      </div>
    );
  }
}

/** Ajustes de Planta y Laboratorio que no se ven en Olla pero cambian sus números o se guardan con la receta. */
function ajustesProActivos(r: RecetaCervecera): string[] {
  const p = r.planta ?? {};
  const s = p.sales;
  const lista: string[] = [];
  if (s && (s.yesoCaSO4 > 0 || s.cloruroCaCl2 > 0 || s.epsomMgSO4 > 0 || s.bicarbonatoNaHCO3 > 0 || s.acidoMl > 0))
    lista.push("agua y sales");
  // El whirlpool que sale del lúpulo es parte de la receta; solo cuenta si en Pro se alargó
  const deLupulos = r.lupulos.reduce((m, l) => (l.uso === "whirlpool" && l.gramos > 0 ? Math.max(m, l.minutos) : m), 0);
  if ((r.minutosWhirlpool ?? 0) > deLupulos) lista.push("whirlpool");
  if (r.tempGranoPersonalizadaC !== null && r.tempGranoPersonalizadaC !== undefined) lista.push("temperatura del grano");
  if (r.absorcionDryHopLkg !== undefined && r.absorcionDryHopLkg !== ABSORCION_DRY_HOP_DEFECTO_LKG) lista.push("lo que retiene el dry hop");
  if (p.litrosEmbotellar != null || p.precioPintaPublicoCop != null || p.precioBotellaPublicoCop != null) lista.push("envasado y precios");
  return lista;
}

/**
 * Los tres niveles son tres páginas: Olla «/», Planta «/pro/» y Laboratorio «/laboratorio/» (ver
 * niveles.ts). Comparten las recetas (todo queda en este dispositivo) y lo que se ajusta en un nivel
 * se sigue aplicando en los otros aunque no se vea.
 */
export function BitacoraApp({ modo }: { modo: ModoBitacora }) {
  return (
    <>
      <LimiteSilencioso>
        <MotorHervorAislado />
      </LimiteSilencioso>
      <LimiteErrorBitacora>
        <ProveedorRegion>
          <BitacoraInterna modo={modo} />
        </ProveedorRegion>
      </LimiteErrorBitacora>
    </>
  );
}

/** Notas libres del lote (en Sencillo y en Pro): lo que pasó, lo que cambiarías la próxima vez. */
function NotasLote({ notas, alCambiar }: { notas: string; alCambiar: (n: string) => void }) {
  return (
    <section aria-labelledby="titulo-notas-lote" className="th-papel th-hoja p-4 md:p-5">
      <h2 id="titulo-notas-lote" className="th-titulo-seccion">
        <BookOpen className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Notas del lote
      </h2>
      <label htmlFor="input-notas-lote" className="th-ayuda block mt-1">
        Densidades medidas, qué salió distinto, qué cambiarías la próxima vez. Se guardan con la receta.
      </label>
      <textarea
        id="input-notas-lote"
        value={notas}
        onChange={(e) => alCambiar(e.target.value)}
        rows={4}
        maxLength={4000}
        className="th-input mt-2 w-full min-h-[7rem] font-normal"
      />
    </section>
  );
}

/** Un dato de la dirección actual (null en el servidor). */
function parametroUrl(clave: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(clave);
}

/** Dirección de cada nivel, con datos opcionales para abrir Planta en una pestaña y un campo. */
function urlDeModo(modo: ModoBitacora, datos: Record<string, string> = {}): string {
  const url = new URL(NIVELES.find((n) => n.id === modo)?.ruta ?? "/", window.location.href);
  for (const [k, v] of Object.entries(datos)) if (v) url.searchParams.set(k, v);
  return url.href;
}

/**
 * Texto del pie sobre el motor de cálculo. Al cervecero no le dice nada «Rust» ni «WebAssembly»:
 * solo se habla cuando algo falló (R-09: dice la verdad), y en palabras de todos los días. El
 * detalle técnico queda en los atributos data-motor del pie.
 */
function textoMotor(e: EstadoMotor): string {
  if (e.motor === "rust") return "";
  switch (e.motivo) {
    case "fallos":
      return "La calculadora pasó a su modo de respaldo tras varios fallos: los números siguen bien.";
    case "desactualizado":
      return "La calculadora usa su modo de respaldo hasta la próxima visita con señal: los números siguen bien.";
    default:
      return "";
  }
}

/* ─────────────────────────── App ─────────────────────────── */

function BitacoraInterna({ modo }: { modo: ModoBitacora }) {
  const hidratado = useSyncExternalStore(suscribirNoop, leerCliente, leerServidor);
  const { region } = useRegion();
  // Fuera del paquete Colombia el catálogo no trae precios: ejemplos, plantillas y BeerXML llegan sin ellos
  const conPrecios = usaPreciosCatalogo(region);
  const ejemplos = useMemo(() => (conPrecios ? RECETAS_EJEMPLO : RECETAS_EJEMPLO.map(sinPreciosCatalogo)), [conPrecios]);

  // Sin nada guardado se empieza con una receta en blanco; los ejemplos se cargan solo si se piden
  const [inicial] = useState(() => cargarRecetasIniciales(almacen(), recetasIniciales()));
  const [sinc] = useState(() => new SincronizadorRecetas(almacen(), inicial));
  const [recetas, setRecetas] = useState<RecetaCervecera[]>(inicial.recetas);
  const [recetaActivaId, setRecetaActivaId] = useState<string>(
    () => leer(almacen(), CLAVE_STORAGE_ACTIVA) || inicial.recetas[0].id
  );
  // Pro puede abrirse en una pestaña concreta: «/pro/?pestana=alquimista&buscar=…» (desde Sencillo)
  // Pro abre en la pestaña pedida por la dirección o, si no, en la última de esta sesión del
  // navegador (en el celular la página se recarga sola y no debe sacarlo de «Olla»)
  const [pestana, setPestanaEstado] = useState<PestanaPro>(() => {
    if (!esPlanta(modo)) return "receta";
    let guardada: string | null = null;
    try {
      guardada = typeof window === "undefined" ? null : window.sessionStorage.getItem(CLAVE_PESTANA_SESION);
    } catch {
      guardada = null;
    }
    const p = parametroUrl("pestana") ?? guardada;
    return pestanasDe(modo).find((t) => t.id === p)?.id ?? "receta";
  });
  const setPestana = (p: PestanaPro) => {
    setPestanaEstado(p);
    try {
      window.sessionStorage.setItem(CLAVE_PESTANA_SESION, p);
    } catch {
      // sin sessionStorage (modo privado estricto): solo no se recuerda
    }
  };
  const [busquedaAlquimista, setBusquedaAlquimista] = useState(() => ({
    termino: esPlanta(modo) ? (parametroUrl("buscar") ?? "") : "",
    turno: 0,
  }));
  const [filtroEstilo, setFiltroEstilo] = useState("");
  const [confirmando, setConfirmando] = useState<"borrar" | "restaurar" | "quitar" | null>(null);
  // «Borrar varias»: panel con casillas, doble toque y «Deshacer» por 10 s
  const [borrarVarias, setBorrarVarias] = useState(false);
  const [marcadas, setMarcadas] = useState<ReadonlySet<string>>(new Set());
  const [confirmarVarias, setConfirmarVarias] = useState(false);
  const [deshacerRecetas, setDeshacerRecetas] = useState<{ recetas: RecetaCervecera[]; activa: string; n: number } | null>(null);
  useEffect(() => {
    if (!deshacerRecetas) return;
    const id = window.setTimeout(() => setDeshacerRecetas(null), 10_000);
    return () => window.clearTimeout(id);
  }, [deshacerRecetas]);
  const [aviso, setAviso] = useState<Aviso | null>(inicial.aviso);
  /** R-01: el navegador no guardó. Aviso fijo hasta que se vuelva a guardar. */
  const [sinGuardar, setSinGuardar] = useState(false);
  const [respaldoBajado, setRespaldoBajado] = useState(false);
  const [imprimiendo, setImprimiendo] = useState(false);
  const entradaArchivo = useRef<HTMLInputElement>(null);
  const estadoHervor = useEstadoHervor();
  const motor = useSyncExternalStore(suscribirMotor, estadoMotor, estadoMotor);

  // Lo último en memoria (para guardar al cerrar y fusionar con otras pestañas fuera del render)
  const recetasRef = useRef(recetas);
  const activaRef = useRef(recetaActivaId);
  const temporizador = useRef<number | null>(null);

  /** Adopta una lista que llegó de otra pestaña y le cuenta al cervecero qué cambió. */
  const adoptarFusion = (f: ResultadoFusion) => {
    let lista = f.recetas;
    if (lista.length === 0) lista = recetasIniciales();
    recetasRef.current = lista;
    setRecetas(lista);
    const extra: string[] = [];
    if (!lista.some((r) => r.id === activaRef.current)) {
      // Si allá solo le dieron un id propio, la guardada como activa es la misma.
      const guardada = leer(almacen(), CLAVE_STORAGE_ACTIVA);
      const sigue = lista.find((r) => r.id === guardada);
      if (!sigue || f.borradas.length) extra.push("La receta que tenías abierta se borró en otra pestaña.");
      activaRef.current = (sigue ?? lista[0]).id;
      setRecetaActivaId(activaRef.current);
    }
    const a = textoFusion(f);
    if (a || extra.length) {
      setAviso({ tono: extra.length ? "alerta" : (a?.tono ?? "ok"), texto: [a?.texto, ...extra].filter(Boolean).join(" ") });
    }
    if (sinc.pendiente(lista)) programarGuardado();
  };

  /** Guarda ya lo que haya pendiente (fusionando con otras pestañas). true si quedó guardado. */
  const guardarAhora = (): boolean => {
    if (temporizador.current !== null) {
      window.clearTimeout(temporizador.current);
      temporizador.current = null;
    }
    const r = sinc.guardar(recetasRef.current);
    if (r.fusion) adoptarFusion({ ...r.fusion, recetas: r.recetas });
    setSinGuardar(!r.ok);
    return r.ok;
  };

  const programarGuardado = () => {
    if (temporizador.current !== null) window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => {
      temporizador.current = null;
      guardarAhora();
    }, ESPERA_GUARDADO_MS);
  };

  const guardarRef = useRef(guardarAhora);
  const adoptarRef = useRef(adoptarFusion);
  useEffect(() => {
    guardarRef.current = guardarAhora;
    adoptarRef.current = adoptarFusion;
  });

  // Recetas para el hervor (que vive fuera del límite de error) y botón «Ir» de su barra
  useEffect(() => {
    publicarRecetas(recetas);
  }, [recetas]);

  // Motor de cálculo: arranca en TypeScript y pasa a Rust (WebAssembly) cuando carga
  useEffect(() => {
    void iniciarMotorRust();
  }, []);

  // Sin conexión: service worker solo en producción y fuera de la app Tauri (allí todo va empaquetado)
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || esTauri() || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    // Lo que ya cargó la página (también el puente del motor, que se pide con import()) queda
    // guardado aunque en la primera visita el service worker aún no la controlara (R-06)
    void iniciarMotorRust()
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        const rutas = performance.getEntriesByType("resource").map((e) => e.name);
        reg.active?.postMessage({ tipo: "guardar", rutas });
      })
      .catch(() => {});
  }, []);

  // Varias pestañas (R-02): lo que otra guarda se fusiona aquí; al irse, se guarda ya (R-11)
  useEffect(() => {
    const alCambiarOtra = (e: StorageEvent) => {
      if (e.storageArea !== window.localStorage) return;
      if (e.key !== null && e.key !== CLAVE_STORAGE_RECETAS) return;
      const f = sinc.recibir(recetasRef.current, e.key === null ? null : e.newValue);
      if (f) adoptarRef.current(f);
    };
    const alOcultar = () => {
      if (document.visibilityState === "hidden") guardarRef.current();
      else {
        const f = sinc.revisar(recetasRef.current);
        if (f) adoptarRef.current(f);
      }
    };
    const alSalir = () => guardarRef.current();
    const alVolver = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      const f = sinc.revisar(recetasRef.current);
      if (f) adoptarRef.current(f);
    };
    window.addEventListener("storage", alCambiarOtra);
    document.addEventListener("visibilitychange", alOcultar);
    window.addEventListener("pagehide", alSalir);
    window.addEventListener("pageshow", alVolver);
    return () => {
      window.removeEventListener("storage", alCambiarOtra);
      document.removeEventListener("visibilitychange", alOcultar);
      window.removeEventListener("pagehide", alSalir);
      window.removeEventListener("pageshow", alVolver);
      guardarRef.current();
    };
  }, [sinc]);

  // Con cambios sin guardar, el navegador pregunta antes de cerrar
  useEffect(() => {
    if (!sinGuardar) return;
    const antes = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", antes);
    return () => window.removeEventListener("beforeunload", antes);
  }, [sinGuardar]);

  // Al imprimir (botón o Ctrl+P) se arma la hoja completa, sin importar la pestaña
  useEffect(() => {
    const antes = () => flushSync(() => setImprimiendo(true));
    const despues = () => setImprimiendo(false);
    window.addEventListener("beforeprint", antes);
    window.addEventListener("afterprint", despues);
    return () => {
      window.removeEventListener("beforeprint", antes);
      window.removeEventListener("afterprint", despues);
    };
  }, []);

  const fijarActiva = (id: string) => {
    activaRef.current = id;
    setRecetaActivaId(id);
    escribir(almacen(), CLAVE_STORAGE_ACTIVA, id);
  };

  /** Cambia la lista. `ya` = guardar al instante (acciones grandes); si no, al dejar de teclear. */
  const guardar = (nuevas: RecetaCervecera[], activaId: string, ya = true): boolean => {
    recetasRef.current = nuevas;
    setRecetas(nuevas);
    fijarActiva(activaId);
    if (ya) return guardarAhora();
    programarGuardado();
    return true;
  };

  const recetaActiva =
    recetas.find((r) => r.id === recetaActivaId) ?? recetas[0] ?? recetasIniciales()[0];
  // ¿Hay alguna receta de ejemplo en la lista (editada o no)?
  // Estilos que pasan el filtro (sin tildes ni mayúsculas); el elegido siempre queda en la lista
  const gruposFiltrados = useMemo(() => {
    const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = norm(filtroEstilo.trim());
    if (!q) return GRUPOS_ESTILO;
    return GRUPOS_ESTILO.map(
      ([g, lista]) =>
        [g, lista.filter((e) => e.id === recetaActiva.estiloId || norm(`${e.nombre} ${e.codigoBjcp} ${g}`).includes(q))] as const
    ).filter(([, lista]) => lista.length > 0);
  }, [filtroEstilo, recetaActiva.estiloId]);
  // «Quitar ejemplos» solo si queda alguno sin tocar (los editados no se quitan)
  const hayEjemplosSinCambios = useMemo(() => quitarEjemplosSinCambios(recetas, ejemplos).quitadas > 0, [recetas, ejemplos]);
  const tieneEjemplos = recetas.some((r) => ejemplos.some((e) => r.id === e.id || r.id.startsWith(`${e.id}-`)));
  const recetaHervor = recetas.find((r) => r.id === estadoHervor.recetaId) ?? null;

  const actualizarRecetaActiva = (parcial: Partial<RecetaCervecera>) => {
    const base = recetasRef.current.find((r) => r.id === recetaActiva.id) ?? recetaActiva;
    const cambiada: RecetaCervecera = { ...base, ...parcial, actualizadaEn: ahoraIso() };
    // Una malta o lúpulo que entra del catálogo trae el precio colombiano: fuera de Colombia, en 0
    const actualizada = conPrecios ? cambiada : quitarPreciosNuevos(base, cambiada);
    guardar(
      recetasRef.current.map((r) => (r.id === base.id ? actualizada : r)),
      base.id,
      false
    );
  };

  const seleccionarReceta = (id: string) => {
    setConfirmando(null);
    setAviso(null);
    fijarActiva(id);
  };

  /** Pasa a la otra página: guarda ya lo pendiente y recuerda dónde quedó el cervecero. */
  const cambiarModo = (nuevo: ModoBitacora, datos: Record<string, string> = {}) => {
    if (nuevo === modo && Object.keys(datos).length === 0) return;
    // SOLO en `prueba/pantallas-nube`: cambiar de página llevaría a los datos de verdad.
    if ("PAILA_NUBE_DE_PRUEBA" in window) return;
    guardarAhora();
    escribir(almacen(), CLAVE_STORAGE_MODO, nuevo);
    window.location.assign(urlDeModo(nuevo, datos));
  };

  const duplicarReceta = () => {
    const copia: RecetaCervecera = {
      ...recetaActiva,
      id: `lote-${sello()}`,
      nombre: `${recetaActiva.nombre} (copia)`,
      actualizadaEn: ahoraIso(),
    };
    guardar([copia, ...recetasRef.current], copia.id);
  };

  // La receta inicial y las de ejemplo tienen el mismo id en todos los equipos: antes de su primer
  // bache se le da uno propio (spec 7a §3). null: no cupo y no cambió nada.
  // «Ver» y «Abrir»: en Planta es una pestaña; en Olla, la sección del final.
  const abrirBache = (localId: string, conFrase: boolean) => {
    pedirAbrirBache(localId, conFrase);
    if (esPlanta(modo)) setPestana("baches");
    else document.getElementById("mis-baches")?.scrollIntoView({ behavior: "smooth" });
  };

  const darleIdPropio = (id: string): RecetaCervecera | null => {
    const disco = almacen();
    if (!disco || !guardarAhora()) return null;
    const nuevo = `lote-${sello()}`;
    if (!darIdPropio(disco, id, nuevo, [memoriaCocciones, memoriaHervor, memoriaMacerado, memoriaCierres])) return null;
    const lista = sinc.releer();
    if (!lista) return null;
    // Antes que nada: el hervor en marcha tiene que encontrar su receta.
    publicarRecetas(lista);
    recetasRef.current = lista;
    setRecetas(lista);
    fijarActiva(nuevo);
    setDeshacerRecetas(null);
    setMarcadas(new Set());
    return lista.find((r) => r.id === nuevo) ?? null;
  };

  // «Nueva»: desde cero (sin maltas ni lúpulos) o con la plantilla APA de 20 L.
  // De la abierta solo toma la zona (N1, PP1, PP10). Queda guardada al instante.
  const nuevaReceta = (plantilla = false) => {
    setConfirmando(null);
    const base = crearRecetaNueva(recetaActiva, { vacia: !plantilla });
    // Arranca con la eficiencia aprendida de tus cocciones (o la base del método)
    const aprendida = eficienciaAprendida(obtenerCocciones(), metodoDe(base));
    const nueva: RecetaCervecera = {
      ...(conPrecios ? base : sinPreciosCatalogo(base)),
      eficienciaBrewhousePct: aprendida ? Math.min(92, Math.max(45, aprendida.pct)) : EFICIENCIA_INICIAL[metodoDe(base)],
      // «Receta nueva 2», «3»…: en la lista no quedan dos iguales
      nombre: nombreSinRepetir(plantilla ? "Pale Ale de base" : base.nombre, recetasRef.current.map((r) => r.nombre)),
      actualizadaEn: ahoraIso(),
    };
    const ok = guardar([nueva, ...recetasRef.current], nueva.id);
    setAviso(
      ok
        ? {
            tono: "ok",
            texto: plantilla
              ? "Receta nueva con base de Pale Ale de 20 L: cámbiale el nombre y ajústala a tu gusto."
              : "Receta nueva en blanco: ponle nombre y agrega maltas, lúpulos y levadura en «Receta». Se guarda sola en este dispositivo.",
          }
        : { tono: "alerta", texto: "La receta nueva se ve en pantalla, pero el navegador no la pudo guardar." }
    );
  };

  const borrarReceta = () => {
    if (confirmando !== "borrar") {
      setConfirmando("borrar");
      return;
    }
    setConfirmando(null);
    const nombreBorrada = recetaActiva.nombre.trim() || "Sin nombre";
    const restantes = recetasRef.current.filter((r) => r.id !== recetaActiva.id);
    // Si era la última, queda una en blanco para seguir trabajando
    const lista = restantes.length > 0 ? restantes : [{ ...crearRecetaNueva(recetaActiva, { vacia: true }), actualizadaEn: ahoraIso() }];
    const ok = guardar(lista, lista[0].id);
    setAviso(
      ok
        ? { tono: "ok", texto: `Se borró «${nombreBorrada}».${restantes.length === 0 ? " Queda una receta en blanco." : ""}` }
        : { tono: "alerta", texto: "Se borró en pantalla, pero el navegador no pudo guardar el cambio." }
    );
  };

  const borrarMarcadas = () => {
    if (marcadas.size === 0) return;
    if (!confirmarVarias) {
      setConfirmarVarias(true);
      return;
    }
    setConfirmarVarias(false);
    const antes = recetasRef.current;
    const activaAntes = activaRef.current;
    const restantes = antes.filter((r) => !marcadas.has(r.id));
    // Si se borran todas, queda una en blanco para seguir trabajando
    const lista = restantes.length > 0 ? restantes : [{ ...crearRecetaNueva(recetaActiva, { vacia: true }), actualizadaEn: ahoraIso() }];
    const activa = lista.some((r) => r.id === activaAntes) ? activaAntes : lista[0].id;
    if (!guardar(lista, activa)) {
      setAviso({ tono: "alerta", texto: "Se borraron en pantalla, pero el navegador no pudo guardar el cambio." });
      return;
    }
    setDeshacerRecetas({ recetas: antes, activa: activaAntes, n: antes.length - restantes.length });
    setMarcadas(new Set());
    setBorrarVarias(false);
    setAviso(null);
  };

  const deshacerBorrado = () => {
    if (!deshacerRecetas) return;
    const { recetas: antes, activa, n } = deshacerRecetas;
    setDeshacerRecetas(null);
    const ok = guardar(antes, activa);
    setAviso(
      ok
        ? { tono: "ok", texto: n === 1 ? "Volvió la receta." : `Volvieron las ${n} recetas.` }
        : { tono: "alerta", texto: "No se pudo deshacer: el navegador no guardó el cambio." }
    );
  };

  const quitarEjemplos = () => {
    if (confirmando !== "quitar") {
      setConfirmando("quitar");
      return;
    }
    setConfirmando(null);
    const { recetas: quedan, quitadas, editados } = quitarEjemplosSinCambios(recetasRef.current, ejemplos);
    const notaEditados =
      editados > 0
        ? ` ${editados === 1 ? "Un ejemplo que editaste se quedó" : `${editados} ejemplos que editaste se quedaron`}: si no lo${editados === 1 ? "" : "s"} quieres, bórralo${editados === 1 ? "" : "s"} con «Borrar».`
        : "";
    if (quitadas === 0) {
      setAviso({ tono: "ok", texto: `No hay ejemplos sin cambios para quitar.${notaEditados}` });
      return;
    }
    const lista = quedan.length > 0 ? quedan : [{ ...crearRecetaNueva(recetaActiva, { vacia: true }), actualizadaEn: ahoraIso() }];
    const activa = lista.some((r) => r.id === recetaActiva.id) ? recetaActiva.id : lista[0].id;
    const ok = guardar(lista, activa);
    setAviso(
      ok
        ? { tono: "ok", texto: `Se ${quitadas === 1 ? "quitó 1 receta" : `quitaron ${quitadas} recetas`} de ejemplo.${notaEditados}` }
        : { tono: "alerta", texto: "Los ejemplos se quitaron en pantalla, pero el navegador no pudo guardar el cambio." }
    );
  };

  // Desde el selector o la invitación se cargan sin doble toque (no se pierde nada)
  const restaurarEjemplos = (sinConfirmar = false) => {
    if (!sinConfirmar && confirmando !== "restaurar") {
      setConfirmando("restaurar");
      return;
    }
    setConfirmando(null);
    // Añade los ejemplos que falten; si editaste uno, tu versión se queda y el original entra como copia
    const repuestas = reponerEjemplos(recetasRef.current, ejemplos, String(sello()));
    const { anadidas } = repuestas;
    // La receta en blanco del primer arranque sobra cuando llegan los ejemplos (si nadie la tocó)
    const sinBlanco = repuestas.recetas.filter((r) => !esRecetaInicialSinTocar(r));
    const nuevas = sinBlanco.length > 0 ? sinBlanco : repuestas.recetas;
    if (anadidas === 0) {
      setAviso({ tono: "ok", texto: "Ya tienes todos los ejemplos sin cambios." });
      return;
    }
    const ok = guardar(nuevas, nuevas[0].id);
    setAviso(
      ok
        ? { tono: "ok", texto: `Se ${anadidas === 1 ? "añadió 1 receta" : `añadieron ${anadidas} recetas`} de ejemplo. Tus recetas siguen igual.` }
        : { tono: "alerta", texto: `Los ${anadidas} ejemplos se ven en pantalla, pero no se pudieron guardar.` }
    );
  };

  // Cálculos en tiempo real
  const fisica = calcularFisicaAltitud(recetaActiva);
  const agua = calcularTermodinamicaYAgua(recetaActiva, fisica);
  const metricas = calcularMetricasReceta(recetaActiva, fisica, agua);

  const exportarRecetaJson = () => {
    descargarJson(nombreArchivoReceta(recetaActiva.nombre, hoy()), {
      formato: FORMATO_EXPORTACION,
      version: VERSION_ESQUEMA_RECETA,
      exportadoEn: ahoraIso(),
      receta: recetaActiva,
      fisicaAltitud: fisica,
      termodinamicaAgua: agua,
      metricasCalculadas: metricas,
    });
  };

  const bajarRespaldo = async () => {
    guardarAhora();
    const aviso = await exportarRespaldoCompleto(recetasRef.current);
    if (aviso) setAviso({ tono: "alerta", texto: aviso });
    setRespaldoBajado(true);
  };

  /** Con el respaldo ya bajado, la cuarentena se puede vaciar para liberar espacio. */
  const vaciarCuarentena = () => {
    quitar(almacen(), CLAVE_STORAGE_CUARENTENA);
    if (guardarAhora()) setAviso({ tono: "ok", texto: "Se liberó espacio y tus recetas quedaron guardadas." });
  };

  /** Importa un JSON de Bitácora de Olla o un BeerXML (.xml de Brewfather, Brewer's Friend, BeerSmith…). */
  const importarArchivo = async (archivo: File | undefined) => {
    if (!archivo) return;
    let texto: string;
    try {
      texto = await leerTextoArchivo(archivo);
    } catch {
      setAviso({ tono: "alerta", texto: "No se pudo leer el archivo." });
      return;
    }
    let resultado: ResultadoImportacion;
    // La parte de los baches de una copia: va antes que las recetas y se avisa aparte.
    let baches: { texto: string; detalle: string[]; alerta: boolean } | null = null;
    // La parte de los baches tal como viene: decide si la receta inicial se quita.
    let almacenLocal: unknown;
    const deBeerXml = esBeerXml(texto);
    if (deBeerXml) {
      const xml = recetasDeBeerXml(texto, recetaActiva, sello());
      const r = interpretarArchivoImportado({ recetas: conPrecios ? xml.recetas : xml.recetas.map(sinPreciosCatalogo) });
      resultado = { ...r, avisos: [...xml.avisos, ...r.avisos] };
    } else {
      let datos: unknown;
      try {
        datos = JSON.parse(texto);
      } catch {
        setAviso({
          tono: "alerta",
          texto: /^\s*</.test(texto)
            ? "Ese XML no trae ninguna receta BeerXML."
            : "No se pudo leer el archivo: tiene que ser un JSON de Bitácora de Olla o un BeerXML (.xml).",
        });
        return;
      }
      if (datos !== null && typeof datos === "object" && "beerjson" in datos) {
        setAviso({
          tono: "alerta",
          texto: "Es un BeerJSON: todavía no se puede leer. Desde tu app, exporta la receta como BeerXML (.xml) e impórtala.",
        });
        return;
      }
      resultado = interpretarArchivoImportado(datos);
      const d = datos as { formato?: unknown; almacenLocal?: unknown; recetas?: unknown } | null;
      if (d?.almacenLocal !== undefined && /^TapHaus-Bitacora-de-Olla-v\d+$/.test(String(d.formato))) {
        almacenLocal = d.almacenLocal;
        baches = await restaurarConAviso(baseLocal, almacenLocal);
        avisarCambioBaches();
        // Una copia sin recetas pero con baches no es un error.
        if (Array.isArray(d.recetas) && d.recetas.length === 0) {
          setAviso(avisoCopiaSinRecetas(baches));
          return;
        }
      }
    }
    if (resultado.error) {
      setAviso({
        tono: "alerta",
        texto: baches ? `${baches.texto} ${resultado.error}` : resultado.error,
        detalle: [...(baches?.detalle ?? []), ...resultado.avisos],
      });
      return;
    }
    const marca0 = sello();
    const antes = recetasRef.current;
    const quedan = recetasQueQuedan(antes, almacenLocal);
    const conId = idsParaImportar(resultado.recetas, quedan, baches !== null, marca0)
      .map((r) => ({ ...r, actualizadaEn: ahoraIso() }));
    // Mismo nombre que una receta que ya tienes: se marca «(importada)» (N11)
    const { recetas: importadas, renombradas } = marcarNombresImportados(conId, quedan);
    const activaAntes = activaRef.current;
    const ok = guardar([...importadas, ...quedan], importadas[0].id);
    if (!ok) {
      // R-01: no se confirma lo que no quedó guardado; el archivo sigue en tu dispositivo
      const sin = listaTrasFallar(antes, recetasRef.current, importadas);
      recetasRef.current = sin;
      setRecetas(sin);
      fijarActiva(sin.some((r) => r.id === activaAntes) ? activaAntes : sin[0].id);
      setSinGuardar(sinc.pendiente(sin));
      setAviso({
        tono: "alerta",
        texto: `${baches ? `${baches.texto} Las recetas: ` : ""}No se importó: el almacenamiento del navegador está lleno y ${importadas.length === 1 ? "la receta no cabe" : `las ${importadas.length} recetas no caben`}. Baja un respaldo, borra recetas que no uses y vuelve a importar.`,
        detalle: baches?.detalle,
      });
      return;
    }
    const reparo = resultado.avisos.length ? (deBeerXml ? " Revisa esto:" : " Se repararon algunos datos:") : "";
    const marca =
      renombradas.length > 0
        ? ` Ya tenías ${renombradas.length === 1 ? `una receta «${renombradas[0]}»` : `${renombradas.length} recetas con esos nombres`}: se marcó «(importada)».`
        : "";
    const deRecetas =
      importadas.length === 1
        ? `Se importó «${importadas[0].nombre}».${marca}${reparo}`
        : `Se importaron ${importadas.length} recetas.${marca}${reparo}`;
    setAviso({
      tono: resultado.avisos.length > 0 || baches?.alerta ? "alerta" : "ok",
      texto: baches ? `${baches.texto} ${deRecetas}` : deRecetas,
      detalle: [...(baches?.detalle ?? []), ...resultado.avisos],
    });
  };

  const imprimir = () => {
    flushSync(() => setImprimiendo(true));
    window.print();
  };

  const irAlquimista = (termino = "") => {
    if (!esPlanta(modo)) {
      cambiarModo("pro", { pestana: "alquimista", buscar: termino });
      return;
    }
    setBusquedaAlquimista((previa) => ({ termino, turno: previa.turno + 1 }));
    setPestana("alquimista");
  };

  /** Desde Sencillo: abre la herramienta en Pro, en su pestaña, con el foco en su campo (N4). */
  const irAHerramienta = (p: PestanaPro, foco: string) => {
    cambiarModo("pro", { pestana: p, foco });
  };

  // Llegada a una página: Pro abre la pestaña y el campo pedidos; Sencillo, si el cervecero
  // dejó la app en Pro, lo lleva allá (la app instalada siempre abre en «/»)
  useEffect(() => {
    if (!hidratado) return;
    if (modo === "sencillo") {
      // Solo al abrir la app de cero (sin venir de otra página suya ni con «atrás»): si no, se
      // quedaría atrapado en Pro al tocar «atrás»
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const desdeLaApp = document.referrer !== "" && new URL(document.referrer).origin === window.location.origin;
      const abrioDeCero = !desdeLaApp && nav?.type !== "back_forward";
      const ultimo = leer(almacen(), CLAVE_STORAGE_MODO);
      if (abrioDeCero && esModo(ultimo) && ultimo !== "sencillo") {
        window.location.replace(urlDeModo(ultimo));
        return;
      }
      escribir(almacen(), CLAVE_STORAGE_MODO, "sencillo");
      return;
    }
    escribir(almacen(), CLAVE_STORAGE_MODO, modo);
    const q = new URLSearchParams(window.location.search);
    const foco = q.get("foco");
    if (foco) {
      window.setTimeout(() => {
        const el = document.getElementById(foco);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus({ preventScroll: true });
      }, 150);
    }
    if (q.size > 0) window.history.replaceState(null, "", window.location.pathname);
  }, [hidratado, modo]);

  const irAlCronometro = (recetaId: string | null) => {
    if (recetaId && recetasRef.current.some((r) => r.id === recetaId)) seleccionarReceta(recetaId);
    if (esPlanta(modo)) setPestana("olla");
    window.setTimeout(
      () => document.getElementById("cronometro-hervor")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      80
    );
  };
  /** Lleva a la tarjeta del macerado en curso (y a su medición de pH si toca). */
  const irAlMacerado = () => {
    const id = obtenerMaceradoId();
    if (id && recetasRef.current.some((r) => r.id === id)) seleccionarReceta(id);
    if (esPlanta(modo)) setPestana("olla");
    window.setTimeout(() => {
      const destino = document.getElementById("medir-ph") ?? document.getElementById("reloj-macerado");
      destino?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };
  // Botones «Ir» de las barras del hervor y del macerado (que viven fuera de la app)
  const irAlCronometroRef = useRef(irAlCronometro);
  const irAlMaceradoRef = useRef(irAlMacerado);
  const recetaHervorIdRef = useRef(estadoHervor.recetaId);
  useEffect(() => {
    irAlCronometroRef.current = irAlCronometro;
    irAlMaceradoRef.current = irAlMacerado;
    recetaHervorIdRef.current = estadoHervor.recetaId;
  });
  useEffect(() => {
    irAlHervorEnApp = () => irAlCronometroRef.current(recetaHervorIdRef.current);
    irAlMaceradoEnApp = () => irAlMaceradoRef.current();
    return () => {
      irAlHervorEnApp = null;
      irAlMaceradoEnApp = null;
    };
  }, []);


  /** Antes de hervir: el Rescate de densidad (en Pro, pestaña Rescate). */
  const irAlRescate = () => {
    if (!esPlanta(modo)) {
      irAHerramienta("alquimista", "input-sg-medida");
      return;
    }
    setPestana("alquimista");
    window.setTimeout(() => {
      const el = document.getElementById("input-sg-medida");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.focus({ preventScroll: true });
    }, 150);
  };

  const estiloBjcp =
    ESTILOS_BJCP.find((e) => e.id === recetaActiva.estiloId) ?? ESTILOS_BJCP[0];
  const formaVasoReal: FormaVaso =
    recetaActiva.formaVasoOverride !== "auto" && FORMAS_VASO.includes(recetaActiva.formaVasoOverride)
      ? recetaActiva.formaVasoOverride
      : formaVasoPorEstilo(estiloBjcp.nombre);
  // Sencillo: «Calculado para Medellín (1.495 m…)» o, con metros sueltos, «para 2.310 m»
  const lugarSencillo = lugarDeReceta(recetaActiva, region.pais);
  const metrosSencillo = formatearMetros(fisica.altitudMetros, obtenerPais(region.pais).locale);

  if (!hidratado) {
    // Lo que se ve mientras baja la app (en 3G pueden ser varios segundos: R-10)
    return (
      <div className="estampa-sitio">
        <FondoBotanico />
        <main className="estampa-contenedor mt-5">
          <div className="th-papel th-hoja p-5 space-y-2" role="status" aria-busy="true">
            <p className="th-nombre text-xl font-extrabold">
              Bitácora de <span className="th-destacado">Olla</span>
            </p>
            <p className="font-bold">Cargando la calculadora y tus recetas…</p>
            <p className="th-ayuda">
              Receta, macerado y agua, pH, hervor con alarmas, envasado y costos, calculados para la altura de tu
              zona. Tus recetas se guardan en este dispositivo y, después de la primera visita, la página abre sin
              señal.
            </p>
            <noscript>
              <p className="font-bold">Esta calculadora necesita JavaScript activado.</p>
            </noscript>
          </div>
        </main>
      </div>
    );
  }

  const propsModulo = {
    receta: recetaActiva,
    fisica,
    agua,
    metricas,
    modo,
    alCambiarReceta: actualizarRecetaActiva,
  };
  const ver = (p: PestanaPro) => imprimiendo || modo === "sencillo" || pestana === p;
  // Agua y sales, y el corrector de pH, son de Pro (en Sencillo se siguen aplicando si se ajustaron)
  const verPro = (p: PestanaPro) => imprimiendo || (esPlanta(modo) && pestana === p);
  const ajustesPro = ajustesProActivos(recetaActiva);
  const hayHervor = estadoHervor.inicioMs !== null && recetaHervor !== null;

  return (
    <div className={`estampa-sitio ${hayHervor ? "pb-32" : "pb-16"}`}>
      <FondoBotanico />

      {/* CABECERA: marca, modo y los cinco números de la receta */}
      <header className="estampa-cabecera">
        <div className="estampa-contenedor">
          <div className="th-papel th-hoja px-3 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex items-center gap-2 min-w-0">
              <Vaso
                vaso={{ forma: formaVasoReal, srm: metricas.srm, aproximado: false }}
                tamano="pequeno"
                className="h-7 min-[401px]:h-9 w-auto shrink-0"
                titulo={`Color de la receta: ${metricas.srm} SRM`}
              />
              <span className="th-nombre text-lg font-extrabold tracking-tight truncate">
                Bitácora de <span className="th-destacado">Olla</span>
              </span>
            </div>

            <div className="th-segmento" role="group" aria-label="Nivel">
              {NIVELES.map((n) => (
                <button key={n.id} type="button" aria-pressed={modo === n.id} onClick={() => cambiarModo(n.id)}>
                  {n.corto === n.nombre ? (
                    n.nombre
                  ) : (
                    <>
                      <span className="min-[401px]:hidden">{n.corto}</span>
                      <span className="hidden min-[401px]:inline">{n.nombre}</span>
                    </>
                  )}
                </button>
              ))}
            </div>

            <Cuenta base={baseLocal} />

            <dl className="w-full sm:w-auto flex items-baseline justify-between sm:justify-end gap-x-4 text-sm tabular-nums">
              {[
                ["OG", metricas.og.toFixed(3)],
                ["IBU", metricas.ibuRealAltura.toFixed(0)],
                ["SRM", metricas.srm.toFixed(1)],
                ["ABV", `${metricas.abv.toFixed(1)} %`],
                [
                  "Empaste",
                  // Un strike igual o por encima de la ebullición local no se puede calentar: no mostrarlo como cifra normal
                  agua.tempStrikeWaterC >= fisica.puntoEbullicionC ? "imposible" : `${agua.tempStrikeWaterC.toFixed(1)} °C`,
                ],
              ].map(([nombre, valor]) => (
                <div
                  key={nombre}
                  className={`items-baseline gap-1 whitespace-nowrap ${nombre === "Empaste" ? "hidden sm:flex" : "flex"}`}
                >
                  <dt className="th-tenue font-semibold">{nombre}</dt>
                  <dd className="font-extrabold text-base">{valor}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </header>

      <main className="estampa-contenedor mt-4 space-y-4">
        {/* RECETA ACTIVA Y ACCIONES */}
        <section aria-label="Receta activa" className="th-papel th-hoja p-4">
          {sinGuardar && (
            <div role="alert" className="th-aviso mb-3 th-solo-pantalla" data-sin-guardar>
              <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
              <div className="flex-1 min-w-0 space-y-2">
                <p>
                  <strong>No se pudo guardar: el almacenamiento del navegador está lleno.</strong> Tus últimos cambios
                  están solo en esta pantalla; si la cierras, se pierden. Baja un respaldo ahora.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="th-btn-primario" onClick={bajarRespaldo}>
                    <Download className="w-4 h-4" /> Bajar respaldo ahora
                  </button>
                  <button type="button" className="th-btn-secundario" onClick={() => guardarAhora()}>
                    <RotateCcw className="w-4 h-4" /> Reintentar guardar
                  </button>
                  {respaldoBajado && leer(almacen(), CLAVE_STORAGE_CUARENTENA) && (
                    <button type="button" className="th-btn-secundario" onClick={vaciarCuarentena}>
                      <Trash2 className="w-4 h-4" /> Liberar espacio: vaciar las recetas apartadas (ya están en el respaldo)
                    </button>
                  )}
                </div>
                <p className="th-ayuda">Para liberar espacio también puedes borrar recetas que ya no uses.</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="select-receta-activa" className="th-etiqueta block">
                Receta ({recetas.length} {recetas.length === 1 ? "guardada" : "guardadas"} en este dispositivo)
              </label>
              <select
                id="select-receta-activa"
                value={recetaActiva.id}
                onChange={(e) => {
                  // Las dos últimas opciones son acciones, no recetas
                  if (e.target.value === OPCION_NUEVA_VACIA) nuevaReceta(false);
                  else if (e.target.value === OPCION_CARGAR_EJEMPLOS) restaurarEjemplos(true);
                  else seleccionarReceta(e.target.value);
                }}
                className="th-select font-bold"
              >
                {recetas.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombre.trim() || "Sin nombre"} · {r.volumenFinalLitros} L
                    {r.id === estadoHervor.recetaId && estadoHervor.inicioMs !== null ? " · hirviendo" : ""}
                  </option>
                ))}
                <option value={OPCION_NUEVA_VACIA}>＋ Crear receta nueva desde cero</option>
                {!tieneEjemplos && <option value={OPCION_CARGAR_EJEMPLOS}>＋ Cargar recetas de ejemplo</option>}
              </select>
              {!tieneEjemplos && recetaActiva.fermentables.length === 0 && (
                <p className="th-ayuda mt-1">
                  Arranca agregando maltas, lúpulos y levadura en «Receta».{" "}
                  <button type="button" className="underline font-bold" onClick={() => restaurarEjemplos(true)}>
                    Ver recetas de ejemplo
                  </button>{" "}
                  si quieres guiarte.
                </p>
              )}
            </div>
            <div>
              <label htmlFor="input-nombre-receta" className="th-etiqueta block">
                Nombre
              </label>
              <input
                id="input-nombre-receta"
                type="text"
                value={recetaActiva.nombre}
                onChange={(e) => actualizarRecetaActiva({ nombre: e.target.value })}
                onBlur={(e) => {
                  // Al salir: sin espacios sobrantes y sin repetir el nombre de otra receta
                  const limpio = e.target.value.trim() || "Receta sin nombre";
                  const otros = recetasRef.current.filter((r) => r.id !== recetaActiva.id).map((r) => r.nombre);
                  const unico = nombreSinRepetir(limpio, otros);
                  if (unico !== recetaActiva.nombre) {
                    actualizarRecetaActiva({ nombre: unico });
                    if (unico !== limpio) setAviso({ tono: "ok", texto: `Ya tenías una receta «${limpio}»: esta queda como «${unico}».` });
                  }
                }}
                className="th-input font-bold"
              />
              {recetaActiva.subtitulo && <p className="th-ayuda mt-1">{recetaActiva.subtitulo}</p>}
            </div>
          </div>

          {/* Estilo: aparte del nombre. Agrupado como el BJCP 2021, más los modernos (BA y de mercado) */}
          <div className="mt-3">
            <label htmlFor="select-estilo-bjcp" className="th-etiqueta block">
              Estilo
            </label>
            {/* 137 estilos: un filtro corto antes del menú (hazy, stout, 21B, lager…) */}
            <input
              type="search"
              value={filtroEstilo}
              onChange={(e) => setFiltroEstilo(e.target.value)}
              placeholder="Buscar estilo: hazy, stout, pils, 21B…"
              aria-label="Buscar estilo"
              className="th-input mb-1.5"
            />
            <select
              id="select-estilo-bjcp"
              value={estiloBjcp.id}
              onChange={(e) => {
                const est = ESTILOS_BJCP.find((x) => x.id === e.target.value) ?? ESTILOS_BJCP[0];
                actualizarRecetaActiva({ estiloId: est.id, estiloNombre: est.nombre });
              }}
              className="th-select"
            >
              {gruposFiltrados.length === 0 && <option value={estiloBjcp.id}>{estiloBjcp.nombre}</option>}
              {gruposFiltrados.map(([grupo, estilos]) =>
                grupo === "Sin estilo" ? (
                  estilos.map((est) => (
                    <option key={est.id} value={est.id}>
                      {est.nombre}
                    </option>
                  ))
                ) : (
                  <optgroup key={grupo} label={grupo}>
                    {estilos.map((est) => (
                      <option key={est.id} value={est.id}>
                        {est.fuente !== "bjcp-2021" ? est.nombre : `${est.codigoBjcp} · ${est.nombre}`}
                      </option>
                    ))}
                  </optgroup>
                )
              )}
            </select>
            <p className="th-ayuda mt-1">
              {estiloBjcp.id === "sin-estilo"
                ? "Elige el estilo que quieres lograr: abajo verás sus rangos y qué cambiar en la receta."
                : `${
                    estiloBjcp.fuente === "bjcp-2021"
                      ? `BJCP 2021 · ${estiloBjcp.codigoBjcp}`
                      : estiloBjcp.fuente === "brewers-association"
                        ? "Brewers Association 2025"
                        : "Referencia sin guía oficial"
                  }${estiloBjcp.nota ? ` · ${estiloBjcp.nota}` : ""}`}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap items-start gap-2 th-solo-pantalla">
            <button type="button" onClick={() => nuevaReceta(false)} className="th-btn-secundario">
              <FilePlus2 className="w-4 h-4" />
              Nueva desde cero
            </button>
            <button type="button" onClick={exportarRecetaJson} className="th-btn-secundario">
              <Download className="w-4 h-4" />
              Exportar
            </button>
            <details className="group open:basis-full">
              <summary className="th-btn-secundario list-none [&::-webkit-details-marker]:hidden">
                Más acciones
                <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => nuevaReceta(true)} className="th-btn-secundario">
                  <FilePlus2 className="w-4 h-4" />
                  Nueva con base (Pale Ale 20 L)
                </button>
                <button type="button" onClick={duplicarReceta} className="th-btn-secundario">
                  <Copy className="w-4 h-4" />
                  Duplicar
                </button>
                <button type="button" onClick={imprimir} className="th-btn-secundario">
                  <Printer className="w-4 h-4" />
                  Imprimir hoja
                </button>
                <button
                  type="button"
                  onClick={() => entradaArchivo.current?.click()}
                  className="th-btn-secundario"
                >
                  <Upload className="w-4 h-4" />
                  Importar (JSON o BeerXML)
                </button>
                <button type="button" onClick={bajarRespaldo} className="th-btn-secundario">
                  <Save className="w-4 h-4" />
                  Respaldo de todas
                </button>
                <button
                  type="button"
                  onClick={borrarReceta}
                  className={confirmando === "borrar" ? "th-btn-primario" : "th-btn-secundario"}
                >
                  <Trash2 className="w-4 h-4" />
                  {confirmando === "borrar"
                    ? recetas.length <= 1
                      ? "Toca otra vez: se borra y queda una en blanco"
                      : "Toca otra vez para borrarla"
                    : "Borrar"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBorrarVarias(!borrarVarias);
                    setConfirmarVarias(false);
                    setMarcadas(new Set());
                  }}
                  aria-expanded={borrarVarias}
                  className="th-btn-secundario"
                >
                  <Trash2 className="w-4 h-4" />
                  Borrar varias…
                </button>
                <button
                  type="button"
                  onClick={() => restaurarEjemplos()}
                  className={confirmando === "restaurar" ? "th-btn-primario" : "th-btn-secundario"}
                >
                  <RotateCcw className="w-4 h-4" />
                  {confirmando === "restaurar"
                    ? "Toca otra vez: añade los ejemplos que falten (tus cambios se quedan)"
                    : "Cargar ejemplos"}
                </button>
                {hayEjemplosSinCambios && (
                  <button
                    type="button"
                    onClick={quitarEjemplos}
                    className={confirmando === "quitar" ? "th-btn-primario" : "th-btn-secundario"}
                  >
                    <Trash2 className="w-4 h-4" />
                    {confirmando === "quitar"
                      ? "Toca otra vez: quita los ejemplos que no has tocado"
                      : "Quitar ejemplos"}
                  </button>
                )}
                {confirmando && (
                  <button type="button" onClick={() => setConfirmando(null)} className="th-btn-secundario">
                    Cancelar
                  </button>
                )}
              </div>
            </details>
            <input
              ref={entradaArchivo}
              type="file"
              accept=".json,.xml,application/json,application/xml,text/xml"
              className="hidden"
              onChange={(e) => {
                void importarArchivo(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>

          {borrarVarias && (
            <div className="th-dato mt-3" role="group" aria-labelledby="titulo-borrar-varias">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="titulo-borrar-varias" className="font-bold">
                  Marca las recetas que quieres borrar
                </h3>
                <button
                  type="button"
                  className="font-bold underline min-h-[44px]"
                  onClick={() => {
                    setConfirmarVarias(false);
                    setMarcadas(marcadas.size === recetas.length ? new Set() : new Set(recetas.map((r) => r.id)));
                  }}
                >
                  {marcadas.size === recetas.length ? "Ninguna" : "Marcar todas"}
                </button>
              </div>
              <ul className="mt-2 space-y-1 max-h-72 overflow-y-auto">
                {recetas.map((r) => (
                  <li key={r.id}>
                    <label className="th-fila flex items-center gap-2 min-h-[44px] text-sm">
                      <input
                        type="checkbox"
                        className="w-5 h-5 shrink-0 accent-[color:var(--th-texto-papel)]"
                        checked={marcadas.has(r.id)}
                        onChange={(e) => {
                          setConfirmarVarias(false);
                          const nuevas = new Set(marcadas);
                          if (e.target.checked) nuevas.add(r.id);
                          else nuevas.delete(r.id);
                          setMarcadas(nuevas);
                        }}
                      />
                      <span className="flex-1 min-w-0">
                        <strong>{r.nombre.trim() || "Sin nombre"}</strong> · {r.volumenFinalLitros} L
                        <span className="block th-tenue">{r.subtitulo || r.estiloNombre} · {r.actualizadaEn.slice(0, 10)}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={borrarMarcadas}
                  className={confirmarVarias ? "th-btn-primario" : "th-btn-secundario"}
                  disabled={marcadas.size === 0}
                >
                  <Trash2 className="w-4 h-4" />
                  {marcadas.size === 0
                    ? "Marca al menos una"
                    : confirmarVarias
                      ? `Toca otra vez: borra ${marcadas.size === 1 ? "1 receta" : `${marcadas.size} recetas`}`
                      : `Borrar ${marcadas.size === 1 ? "1 receta" : `${marcadas.size} recetas`}`}
                </button>
                <button
                  type="button"
                  className="th-btn-secundario"
                  onClick={() => {
                    setBorrarVarias(false);
                    setConfirmarVarias(false);
                    setMarcadas(new Set());
                  }}
                >
                  Cancelar
                </button>
              </div>
              <p className="th-ayuda">Después de borrar tienes 10 segundos para deshacer. «Respaldo de todas» guarda una copia antes.</p>
            </div>
          )}

          {deshacerRecetas && (
            <div role="status" className="th-aviso mt-3">
              <span className="flex-1">
                Se {deshacerRecetas.n === 1 ? "borró 1 receta" : `borraron ${deshacerRecetas.n} recetas`}.
              </span>
              <button type="button" className="th-btn-primario shrink-0" onClick={deshacerBorrado}>
                <RotateCcw className="w-4 h-4" aria-hidden /> Deshacer
              </button>
            </div>
          )}

          {aviso && (
            <div role="status" className="th-aviso mt-3" data-tono={aviso.tono === "ok" ? "ok" : undefined}>
              <div className="flex-1 min-w-0">
                <p>{aviso.texto}</p>
                {aviso.detalle && aviso.detalle.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-xs space-y-0.5">
                    {aviso.detalle.slice(0, 6).map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                    {aviso.detalle.length > 6 && <li>y {aviso.detalle.length - 6} más.</li>}
                  </ul>
                )}
              </div>
              <button type="button" className="font-bold underline min-h-[44px]" onClick={() => setAviso(null)}>
                Cerrar
              </button>
            </div>
          )}

          {modo === "sencillo" ? (
            <>
              <p className="th-ayuda">
                Calculado para{" "}
                {lugarSencillo ? (
                  <>
                    <strong>{lugarSencillo}</strong> ({metrosSencillo}, hierve a {fisica.puntoEbullicionC.toFixed(1)} °C).
                  </>
                ) : (
                  <>
                    <strong>{metrosSencillo}</strong> (hierve a {fisica.puntoEbullicionC.toFixed(1)} °C).
                  </>
                )}{" "}
                Ciudad, agua y sales, pH, equipo y costos:{" "}
                <a
                  // SOLO en `prueba/pantallas-nube`: sin dirección, ni el clic central sale a la app de verdad.
                  href={typeof window !== "undefined" && "PAILA_NUBE_DE_PRUEBA" in window ? undefined : "/pro/"}
                  className="font-bold underline"
                  onClick={(e) => {
                    e.preventDefault();
                    cambiarModo("pro");
                  }}
                >
                  nivel Planta
                </a>
                .
              </p>
              <div className="th-solo-pantalla">
                <BotonUbicacion
                  compacto
                  receta={recetaActiva}
                  fisica={fisica}
                  alCambiarReceta={actualizarRecetaActiva}
                  alPedirMetros={() => cambiarModo("pro", { pestana: "zona" })}
                />
              </div>
              {ajustesPro.length > 0 && (
                <p className="th-ayuda mt-1" data-ajustes-pro>
                  Esta receta tiene ajustes de Planta o Laboratorio ({ajustesPro.join(", ")}): se guardan y se siguen
                  aplicando.
                </p>
              )}
              <nav aria-label="Ir a" className="mt-3 flex gap-1.5 overflow-x-auto th-solo-pantalla">
                {ANCLAS_SENCILLO.map((a) => (
                  <a key={a.id} href={`#${a.id}`} className="th-btn-secundario shrink-0 min-h-[44px]! px-3!">
                    {a.label}
                  </a>
                ))}
              </nav>
              <details className="th-plegable mt-2 th-solo-pantalla">
                <summary>
                  <Wrench className="w-4 h-4" aria-hidden /> Rescate, refractómetro y azúcar para embotellar
                </summary>
                <ul className="mt-1 space-y-2">
                  {HERRAMIENTAS_SENCILLO.map((h) => (
                    <li key={h.foco} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button
                        type="button"
                        className="th-btn-secundario min-h-[44px]!"
                        onClick={() => irAHerramienta(h.pestana, h.foco)}
                      >
                        {h.label}
                      </button>
                      <span className="th-ayuda">{h.detalle} (se abre en Planta)</span>
                    </li>
                  ))}
                </ul>
              </details>
            </>
          ) : (
            <nav aria-label="Módulos" className="mt-4 pt-3 th-filete-doble grid grid-cols-3 sm:flex sm:flex-wrap gap-1.5 sm:gap-2">
              {pestanasDe(modo).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={pestana === tab.id}
                  onClick={() => setPestana(tab.id)}
                  className="th-btn-secundario min-h-[44px]! px-2! sm:px-4!"
                >
                  <span className="sm:hidden">{tab.corto}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              ))}
            </nav>
          )}
        </section>

        {ver("receta") && (
          <div id="seccion-receta" className="scroll-mt-40">
            <ConstructorReceta key={recetaActiva.id} {...propsModulo} alIrAlquimista={irAlquimista} />
          </div>
        )}

        {ver("maceracion") && (
          <div id="seccion-maceracion" className="scroll-mt-40 space-y-4">
            <CalculadoraMaceracion key={recetaActiva.id} {...propsModulo} />
            <TuAgua key={`agua-${recetaActiva.id}`} {...propsModulo} />
            {verPro("maceracion") && <AguaObjetivo key={`obj-${recetaActiva.id}`} {...propsModulo} />}
            {verPro("maceracion") && <QuimicaAgua key={recetaActiva.id} {...propsModulo} />}
          </div>
        )}

        {ver("olla") && (
          <div id="seccion-ph" className="scroll-mt-40 space-y-4">
            <RelojMacerado key={`mac-${recetaActiva.id}`} {...propsModulo} alIrARescate={irAlRescate} />
            {verPro("olla") && <CorrectorPh key={recetaActiva.id} {...propsModulo} />}
            <CronometroHervor receta={recetaActiva} alIrAReceta={(id) => irAlCronometro(id)} />
            <MedicionesLote key={`med-${recetaActiva.id}`} {...propsModulo} />
            {/* Sin `key` por receta: al darle id propio, el formulario abierto sigue. */}
            <GuardarBache
              receta={recetaActiva}
              metricas={metricas}
              base={baseLocal}
              alPrepararReceta={darleIdPropio}
              alAbrir={abrirBache}
            />
            <NotasLote
              key={recetaActiva.id}
              notas={recetaActiva.notasCervecero}
              alCambiar={(notasCervecero) => actualizarRecetaActiva({ notasCervecero })}
            />
          </div>
        )}

        {/* En Planta, su pestaña; en Olla, al final. */}
        {(esPlanta(modo) ? pestana === "baches" && !imprimiendo : true) && <MisBaches base={baseLocal} alBajarCopia={() => void bajarRespaldo()} />}

        {esPlanta(modo) && pestana === "zona" && !imprimiendo && (
          <SelectorZona key={recetaActiva.id} receta={recetaActiva} fisica={fisica} alCambiarReceta={actualizarRecetaActiva} />
        )}

        {((esPlanta(modo) && pestana === "planta") || imprimiendo) && <CalculosPlanta key={recetaActiva.id} {...propsModulo} />}

        {esLaboratorio(modo) && pestana === "curiosidades" && !imprimiendo && (
          <Curiosidades receta={recetaActiva} fisica={fisica} agua={agua} metricas={metricas} />
        )}

        {esPlanta(modo) && pestana === "alquimista" && !imprimiendo && (
          <AlquimistaIA
            key={`${recetaActiva.id}-${busquedaAlquimista.turno}`}
            {...propsModulo}
            busquedaInicial={busquedaAlquimista.termino}
          />
        )}

        <footer
          className="th-papel th-hoja p-4 flex flex-wrap items-center justify-between gap-3 text-sm"
          // La barra fija del hervor no tapa el pie: se deja su alto de margen
          style={{ marginBottom: "var(--th-alto-abajo, 0px)" }}
        >
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[color:var(--th-tinta-verde)]" />
            <span className="th-nombre font-bold">Bitácora de Olla · TapHaus</span>
          </div>
          <BotonRegion />
          {sinGuardar ? (
            <div className="font-bold text-[color:var(--th-acento-papel)]">
              Hay cambios SIN GUARDAR: el almacenamiento del navegador está lleno.
            </div>
          ) : (
            <div className="th-tenue">
              Las recetas y los baches se guardan solo en este dispositivo. Exporta o baja el respaldo de vez en cuando.
            </div>
          )}
          <div
            className="th-tenue text-xs w-full"
            data-motor={motor.motor}
            data-motor-motivo={motor.motor === "ts" ? motor.motivo : undefined}
            data-motor-version={motor.version ?? undefined}
          >
            {textoMotor(motor)}
          </div>
        </footer>
      </main>
    </div>
  );
}
