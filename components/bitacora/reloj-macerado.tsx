"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bell, BellOff, Check, FlaskConical, RotateCcw, Soup, Timer, X } from "lucide-react";
import type { ResultadoMetricasReceta, ResultadoTermodinamicaAgua } from "@/lib/brewing/calculos";
import {
  aTiempoDeCorregir,
  empastar,
  eventosDeMacerado,
  fmtCantidad,
  fmtDosis,
  horaCorta,
  MACERADO_DETENIDO,
  marcarHechoMacerado,
  medicionEnCurso,
  midePhDe,
  MINUTO_LIMITE_CORREGIR,
  minutosMaceradoDe,
  pasosDeLavado,
  pendientesMacerado,
  porAnunciarMacerado,
  registrarMedicion,
  transcurridoMacerado,
  type EstadoMacerado,
  type EventoMacerado,
} from "@/lib/brewing/dia-olla";
import { acidezDelGrano, corregirPhMedido, platoDeDensidad } from "@/lib/brewing/ph";
import { CLAVE_MACERADO, mandaLoGuardado, type Memoria } from "@/lib/receta-propia";
import { litrosDeMezcla, quimicaDeReceta } from "@/lib/brewing/quimica-receta";
import type { CorreccionLote, RecetaCervecera } from "@/lib/brewing/types";
import { cancelarAlarmasNativas, programarAlarmasNativas, type AlarmaNativa } from "@/lib/plataforma";
import { esPlanta, type ModoBitacora } from "./niveles";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";
import {
  avisarNuevo,
  crearAlmacen,
  debeRepetir,
  desbloquearAudio,
  idNativo,
  mmss,
  notificar,
  publicarAlto,
  publicarTareas,
  quitarPospuesto,
  sinSonidoAviso,
  sonarAlarma,
  useAhora,
  useAlmacen,
  useTocarReactivaSonido,
  type CandadoPantalla,
  type EstadoHervor,
  type TareaAviso,
} from "./cronometro-hervor";

/* ─────────────────────────── Almacén del macerado (vive fuera de las pestañas) ─────────────────────────── */

function cargarMacerado(): EstadoMacerado {
  if (typeof window === "undefined") return MACERADO_DETENIDO;
  try {
    const raw = window.localStorage.getItem(CLAVE_MACERADO);
    if (!raw) return MACERADO_DETENIDO;
    const p = JSON.parse(raw) as Partial<EstadoMacerado>;
    const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return {
      ...MACERADO_DETENIDO,
      recetaId: typeof p.recetaId === "string" ? p.recetaId : null,
      recetaNombre: typeof p.recetaNombre === "string" ? p.recetaNombre : "",
      inicioMs: num(p.inicioMs),
      hechos: lista(p.hechos),
      anunciados: lista(p.anunciados),
      remedirEnSeg: num(p.remedirEnSeg),
      medidas: Math.max(0, Math.round(num(p.medidas) ?? 0)),
      idsNativos: Array.isArray(p.idsNativos) ? p.idsNativos.filter((x) => Number.isInteger(x)) : [],
      silencio: p.silencio === true,
    };
  } catch {
    return MACERADO_DETENIDO;
  }
}

let estadoMacerado: EstadoMacerado | null = null;
const oyentes = new Set<() => void>();
/** La última escritura no entró: la memoria tiene algo que el disco no. */
let sinEscribir = false;

export function obtenerMacerado(): EstadoMacerado {
  if (estadoMacerado === null) estadoMacerado = cargarMacerado();
  return estadoMacerado;
}

function fijarMacerado(nuevo: EstadoMacerado) {
  estadoMacerado = nuevo;
  try {
    window.localStorage.setItem(CLAVE_MACERADO, JSON.stringify(nuevo));
    sinEscribir = false;
  } catch {
    // Sin almacenamiento: sigue en memoria
    sinEscribir = true;
  }
  oyentes.forEach((f) => f());
}

export const memoriaMacerado: Memoria = {
  asentar() {
    if (sinEscribir) fijarMacerado(obtenerMacerado());
    return !sinEscribir;
  },
  recargar() {
    estadoMacerado = null;
    oyentes.forEach((f) => f());
  },
};

/** Como `hervorDeOtraPestana`: antes de cerrar porque la receta ya no está, mirar lo guardado. */
export function maceradoDeOtraPestana(): boolean {
  const guardado = cargarMacerado();
  if (!mandaLoGuardado(obtenerMacerado().recetaId, guardado.recetaId, sinEscribir)) return false;
  estadoMacerado = guardado;
  oyentes.forEach((f) => f());
  return true;
}

function suscribir(f: () => void) {
  oyentes.add(f);
  return () => oyentes.delete(f);
}

/** Receta del macerado en curso (para «Ir»), o null. */
export const obtenerMaceradoId = () => obtenerMacerado().recetaId;

export function useEstadoMacerado(): EstadoMacerado {
  return useSyncExternalStore(suscribir, obtenerMacerado, () => MACERADO_DETENIDO);
}

/** Alarmas del teléfono para los avisos futuros sin confirmar (app instalada). */
export function alarmasNativasMacerado(eventos: EventoMacerado[], estado: EstadoMacerado, ahoraMs: number): AlarmaNativa[] {
  if (estado.inicioMs === null) return [];
  const inicio = estado.inicioMs;
  const seg = transcurridoMacerado(estado, ahoraMs);
  return eventos
    .filter((e) => e.segundo > seg && !estado.hechos.includes(e.id))
    .map((e) => ({
      id: idNativo(`${estado.recetaId}|macerado|${e.id}`),
      titulo: `${e.titulo} · ${estado.recetaNombre}`,
      cuerpo: e.detalle,
      en: new Date(inicio + e.segundo * 1000),
    }));
}

function conAlarmas(estado: EstadoMacerado, eventos: EventoMacerado[]): EstadoMacerado {
  const alarmas = alarmasNativasMacerado(eventos, estado, Date.now());
  void cancelarAlarmasNativas(estado.idsNativos)
    .then(() => programarAlarmasNativas(alarmas))
    .catch(() => {});
  return { ...estado, idsNativos: alarmas.map((a) => a.id) };
}

function cerrarMacerado(estado: EstadoMacerado) {
  void cancelarAlarmasNativas(estado.idsNativos).catch(() => {});
  fijarMacerado({ ...MACERADO_DETENIDO, silencio: estado.silencio });
}

/** La tarjeta del macerado está a la vista: sus avisos sobran en la franja de arriba. */
const maceradoALaVista = crearAlmacen(false);

/** Pantalla encendida mientras corre (si el navegador lo permite). */
function usePantallaEncendida(activo: boolean) {
  useEffect(() => {
    if (!activo) return;
    const wakeLock = (navigator as Navigator & {
      wakeLock?: { request: (tipo: "screen") => Promise<CandadoPantalla> };
    }).wakeLock;
    if (!wakeLock) return;
    let cancelado = false;
    let candado: CandadoPantalla | null = null;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      wakeLock
        .request("screen")
        .then((c) => {
          if (cancelado) void c.release();
          else candado = c;
        })
        .catch(() => {});
    };
    pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => {
      cancelado = true;
      document.removeEventListener("visibilitychange", pedir);
      void candado?.release().catch(() => {});
    };
  }, [activo]);
}

/* ─────────────────────────── Motor: montado siempre en la app ─────────────────────────── */

/**
 * ¿Hay que cerrar el macerado? Con la receta borrada, o si el hervor de su receta arrancó después que
 * él. Uno que ya estaba en marcha es de la cocción anterior. Sin hora de arranque (guardado por la
 * versión anterior) no se cierra.
 */
export function maceradoAtras(macerado: EstadoMacerado, hayReceta: boolean, hervor: EstadoHervor): boolean {
  if (macerado.recetaId === null) return false;
  if (!hayReceta) return true;
  return hervor.recetaId === macerado.recetaId && hervor.arrancadoMs !== null &&
    macerado.inicioMs !== null && hervor.arrancadoMs > macerado.inicioMs;
}

/**
 * Corre el macerado sin importar la pestaña: suena al medir el pH y al terminar, publica lo
 * pendiente en la franja de arriba y muestra su barra abajo (si no hay un hervor en marcha).
 */
export function MotorMacerado({
  receta,
  hervor,
  alIrAlMacerado,
}: {
  receta: RecetaCervecera | null;
  /** El hervor, para saber si el macerado ya quedó atrás. */
  hervor: EstadoHervor;
  alIrAlMacerado: () => void;
}) {
  const estado = useEstadoMacerado();
  const activo = estado.inicioMs !== null;
  const ahoraMs = useAhora(activo);
  const visible = useAlmacen(maceradoALaVista, false);
  const repetidas = useRef(new Map<string, { veces: number; ultimo: number }>());
  useTocarReactivaSonido();

  const eventos = receta ? eventosDeMacerado(receta, estado) : [];
  const totalSeg = receta ? minutosMaceradoDe(receta) * 60 : 3600;
  const seg = transcurridoMacerado(estado, ahoraMs);
  const lista = pendientesMacerado(eventos, estado, seg);
  const eventosRef = useRef(eventos);
  useEffect(() => {
    eventosRef.current = eventos;
  });

  // La receta se borró, o ya arrancó su hervor: el macerado se cierra
  useEffect(() => {
    if (receta === null && estado.recetaId !== null && maceradoDeOtraPestana()) return;
    if (maceradoAtras(estado, receta !== null, hervor)) cerrarMacerado(obtenerMacerado());
  }, [estado, receta, hervor]);

  // Avisos: revisa cada segundo y al volver a la pestaña
  useEffect(() => {
    if (!activo) return;
    const revisar = () => {
      const actual = obtenerMacerado();
      if (actual.inicioMs === null) return;
      const ahora = Date.now();
      const s = transcurridoMacerado(actual, ahora);
      const ev = eventosRef.current;
      const nuevos = porAnunciarMacerado(ev, actual, s);
      for (const p of nuevos) repetidas.current.set(`mac-${p.evento.id}`, { veces: 1, ultimo: ahora });
      const repetir =
        nuevos.length > 0
          ? []
          : pendientesMacerado(ev, actual, s).filter((p) => debeRepetir(`mac-${p.evento.id}`, repetidas.current, ahora));
      const suenan = nuevos.length > 0 ? nuevos : repetir;
      if (suenan.length > 0) {
        const sono = sonarAlarma(!actual.silencio, suenan.some((p) => p.evento.tipo === "medir") ? "medir" : "paso");
        sinSonidoAviso.fijar(!actual.silencio && !sono);
        avisarNuevo();
        for (const p of suenan) notificar(`${p.evento.titulo} · ${actual.recetaNombre}`, p.evento.detalle, `mac-${p.evento.id}`);
      }
      if (nuevos.length > 0) fijarMacerado({ ...actual, anunciados: [...actual.anunciados, ...nuevos.map((p) => p.evento.id)] });
    };
    revisar();
    const id = window.setInterval(revisar, 1000);
    const alVolver = () => document.visibilityState === "visible" && revisar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [activo]);

  // Si cambian los avisos (volver a medir, otros minutos), se reprograman las alarmas del teléfono
  const firma = eventos.map((e) => `${e.id}:${e.segundo}`).join("|");
  const firmaPrevia = useRef(firma);
  useEffect(() => {
    if (firmaPrevia.current === firma) return;
    firmaPrevia.current = firma;
    const actual = obtenerMacerado();
    if (actual.inicioMs !== null) fijarMacerado(conAlarmas(actual, eventosRef.current));
  }, [firma]);

  const hayHervor = hervor.inicioMs !== null;
  usePantallaEncendida(activo && !hayHervor && seg < totalSeg);

  useEffect(() => {
    const tareas: TareaAviso[] =
      activo && receta && !visible
        ? lista.map((p) => {
            const clave = `mac-${p.evento.id}`;
            const medir = p.evento.tipo === "medir";
            return {
              clave,
              tipo: p.evento.tipo,
              titulo: medir ? `${p.evento.titulo} (muestra fría)` : p.evento.titulo,
              cuando: p.evento.cuando,
              detalle: medir ? undefined : p.evento.detalle,
              receta: estado.recetaNombre,
              atrasoSeg: p.atrasoSeg,
              boton: medir ? "Medir" : "Listo",
              alHacer: medir
                ? () => {
                    quitarPospuesto(clave);
                    alIrAlMacerado();
                  }
                : () => {
                    fijarMacerado(conAlarmas(marcarHechoMacerado(obtenerMacerado(), p.evento.id), eventosRef.current));
                    repetidas.current.delete(clave);
                    quitarPospuesto(clave);
                  },
            };
          })
        : [];
    publicarTareas("macerado", tareas);
  });
  useEffect(() => () => publicarTareas("macerado", []), []);

  if (!activo || !receta || hayHervor) return null;

  const terminado = seg >= totalSeg;
  const siguiente = eventos.find((e) => e.segundo > seg && !estado.hechos.includes(e.id));
  return (
    <div
      ref={(el) => publicarAlto("--th-alto-abajo", el)}
      className="fixed inset-x-0 bottom-0 z-40 th-solo-pantalla"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      role="region"
      aria-label="Macerado en curso"
    >
      <div className="estampa-contenedor pb-2">
        <div className="th-faja flex-nowrap! py-2! px-3! shadow-2xl">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold opacity-85 truncate">
              {terminado ? "Macerado terminado" : "Macerando"} · {estado.recetaNombre}
            </div>
            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-2xl font-extrabold tabular-nums">{mmss(Math.max(0, totalSeg - seg))}</span>
              <span className="text-xs opacity-85 truncate">
                {lista.length > 0
                  ? `${lista.length} pendiente${lista.length > 1 ? "s" : ""}`
                  : siguiente
                    ? `${siguiente.titulo} (dentro de ${mmss(siguiente.segundo - seg)})`
                    : terminado
                      ? "Sigue el lavado"
                      : ""}
              </span>
            </div>
          </div>
          <button type="button" data-ir-dia className="th-btn-secundario shrink-0 min-h-[44px]! px-3!" onClick={alIrAlMacerado}>
            <Timer className="w-4 h-4" aria-hidden /> Ir
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── Tarjeta del macerado (pestaña de olla / Sencillo) ─────────────────────────── */

const PH_OBJETIVO_EMPASTE = 5.3;
const hoy = () => new Date().toLocaleDateString("es-CO");

interface PropsRelojMacerado {
  receta: RecetaCervecera;
  agua: ResultadoTermodinamicaAgua;
  metricas: ResultadoMetricasReceta;
  modo: ModoBitacora;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
  /** Abre el Rescate de densidad (antes de hervir). */
  alIrARescate?: () => void;
}

export function RelojMacerado({ receta, agua, metricas, modo, alCambiarReceta, alIrARescate }: PropsRelojMacerado) {
  const estado = useEstadoMacerado();
  const esEsta = estado.recetaId === receta.id;
  const hayOtro = estado.inicioMs !== null && !esEsta;
  const enMarcha = esEsta && estado.inicioMs !== null;
  const ahoraMs = useAhora(enMarcha);
  const seg = enMarcha ? transcurridoMacerado(estado, ahoraMs) : 0;
  const totalMin = minutosMaceradoDe(receta);
  const eventos = eventosDeMacerado(receta, esEsta ? estado : MACERADO_DETENIDO);
  const terminado = enMarcha && seg >= totalMin * 60;
  const mide = midePhDe(receta);
  const listaRef = useRef<HTMLOListElement | null>(null);
  const [confirmarReinicio, setConfirmarReinicio] = useState(false);
  const [medirYa, setMedirYa] = useState(false);
  const [ph, setPh] = useState(5.5);
  const [tempMuestra, setTempMuestra] = useState(25);

  // Avisa a la franja de arriba si esta tarjeta está a la vista
  useEffect(() => {
    const ol = listaRef.current;
    if (!enMarcha || !ol || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => maceradoALaVista.fijar(e.isIntersecting), { threshold: [0, 0.3] });
    io.observe(ol);
    return () => {
      io.disconnect();
      maceradoALaVista.fijar(false);
    };
  }, [enMarcha]);

  const { quimica, acido, sonSugeridas, osmosisPct, delLote } = quimicaDeReceta(receta, agua);
  const mostrarSales = esPlanta(modo) || !sonSugeridas;
  // Lote 4: si la receta lleva ósmosis, se dice cuánta mezclar (también en Sencillo: la fijó el cervecero)
  const mezcla = osmosisPct > 0 ? litrosDeMezcla(agua.aguaTotalLitros, osmosisPct) : null;
  const salesEmpaste = [
    { nombre: "yeso", g: quimica.empaste.yesoCaSO4 },
    { nombre: "cloruro de calcio", g: quimica.empaste.cloruroCaCl2 },
    { nombre: "sal de Epsom", g: quimica.empaste.epsomMgSO4 },
    { nombre: "bicarbonato", g: quimica.empaste.bicarbonatoNaHCO3 },
  ]
    .filter((x) => x.g >= 0.05)
    .map((x) => `${fmtDosis(x.g)} g de ${x.nombre}`);
  if (quimica.empaste.acido >= 0.05) salesEmpaste.push(`${fmtDosis(quimica.empaste.acido)} ${acido.unidad} de ${acido.nombre.toLowerCase()}`);
  const pasos = pasosDeLavado({
    receta,
    acidoLavado:
      quimica.lavado.acido > 0
        ? { cantidad: quimica.lavado.acido, unidad: acido.unidad, nombre: acido.nombre, litros: quimica.lavado.litros, phObjetivo: quimica.phLavadoObjetivo }
        : null,
    litrosPreHervor: agua.volumenPreHervorLitros,
    densidadPreHervor: metricas.densidadPreHervor,
  });

  const medicion = enMarcha && mide ? medicionEnCurso(eventos, estado) : null;
  const tocaMedir = medicion !== null && (seg >= medicion.segundo || medirYa);
  const aTiempo = aTiempoDeCorregir(seg);
  const origen = delLote;
  const r = corregirPhMedido({
    contexto: "empaste",
    phMedido: ph,
    phObjetivo: PH_OBJETIVO_EMPASTE,
    tempMuestraC: tempMuestra,
    acidoId: acido.id,
    kgGrano: agua.pesoTotalGranoKg,
    tamponKgPh: acidezDelGrano(receta.fermentables).tamponMedioMeqKgPh,
    litros: agua.volumenPreHervorLitros,
    platoMosto: Number(platoDeDensidad(metricas.densidadPreHervor).toFixed(1)),
    alcalinidadPpmCaCO3: Math.round((origen.hco3 * 50) / 61.02),
  });
  const hayDosis = r.direccion === "bajar" || r.direccion === "subir";
  const ph25 = r.phMedidoA25C.toFixed(2);
  const dosisTexto =
    r.direccion === "bajar"
      ? `${fmtDosis(r.cantidadPrimeraTanda)} ${r.acido.unidad} de ${r.acido.nombre.toLowerCase()}`
      : r.direccion === "subir"
        ? `${fmtDosis(r.bicarbonatoGramos * (2 / 3))} g de bicarbonato de sodio`
        : "";

  const anotar = (texto: string) => {
    const ahora = Date.now();
    const nueva: CorreccionLote = { id: `olla-${ahora}`, fecha: hoy(), texto: `${horaCorta(ahora)} · ${texto}` };
    alCambiarReceta({ correccionesLote: [...(receta.correccionesLote ?? []), nueva] });
  };

  const aplicar = (nuevo: EstadoMacerado) => fijarMacerado(conAlarmas(nuevo, eventosDeMacerado(receta, nuevo)));

  const iniciar = () => {
    desbloquearAudio();
    setConfirmarReinicio(false);
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => {});
    }
    aplicar(empastar(receta, estado, Date.now()));
    anotar(`Empaste (macerado de ${totalMin} min)`);
  };

  const terminarMedicion = (texto: string, corrigio: boolean) => {
    anotar(texto);
    setMedirYa(false);
    const actual = obtenerMacerado();
    const nuevo = registrarMedicion(actual, eventosDeMacerado(receta, actual), transcurridoMacerado(actual, Date.now()), corrigio);
    quitarPospuesto(`mac-${medicion?.id ?? ""}`);
    aplicar(nuevo);
  };

  const hecho = (id: string) => {
    quitarPospuesto(`mac-${id}`);
    aplicar(marcarHechoMacerado(obtenerMacerado(), id));
  };

  const reiniciar = () => {
    if (!confirmarReinicio && !terminado) {
      setConfirmarReinicio(true);
      return;
    }
    setConfirmarReinicio(false);
    cerrarMacerado(estado);
  };

  const anotadoHoy = (receta.correccionesLote ?? []).filter((c) => c.fecha === hoy() && c.id.startsWith("olla-")).slice(-6);

  return (
    <section id="reloj-macerado" aria-labelledby="titulo-macerado" className="th-papel th-hoja p-4 md:p-5 scroll-mt-40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titulo-macerado" tabIndex={-1} className="th-titulo-seccion">
          <Soup className="w-5 h-5 text-[color:var(--th-tinta-verde)]" aria-hidden />
          <span className="th-solo-pantalla">Macerado y lavado</span>
          <span className="th-solo-impresion">Macerado: {totalMin} min</span>
        </h2>
        <button
          type="button"
          onClick={() => {
            desbloquearAudio();
            fijarMacerado({ ...estado, silencio: !estado.silencio });
          }}
          aria-pressed={!estado.silencio}
          className="th-btn-secundario th-solo-pantalla"
        >
          {estado.silencio ? <BellOff className="w-4 h-4" aria-hidden /> : <Bell className="w-4 h-4" aria-hidden />}
          {estado.silencio ? "Silencio" : "Con sonido"}
        </button>
      </div>

      {hayOtro && (
        <div role="status" className="th-aviso mt-3 th-solo-pantalla">
          <span className="flex-1">
            Hay un macerado en marcha con <strong>«{estado.recetaNombre}»</strong>. Solo puede haber uno a la vez.
          </span>
          <button type="button" className="th-btn-secundario shrink-0" onClick={() => cerrarMacerado(estado)}>
            Cerrarlo
          </button>
        </div>
      )}

      {!enMarcha && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 th-solo-pantalla">
          <CampoConEtiqueta etiqueta="Minutos de macerado" ayuda="Lo usual: 60. El reloj avisa cuándo medir y cuándo termina.">
            <CampoNumero
              etiqueta="Minutos de macerado"
              valor={totalMin}
              alCambiar={(minutosMacerado) => alCambiarReceta({ minutosMacerado })}
              min={10}
              max={180}
              pasoBoton={5}
              decimales={0}
              unidad="min"
            />
          </CampoConEtiqueta>
          <label className="flex items-start gap-2 text-sm self-center min-h-[44px]">
            <input
              type="checkbox"
              className="w-5 h-5 mt-0.5 shrink-0 accent-[color:var(--th-texto-papel)]"
              checked={mide}
              onChange={(e) => alCambiarReceta({ midePh: e.target.checked })}
            />
            <span>
              <strong>Mido el pH.</strong> Si no tienes pH-metro, desmárcalo y no te pedirá medir.
            </span>
          </label>
        </div>
      )}

      <div className="th-faja mt-3 th-solo-pantalla">
        <div className="min-w-0">
          <div className="text-sm font-semibold opacity-85">
            {terminado ? "Macerado terminado" : enMarcha ? "Faltan" : `Macerado de ${totalMin} min`}
          </div>
          <div className="text-5xl font-extrabold tabular-nums">{mmss(enMarcha ? Math.max(0, totalMin * 60 - seg) : totalMin * 60)}</div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 th-solo-pantalla">
        {!enMarcha && (
          <button type="button" onClick={iniciar} className="th-btn-primario" disabled={hayOtro}>
            <Timer className="w-4 h-4" aria-hidden /> Empasté
          </button>
        )}
        {enMarcha && medicion && !tocaMedir && (
          <button type="button" onClick={() => setMedirYa(true)} className="th-btn-secundario">
            <FlaskConical className="w-4 h-4" aria-hidden /> Medir el pH ahora
          </button>
        )}
        {enMarcha && (
          <button type="button" onClick={reiniciar} className={confirmarReinicio || terminado ? "th-btn-primario" : "th-btn-secundario"}>
            {terminado ? <X className="w-4 h-4" aria-hidden /> : <RotateCcw className="w-4 h-4" aria-hidden />}
            {confirmarReinicio ? "Toca otra vez para reiniciar" : terminado ? "Cerrar macerado" : "Reiniciar"}
          </button>
        )}
        {confirmarReinicio && (
          <button type="button" onClick={() => setConfirmarReinicio(false)} className="th-btn-secundario">
            Cancelar
          </button>
        )}
      </div>

      {tocaMedir && medicion && (
        <div id="medir-ph" className="th-dato mt-3 space-y-3 th-solo-pantalla" role="group" aria-labelledby="titulo-medir-ph">
          <h3 id="titulo-medir-ph" className="font-bold flex items-center gap-2">
            <FlaskConical className="w-5 h-5" aria-hidden /> {medicion.titulo}
          </h3>
          <p className="text-sm">Saca un poco de mosto y enfríalo a unos 25 °C antes de medir: en caliente el pH lee más bajo.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CampoConEtiqueta etiqueta="pH medido">
              <CampoNumero etiqueta="pH medido" valor={ph} alCambiar={setPh} min={4} max={7.5} pasoBoton={0.05} decimales={2} />
            </CampoConEtiqueta>
            <CampoConEtiqueta etiqueta="Temperatura de la muestra">
              <CampoNumero
                etiqueta="Temperatura de la muestra"
                valor={tempMuestra}
                alCambiar={setTempMuestra}
                min={10}
                max={80}
                pasoBoton={1}
                decimales={0}
                unidad="°C"
              />
            </CampoConEtiqueta>
          </div>
          <div aria-live="polite" className="space-y-2">
            {r.direccion === "en-rango" || r.direccion === "sin-alcalinidad" ? (
              <>
                <p className="text-sm">
                  <strong>Está bien:</strong> pH {ph25} a 25 °C. No hace falta corregir.
                </p>
                <button type="button" className="th-btn-primario min-h-[48px]!" onClick={() => terminarMedicion(`pH del empaste ${ph25} (a 25 °C): en rango`, false)}>
                  <Check className="w-4 h-4" aria-hidden /> Anotar y seguir
                </button>
              </>
            ) : hayDosis && aTiempo ? (
              <>
                <p className="text-sm">
                  pH {ph25} a 25 °C, la meta es {PH_OBJETIVO_EMPASTE.toFixed(2)}.
                </p>
                <p className="text-lg font-extrabold">Echa {dosisTexto}</p>
                <p className="text-sm th-tenue">
                  Es la primera tanda (2/3 de la dosis). Mezcla bien: en {10} min te pido medir otra vez.
                </p>
                <button
                  type="button"
                  className="th-btn-primario min-h-[48px]!"
                  onClick={() => terminarMedicion(`pH del empaste ${ph25} (a 25 °C) → echados ${dosisTexto}`, true)}
                >
                  <Check className="w-4 h-4" aria-hidden /> Echado
                </button>
              </>
            ) : hayDosis ? (
              <>
                <p className="text-sm">
                  pH {ph25} a 25 °C. Ya pasaron más de {MINUTO_LIMITE_CORREGIR} min: el grano convirtió casi todo y corregir
                  ahora no sirve. Queda anotado para ajustar el agua del próximo lote.
                </p>
                <button
                  type="button"
                  className="th-btn-primario min-h-[48px]!"
                  onClick={() => terminarMedicion(`pH del empaste ${ph25} (a 25 °C) a los ${Math.round(seg / 60)} min: ajustar el agua del próximo lote`, false)}
                >
                  <Check className="w-4 h-4" aria-hidden /> Anotar
                </button>
              </>
            ) : (
              <>
                <p className="text-sm font-bold text-[color:var(--th-acento-papel)]">
                  {r.direccion === "sin-datos" ? "La receta no tiene maltas: agrégalas para calcular la corrección." : r.mensaje}
                </p>
                <button type="button" className="th-btn-secundario min-h-[48px]!" onClick={() => terminarMedicion(`pH del empaste ${ph} sin corregir (revisar la medida)`, false)}>
                  Anotar y seguir
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <ol ref={listaRef} className="mt-3 space-y-1.5" aria-label="Pasos del macerado y el lavado">
        {mezcla && (
          <li className="th-fila flex items-start gap-2" data-hecho={enMarcha || undefined} data-mezcla-osmosis>
            <span className="th-casilla-impresa" aria-hidden />
            <span className="tabular-nums font-extrabold w-16 shrink-0">Antes</span>
            <span className="text-sm flex-1">
              <strong>Prepara el agua ({fmtCantidad(agua.aguaTotalLitros, 1)} L):</strong>{" "}
              {fmtCantidad(mezcla.tuya, 1)} L de tu agua y {fmtCantidad(mezcla.osmosis, 1)} L de ósmosis o destilada
              ({osmosisPct} %), para el empaste y el lavado.
            </span>
          </li>
        )}
        {mostrarSales && (
          <li className="th-fila flex items-start gap-2" data-hecho={enMarcha || undefined}>
            <span className="th-casilla-impresa" aria-hidden />
            <span className="tabular-nums font-extrabold w-16 shrink-0">Antes</span>
            <span className="text-sm flex-1">
              <strong>Al agua del empaste{agua.aguaEmpasteLitros > 0 ? ` (${fmtCantidad(agua.aguaEmpasteLitros, 1)} L)` : ""}:</strong>{" "}
              {salesEmpaste.length > 0 ? `${salesEmpaste.join(", ")}.` : "nada: tu agua sirve así para esta receta."}
              {salesEmpaste.length > 0 && <span className="th-tenue"> Antes de echar el grano.</span>}
            </span>
          </li>
        )}
        {eventos.map((e) => {
          const vencido = enMarcha && e.segundo <= seg;
          const listo = esEsta && estado.hechos.includes(e.id);
          return (
            <li key={e.id} className="th-fila flex items-center gap-2" data-hecho={listo || undefined}>
              <span className="th-casilla-impresa" aria-hidden />
              <span className="tabular-nums font-extrabold w-16 shrink-0">{Math.round(e.segundo / 60)} min</span>
              <span className="text-sm flex-1">
                <strong>{e.titulo}.</strong> {e.detalle}
              </span>
              {vencido && !listo && e.tipo === "paso" && (
                <button type="button" data-echar className="th-btn-primario shrink-0 min-h-[44px]! px-3!" onClick={() => hecho(e.id)}>
                  Listo
                </button>
              )}
              {vencido && !listo && e.tipo === "medir" && (
                <a href="#medir-ph" className="th-btn-primario shrink-0 min-h-[44px]! px-3!">
                  Medir
                </a>
              )}
              {listo && (
                <span className="inline-flex items-center gap-1 text-xs font-bold shrink-0 text-[color:var(--th-tinta-verde)] th-solo-pantalla">
                  <Check className="w-4 h-4" aria-hidden /> Listo
                </span>
              )}
            </li>
          );
        })}
        {pasos.map((p) => {
          const listo = esEsta && estado.hechos.includes(p.id);
          return (
            <li key={p.id} className="th-fila flex items-center gap-2" data-hecho={listo || undefined}>
              <span className="th-casilla-impresa" aria-hidden />
              <span className="tabular-nums font-extrabold w-16 shrink-0">Luego</span>
              <span className="text-sm flex-1">
                <strong>{p.titulo}.</strong> {p.detalle}
              </span>
              {enMarcha && !listo && (
                <span className="flex flex-col gap-1 shrink-0">
                  {p.id === "pre-hervor" && alIrARescate && (
                    <button type="button" className="th-btn-secundario min-h-[44px]! px-3!" onClick={alIrARescate}>
                      Rescate
                    </button>
                  )}
                  <button type="button" className="th-btn-secundario min-h-[44px]! px-3!" onClick={() => hecho(p.id)}>
                    Listo
                  </button>
                </span>
              )}
              {listo && (
                <span className="inline-flex items-center gap-1 text-xs font-bold shrink-0 text-[color:var(--th-tinta-verde)] th-solo-pantalla">
                  <Check className="w-4 h-4" aria-hidden /> Listo
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="th-ayuda th-solo-pantalla">
        {enMarcha
          ? "Después arranca el hervor con el cronómetro de abajo: este macerado se cierra solo."
          : "Toca «Empasté» cuando el grano entre al agua. Avisa con sonido y en la franja de arriba aunque cambies de pestaña."}
      </p>
      {anotadoHoy.length > 0 && (
        <div className="th-dato mt-3">
          <div className="th-dato-etiqueta">Anotado hoy en el lote</div>
          <ul className="text-sm mt-1 space-y-0.5">
            {anotadoHoy.map((c) => (
              <li key={c.id}>{c.texto}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
