"use client";

/**
 * «Agua objetivo» (lote 4 del paso global, solo en Pro): qué agua buscas, tu agua y el objetivo
 * lado a lado con la diferencia ion por ion, la ósmosis que hace falta para bajar lo que las
 * sales no bajan, y lo que el «punto dulce» ajustó del objetivo. Las sales y el ácido siguen en
 * «Sales y ácido», que usa esta misma meta (lib/brewing/quimica-receta.ts).
 */
import { AlertTriangle, Target } from "lucide-react";
import type { ResultadoTermodinamicaAgua } from "@/lib/brewing/calculos";
import {
  avisoProporcion,
  fmtProporcion,
  proporcionSo4Cl,
  type IonAjustable,
  type RecortePuntoDulce,
} from "@/lib/brewing/ajuste-agua";
import { ajustesPlantaDe, perfilAguaDelEstilo } from "@/lib/brewing/ajustes-planta";
import { AGUAS_FAMOSAS, esAguaFamosa } from "@/lib/brewing/aguas-famosas";
import { litrosDeMezcla, quimicaDeReceta } from "@/lib/brewing/quimica-receta";
import type { AjustesPlanta, PerfilIonicoAgua, RecetaCervecera } from "@/lib/brewing/types";
import { PERFILES_AGUA_OBJETIVO } from "@/lib/brewing/zonas-colombia";
import type { ModoBitacora } from "./bitacora-app";
import { CampoConEtiqueta, CampoNumero, QueEs } from "./campo-numero";

interface PropsAguaObjetivo {
  receta: RecetaCervecera;
  agua: ResultadoTermodinamicaAgua;
  modo: ModoBitacora;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

type ClaveIon = IonAjustable | "hco3";

const FILAS: readonly { clave: ClaveIon; corto: string; nombre: string }[] = [
  { clave: "ca", corto: "Ca", nombre: "Calcio" },
  { clave: "mg", corto: "Mg", nombre: "Magnesio" },
  { clave: "na", corto: "Na", nombre: "Sodio" },
  { clave: "so4", corto: "SO₄", nombre: "Sulfato" },
  { clave: "cl", corto: "Cl", nombre: "Cloruro" },
  { clave: "hco3", corto: "HCO₃", nombre: "Bicarbonato" },
];

const NOMBRE_ION: Record<RecortePuntoDulce["ion"], string> = {
  ca: "Calcio",
  mg: "Magnesio",
  na: "Sodio",
  so4: "Sulfato",
  cl: "Cloruro",
  ph: "pH del macerado",
};

/** Entero con signo menos tipográfico (−65, no -65) y + explícito. */
const conSigno = (n: number) => {
  const r = Math.round(n);
  return r > 0 ? `+${r}` : r < 0 ? `−${-r}` : "0";
};
const entero = (n: number) => String(Math.round(n));
const fmtL = (n: number) => (Math.round(n * 10) / 10).toString();

/** Tu agua trae más de lo que pide el objetivo (las sales no lo bajan). */
const sobra = (tuya: number, pide: number) => tuya - pide > Math.max(5, pide * 0.15);

function textoRecorte(r: RecortePuntoDulce, tuya: PerfilIonicoAgua): string {
  const ion = NOMBRE_ION[r.ion];
  const pide = r.ion === "ph" ? r.pide.toFixed(2) : entero(r.pide);
  const queda = r.ion === "ph" ? r.queda.toFixed(2) : entero(r.queda);
  switch (r.motivo) {
    case "maximo":
      return `${ion}: el objetivo pide ${pide}; se busca ${queda}, el máximo sano.`;
    case "proporcion":
      return `${ion}: baja a ${queda} (pide ${pide}) para no cambiar la proporción sulfato/cloruro.`;
    case "calcio":
      return `${ion}: se busca ${queda} (pide ${pide}) para que el calcio no pase de 150 ppm.`;
    case "calcio-minimo":
      return `${ion}: sube a ${queda} (pide ${pide}) para llegar a 50 ppm de calcio, en la misma proporción.`;
    case "calcio-agua":
      return `Tu agua ya trae ${entero(tuya.ca)} ppm de calcio: no se echa yeso ni cloruro de calcio. Para bajarlo hay que diluir.`;
    case "rango":
      if (r.ion === "ph") return `${ion}: el objetivo pide ${pide}; se busca ${queda} (rango sano 5.2–5.6).`;
      return r.pide > r.queda
        ? `${ion}: el objetivo pide ${pide}; se busca 150 como mucho (más estorba el sabor).`
        : `${ion}: el objetivo pide ${pide}; se busca 50 como mínimo (lo necesitan la levadura y las enzimas).`;
  }
}

export function AguaObjetivo({ receta, agua, alCambiarReceta }: PropsAguaObjetivo) {
  const planta = ajustesPlantaDe(receta);
  const delEstilo = perfilAguaDelEstilo(receta);
  const q = quimicaDeReceta(receta, agua);
  const { tuya, objetivo, quimica, dilucion, osmosisPct, recortes } = q;
  const queda = quimica.perfilResultante;
  const famosa = esAguaFamosa(objetivo.id);
  const aviso = avisoProporcion(objetivo, delEstilo);
  const mezcla = litrosDeMezcla(agua.aguaTotalLitros, osmosisPct);
  const mezclaSugerida = litrosDeMezcla(agua.aguaTotalLitros, dilucion.pct);

  const cambiarPlanta = (parcial: Partial<AjustesPlanta>) =>
    alCambiarReceta({ planta: { ...receta.planta, ...parcial } });
  const usarOsmosis = (pct: number) => cambiarPlanta({ osmosisPct: Math.round(Math.min(100, Math.max(0, pct))) });

  const ionDilucion = dilucion.ion ? FILAS.find((f) => f.clave === dilucion.ion)!.nombre.toLowerCase() : "";

  return (
    <section aria-labelledby="titulo-agua-objetivo" className="th-papel th-hoja p-4 md:p-5" data-agua-objetivo={objetivo.id}>
      <h2 id="titulo-agua-objetivo" className="th-titulo-seccion">
        <Target className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Agua objetivo
      </h2>
      <p className="th-ayuda">El agua que buscas para esta cerveza. La app la compara con la tuya y te dice cómo llegar.</p>

      <div className="mt-3">
        <label htmlFor="select-agua-objetivo" className="th-etiqueta block">
          ¿Qué agua buscas?
        </label>
        <select
          id="select-agua-objetivo"
          value={planta.perfilObjetivoId ?? ""}
          onChange={(e) => cambiarPlanta({ perfilObjetivoId: e.target.value || null })}
          className="th-select"
        >
          <option value="">Según el estilo: {delEstilo.nombre}</option>
          <optgroup label="Para el estilo">
            {PERFILES_AGUA_OBJETIVO.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </optgroup>
          <optgroup label="Aguas famosas (históricas)">
            {AGUAS_FAMOSAS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      <p className="th-ayuda">
        {objetivo.descripcion}
        {famosa && ` Fuente: John Palmer (How to Brew). El pH del macerado lo pone el estilo: ${objetivo.phBase.toFixed(2)}.`}
      </p>

      {/* Lado a lado */}
      <div className="mt-3 overflow-x-auto">
        <table className="th-tabla th-tabla-agua" aria-label="Tu agua frente al objetivo, ion por ion (mg/L)">
          <thead>
            <tr>
              <th scope="col">mg/L</th>
              <th scope="col">Tu agua</th>
              <th scope="col">Objetivo</th>
              <th scope="col">Diferencia</th>
              <th scope="col">Queda</th>
            </tr>
          </thead>
          <tbody>
            {FILAS.map((f) => {
              const t = tuya[f.clave];
              const o = objetivo[f.clave];
              const bajar = f.clave !== "hco3" && sobra(t, o);
              return (
                <tr key={f.clave} data-ion={f.clave}>
                  <th scope="row">
                    <abbr title={f.nombre}>{f.corto}</abbr>
                  </th>
                  <td>{entero(t)}</td>
                  <td>{entero(o)}</td>
                  <td data-bajar={bajar || undefined}>{conSigno(o - t)}</td>
                  <td>{f.clave === "hco3" ? "—" : entero(queda[f.clave])}</td>
                </tr>
              );
            })}
            <tr data-ion="proporcion">
              <th scope="row">
                <abbr title="Proporción sulfato/cloruro">SO₄:Cl</abbr>
              </th>
              <td>{fmtProporcion(proporcionSo4Cl(tuya))}</td>
              <td>{fmtProporcion(proporcionSo4Cl(objetivo))}</td>
              <td />
              <td>{fmtProporcion(proporcionSo4Cl(queda))}</td>
            </tr>
            <tr data-ion="ph">
              <th scope="row">
                <abbr title="pH del macerado">pH</abbr>
              </th>
              <td>—</td>
              <td>{q.meta.phBase.toFixed(2)}</td>
              <td />
              <td>{quimica.sinGrano ? "—" : quimica.phMaceracionEstimado.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="th-ayuda">
        Diferencia = objetivo − tu agua. Con «−» en negrita tu agua trae de más: las sales solo suman, así que eso baja
        solo diluyendo. «Queda» es el agua del lote con {osmosisPct > 0 ? "la ósmosis, " : ""}las sales y el ácido de
        abajo. La alcalinidad (HCO₃) no se copia: el ácido o el bicarbonato llevan el macerado al pH buscado.
      </p>

      {/* Dilución */}
      <div className="mt-3 th-fila" data-dilucion={dilucion.pct}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <CampoConEtiqueta
            etiqueta="Ósmosis o destilada"
            ayuda="% del agua del lote, igual en empaste y lavado. 0 = solo tu agua."
          >
            <CampoNumero
              id="input-osmosis"
              etiqueta="Ósmosis o destilada en el agua del lote (%)"
              valor={osmosisPct}
              alCambiar={usarOsmosis}
              min={0}
              max={100}
              pasoBoton={5}
              decimales={0}
              unidad="%"
            />
          </CampoConEtiqueta>
          {osmosisPct > 0 && (
            <p className="text-sm font-semibold tabular-nums" data-mezcla>
              {fmtL(mezcla.tuya)} L de tu agua + {fmtL(mezcla.osmosis)} L de ósmosis = {fmtL(agua.aguaTotalLitros)} L.
            </p>
          )}
        </div>
        {dilucion.pct > 0 && dilucion.pct !== osmosisPct ? (
          <div className="mt-2" data-sugerencia-osmosis>
            <p className="text-sm">
              Tu agua trae {entero(dilucion.tuya)} ppm de {ionDilucion} y para este objetivo conviene{" "}
              {entero(dilucion.hasta)} como mucho. Con <strong>{dilucion.pct} % de ósmosis</strong> llegas:{" "}
              {fmtL(mezclaSugerida.osmosis)} L de ósmosis y {fmtL(mezclaSugerida.tuya)} L de tu agua.
            </p>
            <button type="button" className="th-btn-primario mt-2" onClick={() => usarOsmosis(dilucion.pct)}>
              Usar {dilucion.pct} %
            </button>
          </div>
        ) : dilucion.pct === 0 && osmosisPct === 0 ? (
          <p className="th-ayuda">No hace falta diluir: con sales y ácido llegas.</p>
        ) : null}
        {osmosisPct > 0 && (
          <button type="button" className="th-btn-secundario mt-2" onClick={() => usarOsmosis(0)}>
            Quitar la ósmosis
          </button>
        )}
      </div>

      {/* Punto dulce */}
      {recortes.length > 0 && (
        <div className="mt-3" data-punto-dulce>
          <div className="th-etiqueta">Punto dulce: lo que se ajustó del objetivo</div>
          <ul className="text-sm space-y-1 list-disc pl-5">
            {recortes.map((r) => (
              <li key={`${r.ion}-${r.motivo}`}>{textoRecorte(r, q.delLote)}</li>
            ))}
          </ul>
        </div>
      )}
      {aviso && (
        <div role="note" className="th-aviso mt-3" data-aviso-proporcion>
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span>
            {objetivo.nombre} tiene sulfato/cloruro ≈ {fmtProporcion(aviso.objetivo)}; para el estilo de tu receta lo
            típico es ≈ {fmtProporcion(aviso.estilo)}. Se respeta la de {objetivo.nombre}; si buscas el carácter del
            estilo, elige «Según el estilo».
          </span>
        </div>
      )}
      <QueEs termino="el punto dulce">
        Es el objetivo que de verdad buscan las sales, en este orden: 1) el pH del macerado entre 5.2 y 5.6; 2) el calcio
        entre 50 y 150 ppm; 3) la proporción sulfato/cloruro del objetivo; 4) lo más cerca posible del objetivo sin pasar
        los máximos sanos (sulfato 350, cloruro 250, magnesio 35, sodio 100). Las aguas famosas son referencias
        históricas aproximadas: cada fuente da cifras distintas.
      </QueEs>
    </section>
  );
}
