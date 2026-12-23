"use client";

import { useState } from "react";
import { avisarCambioBaches, nombreBache } from "@/lib/baches-pantalla";
import { resultado, type Eleccion, type Lado } from "@/lib/conflicto";
import type { BaseLocal } from "@/lib/db/base-local";
import {
  CAMBIO_MIENTRAS, decidirConflicto, descartarCambio, esOtro, fraseEsEste, reintentarAlta, salidasDeBorrado,
  TEXTO_CAMPO, textoDato, type Caso, type Decision, type Respuesta,
} from "@/lib/decisiones-pantalla";
import type { AppCuenta } from "@/lib/nube/app-cuenta";
import type { Campo } from "@/lib/nube/convertir";
import type { CodigoMoneda } from "@/lib/regiones/monedas";

interface Props {
  decision: Decision;
  base: BaseLocal;
  app: AppCuenta;
  moneda: CodigoMoneda;
  /** «Decidir después». */
  alSalir: () => void;
  /** Ya no queda nada que hacer aquí: qué pasó. */
  alResultado: (texto: string) => void;
  alBajarCopia: () => void;
}

/** Un bache trabado: qué pasó y sus salidas. Nada se resuelve sin que la persona toque. */
export function DecidirBache({ decision, base, app, moneda, alSalir, alResultado, alBajarCopia }: Props) {
  const { bache, caso } = decision;
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hacer = async (f: () => Promise<Respuesta>, listo: string) => {
    setOcupado(true);
    setError(null);
    const r = await f();
    setOcupado(false);
    if (r.que === "lista") return alResultado(listo);
    if (r.que === "error") return setError(r.motivo);
    avisarCambioBaches(true);
    alResultado(CAMBIO_MIENTRAS);
  };

  const esEste = async (operacionId: string, batchId: string) => {
    setOcupado(true);
    setError(null);
    try {
      const r = fraseEsEste(await app.esEste(operacionId, batchId));
      if (r.listo) alResultado(r.texto);
      else setError(r.texto);
    } catch {
      setError("No se pudo completar. Inténtalo de nuevo.");
    }
    setOcupado(false);
  };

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

  return (
    <div className="mt-2 space-y-3">
      <h3 className="text-lg font-extrabold">
        {nombreBache(bache)} · {bache.nombreReceta}
        {bache.deletedAt && <span className="th-ayuda block">Dado de baja en este equipo.</span>}
      </h3>

      {caso.que === "conflicto" && (
        <Conflicto caso={caso} boton={boton}
          alElegir={(eleccion) => void hacer(() => decidirConflicto(base, caso.visto, eleccion), "Listo: quedó lo elegido.")} />
      )}

      {caso.que === "repetido" && (
        <Repetido caso={caso} boton={boton}
          alEsEste={(batchId) => void esEste(caso.operacionId, batchId)}
          alEsOtro={() => void hacer(
            () => esOtro(base, moneda, caso.operacionId, caso.candidatos.map((c) => c.batchId)),
            "Listo: se sube como otro bache.")} />
      )}

      {caso.que === "rechazado" && (
        <Rechazado caso={caso} boton={boton}
          alDescartar={() => void hacer(() => descartarCambio(base, caso.visto), "Descartado. Se vuelve a leer de la nube.")} />
      )}

      {caso.que === "alta_rechazada" && (
        <div className="space-y-2">
          <p className="font-bold">La nube rechazó este bache nuevo.</p>
          <p>{caso.motivo}</p>
          <Detalle texto={caso.detalle} />
          <p className="th-ayuda">Sigue guardado en este equipo.</p>
          {boton("Volver a intentar",
            () => void hacer(() => reintentarAlta(base, caso.visto), "Se vuelve a enviar."), true)}
        </div>
      )}

      {(caso.que === "perdido" || caso.que === "danado") && (
        <div className="space-y-2">
          <p className="font-bold">
            {caso.que === "perdido"
              ? "Ya no está en la nube."
              : "Los datos de la nube de este conflicto están dañados."}
          </p>
          <p>Este equipo puede tener la única copia.</p>
          {boton("Bajar copia", alBajarCopia, true)}
        </div>
      )}

      {error && <p role="alert" className="th-aviso">{error}</p>}
      {boton("Decidir después", alSalir)}
    </div>
  );
}

type Boton = (texto: string, al: () => void, principal?: boolean, apagado?: boolean) => React.ReactNode;
type De<Q extends Caso["que"]> = Extract<Caso, { que: Q }>;

function Detalle({ texto }: { texto: string }) {
  return (
    <details className="th-ayuda">
      <summary>Detalle técnico</summary>
      <p className="break-words">{texto}</p>
    </details>
  );
}

const Lista = ({ lineas }: { lineas: string[] }) => (
  <ul className="text-sm list-disc pl-5">
    {lineas.map((l) => <li key={l} className="break-words">{l}</li>)}
  </ul>
);

function Conflicto({ caso, boton, alElegir }: { caso: De<"conflicto">; boton: Boton; alElegir: (e: Eleccion) => void }) {
  const { borrado, datos } = caso.opciones;
  const [eleccion, setEleccion] = useState<Eleccion>({});

  if (borrado) {
    return (
      <div className="space-y-2">
        <p className="font-bold">
          {borrado === "en_la_nube" ? "En la nube lo borraron y aquí lo cambiaste." : "Aquí lo borraste y en la nube lo cambiaron."}
        </p>
        <Lista lineas={datos.map((d) =>
          `${TEXTO_CAMPO[d.campo]}: aquí ${textoDato(d.campo, d.equipo)}, en la nube ${textoDato(d.campo, d.nube)}`)} />
        {salidasDeBorrado(caso).map((s) => (
          <div key={s.texto} className="space-y-1">
            {s.queda && (
              <>
                {s.noPasan.length > 0 && (
                  <>
                    <p className="font-bold">No pasa:</p>
                    <Lista lineas={s.noPasan} />
                  </>
                )}
                <p className="font-bold">Queda así:</p>
                <Lista lineas={s.queda} />
              </>
            )}
            {s.pierde && s.pierde.length > 0 && (
              <>
                <p className="font-bold">Se pierde lo tuyo:</p>
                <Lista lineas={s.pierde} />
              </>
            )}
            {s.motivo && <p className="th-ayuda">{s.motivo}</p>}
            {boton(s.texto, () => alElegir(s.lado), false, !!s.motivo)}
          </div>
        ))}
      </div>
    );
  }

  /** Lo marcado en un dato; con «todo de un lado», lo que de verdad queda. */
  const marcado = (campo: Campo): Lado | undefined => {
    if (typeof eleccion !== "string") return eleccion[campo];
    return eleccion === "equipo" && !datos.find((d) => d.campo === campo)?.motivo ? "equipo" : "nube";
  };
  const marcar = (campo: Campo, lado: Lado) =>
    setEleccion({ ...Object.fromEntries(datos.map((d) => [d.campo, marcado(d.campo)])), [campo]: lado });
  const queda = resultado(caso.local, caso.nube, eleccion);

  const opcion = (campo: Campo, lado: Lado, texto: string, motivo?: string | null) => (
    <label className="flex gap-2 items-start">
      <input type="radio" name={`decidir-${campo}`} aria-label={`${TEXTO_CAMPO[campo]}: ${texto}`}
        checked={marcado(campo) === lado} disabled={!!motivo} onChange={() => marcar(campo, lado)} />
      <span className="break-words min-w-0">
        {texto}
        {motivo && <span className="th-ayuda block">{motivo}</span>}
      </span>
    </label>
  );

  return (
    <div className="space-y-3">
      <p className="font-bold">Cambió en dos equipos. Elige qué queda.</p>
      {datos.map((d) => (
        <fieldset key={d.campo} className="space-y-1">
          <legend className="font-bold">{TEXTO_CAMPO[d.campo]}</legend>
          {opcion(d.campo, "equipo", `En este equipo: ${textoDato(d.campo, d.equipo)}`, d.motivo)}
          {opcion(d.campo, "nube", `En la nube: ${textoDato(d.campo, d.nube)}`)}
          {d.juntar !== undefined && opcion(d.campo, "juntar", "Juntar las dos", d.juntar)}
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        {boton("Todo lo de este equipo", () => setEleccion("equipo"))}
        {boton("Todo lo de la nube", () => setEleccion("nube"))}
      </div>
      {"datos" in queda ? (
        <div>
          <p className="font-bold">Queda así:</p>
          <Lista lineas={[...datos.map((d) => d.campo).filter((c) => c !== "abvReal"), "abvReal" as const]
            .map((c) => `${TEXTO_CAMPO[c]}: ${textoDato(c, queda.datos[c])}`)} />
        </div>
      ) : (
        <p className="th-ayuda">{queda.motivo}</p>
      )}
      {boton("Guardar lo elegido", () => alElegir(eleccion), true, !("datos" in queda))}
    </div>
  );
}

function Repetido({ caso, boton, alEsEste, alEsOtro }: {
  caso: De<"repetido">; boton: Boton; alEsEste: (batchId: string) => void; alEsOtro: () => void;
}) {
  /** «Es este» se confirma después de leer qué se queda. */
  const [elegido, setElegido] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <p className="font-bold">Puede estar repetido: en la nube ya hay uno parecido.</p>
      {caso.candidatos.map((c) => (
        <div key={c.batchId} className="space-y-2">
          <p>{c.texto}{c.creadoPorNombre && <span className="th-ayuda block">Lo guardó {c.creadoPorNombre}</span>}</p>
          {elegido === c.batchId ? (
            <div className="th-aviso">
              <p>
                Se quedan los ingredientes, los costos, la receta y la cocción del bache de la nube. De este equipo
                pasan estos datos:
              </p>
              <Lista lineas={c.pasan} />
              <div className="mt-2 flex flex-wrap gap-2">
                {boton("Sí, es este", () => alEsEste(c.batchId), true)}
                {boton("Cancelar", () => setElegido(null))}
              </div>
            </div>
          ) : (
            boton("Es este", () => setElegido(c.batchId))
          )}
        </div>
      ))}
      {boton("Es otro", alEsOtro, true)}
    </div>
  );
}

function Rechazado({ caso, boton, alDescartar }: { caso: De<"rechazado">; boton: Boton; alDescartar: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  return (
    <div className="space-y-2">
      <p className="font-bold">La nube rechazó un cambio.</p>
      <p>{caso.motivo}</p>
      <Detalle texto={caso.detalle} />
      <p>Si descartas tu cambio, esto se cambia por lo que haya en la nube:</p>
      <Lista lineas={caso.pierde} />
      <p className="font-bold">{caso.aviso}</p>
      <p className="th-ayuda">Sin internet se sigue viendo lo de este equipo hasta volver a leer.</p>
      {boton(confirmando ? "Toca otra vez para descartar" : "Descartar mi cambio",
        () => (confirmando ? alDescartar() : setConfirmando(true)))}
    </div>
  );
}
