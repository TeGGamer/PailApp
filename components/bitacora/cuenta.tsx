"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { UserRound } from "lucide-react";
import { avisarCambioBaches, alCambiarBaches, fechaCorta, textoLitros } from "@/lib/baches-pantalla";
import type { BaseLocal } from "@/lib/db/base-local";
import type { AppCuenta, EstadoCuenta, PasoPendiente } from "@/lib/nube/app-cuenta";
import { CampoConEtiqueta } from "./campo-numero";
import { useRegion } from "./region";

/**
 * El código de la nube solo entra en la app si se compiló con las dos variables. Los nombres van escritos
 * enteros: así el compilador quita la carga, y con ella todo lo de la nube.
 */
const cargarNube = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_LLAVE
  ? () => import("@/lib/nube/app-cuenta")
  : null;

/** SOLO en `prueba/pantallas-nube`: la nube simulada que pone `/prueba-pantallas`. */
const deMentira = () => (globalThis as {
  PAILA_NUBE_DE_PRUEBA?: Pick<typeof import("@/lib/nube/app-cuenta"), "crearAppDeNavegador">;
}).PAILA_NUBE_DE_PRUEBA;

/** La de esta pestaña. Se guarda detenida: «Borrar todos los datos» aún tiene que esperar su vuelta. */
let ultima: AppCuenta | null = null;
/** La que está en marcha, para «Mis baches». */
let enMarcha: AppCuenta | null = null;
const oyentesApp = new Set<() => void>();
const suscribirApp = (f: () => void) => {
  oyentesApp.add(f);
  return () => { oyentesApp.delete(f); };
};
function fijarApp(app: AppCuenta | null) {
  enMarcha = app;
  if (app) ultima = app;
  oyentesApp.forEach((f) => f());
}

/** La cuenta de esta pestaña; null sin nube, o mientras carga. */
export const useCuentaActual = () => useSyncExternalStore(suscribirApp, () => enMarcha, () => null);

const oyentesAbrir = new Set<() => void>();
/** Abre el panel de «Cuenta» desde otra parte de la pantalla. */
export const abrirCuenta = () => oyentesAbrir.forEach((f) => f());

/** Sin ninguna vuelta de sincronizar en medio, si hay nube. */
export const sinVueltasSiHayNube = <T,>(f: () => Promise<T>): Promise<T> => ultima ? ultima.sinVueltas(f) : f();

const CADA_MINUTO_MS = 60_000;

/** Crea la cuenta al montar, le pone los disparadores y la detiene al desmontar. */
function useAppCuenta(base: BaseLocal): AppCuenta | null {
  useEffect(() => {
    const falsa = deMentira();
    const cargar = falsa ? () => Promise.resolve(falsa) : cargarNube;
    if (!cargar) return;
    let vivo = true;
    let quitar = () => {};
    void cargar().then((nube) => {
      if (!vivo) return;
      const nueva = nube.crearAppDeNavegador(base, () => avisarCambioBaches(true));
      if (!nueva) return;
      const aLaVista = () => document.visibilityState === "visible";
      const volvioLaRed = () => void nueva.alVolverLaRed();
      const volvio = () => {
        if (aLaVista()) void nueva.alVolverALaVentana();
      };
      const dejar = alCambiarBaches((deFuera) => {
        if (!deFuera) void nueva.alGuardar();
      });
      window.addEventListener("online", volvioLaRed);
      window.addEventListener("focus", volvio);
      document.addEventListener("visibilitychange", volvio);
      const reloj = window.setInterval(() => {
        if (aLaVista()) void nueva.cadaMinuto();
      }, CADA_MINUTO_MS);
      quitar = () => {
        dejar();
        window.removeEventListener("online", volvioLaRed);
        window.removeEventListener("focus", volvio);
        document.removeEventListener("visibilitychange", volvio);
        window.clearInterval(reloj);
        void nueva.detener();
        fijarApp(null);
      };
      fijarApp(nueva);
      void nueva.abrir();
    }).catch(() => {
      // Sin el código de la nube la app sigue como sin cuenta.
    });
    return () => {
      vivo = false;
      quitar();
    };
  }, [base]);
  return useCuentaActual();
}

const SIN_NUBE: EstadoCuenta = { vista: { que: "cargando" }, ocupado: false, aviso: null };
const nada = () => () => {};

/** El botón «Cuenta» de arriba y lo que abre. Sin nube no pinta nada. */
export function Cuenta({ base }: { base: BaseLocal }) {
  const app = useAppCuenta(base);
  const estado = useSyncExternalStore(app?.alCambiar ?? nada, app?.estado ?? (() => SIN_NUBE), () => SIN_NUBE);
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    const abrir = () => setAbierto(true);
    oyentesAbrir.add(abrir);
    return () => { oyentesAbrir.delete(abrir); };
  }, []);
  if (!app) return null;
  const { que } = estado.vista;
  const falta = que === "falta" || que === "a_medias" || que === "perdida";
  return (
    <>
      <button type="button" className="th-btn-secundario" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
        <UserRound className="w-4 h-4" aria-hidden /> Cuenta{falta ? " · pendiente" : ""}
      </button>
      {que === "perdida" && !abierto && (
        <p role="status" className="basis-full text-sm font-bold text-[color:var(--th-acento-papel)]">
          Vuelve a entrar para sincronizar.
        </p>
      )}
      {abierto && (
        <div className="basis-full">
          <PanelCuenta app={app} estado={estado} />
        </div>
      )}
    </>
  );
}

const unoOVarios = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

/** Lo que dice la pantalla de salir. Si no se pudo contar, no se afirma que no falte nada. */
export function textoSalida(faltan: number | "sin_contar") {
  if (faltan === "sin_contar") return "No se pudo revisar si falta algo por subir. Lo que no haya subido queda guardado y oculto.";
  if (faltan === 0) return "No hay baches por subir.";
  return `${unoOVarios(faltan, "bache no ha", "baches no han")} subido. ${faltan === 1 ? "Queda guardado" : "Quedan guardados"} en este equipo, ${faltan === 1 ? "oculto, y sube" : "ocultos, y suben"} cuando vuelvas a entrar.`;
}

export function PanelCuenta({ app, estado }: { app: AppCuenta; estado: EstadoCuenta }) {
  const { vista, ocupado, aviso } = estado;
  const [correo, setCorreo] = useState("");
  const [codigo, setCodigo] = useState("");
  /** null: no se está saliendo; si no, cuántos faltan por subir. */
  const [saliendo, setSaliendo] = useState<number | "sin_contar" | null>(null);

  const preguntarSalida = async () => setSaliendo(await app.faltanPorSubir().catch(() => "sin_contar" as const));

  const boton = (texto: string, al: () => void, principal = false, apagado = false) => (
    <button
      type="button"
      className={principal ? "th-btn-primario" : "th-btn-secundario"}
      disabled={ocupado || apagado}
      onClick={al}
    >
      {texto}
    </button>
  );
  const fila = "mt-2 flex flex-wrap gap-2";

  return (
    <section aria-label="Cuenta" className="th-papel th-hoja p-4 space-y-2">
      {aviso && <p role="status" className="font-bold">{aviso}</p>}

      {saliendo !== null && (vista.que === "dentro" || vista.que === "perdida") ? (
        <div>
          <p>{textoSalida(saliendo)}</p>
          <p className="th-ayuda">
            Los que ya subieron se quitan de este equipo y vuelven al entrar. Las recetas, el historial de cocciones,
            las aguas y la conexión con Hola no se quitan.
          </p>
          <div className={fila}>
            {saliendo !== 0 && boton("Intentar subir",
              () => void app.intentarSubir().then(setSaliendo, () => setSaliendo("sin_contar")))}
            {boton("Salir", () => void app.salir().then(() => setSaliendo(null)), true)}
            {boton("Cancelar", () => setSaliendo(null))}
          </div>
        </div>
      ) : (
        <>
          {vista.que === "cargando" && (aviso
            // Falló al abrir: ya se dijo por qué.
            ? boton("Reintentar", () => void app.reintentar(), true)
            : <p className="th-ayuda">Revisando tu cuenta…</p>)}

          {vista.que === "fuera" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setCodigo("");
                void app.pedirCodigo(correo);
              }}
            >
              <p>Entra con tu correo para guardar tus baches en la nube.</p>
              <CampoConEtiqueta etiqueta="Correo">
                <input
                  type="email"
                  aria-label="Correo"
                  autoComplete="email"
                  required
                  className="th-input w-full max-w-[22rem]"
                  value={correo}
                  onChange={(e) => setCorreo(e.target.value)}
                />
              </CampoConEtiqueta>
              <div className={fila}>
                <button type="submit" className="th-btn-primario" disabled={ocupado || !correo.trim()}>
                  Enviar código
                </button>
              </div>
            </form>
          )}

          {vista.que === "codigo" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void app.confirmar(codigo);
              }}
            >
              <p>Te mandamos un código a <strong>{vista.correo}</strong>.</p>
              <CampoConEtiqueta etiqueta="Código">
                <input
                  aria-label="Código"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="th-input w-full max-w-[14rem] text-center font-bold"
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                />
              </CampoConEtiqueta>
              <div className={fila}>
                <button type="submit" className="th-btn-primario" disabled={ocupado || !codigo.trim()}>
                  Entrar
                </button>
                <OtroCodigo desde={vista.pedirDesde} ocupado={ocupado} alPedir={() => void app.pedirCodigo(vista.correo)} />
                {boton("Cancelar", () => void app.cancelarCodigo())}
              </div>
            </form>
          )}

          {vista.que === "a_medias" && (
            <div>
              <p>Ya entraste; falta terminar. Necesita internet.</p>
              <div className={fila}>
                {boton("Reintentar", () => void app.reintentar(), true)}
                {boton("Cancelar", () => void app.cancelarEntrada())}
              </div>
            </div>
          )}

          {vista.que === "falta" && <Pendiente app={app} paso={vista.paso} ocupado={ocupado} />}

          {vista.que === "dentro" && (
            <div>
              <p><strong>{vista.nombre}</strong> · {vista.correo}</p>
              {vista.archivada && <p className="th-ayuda">Está archivada: lo nuevo se queda en este equipo y no sube.</p>}
              {vista.sinCuenta > 0 && (
                <p className="mt-2">
                  {unoOVarios(vista.sinCuenta, "bache", "baches")} sin cuenta en este equipo.{" "}
                  {boton("Volver a preguntar", () => void app.volverAPreguntar())}
                </p>
              )}
              <div className={fila}>{boton("Salir", () => void preguntarSalida())}</div>
            </div>
          )}

          {vista.que === "perdida" && (
            <div>
              <p className="font-bold">Vuelve a entrar para sincronizar.</p>
              <p>{vista.nombre} · {vista.correo}</p>
              <div className={fila}>
                {boton("Enviar código", () => {
                  setCodigo("");
                  void app.pedirCodigo(vista.correo);
                }, true)}
                {boton("Entrar con otra cuenta", () => void preguntarSalida())}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** «Pedir otro código», con la cuenta atrás. */
function OtroCodigo({ desde, ocupado, alPedir }: { desde: number; ocupado: boolean; alPedir: () => void }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);
  const faltan = Math.ceil((desde - ahora) / 1_000);
  return (
    <button type="button" className="th-btn-secundario" disabled={ocupado || faltan > 0} onClick={alPedir}>
      Pedir otro código{faltan > 0 ? ` (${faltan} s)` : ""}
    </button>
  );
}

/** Lo que falta para terminar de entrar: nombres, cuál cervecería o si los baches son de aquí. */
function Pendiente({ app, paso, ocupado }: { app: AppCuenta; paso: PasoPendiente; ocupado: boolean }) {
  const { region } = useRegion();
  const [persona, setPersona] = useState("");
  const [cerveceria, setCerveceria] = useState("");

  if (paso.falta === "nombres") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void app.crear({
            nombre: cerveceria.trim(), nombrePersona: persona.trim(), pais: region.pais, moneda: region.moneda,
            zonaHoraria: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
        }}
      >
        <p>Es tu primera vez: ¿cómo te llamas y cómo se llama tu cervecería?</p>
        <CampoConEtiqueta etiqueta="Tu nombre">
          <input aria-label="Tu nombre" className="th-input w-full max-w-[22rem]" maxLength={80} value={persona}
            onChange={(e) => setPersona(e.target.value)} />
        </CampoConEtiqueta>
        <CampoConEtiqueta etiqueta="Nombre de la cervecería">
          <input aria-label="Nombre de la cervecería" className="th-input w-full max-w-[22rem]" maxLength={120}
            value={cerveceria} onChange={(e) => setCerveceria(e.target.value)} />
        </CampoConEtiqueta>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="submit" className="th-btn-primario" disabled={ocupado || !persona.trim() || !cerveceria.trim()}>
            Crear
          </button>
          <button type="button" className="th-btn-secundario" disabled={ocupado} onClick={() => void app.cancelarEntrada()}>
            Cancelar
          </button>
        </div>
      </form>
    );
  }

  if (paso.falta === "elegir") {
    // Las archivadas, al final.
    const lista = [...paso.cervecerias].sort((a, b) => Number(!!a.archivada_en) - Number(!!b.archivada_en));
    return (
      <div>
        <p>¿Con cuál cervecería entras?</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {lista.map((c) => (
            <button key={c.id} type="button" className="th-btn-secundario" disabled={ocupado}
              onClick={() => void app.elegir(c)}>
              {c.nombre}{c.archivada_en ? " (archivada)" : ""}
            </button>
          ))}
          <button type="button" className="th-btn-secundario" disabled={ocupado} onClick={() => void app.cancelarEntrada()}>
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  const n = paso.baches.length;
  return (
    <div>
      <p className="font-bold">
        Hay {unoOVarios(n, "bache guardado", "baches guardados")} sin cuenta en este equipo.
        ¿{n === 1 ? "Es" : "Son"} de {paso.nombre}?
      </p>
      <ul className="mt-1 text-sm">
        {paso.baches.map((b) => (
          <li key={b.localId}>{fechaCorta(b.fechaCoccion)} · {b.nombreReceta} · {textoLitros(b.litrosPlanMl)}</li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="th-btn-primario" disabled={ocupado} onClick={() => void app.responder(true)}>
          Sí
        </button>
        <button type="button" className="th-btn-secundario" disabled={ocupado} onClick={() => void app.responder(false)}>
          No
        </button>
      </div>
    </div>
  );
}
