/**
 * Qué se hace con cada respuesta (contrato `ola2-cuenta-sync` §3): una prueba por fila de la tabla.
 * Correr con: npx tsx --test pruebas/nube-respuestas.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clasificar,
  formaCambios,
  formaCrearCerveceria,
  formaFilaBache,
  formaFilaConId,
  formaRegistrarBache,
  lista,
  type Contexto,
  type Fallo,
  type RespuestaCruda,
  type Resultado,
} from "../lib/nube/respuestas";

const BACHE = { id: "b-1", version: 1, revision: "r-1", cambio: 7 };
const CANDIDATO = {
  batchId: "b-9", numeroBache: 3, nombreReceta: "Porter", fechaCoccion: "2026-12-31",
  litrosLoteMl: null, creadoPorNombre: "Ana",
};

function contexto<T>(forma: Contexto<T>["forma"], cambios: Partial<Contexto<T>> = {}): Contexto<T> {
  return {
    operacion: "alta", archivada: false, insumosSinSubir: false, tieneReceta: false,
    recetaReintentada: false, sesionRenovada: false, ...cambios, forma,
  };
}
const http = (estado: number, cuerpo?: unknown): RespuestaCruda => ({ tipo: "http", estado, cuerpo });
const base = (estado: number, code: string) => http(estado, { code, message: `mensaje ${code}` });

function fallo(respuesta: RespuestaCruda, cambios: Partial<Contexto<unknown>> = {}): Fallo {
  const r: Resultado<unknown> = clasificar(respuesta, contexto(lista(formaFilaBache), cambios));
  assert.equal(r.clase, "fallo", JSON.stringify(r));
  return r as Fallo;
}
const queda = (f: Fallo) => [f.estadoCola, f.sigue, f.motivo];

test("sin red, 408, 429, 5xx o algo que no es la respuesta esperada: error y reintenta", () => {
  for (const respuesta of [
    { tipo: "sin_red" } as const, http(408, { message: "tardó" }), http(429, { message: "demasiados" }),
    http(500, { message: "se cayó" }), http(502),
    http(503, { code: "PGRST000" }),
    // El portal de un wifi: 200 con una página, 200 con otra cosa, o un error sin JSON.
    http(200), http(200, "<html>"), http(200, { hola: 1 }), http(200, [{ id: "b-1" }]), http(403), http(404),
  ]) {
    assert.deepEqual(queda(fallo(respuesta)), ["error", "reintentar", null], JSON.stringify(respuesta));
  }
});

test("40001, 40P01, 55P03, 57014, y 23505 en un alta: error y reintenta igual", () => {
  for (const codigo of ["40001", "40P01", "55P03", "57014", "23505"]) {
    assert.deepEqual(queda(fallo(base(409, codigo))), ["error", "reintentar", null], codigo);
  }
  // Fuera de un alta, un 23505 ya no se arregla repitiendo.
  assert.deepEqual(queda(fallo(base(409, "23505"), { operacion: "cambio" })), ["error", "parar_cola", null]);
});

test("401: no cambia; renueva una vez y, si sigue, para la cola", () => {
  assert.deepEqual(queda(fallo(http(401))), [null, "renovar_sesion", null]);
  assert.deepEqual(queda(fallo(http(401), { sesionRenovada: true })), [null, "parar_cola", null]);
  // Antes que el código de la base: un 401 con 42501 no rechaza nada.
  assert.deepEqual(queda(fallo(base(401, "42501"))), [null, "renovar_sesion", null]);
  assert.deepEqual(queda(fallo({ tipo: "sin_sesion" })), [null, "renovar_sesion", null]);
});

test("42501: rechazada, por archivada o por sin permiso", () => {
  const sin = fallo(base(403, "42501"));
  assert.deepEqual(queda(sin), ["rechazada", "mostrar", "sin_permiso"]);
  assert.equal(sin.detalle, "mensaje 42501");
  assert.deepEqual(queda(fallo(base(403, "42501"), { archivada: true })), ["rechazada", "mostrar", "archivada"]);
});

test("23503 en un alta con insumos sin subir: espera, aunque también tenga receta", () => {
  const f = fallo(base(409, "23503"), { insumosSinSubir: true, tieneReceta: true });
  assert.deepEqual(queda(f), [null, "esperar_insumos", null]);
});

test("23503 por la receta: la sube una vez; si sigue, rechazada", () => {
  assert.deepEqual(queda(fallo(base(409, "23503"), { tieneReceta: true })), [null, "subir_receta", null]);
  const otraVez = fallo(base(409, "23503"), { tieneReceta: true, recetaReintentada: true });
  assert.deepEqual(queda(otraVez), ["rechazada", "mostrar", "invalida"]);
  assert.deepEqual(queda(fallo(base(409, "23503"))), ["rechazada", "mostrar", "invalida"]);
});

test("23514, 23502, otro 23503 y los 22xxx: rechazada por inválida, con el mensaje de la base", () => {
  for (const codigo of ["23514", "23502", "22001", "22003", "22P02"]) {
    const f = fallo(base(400, codigo));
    assert.deepEqual(queda(f), ["rechazada", "mostrar", "invalida"], codigo);
    assert.equal(f.detalle, `mensaje ${codigo}`);
  }
  // El 23503 de un cambio no tiene receta que subir.
  assert.deepEqual(
    queda(fallo(base(409, "23503"), { operacion: "cambio", tieneReceta: true, insumosSinSubir: true })),
    ["rechazada", "mostrar", "invalida"]
  );
});

test("posible_duplicado: queda así, con los candidatos", () => {
  const r = clasificar(
    http(200, { estado: "posible_duplicado", candidatos: [CANDIDATO] }),
    contexto(formaRegistrarBache)
  );
  assert.deepEqual(r, {
    clase: "posible_duplicado", estadoCola: "posible_duplicado", sigue: "mostrar", candidatos: [CANDIDATO],
  });
});

test("cualquier otra: error con su código, para la cola y no se da por rechazada", () => {
  for (const [estado, codigo] of [[404, "PGRST202"], [400, "P0001"], [409, "55000"], [400, "2200"]] as const) {
    const f = fallo(base(estado, codigo));
    assert.deepEqual(queda(f), ["error", "parar_cola", null], codigo);
    assert.equal(f.codigo, codigo);
  }
  const sinCodigo = fallo(http(403, { message: "No API key found" }));
  assert.deepEqual(queda(sinCodigo), ["error", "parar_cola", null]);
  assert.equal(sinCodigo.codigo, "403");
});

test("nube apagada: para la cola sin cambiar nada", () => {
  assert.deepEqual(queda(fallo({ tipo: "nube_apagada" })), [null, "parar_cola", null]);
});

test("un 2xx bien formado es ok, y una lista vacía también", () => {
  for (const cuerpo of [[BACHE], []]) {
    const r = clasificar(http(200, cuerpo), contexto(lista(formaFilaBache), { operacion: "lectura" }));
    assert.deepEqual(r, { clase: "ok", datos: cuerpo });
  }
});

test("fila de bache: sin id, version, revision o cambio no sirve", () => {
  assert.ok(formaFilaBache(BACHE));
  for (const falta of ["id", "version", "revision", "cambio"] as const) {
    assert.equal(formaFilaBache({ ...BACHE, [falta]: undefined }), null, falta);
  }
  assert.equal(lista(formaFilaBache)([BACHE, {}]), null);
  assert.equal(lista(formaFilaBache)(BACHE), null);
});

test("cambio y ultimo fuera del entero seguro se rechazan", () => {
  const grande = JSON.parse("9007199254740993") as number;
  for (const n of [grande, 1.5, 0, -1, "7"]) {
    assert.equal(formaFilaBache({ ...BACHE, cambio: n }), null, String(n));
    assert.equal(formaCambios({ epoca: "e", ultimo: n }), null, String(n));
  }
  assert.ok(formaFilaBache({ ...BACHE, cambio: Number.MAX_SAFE_INTEGER }));
  assert.ok(formaCambios({ epoca: "e", ultimo: 1 }));
  assert.equal(formaCambios({ ultimo: 1 }), null);
});

test("registrar_bache: sus tres estados, y nada más", () => {
  assert.ok(formaRegistrarBache({ estado: "registrado", bache: BACHE }));
  assert.ok(formaRegistrarBache({ estado: "existente", bache: BACHE }));
  assert.ok(formaRegistrarBache({ estado: "posible_duplicado", candidatos: [CANDIDATO] }));
  for (const mala of [
    { estado: "registrado" }, { estado: "existente", bache: {} }, { estado: "otro", bache: BACHE },
    { estado: "posible_duplicado" }, { estado: "posible_duplicado", candidatos: [] },
    { estado: "posible_duplicado", candidatos: [{ batchId: "b" }] }, null, [],
  ]) {
    assert.equal(formaRegistrarBache(mala), null, JSON.stringify(mala));
  }
});

test("crear_cerveceria y la fila con id", () => {
  const cerveceria = {
    id: "c-1", local_id: "principal", nombre: "Prueba", moneda: "COP", pais: "CO",
    zona_horaria: "America/Bogota", archivada_en: null,
  };
  assert.ok(formaCrearCerveceria({ estado: "creada", cerveceria }));
  assert.ok(formaCrearCerveceria({ estado: "existente", cerveceria }));
  assert.ok(formaCrearCerveceria({ estado: "existente", cerveceria: { ...cerveceria, archivada_en: "2026-12-01" } }));
  for (const mala of [{ pais: undefined }, { zona_horaria: "" }, { archivada_en: undefined }, { archivada_en: 7 }]) {
    assert.equal(
      formaCrearCerveceria({ estado: "creada", cerveceria: { ...cerveceria, ...mala } }), null, Object.keys(mala)[0]
    );
  }
  assert.equal(formaCrearCerveceria({ estado: "otra", cerveceria }), null);
  assert.equal(formaCrearCerveceria({ estado: "creada", cerveceria: { ...cerveceria, id: "" } }), null);
  assert.ok(formaFilaConId({ id: "x" }));
  assert.equal(formaFilaConId({}), null);
});
