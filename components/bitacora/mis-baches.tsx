"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Archive, ArrowLeft } from "lucide-react";
import type { BacheLocal } from "@/lib/almacen-baches";
import { nuevoIdLocal } from "@/lib/almacen-insumos-propios";
import {
  abrirBorrador, alCambiarBaches, anotarDosCocciones, aniosDe, bacheDe, borrarDetalle, comoFallo, DECIMALES, editable,
  escribirDato, excesos, fechaCorta, filtrarBaches, guardarDetalle, leerBachesVisibles, nombreBache, ordenarBaches,
  ordenarInsumos, rebasar, salirDeDensidad, sinGuardar, TEXTO_ESTADO, textoInsumo, textoLitros, trasGuardar,
  type Borrador, type DatosDetalle, type Densidades, type Fallo,
} from "@/lib/baches-pantalla";
import type { BaseLocal } from "@/lib/db/base-local";
import { alTocarDecisiones, leerPendientes, lineaDecision, SIN_PENDIENTES } from "@/lib/decisiones-pantalla";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";
import { useCuentaActual } from "./cuenta";
import { DecidirBache } from "./decidir-bache";
import { EstadoNube } from "./estado-nube";
import { useRegion } from "./region";

/**
 * Lo escrito en el detalle sigue aunque se cambie de pestaña (el componente se desmonta). Un guardado que
 * termina con la pantalla cerrada escribe aquí igual.
 */
let borradorEnEspera: Borrador | null = null;
let guardandoDetalle = false;
const oyentesBorrador = new Set<() => void>();
const suscribirBorrador = (f: () => void) => {
  oyentesBorrador.add(f);
  return () => { oyentesBorrador.delete(f); };
};
function setBorrador(cambio: Borrador | null | ((br: Borrador | null) => Borrador | null)) {
  borradorEnEspera = typeof cambio === "function" ? cambio(borradorEnEspera) : cambio;
  oyentesBorrador.forEach((f) => f());
}
function setGuardando(valor: boolean) {
  guardandoDetalle = valor;
  oyentesBorrador.forEach((f) => f());
}

interface Pedido {
  localId: string;
  conFrase: boolean;
}
let pedido: Pedido | null = null;
const oyentesPedido = new Set<() => void>();

/** Abre un bache desde fuera («Ver», «Abrir»), aunque la lista todavía no esté en pantalla. */
export function pedirAbrirBache(localId: string, conFrase: boolean) {
  pedido = { localId, conFrase };
  oyentesPedido.forEach((f) => f());
}

const abrirPedido = (b: BacheLocal, conFrase: boolean, actual: Borrador | null) => {
  const br = actual?.localId === b.localId ? actual : abrirBorrador(b, nuevoIdLocal());
  return conFrase ? anotarDosCocciones(br) : br;
};

const resumenDe = (b: BacheLocal) =>
  [fechaCorta(b.fechaCoccion), textoLitros(b.litrosPlanMl), TEXTO_ESTADO[b.estado],
    b.ogReal === null ? null : `OG ${b.ogReal.toFixed(3)}`].filter(Boolean).join(" · ");

/** «Mis baches»: la lista de este equipo y el detalle de cada uno. */
export function MisBaches({ base, alBajarCopia }: { base: BaseLocal; alBajarCopia: () => void }) {
  const { region } = useRegion();
  /** Sin nube no hay línea, marcas ni decisiones. */
  const app = useCuentaActual();
  const [pendientes, setPendientes] = useState(SIN_PENDIENTES);
  /** El `localId` cuya decisión está abierta. */
  const [decidiendo, setDecidiendo] = useState<string | null>(null);
  const [notaNube, setNotaNube] = useState<string | null>(null);
  /** La lista de las que esperan, abierta. */
  const [eligiendo, setEligiendo] = useState(false);
  /** null: todavía no se han leído. */
  const [baches, setBaches] = useState<BacheLocal[] | null>(null);
  const [fallo, setFallo] = useState<Fallo | null>(null);
  const [anio, setAnio] = useState("");
  const [busca, setBusca] = useState("");
  const borrador = useSyncExternalStore(suscribirBorrador, () => borradorEnEspera, () => null);
  const guardando = useSyncExternalStore(suscribirBorrador, () => guardandoDetalle, () => false);
  /** La OG y la FG que había al entrar a uno de esos dos campos. */
  const alEntrar = useRef<Densidades | null>(null);
  /** Con algo sin guardar, antes de salir se pregunta: a dónde se quería ir. */
  const [saliendo, setSaliendo] = useState<Pedido | "lista" | null>(null);
  const [porBorrar, setPorBorrar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const sinGuardarAun = sinGuardar(borrador);

  useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      try {
        const lista = await leerBachesVisibles(base);
        const nube = app ? await leerPendientes(base) : SIN_PENDIENTES;
        if (!vivo) return;
        setPendientes(nube);
        setBaches(lista);
        setFallo(null);
        const pide = pedido;
        const otro = pide && lista.find((b) => b.localId === pide.localId);
        // Una lectura que empezó antes de guardar no lo trae: el pedido espera a la siguiente.
        if (otro) pedido = null;
        setBorrador((br) => {
          const alDia = rebasar(br, lista);
          if (!otro || (sinGuardar(alDia) && alDia!.localId !== otro.localId)) return alDia;
          return abrirPedido(otro, pide.conFrase, alDia);
        });
        if (otro && sinGuardar(borradorEnEspera) && borradorEnEspera!.localId !== otro.localId) setSaliendo(pide);
      } catch (error) {
        if (vivo) setFallo(comoFallo(error));
      }
    };
    const releer = () => void cargar();
    const alVolver = () => {
      if (document.visibilityState === "visible") releer();
    };
    const dejar = alCambiarBaches(releer);
    oyentesPedido.add(releer);
    const dejarEstado = app?.sincronizacion.alCambiar(releer);
    window.addEventListener("focus", releer);
    document.addEventListener("visibilitychange", alVolver);
    releer();
    return () => {
      vivo = false;
      dejar();
      oyentesPedido.delete(releer);
      dejarEstado?.();
      window.removeEventListener("focus", releer);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [base, app]);

  useEffect(() => {
    if (!sinGuardarAun) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [sinGuardarAun]);

  const limpiar = () => {
    setSaliendo(null);
    setPorBorrar(false);
    setAviso(null);
    setFallo(null);
  };

  const irA = (destino: Pedido | "lista") => {
    limpiar();
    if (destino === "lista") return setBorrador(null);
    const b = baches?.find((x) => x.localId === destino.localId);
    setBorrador(b ? abrirPedido(b, destino.conFrase, null) : null);
  };

  const escribir = (cambio: Partial<DatosDetalle>) => {
    setAviso(null);
    setBorrador((br) => br && escribirDato(br, cambio));
  };

  const salirDeCampo = () => {
    const antes = alEntrar.current;
    if (!antes) return;
    alEntrar.current = null;
    setBorrador((br) => br && salirDeDensidad(br, antes));
  };

  const guardar = async () => {
    // En algunos teléfonos tocar el botón no saca el foco del campo.
    salirDeCampo();
    const enviado = borradorEnEspera;
    if (!enviado || guardandoDetalle) return;
    setGuardando(true);
    const r = await guardarDetalle(base, region.moneda, enviado);
    setGuardando(false);
    if (r.que === "error") return setFallo(r);
    setFallo(null);
    setAviso("Cambios guardados.");
    const operacionId = nuevoIdLocal();
    setBorrador((br) => trasGuardar(br, enviado, r.bache, operacionId));
  };

  const borrar = async () => {
    if (!borrador) return;
    if (!porBorrar) return setPorBorrar(true);
    setOcupado(true);
    const r = await borrarDetalle(base, region.moneda, borrador, nuevoIdLocal());
    setOcupado(false);
    if (r.que === "error") return setFallo(r);
    irA("lista");
  };

  const bache = borrador && baches ? bacheDe(borrador, baches) : undefined;
  // Un año que ya no existe (se borró su último bache) no filtra.
  const anioVigente = baches && aniosDe(baches).includes(anio) ? anio : "";
  // Si ya no pide nada, se vuelve a lo de antes.
  const decision = decidiendo ? pendientes.decisiones.find((d) => d.bache.localId === decidiendo) : undefined;
  const decidir = (localId: string) => {
    setNotaNube(null);
    setEligiendo(false);
    setDecidiendo(localId);
  };
  const toque = alTocarDecisiones(pendientes.decisiones, !!decision);
  const porDecidir = new Set(pendientes.decisiones.map((d) => d.bache.localId));
  const marcaNube = (localId: string) =>
    porDecidir.has(localId) ? " · Espera tu decisión" : pendientes.porSubir.has(localId) ? " · Por subir" : "";
  const excedido = borrador ? excesos(borrador.datos) : [];
  const fijo = !borrador || !editable(borrador.original.estado);

  const numero = (campo: keyof typeof DECIMALES, etiqueta: string, min: number, max: number, unidad?: string) => (
    <CampoConEtiqueta etiqueta={etiqueta}>
      {/* El foco y la salida del campo suben hasta aquí. */}
      <div
        onFocus={() => {
          if (campo !== "ogReal" && campo !== "fgReal") return;
          alEntrar.current = { ogReal: borrador!.datos.ogReal, fgReal: borrador!.datos.fgReal };
        }}
        onBlur={salirDeCampo}
      >
      <CampoNumero
        admiteVacio
        etiqueta={etiqueta}
        valor={borrador!.datos[campo]}
        alCambiar={(v) => escribir({ [campo]: v })}
        min={min}
        max={max}
        decimales={DECIMALES[campo]}
        unidad={unidad}
        deshabilitado={fijo}
      />
      </div>
    </CampoConEtiqueta>
  );

  const texto = (campo: "notasProceso" | "notasCata" | "trazasNota", etiqueta: string, filas: number) => (
    <CampoConEtiqueta etiqueta={etiqueta}>
      <textarea
        aria-label={etiqueta}
        className="th-input w-full font-normal"
        rows={filas}
        readOnly={fijo}
        value={borrador!.datos[campo]}
        onChange={(e) => escribir({ [campo]: e.target.value })}
      />
    </CampoConEtiqueta>
  );

  return (
    <section id="mis-baches" aria-labelledby="titulo-mis-baches" className="scroll-mt-40 th-papel th-hoja p-4 md:p-5 th-solo-pantalla">
      <h2 id="titulo-mis-baches" className="th-titulo-seccion">
        <Archive className="w-5 h-5 text-[color:var(--th-tinta-verde)]" aria-hidden /> Mis baches
      </h2>

      {fallo && (
        <div role="alert" className="th-aviso mt-2">
          <p>{fallo.motivo}</p>
          {fallo.recargar && (
            <button type="button" className="th-btn-secundario mt-2" onClick={() => window.location.reload()}>
              Volver a cargar
            </button>
          )}
        </div>
      )}

      {!baches && !fallo && <p className="th-ayuda">Leyendo tus baches…</p>}

      {app && baches && (
        <EstadoNube app={app} porDecidir={pendientes.decisiones.length}
          alDecidir={toque && (() => ("abrir" in toque ? decidir(toque.abrir) : setEligiendo(true)))} />
      )}
      {eligiendo && !decision && pendientes.decisiones.length > 0 && (
        <div className="mt-2 space-y-2">
          <ul className="space-y-2">
            {pendientes.decisiones.map((d) => (
              <li key={d.bache.localId}>
                <button type="button" className="th-btn-secundario text-left" onClick={() => decidir(d.bache.localId)}>
                  {lineaDecision(d)}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="th-btn-secundario" onClick={() => setEligiendo(false)}>Cerrar</button>
        </div>
      )}
      {notaNube && <p role="status" className="mt-2 font-bold">{notaNube}</p>}
      {app && decision && (
        <DecidirBache
          key={`${decision.bache.localId} ${JSON.stringify(decision.caso)}`}
          decision={decision} base={base} app={app} moneda={region.moneda}
          alSalir={() => setDecidiendo(null)}
          alResultado={(texto) => {
            setDecidiendo(null);
            setNotaNube(texto);
          }}
          alBajarCopia={alBajarCopia}
        />
      )}

      {saliendo && (
        <div role="alert" className="th-aviso mt-2">
          <p className="font-bold">Hay cambios sin guardar.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="th-btn-secundario" onClick={() => irA(saliendo)}>
              Salir sin guardar
            </button>
            <button type="button" className="th-btn-primario" onClick={() => setSaliendo(null)}>
              Seguir aquí
            </button>
          </div>
        </div>
      )}

      {baches && !borrador && !decision && (
        <>
          {baches.length === 0 ? (
            <p className="th-ayuda mt-2">
              Todavía no hay baches. Guarda el primero al terminar el día de olla, con «Guardar como bache».
            </p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap gap-2">
                <select aria-label="Año" className="th-input w-auto" value={anioVigente} onChange={(e) => setAnio(e.target.value)}>
                  <option value="">Todos los años</option>
                  {aniosDe(baches).map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
                <input
                  type="search"
                  aria-label="Buscar por nombre"
                  placeholder="Buscar por nombre"
                  className="th-input flex-1 min-w-[10rem]"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
              </div>
              {filtrarBaches(baches, anioVigente, busca).length === 0 && <p className="th-ayuda mt-2">Ningún bache con ese filtro.</p>}
              <ul className="mt-2 space-y-2">
                {ordenarBaches(filtrarBaches(baches, anioVigente, busca)).map((b) => (
                  <li key={b.localId}>
                    <button
                      type="button"
                      className="th-btn-secundario w-full text-left! flex-col! items-start!"
                      onClick={() => irA({ localId: b.localId, conFrase: false })}
                    >
                      <span className="font-bold">{nombreBache(b)} · {b.nombreReceta}</span>
                      <span className="th-ayuda">{resumenDe(b)}{marcaNube(b.localId)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {borrador && baches && !decision && (
        <div className="mt-2 space-y-3">
          <button
            type="button"
            className="th-btn-secundario"
            onClick={() => (sinGuardarAun ? setSaliendo("lista") : irA("lista"))}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden /> Volver a la lista
          </button>

          {!bache && (
            <p role="alert" className="th-aviso">
              Este bache ya no se ve aquí: cambió la cuenta o se borró en otra pestaña. Lo escrito no se guardó;
              puedes copiarlo.
            </p>
          )}
          {bache && (
            <div>
              <h3 className="text-lg font-extrabold">{nombreBache(bache)} · {bache.nombreReceta}</h3>
              <p className="th-ayuda">{fechaCorta(bache.fechaCoccion)} · {textoLitros(bache.litrosPlanMl)}</p>
            </div>
          )}

          {porDecidir.has(borrador.localId) && (
            <button type="button" className="th-btn-primario" onClick={() => decidir(borrador.localId)}>
              Espera tu decisión
            </button>
          )}

          {fijo ? (
            <p>Estado: <strong>{TEXTO_ESTADO[borrador.datos.estado]}</strong>. Ya no se puede cambiar.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Estado">
              {(["cocinando", "fermentando"] as const).map((estado) => (
                <button
                  key={estado}
                  type="button"
                  className={borrador.datos.estado === estado ? "th-btn-primario" : "th-btn-secundario"}
                  aria-pressed={borrador.datos.estado === estado}
                  onClick={() => escribir({ estado })}
                >
                  {TEXTO_ESTADO[estado]}
                </button>
              ))}
            </div>
          )}

          <div key={borrador.localId} className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {numero("ogReal", "OG", 1, 1.2)}
            {numero("fgReal", "FG", 0.99, 1.2)}
            {numero("abvReal", "ABV", 0, 100, "%")}
            {numero("litros", "Litros al fermentador", 0.1, 5000, "L")}
          </div>
          {texto("notasProceso", "Notas de proceso", 4)}
          {texto("notasCata", "Notas de cata", 3)}
          {texto("trazasNota", "Nota de trazas", 2)}

          {excedido.map((e) => (
            <p key={e} role="alert" className="th-aviso">{e}</p>
          ))}
          {aviso && <p role="status" className="font-bold">{aviso}</p>}
          {!fijo && bache && (
            <button
              type="button"
              className="th-btn-primario"
              disabled={ocupado || guardando || !sinGuardarAun || excedido.length > 0}
              onClick={() => void guardar()}
            >
              Guardar cambios
            </button>
          )}

          {bache && (
            <div>
              <h4 className="font-bold">Ingredientes de ese día</h4>
              <ul className="mt-1 text-sm">
                {ordenarInsumos(bache.insumos).map((l, i) => <li key={i}>{textoInsumo(l)}</li>)}
              </ul>
            </div>
          )}

          {!fijo && bache && (
            <div>
              <button type="button" className="th-btn-secundario" disabled={ocupado || guardando} onClick={() => void borrar()}>
                {porBorrar ? "Toca otra vez para borrar" : "Borrar bache"}
              </button>
              {porBorrar && <p className="th-ayuda">Se borra el bache. La cocción sigue en tu historial.</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
