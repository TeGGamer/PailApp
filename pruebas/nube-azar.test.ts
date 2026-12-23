/**
 * Pasos al azar con dos equipos y cortes (spec `ola2-sincronizar` 6d, criterio 3), a partir de los de
 * `claude-4`. La semilla repite el recorrido: `AZAR_SEMILLA=7` corre solo esa, y con `AZAR_VER=1` cuenta
 * los últimos pasos. Para buscar más: `AZAR_DESDE=100 AZAR_CUANTAS=200 AZAR_PASOS=250`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { borrarBache, cambiarBache, confirmarBacheDistinto, registrarBache, type BacheLocal } from "../lib/almacen-baches";
import type { ContextoLocal, FilaCola } from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { salirLocal, terminarSalida } from "../lib/cuenta-local";
import { CLAVE_AJUSTES, type AjustesLocales, type CerveceriaLocal } from "../lib/db/tipos-bd";
import { crearBajada } from "../lib/nube/bajar";
import { deFilaBache, mismosOcho, type DatosEditables } from "../lib/nube/convertir";
import type { FilaBache } from "../lib/nube/respuestas";
import type { Sesion } from "../lib/nube/sesion";
import { crearSincronizacion, type Candados } from "../lib/nube/sincronizar";
import { descartar, resolver } from "../lib/sync-local";
import { baseEnMemoria } from "./base-en-memoria";
import { CONFIG, nubeFalsa, type Peticion } from "./nube-falsa";

const ANA = "ana@ejemplo.co";
const CAMPOS = ["estado", "ogReal", "fgReal", "abvReal", "litrosFermentadorRealesMl", "notasProceso", "notasCata",
  "trazasNota"] as const;
type Campo = (typeof CAMPOS)[number] | "deletedAt";
const TODOS: Campo[] = [...CAMPOS, "deletedAt"];
type Vista = DatosEditables & { deletedAt: string | null };

const vista = (f: FilaBache): Vista => deFilaBache(f, { epoca: null });
const igual = (c: Campo, a: Vista, b: Vista) => c === "deletedAt"
  ? (a.deletedAt === null) === (b.deletedAt === null)
  : mismosOcho(a, { ...a, [c]: b[c] });
const abierta = (o: FilaCola) => o.sincronizacion.estado !== "sincronizado";

/** Lo que de verdad pasó, sumado en todas las semillas. */
const hubo: Record<string, number> = {};
const contar = (que: string) => { hubo[que] = (hubo[que] ?? 0) + 1; };

async function correr(semilla: number, pasos: number) {
  let s = (semilla * 2654435761) >>> 0 || 1;
  const azar = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const uno = <T>(lista: readonly T[]) => lista[Math.floor(azar() * lista.length)];
  const si = (p: number) => azar() < p;
  let paso = 0, k = 0;
  const diario: string[] = [];
  const morir = (que: string): never => {
    if (process.env.AZAR_VER) console.log(diario.slice(-60).join("\n"));
    throw new Error(`semilla ${semilla}, paso ${paso}: ${que}`);
  };
  const uuid = () => `00000000-0000-4000-8000-${String(++k).padStart(12, "0")}`;
  // El `localId` de cada bache sale de aquí: con la misma semilla, los mismos.
  const deVerdad = globalThis.crypto.randomUUID;
  Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, value: uuid });

  const nube = nubeFalsa(), cerv = nube.cerveceria(ANA).id, llave = nube.sesionPara(ANA).access_token;
  const filas = () => nube.baches as unknown as FilaBache[];
  const historia = new Map<string, Vista>();
  const anotar = () => { for (const f of filas()) historia.set(f.revision, vista(f)); };
  /** Lo que cambia cada operación; las que no salen de una edición (elegir, «es este») pueden todo. */
  const tocados = new Map<string, Set<Campo>>();
  const suyos = (op: string) => tocados.get(op) ?? new Set(TODOS);
  const respiro = async () => {
    for (let i = Math.floor(azar() * 3); i > 0; i--) await new Promise<void>((r) => setImmediate(r));
  };

  let cortes = 0.08, malo = "";
  nube.interceptar = (async (p: Peticion) => {
    if (p.metodo === "GET" && p.ruta.endsWith("/baches") && p.consulta.has("cambio")) {
      p.consulta.set("limit", String(uno([1, 3, 200])));
    }
    await respiro();
    if (si(cortes)) {
      contar("cortes");
      if (si(0.2)) return new Response("<html>", { status: uno([200, 503, 429]) });
      throw new TypeError("fetch failed");
    }
    const id = p.consulta.get("id")?.replace("eq.", "");
    const antes = p.metodo === "PATCH" ? filas().find((b) => b.id === id) : undefined;
    const previo = antes && vista(antes), revision = antes?.revision;
    const respuesta = nube.normal(p);
    anotar();
    if (previo && antes!.revision !== revision) {
      contar("cambios que llegaron");
      const op = String(p.cuerpo!.ultima_operacion_id);
      for (const c of TODOS) {
        if (!igual(c, previo, vista(antes!)) && !suyos(op).has(c)) malo ||= `la operación ${op} pisó ${c}`;
      }
    }
    await respiro();
    if (si(cortes)) {
      contar("respuestas perdidas");
      throw new TypeError("fetch failed");
    }
    return respuesta;
  }) as typeof nube.interceptar;

  const equipo = (conCandado: boolean) => {
    const base = baseEnMemoria();
    base.retocar<CerveceriaLocal>("cervecerias", (f) => {
      f.push({
        clave: cerv, id: cerv, localId: cerv, nombre: "La Prueba", pais: "CO", zonaHoraria: "America/Bogota",
        moneda: "COP", usuarioId: "u-ana", correo: ANA, archivadaEn: null, marca: 0, epoca: null, completa: false,
      });
    });
    base.retocar<AjustesLocales>("ajustes", (f) => {
      f.push({ clave: CLAVE_AJUSTES, activa: cerv, saliendo: false, noSonDe: {} });
    });
    const sesion = {
      obtenerSesion: async () => { await respiro(); return { usuarioId: "u-ana", correo: ANA, llave }; },
      renovar: async () => null,
    } as unknown as Sesion;
    let ahora = 0;
    const tareas = new Set<{ cuando: number; f: () => void }>();
    const reloj = {
      ahora: () => ahora,
      programar(ms: number, f: () => void) {
        const tarea = { cuando: ahora + ms, f };
        tareas.add(tarea);
        return () => { tareas.delete(tarea); };
      },
    };
    let turno: Promise<unknown> = Promise.resolve();
    const candados: Candados | undefined = conCandado ? {
      request(_nombre, f) {
        const mio = turno.then(f);
        turno = mio.catch(() => {});
        return mio;
      },
    } : undefined;
    const dependencias = { base, sesion, config: CONFIG, fetch: nube.fetch };
    const pestanas = [0, 1].map(() => crearSincronizacion({ ...dependencias, reloj, candados }));
    const bajada = crearBajada(dependencias);
    const ctx: ContextoLocal = { base, cerveceria: { id: cerv, localId: cerv, moneda: "COP" } };
    return {
      base, ctx, pestanas, bajada, vistos: new Set<string>(),
      pasar(ms: number) {
        ahora += ms;
        for (const t of [...tareas]) if (t.cuando <= ahora) { tareas.delete(t); t.f(); }
      },
      quieto: async () => { for (const p of pestanas) await p.quieto(); },
      cuenta: () => base.filas<CerveceriaLocal>("cervecerias")[0],
      baches: () => base.filas<BacheLocal>("baches"),
      cola: () => base.filas<FilaCola>("cola"),
    };
  };
  const equipos = [equipo(true), equipo(false)];
  type Equipo = (typeof equipos)[number];

  const revisar = () => {
    if (malo) morir(malo);
    const repetidos = (lista: unknown[]) => new Set(lista).size !== lista.length;
    if (repetidos(filas().map((b) => b.local_id))) morir("bache repetido en la nube");
    if (repetidos(nube.recetas.map((r) => r.local_id))) morir("receta repetida");
    for (const [n, e] of equipos.entries()) {
      for (const p of e.pestanas) {
        const estado = p.estado();
        if (estado.que === "fallo" && !["almacen", "sin_acceso"].includes(estado.codigo)) {
          morir(`equipo ${n}: el ciclo dice ${estado.codigo}`);
        }
      }
      const cola = e.cola(), baches = e.baches();
      for (const localId of e.vistos) if (!baches.some((b) => b.localId === localId)) morir(`equipo ${n}: se perdió ${localId}`);
      for (const b of baches) e.vistos.add(b.localId);
      if (repetidos(baches.map((b) => b.id).filter(Boolean))) morir(`equipo ${n}: dos registros con el mismo id`);
      for (const b of baches) {
        const mias = cola.filter((o) => o.localId === b.localId && abierta(o));
        // Lo marcado todavía se está por leer («descartar» le quita la base).
        if (b.releer && !b.origen?.revision) continue;
        if (!b.origen) {
          if (!mias.length) morir(`equipo ${n}: ${b.localId} sin base y sin nada por subir`);
          continue;
        }
        const base = historia.get(b.origen.revision);
        if (!base) return morir("una base que la nube nunca tuvo");
        const editados = new Set(mias.flatMap((o) => [...suyos(o.operacionId)]));
        for (const c of TODOS) {
          if (!editados.has(c) && !igual(c, b, base)) morir(`equipo ${n}: ${b.localId} difiere de su base en ${c} sin nada que lo explique`);
        }
      }
    }
  };

  /** Lo que haría la persona con lo que espera su decisión. El equipo está quieto. */
  async function decidir(e: Equipo) {
    for (const localId of new Set(e.cola().filter(abierta).map((o) => o.localId))) {
      const mias = e.cola().filter((o) => o.localId === localId && abierta(o));
      if (!mias.length) continue;
      const operaciones = mias.map((o) => o.operacionId);
      const sinc = mias[0].sincronizacion;
      if (sinc.estado === "conflicto") {
        const revision = (sinc.nube as BacheLocal).origen!.revision;
        const eleccion = uno(["equipo", "nube", { notasCata: "juntar", fgReal: "equipo" }] as const);
        const r = await resolver(e.base, { localId, operaciones, revision }, eleccion, uuid());
        if (r.que === "no_se_puede") await resolver(e.base, { localId, operaciones, revision }, "nube", uuid());
        contar("conflictos resueltos");
      } else if (sinc.estado === "rechazada" && mias.every((o) => o.accion !== "rpc")) {
        await descartar(e.base, { localId, operaciones });
        contar("descartados");
      } else if (sinc.estado === "posible_duplicado") {
        if (si(0.3)) {
          await confirmarBacheDistinto(e.ctx, mias[0].operacionId);
          contar("es otro");
        } else {
          const r = await e.bajada.esEste(mias[0].operacionId, uno(sinc.candidatos).batchId);
          if (r.que === "enlazado" || r.que === "en_conflicto") {
            if (!e.baches().some((b) => b.localId === localId)) e.vistos.delete(localId);
            contar("es este");
          }
        }
      }
    }
  }

  const nota = () => uno(["", "a", "miel ", "línea\r\nnueva", "ñ🍺", `n${k}`]);
  const densidad = () => uno([null, 1.01115, 1.05005, 1.0123456, 1.05]);
  const disparar = (e: Equipo) => {
    const p = uno(e.pestanas);
    void p[uno(["alAbrir", "alGuardar", "alVolverLaRed", "alVolverALaVentana", "cadaMinuto"] as const)]();
  };

  async function un(e: Equipo) {
    const d = azar();
    const vivos = e.baches().filter((b) => !b.deletedAt);
    if (d < 0.14) {
      try {
        await registrarBache(e.ctx, {
          receta: { ...RECETAS_EJEMPLO[0], id: `rec-${uno([1, 2, 3])}`, volumenFinalLitros: 110 },
          // Pocas fechas y casi siempre sin confirmar: así los dos equipos chocan y salen los posibles duplicados.
          fechaCoccion: `2026-01-${10 + Math.floor(azar() * 12)}`,
          metricas: { og: 1.052, fg: 1.012, ibuRealAltura: 35.4, srm: 8.1 }, notasCata: nota(),
          confirmadoDistinto: si(0.15),
        }, uuid());
        contar("altas");
      } catch (error) {
        if (!/parecidos/.test(String((error as Error).message))) throw error;
      }
    } else if (d < 0.42 && vivos.length) {
      const b = uno(vivos), op = uuid(), cambios: Record<string, unknown> = {};
      if (b.estado === "cerrado" || b.estado === "empacado") return;
      for (const c of [uno(CAMPOS), uno(CAMPOS)]) {
        cambios[c] = c === "estado" ? uno(["cocinando", "fermentando"])
          : c === "ogReal" || c === "fgReal" ? densidad()
          : c === "abvReal" ? uno([null, 4.985, 5.005, 5.123456])
          : c === "litrosFermentadorRealesMl" ? uno([null, 90_000, 90_000.5])
          : c === "trazasNota" ? uno([null, "maní"]) : nota();
      }
      await cambiarBache(e.ctx, b.localId, cambios, op);
      const puesta = e.cola().find((o) => o.operacionId === op)!;
      tocados.set(op, new Set([...Object.keys(cambios) as Campo[], ...puesta.absorbidas.flatMap((a) => [...suyos(a)])]));
    } else if (d < 0.45 && vivos.length) {
      const op = uuid();
      tocados.set(op, new Set(["deletedAt"]));
      await borrarBache(e.ctx, uno(vivos).localId, op);
      contar("bajas");
    } else if (d < 0.67) {
      disparar(e);
      if (si(0.3)) disparar(e);
    } else if (d < 0.74) {
      e.pasar(uno([1_000, 5_000, 30_000, 120_000, 700_000]));
    } else if (d < 0.83) {
      const f = uno(filas());
      if (!f) return;
      const cambio: Record<string, unknown> = uno([
        { fg_real: uno([null, 1.01, 1.012]) }, { notas_cata: "de otro" }, { deleted_at: "2026-12-11T00:00:00+00:00" },
        { deleted_at: null }, { og_real: 1.06, estado: "fermentando" },
      ]);
      nube.tocar(f.id, si(0.5) ? { ...cambio, ultima_operacion_id: uuid() } : cambio);
      anotar();
      contar("cambios de otro");
    } else if (d < 0.9) {
      await e.quieto();
      await decidir(e);
    } else if (d < 0.94) {
      // Salir de verdad, a veces con una vuelta a medias, y volver a entrar.
      const antes = e.baches().map((b) => ({ ...b }));
      const p = uno(e.pestanas);
      if (si(0.5)) void p.alGuardar();
      await p.sinVueltas(async () => {
        const epoca = nube.epocas.get(cerv) ?? (filas().length ? "epoca-0" : null);
        await salirLocal(e.base, cerv, si(0.8) ? epoca : undefined);
        const quedan = new Set(e.baches().map((b) => b.localId));
        for (const b of antes) {
          if (quedan.has(b.localId)) continue;
          if (e.cola().some((o) => o.localId === b.localId && abierta(o))) morir("salir quitó algo sin subir");
          if (!filas().some((f) => f.local_id === b.localId)) contar("quitados que solo estaban en la copia vieja");
          e.vistos.delete(b.localId);
        }
        await terminarSalida(e.base);
        e.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = cerv; });
      });
      contar("salidas");
    } else if (d < 0.955) {
      e.base.fallarAlPoner(uno(["baches", "cola", "cervecerias"]));
      disparar(e);
      await e.quieto();
      e.base.fallarAlPoner(null);
    } else if (d < 0.975) {
      nube.roles.set(`${cerv} u-ana`, uno(["lectura", null]));
      disparar(e);
      if (si(0.5)) await e.quieto();
      nube.roles.clear();
    } else if (si(0.5) || !fotos.length) {
      fotos.push(nube.respaldo());
    } else {
      nube.restaurar(uno(fotos));
      nube.epocas.set(cerv, `e-${uuid()}`);
      anotar();
      contar("restauraciones");
    }
  }
  const fotos: ReturnType<typeof nube.respaldo>[] = [];

  try {
    for (paso = 1; paso <= pasos; paso++) {
      const n = si(0.5) ? 0 : 1, e = equipos[n];
      await un(e);
      if (si(0.4)) await e.quieto(); else await respiro();
      if (process.env.AZAR_VER) {
        diario.push(`${paso} eq${n} ${e.baches().map((b) => `${b.localId.slice(-3)}[${b.id}|${b.origen?.revision ?? "-"}]`).join(" ")} · ` +
          e.cola().filter(abierta).map((o) => `${o.localId.slice(-3)}:${o.accion}:${o.sincronizacion.estado}`).join(" "));
      }
      revisar();
    }

    // Vuelve la red y se contesta todo lo que se preguntó.
    cortes = 0;
    nube.roles.clear();
    for (let vuelta = 0; vuelta < 8; vuelta++) {
      for (const e of equipos) {
        await e.quieto();
        e.pasar(700_000);
        await e.quieto();
        await e.pestanas[0].alVolverLaRed();
        revisar();
        if (vuelta < 6) await decidir(e);
        revisar();
      }
    }

    for (const [n, e] of equipos.entries()) {
      const cola = e.cola(), baches = e.baches();
      for (const f of filas()) {
        const b = baches.find((x) => x.id === f.id) ?? baches.find((x) => x.localId === f.local_id);
        if (!b) return morir(`al final, el equipo ${n} no ve ${f.local_id}`);
        const mias = cola.filter((o) => o.localId === b.localId && abierta(o));
        if (mias.length) {
          // Un alta rechazada no tiene todavía qué contestarle (falta «Volver a intentar»).
          if (mias[0].accion !== "rpc" || mias[0].sincronizacion.estado !== "rechazada") {
            morir(`al final sigue abierta ${mias[0].accion} en ${mias[0].sincronizacion.estado}, equipo ${n}`);
          }
          contar("altas rechazadas sin salida");
          continue;
        }
        const distinto = TODOS.filter((c) => !igual(c, b, vista(f)));
        if (b.releer || b.id !== f.id || b.version !== f.version || b.origen?.revision !== f.revision || distinto.length) {
          morir(`al final, el equipo ${n} y la nube difieren en ${f.local_id}: ${distinto.join(", ")} v${b.version}/${f.version} ${b.id}/${f.id}`);
        }
        contar("iguales a la nube");
      }
    }
  } finally {
    for (const e of equipos) for (const p of e.pestanas) await p.detener();
    Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, value: deVerdad });
  }
}

test("dos equipos con cortes: al final los dos ven lo mismo que la nube, sin perder ni repetir", async () => {
  const una = Number(process.env.AZAR_SEMILLA) || 0;
  const desde = Number(process.env.AZAR_DESDE) || 1, cuantas = Number(process.env.AZAR_CUANTAS) || 20;
  const semillas = una ? [una] : Array.from({ length: cuantas }, (_, i) => desde + i);
  for (const semilla of semillas) await correr(semilla, Number(process.env.AZAR_PASOS) || 120);
  if (una) return;
  // Que no pase en verde por no haber hecho nada.
  for (const que of ["altas", "cambios que llegaron", "cortes", "respuestas perdidas", "conflictos resueltos",
    "es otro", "es este", "descartados", "salidas", "restauraciones", "iguales a la nube"]) {
    assert.ok(hubo[que] > 0, `no hubo ${que}: ${JSON.stringify(hubo)}`);
  }
  // Con tan pocos que casi no pasan, esas dos respuestas quedarían sin probar.
  for (const que of ["es otro", "es este"]) assert.ok(hubo[que] >= 8, `pocos «${que}»: ${JSON.stringify(hubo)}`);
});
