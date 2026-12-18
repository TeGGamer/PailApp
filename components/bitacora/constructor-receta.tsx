"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  FlaskConical,
  Hop,
  Trash2,
  Undo2,
  Wheat,
} from "lucide-react";
import { Vaso } from "@/components/estampa/vaso";
import { EditorAdiciones } from "./adiciones-hervor";
import { BuscadorInsumo, type NuevoInsumoPropio } from "./buscador-insumo";
import { AyudaEficiencia } from "./mediciones-lote";
import { cambioDeMetodo } from "@/lib/brewing/eficiencia";
import { colorMuestraMalta, descripcionColorSrm } from "@/lib/carta/color";
import {
  FORMAS_VASO,
  formaVasoPorEstilo,
  NOMBRES_VASO,
  type FormaVaso,
} from "@/lib/carta/vasos";
import {
  ABSORCION_DRY_HOP_DEFECTO_LKG,
  aplicarCompensacionAltitud,
  calcularTodo,
  DRY_HOP_ALTO_G_L,
  escalarReceta,
  minutosWhirlpoolEfectivos,
  quitarCompensacionAltitud,
  TEMP_WHIRLPOOL_DEFECTO_C,
  valorDeId,
  type ResultadoMetricasReceta,
  type ResultadoTermodinamicaAgua,
} from "@/lib/brewing/calculos";
import {
  CATALOGO_FERMENTABLES,
  CATALOGO_LEVADURAS,
  CATALOGO_LUPULOS,
  ESTILOS_BJCP,
  LEVADURA_PROPIA_DEFECTO,
  levaduraEfectivaDe,
  RANGO_TEMP_FAMILIA_LEVADURA,
} from "@/lib/brewing/catalogo-insumos";
import {
  ID_LEVADURA_PROPIA,
  type EstiloBjcpReferencia,
  type FamiliaLevaduraPropia,
  type FisicaAltitud,
  type ItemFermentableReceta,
  type ItemLupuloReceta,
  type LevaduraPropia,
  type RecetaCervecera,
  type UsoLupulo,
} from "@/lib/brewing/types";
import { platoDeDensidad } from "@/lib/brewing/ph";
import { consejosDeEstilo, maceradoDelEstilo } from "@/lib/brewing/consejos-estilo";
import { ABSORCION_BIAB_LKG, ABSORCION_LAVADO_LKG, recomendarSobresLevadura } from "@/lib/brewing/receta-nueva";
import { esLaboratorio, esPlanta, type ModoBitacora } from "./niveles";
import { BloqueAfinar } from "./afinar";
import { envasableConOtraRetencion, RANGO_RAZONABLE } from "@/lib/brewing/afinar";
import { CampoConEtiqueta, CampoNumero } from "./campo-numero";
import { useRegion } from "./region";
import { monedaDe } from "@/lib/regiones/region";

interface PropsConstructorReceta {
  receta: RecetaCervecera;
  fisica: FisicaAltitud;
  agua: ResultadoTermodinamicaAgua;
  metricas: ResultadoMetricasReceta;
  modo: ModoBitacora;
  alCambiarReceta: (parcial: Partial<RecetaCervecera>) => void;
  alIrAlquimista: (busquedaInicial?: string) => void;
}

function Dato({
  etiqueta,
  valor,
  nota,
  enRango,
  className = "",
}: {
  etiqueta: string;
  valor: string;
  nota: string;
  /** null = sin estilo con rangos: no se juzga. */
  enRango: boolean | null;
  className?: string;
}) {
  return (
    <div className={`th-dato ${className}`} data-estado={enRango === null ? undefined : enRango ? "ok" : "fuera"}>
      <div className="th-dato-etiqueta">{etiqueta}</div>
      <div className="th-dato-valor">{valor}</div>
      <div className="th-dato-nota">
        {enRango === null ? nota : `${enRango ? "✓ Estilo" : "Fuera ·"} ${nota}`}
      </div>
    </div>
  );
}

export function ConstructorReceta({
  receta,
  fisica,
  agua,
  metricas,
  modo,
  alCambiarReceta,
  alIrAlquimista,
}: PropsConstructorReceta) {
  const pro = esPlanta(modo);
  const lab = esLaboratorio(modo);
  // Laboratorio: litros envasados con la retención del cervecero frente a la de por defecto
  const efectoDryHop = () => {
    const con = (retencionLkg: number) =>
      envasableConOtraRetencion({ volumenFinalLitros: receta.volumenFinalLitros, gramosDryHop: agua.gramosDryHop, retencionLkg });
    const propia = receta.absorcionDryHopLkg;
    const igual = "La cerveza es la misma: solo cambia cuántos litros envasas.";
    if (propia !== undefined && propia !== ABSORCION_DRY_HOP_DEFECTO_LKG) {
      return `Con tu dato: envasas ${agua.volumenEnvasableLitros} L en vez de ${con(ABSORCION_DRY_HOP_DEFECTO_LKG)} L. ${igual}`;
    }
    const [poca, mucha] = RANGO_RAZONABLE.dryHopLkg;
    return `Sin tu dato se usan ${ABSORCION_DRY_HOP_DEFECTO_LKG} L por kg. Entre ${poca} y ${mucha} L/kg envasarías entre ${con(mucha)} y ${con(poca)} L. ${igual}`;
  };
  // Precios en la moneda elegida (el campo se sigue llamando costoKgCop)
  const { region } = useRegion();
  const moneda = monedaDe(region);
  const [escalarInsumos, setEscalarInsumos] = useState(true);
  // PP6: ajustar el lote dentro de la misma casa de cocción es lo común; el equipo no cambia
  const [escalarEquipo, setEscalarEquipo] = useState(false);
  // Quitar una malta o un lúpulo se puede deshacer durante unos segundos. Si se quitan varias seguidas
  // (un segundo toque cae en la papelera de la fila siguiente), «Deshacer» las devuelve todas.
  const [deshacer, setDeshacer] = useState<{
    nombres: string[];
    previo: Pick<RecetaCervecera, "fermentables" | "lupulos" | "compensacionAltitud">;
  } | null>(null);
  /** Hasta cuándo las papeleras no responden tras quitar una fila (evita el doble toque). */
  const pausaPapelera = useRef(0);
  const temporizador = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(temporizador.current), []);
  /** `instante`: event.timeStamp del toque (ms). */
  const quitarConDeshacer = (nombre: string, cambio: Partial<RecetaCervecera>, instante: number) => {
    if (instante < pausaPapelera.current) return;
    pausaPapelera.current = instante + 700;
    const previo = deshacer?.previo ?? {
      fermentables: receta.fermentables,
      lupulos: receta.lupulos,
      compensacionAltitud: receta.compensacionAltitud,
    };
    setDeshacer({ nombres: [...(deshacer?.nombres ?? []), nombre], previo });
    window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => setDeshacer(null), 12000);
    alCambiarReceta(cambio);
  };
  /** Volumen pedido que espera confirmación (cambios de más de ×2 o de menos de ×0.5). */
  const [volumenPendiente, setVolumenPendiente] = useState<number | null>(null);
  const [avisoEscalado, setAvisoEscalado] = useState<string | null>(null);
  /** Escalado recién hecho cuyo empaste quedó imposible: se puede repetir escalando el equipo. */
  const [strikeEscalado, setStrikeEscalado] = useState<{
    texto: string;
    previa: RecetaCervecera;
    nuevo: number;
  } | null>(null);
  const [filaAbierta, setFilaAbierta] = useState<string | null>(null);

  const estiloBjcp = ESTILOS_BJCP.find((e) => e.id === receta.estiloId) ?? ESTILOS_BJCP[0];
  const esLevaduraPropia = receta.levaduraId === ID_LEVADURA_PROPIA;
  const levaduraActiva = levaduraEfectivaDe(receta);
  const levaduraPropiaActual: LevaduraPropia = receta.levaduraPropia ?? LEVADURA_PROPIA_DEFECTO;
  const formaVasoReal: FormaVaso =
    receta.formaVasoOverride === "auto"
      ? formaVasoPorEstilo(estiloBjcp.nombre)
      : receta.formaVasoOverride;

  // ── Volumen y escalado ──
  // El motor escala insumos, sales del agua, litros del balde y (si se pide) el equipo, y guarda la
  // foto `escalado` para que ida y vuelta deje la receta igual.
  const aplicarVolumen = (nuevo: number, conEquipo = escalarEquipo, previa: RecetaCervecera = receta) => {
    setVolumenPendiente(null);
    setStrikeEscalado(null);
    if (!escalarInsumos) {
      alCambiarReceta({ volumenFinalLitros: nuevo });
      setAvisoEscalado(null);
      return;
    }
    const escalada = escalarReceta(previa, nuevo, { escalarEquipo: conEquipo });
    alCambiarReceta({
      volumenFinalLitros: escalada.volumenFinalLitros,
      fermentables: escalada.fermentables,
      lupulos: escalada.lupulos,
      sobresLevadura: escalada.sobresLevadura,
      compensacionAltitud: escalada.compensacionAltitud,
      perdidaTrubLitros: escalada.perdidaTrubLitros,
      espacioMuertoLitros: escalada.espacioMuertoLitros,
      tasaEvaporacionBaseLh: escalada.tasaEvaporacionBaseLh,
      masaMaceradorKg: escalada.masaMaceradorKg,
      planta: escalada.planta,
      escalado: escalada.escalado,
    });
    const robaCalor = previa.equipoMacerador === "keggle" || previa.equipoMacerador === "nevera-aislada";
    const partes: string[] = [];
    if (conEquipo) {
      partes.push(
        `Equipo escalado: trub ${escalada.perdidaTrubLitros} L, fondo ${escalada.espacioMuertoLitros} L, evaporación ${escalada.tasaEvaporacionBaseLh} L/h` +
          (robaCalor && escalada.masaMaceradorKg !== undefined ? `, macerador ${escalada.masaMaceradorKg} kg` : "") +
          ". Son estimaciones: pon las medidas reales de tu equipo en Macerado y olla."
      );
    } else {
      partes.push(
        `El equipo no se tocó (trub ${previa.perdidaTrubLitros} L, evaporación ${previa.tasaEvaporacionBaseLh} L/h${robaCalor ? `, macerador ${previa.masaMaceradorKg ?? "por defecto"} kg` : ""}). Revisa que sirva para ${nuevo} L.`
      );
    }
    const baldeAntes = previa.planta?.litrosEmbotellar;
    const baldeDespues = escalada.planta?.litrosEmbotellar;
    if (typeof baldeAntes === "number" && typeof baldeDespues === "number" && baldeAntes !== baldeDespues) {
      partes.push(`Los litros del balde de embotellado pasaron de ${baldeAntes} a ${baldeDespues} L: revísalos en Envasado.`);
    }
    setAvisoEscalado(partes.join(" "));
    // PP2 y PP4: un macerador de planta en un lote piloto deja un empaste imposible
    const { agua: aguaNueva, fisica: fisicaNueva } = calcularTodo({ ...previa, ...escalada });
    if (aguaNueva.tempStrikeWaterC >= fisicaNueva.puntoEbullicionC - 1.5) {
      setStrikeEscalado({
        texto:
          aguaNueva.tempStrikeWaterC >= fisicaNueva.puntoEbullicionC
            ? `Con este equipo el agua de empaste tendría que estar a ${aguaNueva.tempStrikeWaterC.toFixed(0)} °C y aquí hierve a ${fisicaNueva.puntoEbullicionC} °C: es imposible.`
            : `El agua de empaste queda a ${aguaNueva.tempStrikeWaterC.toFixed(1)} °C, casi en el hervor (${fisicaNueva.puntoEbullicionC} °C).`,
        previa,
        nuevo,
      });
    }
  };
  const cambiarVolumen = (nuevo: number) => {
    const anterior = receta.volumenFinalLitros;
    if (nuevo === anterior || nuevo <= 0) return;
    const f = nuevo / anterior;
    // Un cambio grande suele ser un error de digitación ("1.000" leído como 1): pedir confirmación
    if (escalarInsumos && (f < 0.5 || f > 2)) {
      setVolumenPendiente(nuevo);
      return;
    }
    aplicarVolumen(nuevo);
  };

  // ── Fermentables ──
  const actualizarFermentable = (id: string, parcial: Partial<ItemFermentableReceta>) =>
    alCambiarReceta({
      fermentables: receta.fermentables.map((f) => (f.id === id ? { ...f, ...parcial } : f)),
    });

  const agregarFermentable = (insumoId: string) => {
    const insumo = CATALOGO_FERMENTABLES.find((f) => f.id === insumoId) ?? CATALOGO_FERMENTABLES[0];
    const escala = receta.volumenFinalLitros / 20;
    const nuevo: ItemFermentableReceta = {
      id: `ferm-${Date.now()}`,
      insumoId: insumo.id,
      nombre: insumo.nombre,
      categoria: insumo.categoria,
      kg: Number(((insumo.categoria === "base" ? 1 : 0.2) * escala).toFixed(2)),
      ppg: insumo.ppg,
      lovibond: insumo.lovibond,
      costoKgCop: insumo.costoKgCop,
    };
    alCambiarReceta({ fermentables: [...receta.fermentables, nuevo] });
  };

  const agregarFermentablePropio = (datos: NuevoInsumoPropio) => {
    const escala = receta.volumenFinalLitros / 20;
    const nuevo: ItemFermentableReceta = {
      id: `ferm-${Date.now()}`,
      insumoId: "",
      nombre: datos.nombre,
      categoria: datos.categoria,
      kg: Number(((datos.categoria === "base" ? 1 : 0.2) * escala).toFixed(2)),
      ppg: datos.ppg,
      lovibond: datos.lovibond,
      costoKgCop: Math.max(0, datos.costoKgCop),
    };
    alCambiarReceta({ fermentables: [...receta.fermentables, nuevo] });
  };

  // ── Lúpulos ──
  const actualizarLupulo = (id: string, parcial: Partial<ItemLupuloReceta>) =>
    alCambiarReceta({
      lupulos: receta.lupulos.map((l) => (l.id === id ? { ...l, ...parcial } : l)),
      ...(parcial.gramos !== undefined ? sinCompensacionDe(id) : {}),
    });

  const agregarLupulo = (insumoId: string) => {
    const insumo = CATALOGO_LUPULOS.find((l) => l.id === insumoId) ?? CATALOGO_LUPULOS[0];
    const nuevo: ItemLupuloReceta = {
      id: `lup-${Date.now()}`,
      insumoId: insumo.id,
      nombre: insumo.nombre,
      gramos: Number((receta.volumenFinalLitros).toFixed(0)),
      alfaAcidos: insumo.alfaAcidos,
      // Un lúpulo de amargor (Magnum) entra al arranque del hervor; los de aroma, a 15 min
      minutos: insumo.rol === "amargor" ? receta.tiempoHervorMin : 15,
      uso: "hervor",
      costoKgCop: insumo.costoKgCop,
    };
    alCambiarReceta({ lupulos: [...receta.lupulos, nuevo] });
  };

  const agregarLupuloPropio = (datos: NuevoInsumoPropio) => {
    const nuevo: ItemLupuloReceta = {
      id: `lup-${Date.now()}`,
      insumoId: "",
      nombre: datos.nombre,
      gramos: Number(receta.volumenFinalLitros.toFixed(0)),
      alfaAcidos: datos.alfaAcidos,
      minutos: 15,
      uso: "hervor",
      costoKgCop: Math.max(0, datos.costoKgCop),
    };
    alCambiarReceta({ lupulos: [...receta.lupulos, nuevo] });
  };

  const actualizarLevaduraPropia = (parcial: Partial<LevaduraPropia>) => {
    alCambiarReceta({
      levaduraId: ID_LEVADURA_PROPIA,
      levaduraPropia: { ...levaduraPropiaActual, ...parcial },
    });
  };

  // ── Compensación por altitud: sube las cargas de amargor hasta el IBU total del nivel del mar, con deshacer ──
  const compensacionActiva = receta.compensacionAltitud ?? null;
  const compensarPorAltitud = () => alCambiarReceta(aplicarCompensacionAltitud(receta, metricas));
  const deshacerCompensacion = () => {
    if (!compensacionActiva) return;
    alCambiarReceta(quitarCompensacionAltitud(receta));
  };
  // Con la compensación puesta, el objetivo es el nivel del mar de la receta ORIGINAL
  const ibuObjetivoOriginal = compensacionActiva
    ? calcularTodo({ ...receta, ...quitarCompensacionAltitud(receta) }).metricas.ibuNivelMar
    : metricas.ibuNivelMar;
  /** Editar a mano una carga compensada la saca de la compensación (sus gramos ya son del cervecero). */
  const sinCompensacionDe = (id: string) => {
    if (!compensacionActiva || valorDeId(compensacionActiva, id) === undefined) return {};
    const resto = Object.fromEntries(Object.entries(compensacionActiva).filter(([k]) => k !== id));
    return { compensacionAltitud: Object.keys(resto).length ? resto : null };
  };

  // ── Inoculación: millones de células por ml y por °Plato, con ~15 mil millones de células por g seco ──
  const platoOg = Math.max(1, platoDeDensidad(metricas.og));
  const esLager = esLevaduraPropia ? levaduraPropiaActual.familia === "lager" : levaduraActiva.tempMaxC <= 16;
  const esKveik = esLevaduraPropia ? levaduraPropiaActual.familia === "kveik" : levaduraActiva.id.includes("kveik");
  const {
    sobres: sobresRecomendados,
    dosisMinimaGhl,
    gramosCelulas: gramosLevadura,
    tasaInoculacion,
  } = recomendarSobresLevadura({ litros: receta.volumenFinalLitros, og: metricas.og, plato: platoOg, esLager, esKveik });
  const gramosPorHl = Math.round(((receta.sobresLevadura * 11.5) / receta.volumenFinalLitros) * 100);
  const nSobres = (n: number) => `${n} ${n === 1 ? "sobre" : "sobres"}`;

  const conRangos = !estiloBjcp.sinRangos;
  // Receta en blanco: sin maltas no hay color ni sobres que calcular
  const sinMaltas = !receta.fermentables.some((f) => f.kg > 0);
  const enRango = (val: number, min: number, max: number) => (conRangos ? val >= min && val <= max : null);
  const hayWhirlpool = receta.lupulos.some((l) => l.uso === "whirlpool");
  const minutosLupuloWhirlpool = receta.lupulos.reduce(
    (m, l) => (l.uso === "whirlpool" && l.gramos > 0 && l.minutos > m ? l.minutos : m),
    0,
  );
  const posicionBuguPct = Math.max(2, Math.min(98, (metricas.bugu / 1.3) * 100));

  return (
    <section aria-labelledby="titulo-constructor-receta" className="th-papel th-hoja p-4 md:p-5">
      {/* VA1: el aviso va fijo abajo, encima de la barra del hervor, y la región viva ya está montada */}
      <div
        role="status"
        className="fixed inset-x-0 z-[45] px-3 flex justify-center pointer-events-none th-solo-pantalla"
        style={{ bottom: "calc(var(--th-alto-abajo, env(safe-area-inset-bottom, 0px)) + 0.75rem)" }}
      >
        {deshacer && (
          <div
            className="th-aviso pointer-events-auto w-full max-w-md items-center bg-[color:var(--th-papel)] shadow-lg"
            data-deshacer
          >
            <span className="flex-1">Quitaste {deshacer.nombres.join(" y ")}.</span>
            <button
              type="button"
              className="font-bold underline min-h-[44px] px-2"
              onClick={() => {
                window.clearTimeout(temporizador.current);
                alCambiarReceta(deshacer.previo);
                setDeshacer(null);
              }}
            >
              Deshacer
            </button>
          </div>
        )}
      </div>
      <h2 id="titulo-constructor-receta" className="th-titulo-seccion">
        <FlaskConical className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
        Receta
      </h2>

      {/* Volumen y eficiencia (el estilo se elige arriba, debajo del nombre) */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <CampoConEtiqueta etiqueta="Litros al fermentador">
          <CampoNumero
            id="input-volumen-lote"
            etiqueta="Litros al fermentador"
            valor={receta.volumenFinalLitros}
            alCambiar={cambiarVolumen}
            min={5}
            max={5000}
            pasoBoton={5}
            decimales={1}
            unidad="L"
            confirmarAlSalir
          />
          {pro && (
          <label className="mt-1 flex items-center gap-2 text-sm font-semibold cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={escalarInsumos}
              onChange={(e) => setEscalarInsumos(e.target.checked)}
              className="w-5 h-5 shrink-0 accent-[color:var(--th-texto-papel)]"
            />
            Escalar insumos al cambiar el volumen
          </label>
          )}
          {pro && escalarInsumos && (
            <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={escalarEquipo}
                onChange={(e) => setEscalarEquipo(e.target.checked)}
                className="w-5 h-5 shrink-0 accent-[color:var(--th-texto-papel)]"
              />
              Escalar también el equipo (si cambias de olla o de planta)
            </label>
          )}
        </CampoConEtiqueta>

        <CampoConEtiqueta etiqueta="Eficiencia a fermentador">
          <CampoNumero
            id="input-eficiencia-planta"
            etiqueta="Eficiencia a fermentador"
            valor={receta.eficienciaBrewhousePct}
            alCambiar={(v) => alCambiarReceta({ eficienciaBrewhousePct: v })}
            min={45}
            max={92}
            pasoBoton={1}
            decimales={0}
            unidad="%"
          />
          <AyudaEficiencia receta={receta} alCambiarReceta={alCambiarReceta} />
        </CampoConEtiqueta>
      </div>

      {/* Sencillo: método y hervor van aquí, con los datos de la receta (en Pro, en «Macerado y olla») */}
      {!pro && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="th-etiqueta">Método</div>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={!agua.sinLavado}
                onClick={() =>
                  alCambiarReceta({
                    ...cambioDeMetodo(receta, "lavado"),
                    // El grano escurrido en bolsa retenía menos: vuelve al valor de macerador
                    ...(receta.absorcionGranoLkg <= ABSORCION_BIAB_LKG + 0.05 ? { absorcionGranoLkg: ABSORCION_LAVADO_LKG } : {}),
                  })
                }
                className="th-btn-secundario flex-col gap-0 py-1 leading-tight"
              >
                <span>Con lavado</span>
                <span className="text-xs font-normal">Macerador + lavado</span>
              </button>
              <button
                type="button"
                aria-pressed={agua.sinLavado}
                onClick={() =>
                  alCambiarReceta({
                    ...cambioDeMetodo(receta, "sin-lavado"),
                    // Bolsa escurrida: el grano retiene ~0.6 L/kg (en Pro se ajusta a mano)
                    ...(receta.absorcionGranoLkg > ABSORCION_BIAB_LKG + 0.1 ? { absorcionGranoLkg: ABSORCION_BIAB_LKG } : {}),
                  })
                }
                className="th-btn-secundario flex-col gap-0 py-1 leading-tight"
              >
                <span>BIAB</span>
                <span className="text-xs font-normal">Bolsa, sin lavado</span>
              </button>
            </div>
          </div>
          <CampoConEtiqueta etiqueta="Minutos de hervor">
            <CampoNumero
              id="input-tiempo-hervor-sencillo"
              etiqueta="Minutos de hervor"
              valor={receta.tiempoHervorMin}
              alCambiar={(v) => alCambiarReceta({ tiempoHervorMin: v })}
              min={15}
              max={180}
              pasoBoton={5}
              decimales={0}
              unidad="min"
            />
          </CampoConEtiqueta>
        </div>
      )}

      {volumenPendiente !== null && (
        <div role="alert" className="th-aviso mt-3 flex-wrap">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span className="flex-1 min-w-[12rem]">
            ¿Escalar de {receta.volumenFinalLitros}{"\u00a0"}L a {volumenPendiente}{"\u00a0"}L (×
            {(volumenPendiente / receta.volumenFinalLitros).toFixed(2)})? Revisa que el número esté bien
            escrito: 1.000 con punto es mil.
          </span>
          <button type="button" className="th-btn-secundario" onClick={() => aplicarVolumen(volumenPendiente)}>
            Sí, escalar
          </button>
          <button type="button" className="font-bold underline" onClick={() => setVolumenPendiente(null)}>
            Cancelar
          </button>
        </div>
      )}
      {strikeEscalado && volumenPendiente === null && (
        <div role="alert" className="th-aviso mt-3 flex-wrap">
          <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
          <span className="flex-1 min-w-[12rem]">
            {strikeEscalado.texto} El macerador, la evaporación y el trub siguen siendo los del lote anterior.
          </span>
          {!escalarEquipo && (
            <button
              type="button"
              className="th-btn-secundario"
              onClick={() => {
                setEscalarEquipo(true);
                aplicarVolumen(strikeEscalado.nuevo, true, strikeEscalado.previa);
              }}
            >
              Escalar también el equipo
            </button>
          )}
        </div>
      )}
      {avisoEscalado && volumenPendiente === null && (
        <div role="status" className="th-aviso mt-3" data-tono="ok">
          <span className="flex-1">{avisoEscalado}</span>
          <button type="button" className="font-bold underline" onClick={() => setAvisoEscalado(null)}>
            Cerrar
          </button>
        </div>
      )}

      {/* Los cinco números de la receta */}
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        <Dato
          etiqueta="Densidad inicial (OG)"
          valor={metricas.og.toFixed(3)}
          nota={conRangos ? `${estiloBjcp.ogMin.toFixed(3)}–${estiloBjcp.ogMax.toFixed(3)}` : "Densidad del mosto"}
          enRango={enRango(metricas.og, estiloBjcp.ogMin, estiloBjcp.ogMax)}
        />
        <Dato
          etiqueta="Densidad final (FG)"
          valor={metricas.fg.toFixed(3)}
          nota={conRangos ? `${estiloBjcp.fgMin.toFixed(3)}–${estiloBjcp.fgMax.toFixed(3)}` : "Al terminar de fermentar"}
          enRango={enRango(metricas.fg, estiloBjcp.fgMin, estiloBjcp.fgMax)}
        />
        <Dato
          etiqueta="Alcohol (ABV)"
          valor={`${metricas.abv.toFixed(1)} %`}
          nota={conRangos ? `${estiloBjcp.abvMin}–${estiloBjcp.abvMax} %` : "Alcohol estimado"}
          enRango={enRango(metricas.abv, estiloBjcp.abvMin, estiloBjcp.abvMax)}
        />
        <Dato
          etiqueta="Amargor (IBU)"
          valor={metricas.ibuRealAltura.toFixed(0)}
          nota={conRangos ? `${estiloBjcp.ibuMin}–${estiloBjcp.ibuMax}` : "Amargor"}
          enRango={enRango(metricas.ibuRealAltura, estiloBjcp.ibuMin, estiloBjcp.ibuMax)}
        />
        <Dato
          etiqueta="Color (SRM)"
          valor={sinMaltas ? "—" : metricas.srm.toFixed(1)}
          nota={
            sinMaltas
              ? conRangos ? `${estiloBjcp.srmMin}–${estiloBjcp.srmMax} · sin maltas aún` : "Sin maltas aún"
              : conRangos ? `${estiloBjcp.srmMin}–${estiloBjcp.srmMax} · ${descripcionColorSrm(metricas.srm)}` : descripcionColorSrm(metricas.srm)
          }
          enRango={enRango(metricas.srm, estiloBjcp.srmMin, estiloBjcp.srmMax)}
          className="col-span-2 sm:col-span-1"
        />
      </div>

      {/* Consejos para quedar dentro del estilo (con un toque se aplican) */}
      <ConsejosDelEstilo receta={receta} estilo={estiloBjcp} alCambiarReceta={alCambiarReceta} />

      {/* Detalle Pro: balance, altitud y vaso */}
      {pro && (
        <div className="mt-3 grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-8 th-dato space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-bold">
                BU:GU {metricas.bugu.toFixed(2)} · {metricas.etiquetaBalanceBugu}
              </span>
              <span className="th-tenue">
                Referencia para {estiloBjcp.nombre}: {estiloBjcp.buguIdeal.toFixed(2)}
              </span>
            </div>
            <div className="relative pt-1" aria-hidden="true">
              <div className="h-2.5 w-full rounded-full overflow-hidden flex border border-[color:color-mix(in_oklch,var(--th-texto-papel)_25%,transparent)]">
                <div className="h-full w-[35%] bg-[color:color-mix(in_oklch,var(--th-tinta-marca-ocre)_35%,var(--th-papel))]" />
                <div className="h-full w-[30%] bg-[color:color-mix(in_oklch,var(--th-tinta-marca-verde)_35%,var(--th-papel))]" />
                <div className="h-full w-[35%] bg-[color:color-mix(in_oklch,var(--th-acento-papel)_35%,var(--th-papel))]" />
              </div>
              <div
                className="absolute top-0 -ml-1.5 w-3 h-4.5 rounded-sm bg-[color:var(--th-texto-papel)] border-2 border-[color:var(--th-papel)]"
                style={{ left: `${posicionBuguPct}%` }}
              />
            </div>
            <div className="th-dato-nota">
              Pre-hervor esperada {metricas.densidadPreHervor.toFixed(3)}
              {metricas.puntosAzucaresOlla > 0 &&
                ` (solo grano; los azúcares suman ${metricas.puntosAzucaresOlla.toFixed(0)} puntos en la OG)`}{" "}
              · Atenuación{" "}
              {metricas.atenuacionEfectivaPct} %
              {metricas.ajusteAtenuacionMaceradoPct !== 0 &&
                ` (${metricas.ajusteAtenuacionMaceradoPct > 0 ? "+" : ""}${metricas.ajusteAtenuacionMaceradoPct} por macerar a ${receta.tempMaceracionObjetivoC} °C)`}{" "}
              · ~{metricas.caloriasPor330Ml} kcal / 330 ml
            </div>

            {fisica.altitudMetros > 300 && (
              <div className="pt-2 border-t border-[color:color-mix(in_oklch,var(--th-texto-papel)_14%,transparent)] flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm flex-1 min-w-[220px]">
                  Hirviendo a {fisica.puntoEbullicionC} °C esta receta da{" "}
                  <strong>{metricas.ibuRealAltura.toFixed(0)} IBU</strong>
                  {compensacionActiva ? (
                    <>
                      ; la receta original a nivel del mar da {ibuObjetivoOriginal.toFixed(0)}. Las
                      cargas de amargor ya están compensadas.
                    </>
                  ) : (
                    <>
                      ; a nivel del mar daría {metricas.ibuNivelMar.toFixed(0)}.
                      {metricas.gramosExtraCompensacionAltura > 0 &&
                        ` Sumando ${metricas.gramosExtraCompensacionAltura} g a las cargas de amargor llegas a ${metricas.ibuConCompensacion.toFixed(0)} IBU.`}
                    </>
                  )}
                </p>
                {compensacionActiva ? (
                  <button type="button" onClick={deshacerCompensacion} className="th-btn-secundario">
                    <Undo2 className="w-4 h-4" />
                    Deshacer compensación
                  </button>
                ) : (
                  metricas.gramosExtraCompensacionAltura > 0 && (
                    <button type="button" onClick={compensarPorAltitud} className="th-btn-secundario">
                      Sumar {metricas.gramosExtraCompensacionAltura} g al amargor
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 th-dato flex items-center gap-3">
            <Vaso
              vaso={{ forma: formaVasoReal, srm: metricas.srm, aproximado: false }}
              tamano="grande"
              className="w-14 h-auto shrink-0"
              titulo={`Vaso ${NOMBRES_VASO[formaVasoReal]} con cerveza de ${metricas.srm} SRM`}
            />
            <div className="flex-1 min-w-0">
              <label htmlFor="select-cristaleria" className="th-etiqueta block">
                Vaso de servicio
              </label>
              <select
                id="select-cristaleria"
                value={receta.formaVasoOverride}
                onChange={(e) =>
                  alCambiarReceta({ formaVasoOverride: e.target.value as FormaVaso | "auto" })
                }
                className="th-select"
              >
                <option value="auto">
                  Según estilo ({NOMBRES_VASO[formaVasoPorEstilo(estiloBjcp.nombre)]})
                </option>
                {FORMAS_VASO.map((f) => (
                  <option key={f} value={f}>
                    {NOMBRES_VASO[f]}
                  </option>
                ))}
              </select>
              <div className="th-dato-nota mt-1">
                {metricas.ebc} EBC · {metricas.mcu} MCU
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MALTAS */}
      <div className="mt-5 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion text-lg">
          <Wheat className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          Maltas · {agua.pesoTotalGranoKg} kg de grano
        </h3>

        <div className="mt-2 space-y-1.5">
          {receta.fermentables.map((item) => {
            const pct = valorDeId(metricas.porcentajePorFermentable, item.id) ?? 0;
            const abierta = filaAbierta === item.id;
            return (
              <div key={item.id} className="th-fila">
                {/* U21/VA11: en pantallas angostas el nombre va completo y el kg baja a la línea de abajo */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    className="w-3 h-9 rounded-sm border border-[color:var(--th-tinta-negra)] shrink-0"
                    style={{ backgroundColor: colorMuestraMalta(item.lovibond) }}
                    aria-hidden="true"
                  />
                  <div className="flex-1 min-w-[11rem] basis-[11rem]">
                    <div className="font-bold text-sm sm:text-base leading-snug line-clamp-2 break-words">
                      {item.nombre}
                      {item.insumoId === "" && <span className="ml-1.5 text-xs font-semibold th-tenue">(Propio)</span>}
                    </div>
                    <div className="text-sm th-tenue tabular-nums whitespace-nowrap">
                      {pct.toFixed(1)} % · {item.lovibond} °L
                    </div>
                  </div>
                  <span className="flex items-center gap-2 ml-auto">
                  <CampoNumero
                    etiqueta={`Kilogramos de ${item.nombre}`}
                    valor={item.kg}
                    alCambiar={(kg) => actualizarFermentable(item.id, { kg })}
                    min={0}
                    max={2000}
                    decimales={3}
                    unidad="kg"
                    className="w-28 shrink-0"
                  />
                  <button
                    type="button"
                    className="th-btn-icono"
                    aria-expanded={abierta}
                    aria-label={`Detalle de ${item.nombre}`}
                    onClick={() => setFilaAbierta(abierta ? null : item.id)}
                  >
                    <ChevronDown className={`w-4 h-4 ${abierta ? "rotate-180" : ""}`} />
                  </button>
                  <button
                    type="button"
                    className="th-btn-icono"
                    onClick={(e) =>
                      quitarConDeshacer(item.nombre, {
                        fermentables: receta.fermentables.filter((f) => f.id !== item.id),
                      }, e.timeStamp)
                    }
                    disabled={receta.fermentables.length <= 1}
                    aria-label={`Quitar ${item.nombre}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  </span>
                </div>

                {abierta && (
                  <div className={`mt-2 grid ${pro ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"} gap-2`}>
                    {pro && (
                      <>
                        <CampoConEtiqueta etiqueta="Extracto (PPG)">
                          <CampoNumero
                            etiqueta={`PPG de ${item.nombre}`}
                            valor={item.ppg}
                            alCambiar={(ppg) => actualizarFermentable(item.id, { ppg })}
                            min={0}
                            max={46}
                            decimales={1}
                          />
                        </CampoConEtiqueta>
                        <CampoConEtiqueta etiqueta="Color (°L)">
                          <CampoNumero
                            etiqueta={`Color de ${item.nombre}`}
                            valor={item.lovibond}
                            alCambiar={(lovibond) => actualizarFermentable(item.id, { lovibond })}
                            min={0}
                            max={700}
                            decimales={1}
                          />
                        </CampoConEtiqueta>
                      </>
                    )}
                    <CampoConEtiqueta etiqueta={`Precio (${moneda.codigo}/kg) · opcional`}>
                      <CampoNumero
                        etiqueta={`Precio por kilo de ${item.nombre}`}
                        valor={item.costoKgCop}
                        alCambiar={(costoKgCop) => actualizarFermentable(item.id, { costoKgCop })}
                        min={0}
                        max={500000}
                        decimales={moneda.decimales}
                      />
                    </CampoConEtiqueta>
                    <CampoConEtiqueta etiqueta="Nombre en la receta">
                      <input
                        type="text"
                        value={item.nombre}
                        onChange={(e) => actualizarFermentable(item.id, { nombre: e.target.value })}
                        className="th-input"
                      />
                    </CampoConEtiqueta>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <BuscadorInsumo
          tipo="fermentable"
          alElegir={agregarFermentable}
          alAgregarPropio={agregarFermentablePropio}
          alNoEncontrar={alIrAlquimista}
        />

        <button
          type="button"
          onClick={() => alIrAlquimista("")}
          className="mt-2 min-h-[44px] text-sm font-bold underline inline-flex items-center gap-1 text-[color:var(--th-acento-papel)] cursor-pointer"
        >
          ¿No consigues una malta importada? Ver sustituciones
          <ArrowUpRight className="w-4 h-4" />
        </button>
      </div>

      {/* LÚPULOS */}
      <div className="mt-4 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion text-lg">
          <Hop className="w-5 h-5 text-[color:var(--th-tinta-verde)]" />
          Lúpulos
        </h3>

        {receta.lupulos.length > 0 && (
        <div className="mt-2 px-[0.625rem] th-rejilla-lupulo text-sm font-semibold th-tenue" aria-hidden="true">
          <span>Gramos</span>
          <span>% alfa</span>
          <span>Uso</span>
          <span>Min</span>
        </div>
        )}
        <div className="mt-1 space-y-1.5">
          {receta.lupulos.map((lup) => {
            const ibuAdicion = valorDeId(metricas.ibusPorAdicion, lup.id) ?? 0;
            const abierta = filaAbierta === lup.id;
            const sinTiempo = lup.uso === "dryhop" || lup.uso === "fwh";
            return (
              <div key={lup.id} className="th-fila">
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm sm:text-base leading-snug line-clamp-2 break-words">
                      {lup.nombre}
                      {lup.insumoId === "" && <span className="ml-1.5 text-xs font-semibold th-tenue">(Propio)</span>}
                    </div>
                  </div>
                  <span className="text-sm font-extrabold tabular-nums whitespace-nowrap">
                    {ibuAdicion.toFixed(1)} IBU
                  </span>
                  <button
                    type="button"
                    className="th-btn-icono"
                    aria-expanded={abierta}
                    aria-label={`Detalle de ${lup.nombre}`}
                    onClick={() => setFilaAbierta(abierta ? null : lup.id)}
                  >
                    <ChevronDown className={`w-4 h-4 ${abierta ? "rotate-180" : ""}`} />
                  </button>
                  <button
                    type="button"
                    className="th-btn-icono"
                    onClick={(e) =>
                      quitarConDeshacer(lup.nombre, {
                        lupulos: receta.lupulos.filter((l) => l.id !== lup.id),
                        ...sinCompensacionDe(lup.id),
                      }, e.timeStamp)
                    }
                    disabled={receta.lupulos.length <= 1}
                    aria-label={`Quitar ${lup.nombre}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="mt-1.5 th-rejilla-lupulo">
                  <CampoNumero
                    etiqueta={`Gramos de ${lup.nombre}`}
                    valor={lup.gramos}
                    alCambiar={(gramos) => actualizarLupulo(lup.id, { gramos })}
                    min={0}
                    max={50000}
                    decimales={1}
                  />
                  <CampoNumero
                    etiqueta={`Alfa-ácidos de ${lup.nombre}`}
                    valor={lup.alfaAcidos}
                    alCambiar={(alfaAcidos) => actualizarLupulo(lup.id, { alfaAcidos })}
                    min={0}
                    max={25}
                    decimales={1}
                  />
                  <select
                    aria-label={`Uso de ${lup.nombre}`}
                    value={lup.uso}
                    onChange={(e) => actualizarLupulo(lup.id, { uso: e.target.value as UsoLupulo })}
                    className="th-select"
                  >
                    <option value="hervor">Hervor</option>
                    <option value="fwh">First Wort</option>
                    <option value="whirlpool">Whirlpool</option>
                    <option value="dryhop">Dry Hop</option>
                  </select>
                  <CampoNumero
                    etiqueta={`Minutos de ${lup.nombre}`}
                    valor={lup.uso === "fwh" ? receta.tiempoHervorMin : lup.uso === "dryhop" ? 0 : lup.minutos}
                    alCambiar={(minutos) => actualizarLupulo(lup.id, { minutos })}
                    min={0}
                    max={180}
                    decimales={0}
                    deshabilitado={sinTiempo}
                  />
                </div>
                {metricas.lupulosMinutosRecortados.includes(lup.id) && (
                  <p className="th-ayuda">
                    Más minutos que el hervor ({receta.tiempoHervorMin} min): se cuenta desde el arranque.
                  </p>
                )}

                {abierta && (
                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <CampoConEtiqueta
                      etiqueta={`Precio (${moneda.codigo}/kg) · opcional`}
                      ayuda="Déjalo en 0 si aún no quieres medir costos"
                    >
                      <CampoNumero
                        etiqueta={`Precio por kilo de ${lup.nombre}`}
                        valor={lup.costoKgCop}
                        alCambiar={(costoKgCop) => actualizarLupulo(lup.id, { costoKgCop })}
                        min={0}
                        max={2000000}
                        decimales={moneda.decimales}
                      />
                    </CampoConEtiqueta>
                    <CampoConEtiqueta etiqueta="Nombre en la receta">
                      <input
                        type="text"
                        value={lup.nombre}
                        onChange={(e) => actualizarLupulo(lup.id, { nombre: e.target.value })}
                        className="th-input"
                      />
                    </CampoConEtiqueta>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <BuscadorInsumo
          tipo="lupulo"
          alElegir={agregarLupulo}
          alAgregarPropio={agregarLupuloPropio}
          alNoEncontrar={alIrAlquimista}
        />
        <p className="th-ayuda">Escribe el % de alfa-ácidos que trae la bolsa: cambia con cada cosecha.</p>
        <EditorAdiciones receta={receta} alCambiarReceta={alCambiarReceta} />

        {pro && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CampoConEtiqueta
              etiqueta="Reposo caliente antes de enfriar"
              ayuda={
                minutosLupuloWhirlpool > 0
                  ? `Minutos de whirlpool o hop stand (al menos ${minutosLupuloWhirlpool}: lo que pasa el lúpulo de whirlpool). Las adiciones de hervor siguen sumando amargor y el cronómetro lo cuenta.`
                  : "Minutos de whirlpool o hop stand. Las adiciones de hervor siguen sumando amargor y el cronómetro lo cuenta."
              }
            >
              <CampoNumero
                etiqueta="Minutos de whirlpool"
                valor={minutosWhirlpoolEfectivos(receta)}
                alCambiar={(minutosWhirlpool) => alCambiarReceta({ minutosWhirlpool })}
                min={minutosLupuloWhirlpool}
                max={120}
                pasoBoton={5}
                decimales={0}
                unidad="min"
              />
            </CampoConEtiqueta>
            {(hayWhirlpool || minutosWhirlpoolEfectivos(receta) > 0) && (
              <CampoConEtiqueta
                etiqueta="Temperatura del whirlpool"
                ayuda={`A menor temperatura, menos amargor por el mismo lúpulo. Tope: ${fisica.puntoEbullicionC} °C, la ebullición local.`}
              >
                <CampoNumero
                  etiqueta="Temperatura del whirlpool"
                  valor={receta.tempWhirlpoolC ?? TEMP_WHIRLPOOL_DEFECTO_C}
                  alCambiar={(tempWhirlpoolC) => alCambiarReceta({ tempWhirlpoolC })}
                  min={60}
                  max={Math.floor(fisica.puntoEbullicionC)}
                  pasoBoton={1}
                  decimales={0}
                  unidad="°C"
                />
              </CampoConEtiqueta>
            )}
          </div>
        )}
        {(receta.tempWhirlpoolC ?? TEMP_WHIRLPOOL_DEFECTO_C) > fisica.puntoEbullicionC &&
          (hayWhirlpool || minutosWhirlpoolEfectivos(receta) > 0) && (
            <div role="alert" className="th-aviso mt-2">
              <AlertTriangle className="w-5 h-5 shrink-0 text-[color:var(--th-acento-papel)]" />
              <span className="flex-1">
                El whirlpool está en {receta.tempWhirlpoolC} °C, pero aquí el agua hierve a{" "}
                {fisica.puntoEbullicionC} °C: se calcula a {fisica.puntoEbullicionC} °C.
              </span>
              <button
                type="button"
                className="th-btn-secundario"
                onClick={() => alCambiarReceta({ tempWhirlpoolC: Math.floor(fisica.puntoEbullicionC) })}
              >
                Usar {Math.floor(fisica.puntoEbullicionC)} °C
              </button>
            </div>
          )}
        {agua.gramosDryHop > 0 && (
          <div className="mt-3 space-y-2">
            <p className="th-ayuda">
              El dry hop ({agua.gramosDryHopPorLitro} g/L) se queda con ~{agua.perdidaDryHopLitros} L de
              cerveza: envasas ~{agua.volumenEnvasableLitros} L de los {receta.volumenFinalLitros} L del
              fermentador, antes de la merma de envasado.
              {agua.gramosDryHopPorLitro > DRY_HOP_ALTO_G_L &&
                " Es un dry hop alto: cuenta esa pérdida en el costo por litro."}
              {pro && !lab && " Lo que retiene se afina en Laboratorio."}
            </p>
            {/* Solo cambia los litros envasados, no la cerveza (lib/brewing/afinar.ts): Laboratorio */}
            {lab && (
              <BloqueAfinar id="dry-hop" titulo="Cerveza que retiene el dry hop" efecto={efectoDryHop()}>
                <CampoConEtiqueta
                  etiqueta="Cerveza que retiene el dry hop"
                  ayuda="Pellets: 6–14 L por kg. Mide la tuya y ajústala."
                  className="max-w-xs"
                >
                  <CampoNumero
                    etiqueta="Litros que retiene el dry hop por kilo"
                    valor={receta.absorcionDryHopLkg ?? ABSORCION_DRY_HOP_DEFECTO_LKG}
                    alCambiar={(absorcionDryHopLkg) => alCambiarReceta({ absorcionDryHopLkg })}
                    min={0}
                    max={20}
                    decimales={1}
                    unidad="L/kg"
                  />
                </CampoConEtiqueta>
              </BloqueAfinar>
            )}
          </div>
        )}
      </div>

      {/* LEVADURA */}
      <div className="mt-4 pt-4 th-filete-doble">
        <h3 className="th-titulo-seccion text-lg">Levadura</h3>
        <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="select-levadura-receta" className="th-etiqueta block">
              Cepa
            </label>
            <select
              id="select-levadura-receta"
              value={receta.levaduraId}
              onChange={(e) => {
                const id = e.target.value;
                if (id === ID_LEVADURA_PROPIA) {
                  alCambiarReceta({
                    levaduraId: ID_LEVADURA_PROPIA,
                    levaduraPropia: receta.levaduraPropia ?? { ...LEVADURA_PROPIA_DEFECTO },
                  });
                } else {
                  alCambiarReceta({ levaduraId: id });
                }
              }}
              className="th-select"
            >
              {CATALOGO_LEVADURAS.map((lev) => (
                <option key={lev.id} value={lev.id}>
                  {lev.nombre} ({lev.atenuacionPct} % · {lev.tempMinC}–{lev.tempMaxC} °C)
                </option>
              ))}
              <option value={ID_LEVADURA_PROPIA}>
                Otra levadura (escribir la mía)…
              </option>
            </select>
          </div>
          <CampoConEtiqueta etiqueta="Sobres de 11.5 g">
            <CampoNumero
              id="input-sobres-levadura"
              etiqueta="Sobres de levadura"
              valor={receta.sobresLevadura}
              alCambiar={(sobresLevadura) => alCambiarReceta({ sobresLevadura })}
              min={1}
              max={400}
              pasoBoton={1}
              decimales={0}
            />
          </CampoConEtiqueta>
        </div>

        {!esLevaduraPropia && (
          <button
            type="button"
            className="th-btn-secundario mt-2"
            onClick={() =>
              alCambiarReceta({
                levaduraId: ID_LEVADURA_PROPIA,
                levaduraPropia: receta.levaduraPropia ?? { ...LEVADURA_PROPIA_DEFECTO },
              })
            }
          >
            ¿Tu levadura no está en la lista? Escríbela aquí
          </button>
        )}

        {esLevaduraPropia && (
          <div className="th-fila mt-3 space-y-3" data-levadura-propia-panel>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="input-levadura-propia-nombre" className="th-etiqueta block">
                  Nombre de tu levadura
                </label>
                <input
                  id="input-levadura-propia-nombre"
                  type="text"
                  className="th-input"
                  value={levaduraPropiaActual.nombre}
                  onChange={(e) => actualizarLevaduraPropia({ nombre: e.target.value })}
                  placeholder="Ej. Nottingham, Voss Kveik, WLP001…"
                />
              </div>
              <div>
                <div className="th-etiqueta mb-1">Tipo de fermentación</div>
                <div className="th-segmento" role="group" aria-label="Tipo de levadura propia">
                  {(
                    [
                      { id: "ale", etiqueta: "Ale (18–22 °C)" },
                      { id: "lager", etiqueta: "Lager (10–14 °C)" },
                      { id: "kveik", etiqueta: "Kveik (25–38 °C)" },
                    ] as const satisfies readonly { id: FamiliaLevaduraPropia; etiqueta: string }[]
                  ).map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      aria-pressed={levaduraPropiaActual.familia === op.id}
                      onClick={() => {
                        const [tempMinC, tempMaxC] = RANGO_TEMP_FAMILIA_LEVADURA[op.id];
                        actualizarLevaduraPropia({ familia: op.id, tempMinC, tempMaxC });
                      }}
                    >
                      {op.etiqueta}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <CampoConEtiqueta
                etiqueta="Atenuación estimada"
                ayuda="Define la FG esperada (72–78 % habitual en ales, 80–84 % en secas/lagers)"
              >
                <CampoNumero
                  id="input-levadura-propia-atenuacion"
                  etiqueta="Atenuación estimada de la levadura"
                  valor={levaduraPropiaActual.atenuacionPct}
                  alCambiar={(atenuacionPct) => actualizarLevaduraPropia({ atenuacionPct })}
                  min={50}
                  max={95}
                  pasoBoton={1}
                  decimales={0}
                  unidad="%"
                />
              </CampoConEtiqueta>
              <CampoConEtiqueta
                etiqueta={`Precio por sobre o unidad (${moneda.codigo}) · opcional`}
                ayuda="Opcional. Ponlo si quieres ver tu costo de producción y ganancia"
              >
                <CampoNumero
                  id="input-precio-levadura-propia"
                  etiqueta={`Precio por sobre en ${moneda.codigo}`}
                  valor={receta.planta?.precioSobreLevaduraCop ?? 0}
                  alCambiar={(v) =>
                    alCambiarReceta({
                      planta: { ...receta.planta, precioSobreLevaduraCop: v > 0 ? v : null },
                    })
                  }
                  min={0}
                  max={1000000}
                  decimales={moneda.decimales}
                  unidad="$"
                />
              </CampoConEtiqueta>
            </div>
          </div>
        )}
        <p className="th-ayuda">
          {sinMaltas
            ? "Agrega las maltas y aquí verás cuántos sobres necesita el lote."
            : receta.sobresLevadura >= sobresRecomendados
            ? `${nSobres(receta.sobresLevadura)} alcanza${receta.sobresLevadura === 1 ? "" : "n"} para ${receta.volumenFinalLitros} L a ${metricas.og.toFixed(3)} (${gramosPorHl} g/hL; el fabricante pide desde ${dosisMinimaGhl} g/hL).`
            : `Con ${nSobres(receta.sobresLevadura)} quedas en ${gramosPorHl} g/hL: para ${receta.volumenFinalLitros} L a ${metricas.og.toFixed(3)} usa ${nSobres(sobresRecomendados)}.`}
          {pro &&
            ` Para ${platoOg.toFixed(1)} °P ${esLager ? "en lager" : esKveik ? "con kveik" : "en ale"} la cuenta de células pide ~${Math.round(gramosLevadura)} g (${tasaInoculacion} ${tasaInoculacion === 1 ? "millón" : "millones"} de células por ml y °P).`}
          {pro &&
            (fisica.tempAmbienteGrados >= levaduraActiva.tempMinC &&
            fisica.tempAmbienteGrados <= levaduraActiva.tempMaxC
              ? ` El clima de la zona (${fisica.tempAmbienteGrados} °C) cae dentro del rango de esta cepa.`
              : ` El clima de la zona (${fisica.tempAmbienteGrados} °C) queda fuera del rango ${levaduraActiva.tempMinC}–${levaduraActiva.tempMaxC} °C: necesita control de temperatura.`)}
        </p>
        {receta.sobresLevadura < sobresRecomendados && (
          <button
            type="button"
            onClick={() => alCambiarReceta({ sobresLevadura: sobresRecomendados })}
            className="th-btn-secundario mt-2"
          >
            Usar {nSobres(sobresRecomendados)}
          </button>
        )}
      </div>
    </section>
  );
}

/** Lo que habría que cambiar para que la receta sea del estilo, con botones para aplicarlo. */
function ConsejosDelEstilo({
  receta,
  estilo,
  alCambiarReceta,
}: {
  receta: RecetaCervecera;
  estilo: EstiloBjcpReferencia;
  alCambiarReceta: (cambios: Partial<RecetaCervecera>) => void;
}) {
  const consejos = useMemo(() => consejosDeEstilo(receta, estilo), [receta, estilo]);
  const macerado = maceradoDelEstilo(estilo);
  if (estilo.sinRangos) {
    return (
      <p className="th-ayuda mt-3" data-consejos-estilo="sin-rangos">
        {estilo.id === "sin-estilo"
          ? "Sin estilo: elige uno arriba, debajo del nombre, y aquí verás qué cambiar para que quede dentro."
          : `${estilo.nota ?? "Este estilo no fija números."} Elige el estilo base para ver rangos y consejos.`}
      </p>
    );
  }
  return (
    <div className="mt-3 th-dato space-y-3" data-consejos-estilo>
      <div className="font-bold">
        {consejos.length === 0
          ? `✓ Dentro de ${estilo.nombre}${macerado ? `. Macerado sugerido: ${macerado[0]}–${macerado[1]} °C.` : "."}`
          : `Para que quede como ${estilo.nombre}${estilo.fuente === "bjcp-2021" ? ` · BJCP ${estilo.codigoBjcp}` : ` · ${fuenteCorta(estilo)}`}:`}
      </div>
      {consejos.map((c) => (
        <div key={c.id} className="space-y-1.5">
          <div className="font-semibold">{c.titulo}</div>
          <p className="th-ayuda">{c.texto}</p>
          {c.acciones.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {c.acciones.map((a) => (
                <button
                  key={a.etiqueta}
                  type="button"
                  className="th-btn-secundario text-left"
                  onClick={() => alCambiarReceta(a.cambios)}
                >
                  {a.etiqueta}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function fuenteCorta(e: EstiloBjcpReferencia): string {
  return e.fuente === "brewers-association" ? "Brewers Association 2025" : "referencia sin guía oficial";
}
