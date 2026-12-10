"use client";

import { AlertTriangle, Beaker, Sparkles } from "lucide-react";
import type { ResultadoTermodinamicaAgua } from "@/lib/brewing/calculos";
import {
  ESQUEMA_AGUA_ACTUAL,
  FRACCION_CACL2,
  presentacionCaCl2Valida,
  type DosisPorAgua,
  type PresentacionCaCl2,
} from "@/lib/brewing/agua";
import { fmtProporcion, proporcionSo4Cl } from "@/lib/brewing/ajuste-agua";
import { litrosDeMezcla, quimicaDeReceta } from "@/lib/brewing/quimica-receta";
import type {
  AjustesPlanta,
  RecetaCervecera,
  SalesAguaGramos,
} from "@/lib/brewing/types";
import {
  ACIDOS,
  convertirDosisAcido,
  obtenerAcido,
  PH_EMPASTE_SANO_MAX,
  PH_EMPASTE_SANO_MIN,
  type AcidoCervecero,
  type IdAcido,
} from "@/lib/brewing/ph";
import { fmtDosis } from "@/lib/brewing/dia-olla";
import { esPlanta, type ModoBitacora } from "./niveles";
import { CampoConEtiqueta, CampoNumero, QueEs } from "./campo-numero";

interface PropsQuimicaAgua {
  receta: RecetaCervecera;
  agua: ResultadoTermodinamicaAgua;
  modo: ModoBitacora;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
}

const CAMPOS_SALES: readonly {
  clave: keyof SalesAguaGramos;
  etiqueta: string;
  ayuda: string;
}[] = [
  { clave: "yesoCaSO4", etiqueta: "Yeso (CaSO₄)", ayuda: "Más seca y amarga" },
  { clave: "cloruroCaCl2", etiqueta: "Cloruro de calcio", ayuda: "Más cuerpo" },
  { clave: "epsomMgSO4", etiqueta: "Sal de Epsom", ayuda: "Magnesio" },
  { clave: "bicarbonatoNaHCO3", etiqueta: "Bicarbonato", ayuda: "Sube el pH · solo al empaste" },
];

/**
 * Los reportes colombianos (acueducto o laboratorio) traen la «alcalinidad total» en mg/L como CaCO₃,
 * no el bicarbonato. Con pH del agua por debajo de ~8.3 toda la alcalinidad es bicarbonato:
 * HCO₃ = CaCO₃ × 61.02 / 50 (×1.22).
 */
export const HCO3_POR_CACO3 = 61.02 / 50;
export const alcalinidadDeBicarbonato = (hco3: number) => hco3 / HCO3_POR_CACO3;
export const bicarbonatoDeAlcalinidad = (caco3: number) => caco3 * HCO3_POR_CACO3;

const PRESENTACIONES_CACL2: readonly { id: PresentacionCaCl2; nombre: string }[] = [
  { id: "dihidrato", nombre: "Dihidrato (escamas, 74–80 %)" },
  { id: "anhidro", nombre: "Anhidro (perlas, 94–97 %)" },
];

/** Gramos o ml para pesar: 2 decimales por debajo de 1, 1 hasta 100. */
const fmtLitros = (n: number) => (Math.round(n * 10) / 10).toString();
/** Las notas de los ácidos vienen del motor: «grist» se dice «grano molido» en la interfaz. */
const sinJerga = (t: string) => t.replace(/del grist/g, "del grano molido").replace(/grist/g, "grano molido");
/** ppm con signo menos tipográfico (−65, no -65). */
const fmtPpm = (n: number) => String(Math.round(n)).replace("-", "−");

/** Tostadas de más de 100 °L por encima del 3 % del grist: el modelo de pH es menos preciso. */
function esCervezaOscura(receta: RecetaCervecera): boolean {
  let total = 0;
  let tostadas = 0;
  for (const f of receta.fermentables) {
    if (f.categoria === "azucar") continue;
    total += Math.max(0, f.kg);
    if (f.categoria === "tostada" && f.lovibond >= 100) tostadas += Math.max(0, f.kg);
  }
  return total > 0 && tostadas / total > 0.03;
}

function TarjetaReparto({
  titulo,
  dosis,
  acido,
  notaAcido,
  vacio,
  osmosisPct,
}: {
  titulo: string;
  dosis: DosisPorAgua;
  acido: AcidoCervecero;
  notaAcido?: string;
  vacio: string;
  /** % de ósmosis del agua del lote (0 = solo tu agua). */
  osmosisPct: number;
}) {
  const mezcla = litrosDeMezcla(dosis.litros, osmosisPct);
  const filas: { nombre: string; valor: number; unidad: string; nota?: string }[] = [
    { nombre: "Yeso", valor: dosis.yesoCaSO4, unidad: "g" },
    { nombre: "Cloruro de calcio", valor: dosis.cloruroCaCl2, unidad: "g" },
    { nombre: "Sal de Epsom", valor: dosis.epsomMgSO4, unidad: "g" },
    { nombre: "Bicarbonato", valor: dosis.bicarbonatoNaHCO3, unidad: "g" },
    { nombre: acido.nombre, valor: dosis.acido, unidad: acido.unidad, nota: notaAcido },
  ].filter((f) => f.valor >= 0.005);
  return (
    <div className="th-dato">
      <div className="th-dato-etiqueta">
        {titulo} · {fmtLitros(dosis.litros)} L
      </div>
      {osmosisPct > 0 && dosis.litros > 0 && (
        <div className="text-sm mt-1 tabular-nums" data-mezcla-agua>
          {fmtLitros(mezcla.tuya)} L de tu agua + {fmtLitros(mezcla.osmosis)} L de ósmosis
        </div>
      )}
      {filas.length > 0 ? (
        <table className="th-tabla mt-1">
          <tbody>
            {filas.map((f) => (
              <tr key={f.nombre}>
                <td>
                  {f.nombre}
                  {f.nota && <span className="th-tenue"> · {f.nota}</span>}
                </td>
                <td>
                  {fmtDosis(f.valor)} {f.unidad}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="th-dato-nota mt-1">{vacio}</div>
      )}
    </div>
  );
}

export function QuimicaAgua({ receta, agua, modo, alCambiarReceta }: PropsQuimicaAgua) {
  const pro = esPlanta(modo);

  const cambiarPlanta = (parcial: Partial<AjustesPlanta>) =>
    alCambiarReceta({ planta: { ...receta.planta, ...parcial } });

  // Lote 4: el agua del lote (con su ósmosis) y la meta del punto dulce salen de quimicaDeReceta,
  // la misma que usa el día de olla y «Agua objetivo»
  const { quimica, acido, sales, sonSugeridas, presentacion, meta, osmosisPct } = quimicaDeReceta(receta, agua);
  const fijadas = sonSugeridas ? null : sales;
  const fijar = (s: SalesAguaGramos, extra: Partial<AjustesPlanta> = {}) =>
    cambiarPlanta({ sales: s, esquemaAgua: ESQUEMA_AGUA_ACTUAL, ...extra });
  const oscura = esCervezaOscura(receta);

  const notaAcidoLavado =
    quimica.lavado.acido > 0 ? `hasta pH ${quimica.phLavadoObjetivo.toFixed(1)}` : undefined;
  const vacioLavado =
    quimica.lavado.litros <= 0
      ? "Sin lavado: toda el agua va al empaste."
      : "Nada: con agua de ósmosis o muy blanda el lavado no necesita ácido.";

  let textoAlerta: string | null = null;
  if (quimica.alertaPh === "muy-bajo") {
    textoAlerta = `pH peligroso (${quimica.phMaceracionEstimado.toFixed(2)}): es demasiado ácido para el empaste. Revisa la dosis, ¿un cero de más?`;
  } else if (quimica.alertaPh === "bajo") {
    textoAlerta =
      sales.acidoMl > 0
        ? "pH bajo: hay más ácido del que el empaste necesita. Baja el ácido del empaste."
        : "pH bajo por las maltas oscuras: un poco de bicarbonato al empaste lo sube (usa las dosis sugeridas).";
  } else if (quimica.alertaPh === "alto") {
    textoAlerta = `pH alto: la conversión y el sabor se resienten. Sube el ${acido.nombre.toLowerCase()} del empaste o vuelve a las sugeridas.`;
  }

  return (
    <section aria-labelledby="titulo-quimica-agua" className="th-papel th-hoja p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titulo-quimica-agua" className="th-titulo-seccion">
          <Beaker className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          Sales y ácido
        </h2>
        <span className="text-sm th-tenue tabular-nums">
          {fmtLitros(agua.aguaTotalLitros)} L de agua: {fmtLitros(quimica.empaste.litros)} de empaste y{" "}
          {fmtLitros(quimica.lavado.litros)} de lavado
        </span>
      </div>

      {/* Dosis */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 th-solo-pantalla">
        <span className="text-sm font-semibold">
          {sonSugeridas
            ? `Dosis sugeridas para «${meta.nombre}». Edita cualquiera para fijar las tuyas.`
            : "Dosis fijadas por ti."}
        </span>
        {!sonSugeridas && (
          <button
            type="button"
            onClick={() => cambiarPlanta({ sales: null, esquemaAgua: ESQUEMA_AGUA_ACTUAL })}
            className="th-btn-secundario"
          >
            <Sparkles className="w-4 h-4" />
            Volver a las sugeridas
          </button>
        )}
      </div>

      <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 th-solo-pantalla">
        {CAMPOS_SALES.map((campo) => (
          <CampoConEtiqueta key={campo.clave} etiqueta={campo.etiqueta} ayuda={campo.ayuda}>
            <CampoNumero
              id={`input-${campo.clave}`}
              etiqueta={campo.etiqueta}
              valor={sales[campo.clave]}
              alCambiar={(v) => fijar({ ...sales, [campo.clave]: v })}
              min={0}
              max={5000}
              decimales={1}
              unidad="g"
            />
          </CampoConEtiqueta>
        ))}
        <CampoConEtiqueta etiqueta="Ácido al empaste" ayuda="Baja el pH · el del lavado va aparte">
          <CampoNumero
            id="input-acido"
            etiqueta={`${acido.nombre} al agua de empaste`}
            valor={sales.acidoMl}
            alCambiar={(v) => fijar({ ...sales, acidoMl: v })}
            min={0}
            max={5000}
            decimales={2}
            unidad={acido.unidad}
          />
        </CampoConEtiqueta>
      </div>

      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 th-solo-pantalla">
        <div>
          <label htmlFor="select-acido" className="th-etiqueta block">
            Ácido que tienes
          </label>
          <select
            id="select-acido"
            value={acido.id}
            onChange={(e) => {
              const nuevo = obtenerAcido(e.target.value as IdAcido);
              if (!fijadas) {
                cambiarPlanta({ acidoId: nuevo.id });
                return;
              }
              // Conserva el pH: misma cantidad de protones al pH que tiene el empaste
              const convertida = convertirDosisAcido(acido, sales.acidoMl, nuevo, quimica.phMaceracionEstimado);
              fijar({ ...sales, acidoMl: Number(convertida.toFixed(2)) }, { acidoId: nuevo.id });
            }}
            className="th-select"
          >
            {ACIDOS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </select>
          <div className="th-ayuda">{sinJerga(acido.nota)}</div>
        </div>
        <div>
          <label htmlFor="select-cacl2" className="th-etiqueta block">
            Cloruro de calcio que tienes
          </label>
          <select
            id="select-cacl2"
            value={presentacion}
            onChange={(e) => {
              const nueva = presentacionCaCl2Valida(e.target.value);
              if (!fijadas) {
                cambiarPlanta({ presentacionCaCl2: nueva });
                return;
              }
              // Conserva el calcio y el cloruro que pusiste
              const gramos = (sales.cloruroCaCl2 * FRACCION_CACL2[presentacion]) / FRACCION_CACL2[nueva];
              fijar({ ...sales, cloruroCaCl2: Math.round(gramos * 10) / 10 }, { presentacionCaCl2: nueva });
            }}
            className="th-select"
          >
            {PRESENTACIONES_CACL2.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
          <div className="th-ayuda">
            Mira la etiqueta: el anhidro lleva más calcio por gramo, así que se echa ~20 % menos.
          </div>
        </div>
      </div>

      {/* Reparto */}
      <div className="mt-4">
        <div className="th-etiqueta">Qué echar en cada agua</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <TarjetaReparto
            titulo="Al agua de empaste"
            dosis={quimica.empaste}
            acido={acido}
            vacio="Nada."
            osmosisPct={osmosisPct}
          />
          <TarjetaReparto
            titulo="Al agua de lavado"
            dosis={quimica.lavado}
            acido={acido}
            notaAcido={notaAcidoLavado}
            vacio={vacioLavado}
            osmosisPct={osmosisPct}
          />
        </div>
        <p className="th-solo-impresion text-sm">
          Ácido: {acido.nombre}. Cloruro de calcio: {presentacion === "anhidro" ? "anhidro (perlas)" : "dihidrato (escamas)"}.
          Disuelve las sales en el agua antes de empastar.
        </p>
        <p className="th-ayuda th-solo-pantalla">
          Las sales de sabor se reparten según los litros, para que las dos aguas queden iguales. El
          bicarbonato va solo al empaste. El ácido del lavado neutraliza la alcalinidad de esa agua
          (meta 5.5–6.0) y no cambia el pH del empaste.
        </p>
      </div>

      {/* Resultado: el pH aquí; los iones que quedan, en «Agua objetivo» (columna Queda) */}
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="th-dato" data-estado={quimica.alertaPh ? "alerta" : "ok"}>
          <div className="th-dato-etiqueta">pH estimado del empaste</div>
          <div className="th-dato-valor text-4xl">
            {quimica.sinGrano ? "—" : quimica.phMaceracionEstimado.toFixed(2)}
          </div>
          <div className="th-dato-nota">
            {quimica.sinGrano
              ? "Agrega maltas para estimarlo."
              : `Buscado: ${meta.phBase.toFixed(2)} · sano ${PH_EMPASTE_SANO_MIN}–${PH_EMPASTE_SANO_MAX} · ±${oscura ? "0.15" : "0.1"}`}
          </div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Sulfato:cloruro del lote</div>
          <div className="th-dato-valor text-xl">{fmtProporcion(proporcionSo4Cl(quimica.perfilResultante))}</div>
          <div className="th-dato-nota">
            Ca {Math.round(quimica.perfilResultante.ca)} · SO₄ {Math.round(quimica.perfilResultante.so4)} · Cl{" "}
            {Math.round(quimica.perfilResultante.cl)} mg/L
          </div>
        </div>
      </div>

      {pro ? (
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 th-solo-pantalla">
        <div className="th-dato">
          <div className="th-dato-etiqueta">Alcalinidad del empaste</div>
          <div className="th-dato-valor text-xl">{Math.round(quimica.alcalinidadEmpastePpm)} ppm</div>
          <div className="th-dato-nota">como CaCO₃, antes del ácido</div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Alcalinidad del lavado</div>
          <div className="th-dato-valor text-xl">{Math.round(quimica.alcalinidadLavadoPpm)} ppm</div>
          <div className="th-dato-nota">como CaCO₃, antes del ácido</div>
        </div>
        <div className="th-dato">
          <div className="th-dato-etiqueta">Alcalinidad residual</div>
          <div className="th-dato-valor text-xl">{fmtPpm(quimica.alcalinidadResidual)} ppm</div>
          <div className="th-dato-nota">del empaste, con su calcio</div>
        </div>
      </div>
      ) : (
        <p className="mt-2 text-sm th-solo-pantalla">
          Tu agua en el empaste: alcalinidad residual{" "}
          <strong className="tabular-nums">{fmtPpm(quimica.alcalinidadResidual)} ppm</strong>
          {quimica.alcalinidadResidual < 0
            ? " (negativa: el agua ayuda a bajar el pH; es lo normal en cervezas claras con sales)."
            : " (positiva: el agua empuja el pH hacia arriba; el ácido la compensa)."}
        </p>
      )}
      <div className="th-solo-pantalla">
        <QueEs termino="la alcalinidad">
          Es lo que el agua «aguanta» antes de acidificarse: empuja el pH del empaste hacia arriba. Los reportes la dan
          en ppm «como CaCO₃» (carbonato de calcio), una unidad común para comparar aguas. La{" "}
          <strong>residual</strong> descuenta lo que el calcio y el magnesio bajan el pH: si sale negativa, el agua
          ayuda a acidificar.
        </QueEs>
      </div>

      {textoAlerta && (
        <div role="alert" className="th-aviso mt-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span>{textoAlerta}</span>
        </div>
      )}
      {quimica.avisos.map((aviso) => (
        <div key={aviso} role="note" className="th-aviso mt-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span>{aviso}</span>
        </div>
      ))}

      <p className="th-ayuda th-solo-pantalla">
        El pH es una estimación a partir de la acidez de cada malta y del agua
        {oscura ? " (±0.15 en cervezas oscuras)" : " (±0.1)"}. Mídelo con pH-metro a los 10 minutos de
        empastar, con la muestra enfriada, y corrígelo en «Corregir un pH medido».
        {pro &&
          ` Con agua destilada este grano daría pH ${quimica.phGranoDestilada.toFixed(2)}. Sulfato:cloruro ${quimica.ratioSo4Cl.toFixed(2)} — ${quimica.descripcionRatio.toLowerCase()}.`}
      </p>
    </section>
  );
}
