/**
 * Las tablas y `registrar_bache` de mentira, copiando `001_base.sql` y `004_rpc.sql`. Los permisos por
 * columna y los decimales se leen del SQL. Lo que no copia va anotado en el traspaso de la 6a.
 */

export type FilaFalsa = Record<string, unknown>;

// En el navegador (/prueba-pantallas) no hay archivos: el SQL llega en `SQL_BASE_DE_PRUEBA`.
const fs = process.getBuiltinModule?.("node:fs");
const BASE = (fs
  ? fs.readFileSync("supabase/migrations/001_base.sql", "utf8")
  : (globalThis as { SQL_BASE_DE_PRUEBA?: string }).SQL_BASE_DE_PRUEBA!).replace(/\r/g, "");

function concedidas(orden: "INSERT" | "UPDATE", tabla: string) {
  const hallado = new RegExp(`GRANT ${orden} \\(([^)]*)\\)\\s*ON public\\.${tabla} TO`).exec(BASE)!;
  return new Set(hallado[1].split(",").map((c) => c.trim()).filter(Boolean));
}

const PERMISOS = {
  altaReceta: concedidas("INSERT", "recetas"),
  altaBache: concedidas("INSERT", "baches"),
  cambioBache: concedidas("UPDATE", "baches"),
};

const tablaBaches = BASE.slice(BASE.indexOf("CREATE TABLE public.baches ("), BASE.indexOf("CREATE INDEX baches_fecha_idx"));
const DECIMALES = new Map([...tablaBaches.matchAll(/^\s+(\w+)\s+numeric\(\d+,(\d+)\)/gm)].map((m) => [m[1], Number(m[2])]));

/** Como `numeric(p, n)`: corta sobre las cifras y sube con 5 o más. */
function numeric(valor: unknown, decimales: number) {
  if (typeof valor !== "number") return valor ?? null;
  const [entero, resto = ""] = valor.toFixed(12).split(".");
  const cifras = BigInt(entero + resto.slice(0, decimales + 1).padEnd(decimales + 1, "0"));
  return Number(cifras / BigInt(10) + (cifras % BigInt(10) >= BigInt(5) ? BigInt(1) : BigInt(0))) / 10 ** decimales;
}

const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });
const error = (estado: number, code: string) => json({ code, message: `error ${code} de la base` }, estado);

const largo = (x: unknown) => Array.from(String(x ?? "")).length;
const texto = (x: unknown, maximo: number) => typeof x === "string" && x.trim().length >= 1 && largo(x.trim()) <= maximo;
const camel = (columna: string) => columna.replace(/_([a-z])/g, (_, l: string) => l.toUpperCase());
const snake = (campo: string) => campo.replace(/[A-Z]/g, (l) => `_${l.toLowerCase()}`);
const nombreNormal = (s: unknown) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, " ");
const dia = (f: unknown) => Date.parse(String(f)) / 86_400_000;
/** Con estilo propio, el estilo base no puede ser «sin estilo». */
const propioSinBase = (f: FilaFalsa) => f.estilo_propio_nombre != null && f.estilo_id === "sin-estilo";

interface Peticion {
  ruta: string;
  consulta: URLSearchParams;
  metodo: string;
  cuerpo: Record<string, unknown> | null;
}

export function tablasFalsas(cervecerias: FilaFalsa[], epocas: Map<string, string>) {
  const recetas: FilaFalsa[] = [];
  const baches: FilaFalsa[] = [];
  const lineas: FilaFalsa[] = [];
  const insumos: FilaFalsa[] = [];
  const contadores = new Map<string, number>();
  const consecutivos = new Map<string, number>();
  /** `cervecería usuario` → rol; null: lo sacaron. Sin entrada, quien la creó es `owner`. */
  const roles = new Map<string, "owner" | "cervecero" | "lectura" | null>();
  let n = 0;
  /** Lo más que se entrega de una vez, también de líneas: el `max_rows` del servidor. */
  const limites = { maximo: 1000 };

  const rol = (cerveceria: unknown, usuario: string) => {
    const clave = `${cerveceria} ${usuario}`;
    if (roles.has(clave)) return roles.get(clave)!;
    return cervecerias.some((c) => c.id === cerveceria && c.creado_por === usuario) ? "owner" : null;
  };
  const puedeEscribir = (cerveceria: unknown, usuario: string) => {
    const suyo = rol(cerveceria, usuario);
    return (suyo === "owner" || suyo === "cervecero") && cervecerias.some((c) => c.id === cerveceria && !c.archivada_en);
  };

  /** Los triggers de sync: id, versión, revisión y contador los pone el servidor. */
  function sellar(fila: FilaFalsa, nueva: boolean) {
    const cerveceria = String(fila.brewery_id);
    contadores.set(cerveceria, (contadores.get(cerveceria) ?? 0) + 1);
    Object.assign(fila, {
      version: nueva ? 1 : Number(fila.version) + 1, updated_at: new Date().toISOString().replace("Z", "+00:00"),
      revision: `rev-${++n}`, cambio: contadores.get(cerveceria),
    });
    if (nueva) fila.id = `s-${++n}`;
    return fila;
  }

  function reglasDeBache(b: FilaFalsa) {
    const fuera = (x: unknown, min: number, max: number) => x !== null && (Number(x) < min || Number(x) > max);
    return !texto(b.nombre_receta, 200) || !texto(b.estilo_id, 80) || largo(b.notas_proceso) > 20_000 ||
      largo(b.notas_cata) > 20_000 || largo(b.resumen_agente) > 20_000 || largo(b.trazas_nota) > 300 ||
      fuera(b.abv_real, 0, 100) || fuera(b.og_real, 0.0001, 99) || fuera(b.fg_real, 0.0001, 99) ||
      fuera(b.litros_fermentador_reales_ml, 0, 1e12) ||
      fuera(b.eficiencia_real_pct ?? null, 0, 100) || !(Number(b.litros_plan_ml) > 0) || propioSinBase(b);
  }

  function leer(tabla: string, p: Peticion, usuario: string) {
    const filas = tabla === "baches" ? baches : tabla === "recetas" ? recetas : cervecerias;
    let visibles = filas.filter((f) => tabla === "cervecerias"
      ? rol(f.id, usuario) !== null || (f.creado_por === usuario && f.fundada_en === null)
      : rol(f.brewery_id, usuario) !== null);
    for (const [columna, valor] of p.consulta) {
      if (["select", "order", "limit"].includes(columna)) continue;
      const [operador, ...resto] = valor.split(".");
      const con = resto.join(".");
      visibles = visibles.filter((f) => (operador === "gt" ? Number(f[columna]) > Number(con) : String(f[columna]) === con));
    }
    const orden = p.consulta.get("order")?.replace(".asc", "");
    if (orden) visibles = [...visibles].sort((a, b) => Number(a[orden]) - Number(b[orden]));
    visibles = visibles.slice(0, Math.min(Number(p.consulta.get("limit") ?? Infinity), limites.maximo));
    return json(visibles.map((f) => conLoPedido(f, p.consulta.get("select") ?? "*")));
  }

  /** Lo que se pide junto a cada fila: sus líneas y los ids locales, que la fila no guarda. */
  function conLoPedido(f: FilaFalsa, select: string) {
    const fila = { ...f };
    if (select.includes("bache_insumos(")) {
      fila.bache_insumos = lineas.filter((l) => l.batch_id === f.id).slice(0, limites.maximo).map((l) => {
        if (!select.includes("insumos_propios(local_id)")) return l;
        const propio = insumos.find((i) => i.id === l.custom_ingredient_id);
        return { ...l, insumos_propios: propio ? { local_id: propio.local_id } : null };
      });
    }
    if (select.includes("total:bache_insumos(count)")) {
      // La cuenta no la recorta el máximo de filas.
      fila.total = [{ count: lineas.filter((l) => l.batch_id === f.id).length }];
    }
    if (select.includes("recetas(local_id)")) {
      const receta = recetas.find((r) => r.id === f.recipe_id);
      fila.recetas = receta ? { local_id: receta.local_id } : null;
    }
    return fila;
  }

  /** La fila del contador aparece con el primer cambio. `epoca` solo la cambia quien restaura. */
  function cambios(p: Peticion, usuario: string) {
    const clave = p.consulta.get("brewery_id")?.replace("eq.", "") ?? "";
    const existe = epocas.has(clave) || contadores.has(clave);
    return json(existe && rol(clave, usuario) !== null
      ? [{ brewery_id: clave, ultimo: contadores.get(clave) ?? 1, epoca: epocas.get(clave) ?? "epoca-0" }]
      : []);
  }

  function altaReceta(valores: FilaFalsa, usuario: string) {
    if (Object.keys(valores).some((c) => !PERMISOS.altaReceta.has(c))) return error(403, "42501");
    if (!puedeEscribir(valores.brewery_id, usuario)) return error(403, "42501");
    if (!texto(valores.local_id, 100) || !texto(valores.nombre, 200) || !texto(valores.estilo_id, 80) ||
        !(Number(valores.volumen_ml) > 0) || !(Number(valores.esquema_version) >= 1) ||
        typeof valores.payload !== "object" || propioSinBase(valores)) return error(400, "23514");
    if (recetas.some((r) => r.brewery_id === valores.brewery_id && r.local_id === valores.local_id)) {
      return error(409, "23505");
    }
    const fila = sellar({ deleted_at: null, ultima_operacion_id: null, ...valores }, true);
    recetas.push(fila);
    return json([fila], 201);
  }

  function cambioBache(p: Peticion, valores: FilaFalsa, usuario: string) {
    if (Object.keys(valores).some((c) => !PERMISOS.cambioBache.has(c))) return error(403, "42501");
    const de = (columna: string) => p.consulta.get(columna)?.replace(/^eq\./, "");
    // Sin permiso la RLS no falla: no ve la fila y cambia cero.
    const fila = baches.find((b) => b.id === de("id") && b.brewery_id === de("brewery_id") &&
      b.revision === de("revision") && puedeEscribir(b.brewery_id, usuario));
    if (!fila) return json([]);
    const nueva = { ...fila };
    for (const [columna, valor] of Object.entries(valores)) {
      nueva[columna] = DECIMALES.has(columna) ? numeric(valor, DECIMALES.get(columna)!) : valor;
    }
    if (fila.estado === "empacado" && nueva.estado !== "empacado" && nueva.estado !== "cerrado") return error(400, "23514");
    if (fila.estado === "cerrado" && Object.keys(nueva).some((c) =>
      !["notas_cata", "deleted_at", "ultima_operacion_id"].includes(c) && nueva[c] !== fila[c])) return error(400, "23514");
    if (reglasDeBache(nueva)) return error(400, "23514");
    Object.assign(fila, sellar(nueva, false));
    return json([fila]);
  }

  function registrar(args: Record<string, unknown>, usuario: string) {
    const cerveceria = args.p_brewery_id as string;
    if (!puedeEscribir(cerveceria, usuario)) return error(403, "42501");
    const p = args.p_bache as Record<string, unknown>;
    if (!args.p_operacion_id || !p.localId) return error(400, "22023");
    const previa = baches.find((b) => b.brewery_id === cerveceria && b.local_id === p.localId);
    if (previa) return json({ estado: "existente", bache: previa });
    let receta: FilaFalsa | undefined;
    if (p.recipeLocalId) {
      receta = recetas.find((r) => r.brewery_id === cerveceria && r.local_id === p.recipeLocalId);
      if (!receta) return error(409, "23503");
    }
    const parecidos = baches.filter((b) => b.brewery_id === cerveceria && b.deleted_at === null &&
      Math.abs(dia(b.fecha_coccion) - dia(p.fechaCoccion)) <= 1 &&
      Math.abs(Number(b.litros_plan_ml) - Number(p.litrosPlanMl)) * 10 <= Number(p.litrosPlanMl) &&
      (receta ? b.recipe_id === receta.id : nombreNormal(b.nombre_receta) === nombreNormal(p.nombreReceta)));
    if (parecidos.length && !args.p_confirmado_distinto) {
      return json({ estado: "posible_duplicado", candidatos: parecidos.map((b) => ({
        batchId: b.id, numeroBache: b.numero_bache, nombreReceta: b.nombre_receta, fechaCoccion: b.fecha_coccion,
        litrosLoteMl: b.litros_lote_ml, creadoPorNombre: b.creado_por_nombre,
      })) });
    }

    const fila: FilaFalsa = {};
    for (const columna of PERMISOS.altaBache) {
      const valor = p[camel(columna)] ?? null;
      fila[columna] = DECIMALES.has(columna) ? numeric(valor, DECIMALES.get(columna)!) : valor;
    }
    const anio = Number(String(p.fechaCoccion).slice(0, 4));
    Object.assign(fila, {
      brewery_id: cerveceria, local_id: p.localId, recipe_id: receta?.id ?? null,
      confirmado_distinto_de: args.p_confirmado_distinto ? parecidos.map((b) => b.id) : [],
      ultima_operacion_id: args.p_operacion_id, anio, deleted_at: null, creado_por: usuario,
      creado_por_nombre: usuario, litros_lote_ml: null, merma_fermentador_ml: null, merma_envasado_ml: null,
      merma_confirmada_por: null, merma_confirmada_por_nombre: null, merma_confirmada_en: null,
      notas_proceso: p.notasProceso ?? "", notas_cata: p.notasCata ?? "", resumen_agente: p.resumenAgente ?? "",
    });
    if (!["cocinando", "fermentando"].includes(String(fila.estado)) || reglasDeBache(fila)) return error(400, "23514");

    const nuevas: FilaFalsa[] = [];
    for (const l of args.p_insumos as Record<string, unknown>[]) {
      const local = l.customIngredientLocalId as string | null;
      const propio = local ? insumos.find((i) => i.brewery_id === cerveceria && i.local_id === local) : undefined;
      if (local && !propio) return error(409, "23503");
      const alergenos = l.alergenos as { estado: string; codigos: string[]; detalleOtros: string | null };
      const linea: FilaFalsa = { brewery_id: cerveceria, custom_ingredient_id: propio?.id ?? null };
      for (const [campo, valor] of Object.entries(l)) {
        if (campo !== "alergenos" && campo !== "customIngredientLocalId") linea[snake(campo)] = valor;
      }
      Object.assign(linea, {
        alergenos_estado: alergenos.estado, alergenos: alergenos.codigos, alergenos_detalle: alergenos.detalleOtros,
      });
      nuevas.push(linea);
    }
    const numero = (consecutivos.get(`${cerveceria} ${anio}`) ?? 0) + 1;
    consecutivos.set(`${cerveceria} ${anio}`, numero);
    Object.assign(fila, { numero_bache: numero, codigo: `${anio}-${String(numero).padStart(3, "0")}` });
    sellar(fila, true);
    baches.push(fila);
    lineas.push(...nuevas.map((l) => ({ ...l, id: `l-${++n}`, batch_id: fila.id })));
    return json({ estado: "registrado", bache: fila });
  }

  return {
    recetas,
    baches,
    lineas,
    insumos,
    roles,
    limites,
    /** El respaldo de la base: restaurarlo devuelve las filas y el contador, no la época. */
    respaldo() {
      return structuredClone({ recetas, baches, lineas, contadores, consecutivos });
    },
    restaurar(de: { recetas: FilaFalsa[]; baches: FilaFalsa[]; lineas: FilaFalsa[];
      contadores: Map<string, number>; consecutivos: Map<string, number> }) {
      for (const [tabla, filas] of [[recetas, de.recetas], [baches, de.baches], [lineas, de.lineas]] as const) {
        tabla.splice(0, tabla.length, ...structuredClone(filas));
      }
      for (const [mapa, valores] of [[contadores, de.contadores], [consecutivos, de.consecutivos]] as const) {
        mapa.clear();
        for (const [k, v] of valores) mapa.set(k, v);
      }
    },
    /** Un cambio hecho por otro equipo, o a mano en la base: los triggers corren igual. */
    tocar(id: unknown, cambios: FilaFalsa) {
      const fila = baches.find((b) => b.id === id)!;
      return Object.assign(fila, sellar({ ...fila, ...cambios }, false));
    },
    /** null: no es de esta parte. */
    responder(p: Peticion, usuario: string): Response | null {
      const camino = p.ruta.replace("/rest/v1/", "");
      if (p.metodo === "GET" && ["baches", "recetas", "cervecerias"].includes(camino)) return leer(camino, p, usuario);
      if (p.metodo === "GET" && camino === "cerveceria_cambios") return cambios(p, usuario);
      if (p.metodo === "POST" && camino === "recetas") return altaReceta(p.cuerpo!, usuario);
      if (p.metodo === "PATCH" && camino === "baches") return cambioBache(p, p.cuerpo!, usuario);
      if (p.metodo === "POST" && camino === "rpc/registrar_bache") return registrar(p.cuerpo!, usuario);
      return null;
    },
  };
}
