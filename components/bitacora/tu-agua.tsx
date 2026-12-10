"use client";

import { Droplets, Pencil, Plus, Trash2 } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";
import { pctOsmosisValido } from "@/lib/brewing/ajuste-agua";
import { aguaOrigenDe, ID_AGUA_PROPIA } from "@/lib/brewing/ajustes-planta";
import {
  balanceIonico,
  CLAVE_STORAGE_AGUAS,
  eleccionDeReceta,
  esAguaMia,
  guardarAguaEnLista,
  ID_AGUA_NO_SE,
  ID_AGUA_OSMOSIS,
  ionesDesdeKit,
  ionesDesdeReporte,
  leerAguasTexto,
  nuevoIdAgua,
  plantaConAgua,
  reporteDesdePerfil,
  type EntradaReporte,
  type Iones,
  type UnidadKit,
} from "@/lib/brewing/tu-agua";
import type { PerfilIonicoAgua, RecetaCervecera } from "@/lib/brewing/types";
import { obtenerZonaPorId, PERFILES_AGUA_ORIGEN } from "@/lib/brewing/zonas-colombia";
import { esPlanta, type ModoBitacora } from "./niveles";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";
import { useRegion } from "./region";

/* ───────── «Mis aguas»: una lista por dispositivo, compartida entre Sencillo y Pro ───────── */

const oyentes = new Set<() => void>();
let enMemoria: string | null = null;
let cacheTexto: string | null | undefined;
let cacheAguas: PerfilIonicoAgua[] = [];
const SIN_AGUAS: PerfilIonicoAgua[] = [];

function leerGuardado(): string | null {
  try {
    return window.localStorage.getItem(CLAVE_STORAGE_AGUAS) ?? enMemoria;
  } catch {
    return enMemoria;
  }
}

function instantanea(): PerfilIonicoAgua[] {
  const texto = leerGuardado();
  if (texto !== cacheTexto) {
    cacheTexto = texto;
    cacheAguas = leerAguasTexto(texto);
  }
  return cacheAguas;
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  const alCambiar = (e: StorageEvent) => {
    if (e.key === null || e.key === CLAVE_STORAGE_AGUAS) oyente();
  };
  window.addEventListener("storage", alCambiar);
  return () => {
    oyentes.delete(oyente);
    window.removeEventListener("storage", alCambiar);
  };
}

function guardarAguas(lista: PerfilIonicoAgua[]) {
  const texto = JSON.stringify(lista);
  enMemoria = texto;
  try {
    window.localStorage.setItem(CLAVE_STORAGE_AGUAS, texto);
  } catch {
    // Queda en memoria para esta visita
  }
  oyentes.forEach((f) => f());
}

export function useMisAguas(): PerfilIonicoAgua[] {
  return useSyncExternalStore(suscribir, instantanea, () => SIN_AGUAS);
}

/* ───────── Textos ───────── */

const NOMBRES_ION: Record<keyof Iones, string> = {
  ca: "Ca",
  mg: "Mg",
  na: "Na",
  so4: "SO₄",
  cl: "Cl",
  hco3: "HCO₃",
};

export function resumenIones(p: Iones): string {
  return (Object.keys(NOMBRES_ION) as (keyof Iones)[])
    .map((k) => `${NOMBRES_ION[k]} ${Math.round(p[k])}`)
    .join(" · ");
}

const ACUEDUCTOS_COLOMBIA = PERFILES_AGUA_ORIGEN.filter((p) => p.id !== ID_AGUA_NO_SE && p.id !== ID_AGUA_OSMOSIS);
const OPCION_CREAR = "__crear";

/* ───────── Formulario guiado ───────── */

type ModoFormulario = "reporte" | "kit";

export interface Borrador {
  modo: ModoFormulario;
  nombre: string;
  reporte: EntradaReporte;
  kit: { gh: number; kh: number; unidad: UnidadKit };
}

const REPORTE_VACIO: EntradaReporte = {
  unidad: "mgl",
  ca: 0,
  mg: 0,
  na: 0,
  so4: 0,
  cl: 0,
  alcalinidad: 0,
  formaAlcalinidad: "caco3",
  dureza: 0,
  ph: 7.5,
};

export function borradorNuevo(): Borrador {
  return { modo: "reporte", nombre: "", reporte: REPORTE_VACIO, kit: { gh: 0, kh: 0, unidad: "dh" } };
}

function resultadoDe(b: Borrador) {
  return b.modo === "reporte" ? ionesDesdeReporte(b.reporte) : ionesDesdeKit(b.kit.gh, b.kit.kh, b.kit.unidad);
}

export function FormularioAgua({
  inicial,
  editando,
  alGuardar,
  alCancelar,
}: {
  inicial: Borrador;
  editando: boolean;
  alGuardar: (b: Borrador) => void;
  alCancelar: () => void;
}) {
  const id = useId();
  const [b, setB] = useState<Borrador>(inicial);
  const rep = b.reporte;
  const meq = rep.unidad === "meq";
  const unidad = meq ? "meq/L" : "mg/L";
  const cambiarReporte = (parcial: Partial<EntradaReporte>) => setB({ ...b, reporte: { ...rep, ...parcial } });
  const { iones, avisos } = resultadoDe(b);
  const balance = balanceIonico(iones);
  const vacia = Object.values(iones).every((v) => v === 0);

  const campoIon = (clave: "ca" | "mg" | "na" | "so4" | "cl", etiqueta: string) => (
    <CampoConEtiqueta key={clave} etiqueta={etiqueta}>
      <CampoNumero
        id={`${id}-${clave}`}
        etiqueta={`${etiqueta} (${unidad})`}
        valor={rep[clave]}
        alCambiar={(v) => cambiarReporte({ [clave]: v })}
        min={0}
        max={meq ? 75 : 1500}
        decimales={meq ? 2 : 1}
        unidad={unidad}
      />
    </CampoConEtiqueta>
  );

  return (
    <div className="mt-3 th-fila th-solo-pantalla" data-formulario-agua>
      <div className="th-etiqueta">{editando ? "Editar mi agua" : "Crear mi agua"}</div>

      <div className="mt-1">
        <label htmlFor={`${id}-nombre`} className="th-etiqueta block">
          Nombre de tu agua
        </label>
        <input
          id={`${id}-nombre`}
          className="th-input w-full"
          value={b.nombre}
          maxLength={60}
          placeholder="Ej.: Agua de mi casa"
          onChange={(e) => setB({ ...b, nombre: e.target.value })}
        />
      </div>

      <div className="mt-3">
        <label htmlFor={`${id}-modo`} className="th-etiqueta block">
          ¿Qué datos tienes?
        </label>
        <select
          id={`${id}-modo`}
          className="th-select"
          value={b.modo}
          onChange={(e) => setB({ ...b, modo: e.target.value as ModoFormulario })}
        >
          <option value="reporte">El reporte de mi acueducto o laboratorio</option>
          <option value="kit">Un kit de dureza (GH/KH de acuario)</option>
        </select>
      </div>

      {b.modo === "reporte" ? (
        <>
          <div className="mt-3">
            <label htmlFor={`${id}-unidad`} className="th-etiqueta block">
              Unidades del reporte
            </label>
            <select
              id={`${id}-unidad`}
              className="th-select"
              value={rep.unidad}
              onChange={(e) => cambiarReporte({ unidad: e.target.value as EntradaReporte["unidad"] })}
            >
              <option value="mgl">mg/L o ppm (lo más común)</option>
              <option value="meq">meq/L</option>
            </select>
          </div>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
            {campoIon("ca", "Calcio")}
            {campoIon("mg", "Magnesio")}
            {campoIon("na", "Sodio")}
            {campoIon("so4", "Sulfato")}
            {campoIon("cl", "Cloruro")}
            <CampoConEtiqueta etiqueta="pH del agua">
              <CampoNumero
                id={`${id}-ph`}
                etiqueta="pH del agua"
                valor={rep.ph}
                alCambiar={(v) => cambiarReporte({ ph: v })}
                min={4}
                max={10}
                decimales={1}
              />
            </CampoConEtiqueta>
          </div>
          <div className="mt-3">
            <label htmlFor={`${id}-forma`} className="th-etiqueta block">
              Tu reporte trae
            </label>
            <select
              id={`${id}-forma`}
              className="th-select"
              value={rep.formaAlcalinidad}
              onChange={(e) => cambiarReporte({ formaAlcalinidad: e.target.value as EntradaReporte["formaAlcalinidad"] })}
            >
              <option value="caco3">Alcalinidad total (como CaCO₃)</option>
              <option value="hco3">Bicarbonato (HCO₃)</option>
            </select>
          </div>
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <CampoConEtiqueta
              etiqueta={rep.formaAlcalinidad === "caco3" ? "Alcalinidad total" : "Bicarbonato"}
              ayuda={`Queda en ${Math.round(iones.hco3)} mg/L de bicarbonato.`}
            >
              <CampoNumero
                id={`${id}-alcalinidad`}
                etiqueta={rep.formaAlcalinidad === "caco3" ? `Alcalinidad total como CaCO3 (${unidad})` : `Bicarbonato (${unidad})`}
                valor={rep.alcalinidad}
                alCambiar={(v) => cambiarReporte({ alcalinidad: v })}
                min={0}
                max={meq ? 25 : 1200}
                decimales={meq ? 2 : 0}
                unidad={unidad}
              />
            </CampoConEtiqueta>
            <CampoConEtiqueta
              etiqueta="Dureza total (como CaCO₃)"
              ayuda="Solo si falta el calcio o el magnesio. Si no viene, déjala en 0."
            >
              <CampoNumero
                id={`${id}-dureza`}
                etiqueta={`Dureza total como CaCO3 (${unidad})`}
                valor={rep.dureza}
                alCambiar={(v) => cambiarReporte({ dureza: v })}
                min={0}
                max={meq ? 25 : 1200}
                decimales={meq ? 2 : 0}
                unidad={unidad}
              />
            </CampoConEtiqueta>
          </div>
          <p className="th-ayuda">
            «Alcalinidad total» casi siempre viene como CaCO₃. Si la escribes como bicarbonato, el ácido sale
            ~18 % corto.
          </p>
        </>
      ) : (
        <>
          <div className="mt-3">
            <label htmlFor={`${id}-unidad-kit`} className="th-etiqueta block">
              Unidades del kit
            </label>
            <select
              id={`${id}-unidad-kit`}
              className="th-select"
              value={b.kit.unidad}
              onChange={(e) => setB({ ...b, kit: { ...b.kit, unidad: e.target.value as UnidadKit } })}
            >
              <option value="dh">Gotas o °dH (1 gota = 1 °dH)</option>
              <option value="ppm">ppm como CaCO₃</option>
            </select>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(["gh", "kh"] as const).map((k) => (
              <CampoConEtiqueta key={k} etiqueta={k === "gh" ? "GH (dureza)" : "KH (alcalinidad)"}>
                <CampoNumero
                  id={`${id}-${k}`}
                  etiqueta={k === "gh" ? "GH, dureza total" : "KH, alcalinidad"}
                  valor={b.kit[k]}
                  alCambiar={(v) => setB({ ...b, kit: { ...b.kit, [k]: v } })}
                  min={0}
                  max={b.kit.unidad === "dh" ? 60 : 1000}
                  decimales={b.kit.unidad === "dh" ? 1 : 0}
                  unidad={b.kit.unidad === "dh" ? "°dH" : "ppm"}
                />
              </CampoConEtiqueta>
            ))}
          </div>
        </>
      )}

      <p className="mt-3 text-sm font-semibold tabular-nums" data-vista-previa>
        Queda: {resumenIones(iones)} mg/L
      </p>
      {avisos.length > 0 && <p className="th-ayuda">Ojo: {avisos.join("; ")}.</p>}
      {b.modo === "reporte" && !vacia && balance.errorPct > 10 && (
        <p className="th-ayuda" data-balance>
          Los números no cuadran del todo ({balance.cationes} meq/L de cationes y {balance.aniones} de aniones).
          Revisa las unidades o si falta un ion; igual se puede guardar.
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="th-btn-primario" disabled={vacia} onClick={() => alGuardar(b)}>
          Guardar y usar en esta receta
        </button>
        <button type="button" className="th-btn-secundario" onClick={alCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/* ───────── Panel «Tu agua» ───────── */

interface PropsTuAgua {
  receta: RecetaCervecera;
  modo: ModoBitacora;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

export function TuAgua({ receta, modo, alCambiarReceta }: PropsTuAgua) {
  const { region } = useRegion();
  const mias = useMisAguas();
  const [formulario, setFormulario] = useState<{ inicial: Borrador; editandoId: string | null } | null>(null);
  const [borrando, setBorrando] = useState(false);
  const pro = esPlanta(modo);

  const origen = aguaOrigenDe(receta);
  const zona = obtenerZonaPorId(receta.zonaId);
  const eleccion = eleccionDeReceta(receta.planta);
  const miaElegida = mias.find((a) => a.id === eleccion) ?? null;
  // Copia que la receta guarda de un agua que ya no está en «Mis aguas» (o un reporte viejo)
  const copiaSuelta = receta.planta?.perfilOrigenId === ID_AGUA_PROPIA && !miaElegida ? receta.planta.aguaPropia : null;
  const verAcueductos = region.pais === "CO" || ACUEDUCTOS_COLOMBIA.some((p) => p.id === eleccion);
  const estimada = origen.id === ID_AGUA_NO_SE || /^Ojo:/.test(origen.descripcion);
  const osmosisPct = pctOsmosisValido(receta.planta?.osmosisPct);

  const usar = (valor: string, lista = mias) =>
    alCambiarReceta({ planta: plantaConAgua(receta.planta, valor, lista) });

  const abrirEditar = () => {
    const base = miaElegida ?? copiaSuelta ?? origen;
    setBorrando(false);
    setFormulario({
      inicial: { ...borradorNuevo(), nombre: base.nombre, reporte: reporteDesdePerfil(base) },
      editandoId: miaElegida?.id ?? null,
    });
  };

  const alElegir = (valor: string) => {
    setBorrando(false);
    if (valor === OPCION_CREAR) {
      setFormulario({ inicial: borradorNuevo(), editandoId: null });
      return;
    }
    setFormulario(null);
    if (valor !== eleccion) usar(valor);
  };

  const alGuardar = (b: Borrador) => {
    const { iones, avisos } = resultadoDe(b);
    // Al editar un agua estimada (kit, dureza repartida) se conserva el aviso: lo no medido sigue supuesto
    const previa = mias.find((x) => x.id === formulario?.editandoId);
    const descripcion = avisos.length
      ? `Ojo: ${avisos.join("; ")}.`
      : previa && /^Ojo:/.test(previa.descripcion)
        ? previa.descripcion
        : "Del reporte de tu acueducto o laboratorio.";
    const agua: PerfilIonicoAgua = {
      id: formulario?.editandoId ?? nuevoIdAgua(Date.now(), mias),
      nombre: b.nombre.trim() || "Mi agua",
      descripcion,
      ...iones,
      phBase: b.modo === "reporte" ? b.reporte.ph : 7.5,
    };
    const lista = guardarAguaEnLista(mias, agua);
    guardarAguas(lista);
    usar(agua.id, lista);
    setFormulario(null);
  };

  const borrar = () => {
    if (!miaElegida) return;
    guardarAguas(mias.filter((a) => a.id !== miaElegida.id));
    setBorrando(false);
  };

  return (
    <section aria-labelledby="titulo-tu-agua" className="th-papel th-hoja p-4 md:p-5" data-tu-agua={origen.id}>
      <h2 id="titulo-tu-agua" className="th-titulo-seccion">
        <Droplets className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Tu agua
      </h2>
      <p className="th-ayuda">El agua con la que cocinas. Decide el pH del macerado y las sales.</p>

      <div className="mt-3">
        <label htmlFor="select-tu-agua" className="th-etiqueta block">
          ¿Qué agua usas?
        </label>
        <select
          id="select-tu-agua"
          className="th-select"
          value={formulario && !formulario.editandoId ? OPCION_CREAR : eleccion}
          onChange={(e) => alElegir(e.target.value)}
        >
          <option value="">
            {receta.zonaId === "manual"
              ? "Sin elegir: agua moderada («No sé»)"
              : `La de la zona: ${zona.nombre}`}
          </option>
          {mias.length > 0 && (
            <optgroup label="Mis aguas">
              {mias.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
            </optgroup>
          )}
          {copiaSuelta && <option value={eleccion}>{copiaSuelta.nombre} (guardada en esta receta)</option>}
          <optgroup label="Rápidas">
            <option value={ID_AGUA_NO_SE}>No sé (agua de llave moderada)</option>
            <option value={ID_AGUA_OSMOSIS}>Ósmosis o destilada</option>
          </optgroup>
          {verAcueductos && (
            <optgroup label="Acueductos de Colombia">
              {ACUEDUCTOS_COLOMBIA.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </optgroup>
          )}
          <option value={OPCION_CREAR}>+ Crear mi agua (reporte o kit)…</option>
        </select>
      </div>

      <p className={`th-ayuda ${estimada ? "font-semibold" : ""}`} data-aviso-agua={estimada || undefined}>
        {origen.descripcion}
      </p>
      {pro && <p className="text-sm tabular-nums th-tenue">{resumenIones(origen)} mg/L · pH {origen.phBase}</p>}
      {osmosisPct > 0 && (
        <p className="text-sm font-semibold" data-osmosis-receta>
          Esta receta la mezcla con {osmosisPct} % de ósmosis o destilada
          {pro ? " (abajo, en «Agua objetivo»)." : ". Se cambia en Planta, «Agua objetivo»."}
        </p>
      )}

      {!formulario && (
        <div className="mt-2 flex flex-wrap gap-2 th-solo-pantalla">
          {eleccion === "" || (!esAguaMia(eleccion) && !copiaSuelta) ? (
            <button
              type="button"
              className="th-btn-secundario min-h-[44px]!"
              onClick={() => alElegir(OPCION_CREAR)}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Crear mi agua
            </button>
          ) : (
            <button type="button" className="th-btn-secundario min-h-[44px]!" onClick={abrirEditar}>
              <Pencil className="w-4 h-4" aria-hidden="true" />
              {miaElegida ? "Editar" : "Guardar en Mis aguas"}
            </button>
          )}
          {miaElegida && !borrando && (
            <button type="button" className="th-btn-secundario min-h-[44px]!" onClick={() => setBorrando(true)}>
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Borrar
            </button>
          )}
        </div>
      )}
      {miaElegida && borrando && (
        <div className="mt-2 th-fila th-solo-pantalla" role="alertdialog" aria-label="Borrar agua">
          <p className="text-sm font-semibold">
            ¿Borrar «{miaElegida.nombre}» de Mis aguas? Las recetas que ya la usan conservan su copia.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="th-btn-primario" onClick={borrar}>
              Sí, borrar
            </button>
            <button type="button" className="th-btn-secundario" onClick={() => setBorrando(false)}>
              No
            </button>
          </div>
        </div>
      )}

      {formulario && (
        <FormularioAgua
          key={formulario.editandoId ?? "nueva"}
          inicial={formulario.inicial}
          editando={formulario.editandoId !== null}
          alGuardar={alGuardar}
          alCancelar={() => setFormulario(null)}
        />
      )}
      {mias.length > 0 && (
        <p className="th-ayuda th-solo-pantalla">
          Cada receta guarda una copia de su agua: si editas una de Mis aguas, cambia en esta receta y las
          otras siguen con la que tenían.
        </p>
      )}
    </section>
  );
}
