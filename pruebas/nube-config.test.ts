/**
 * Configuración de la nube (spec `ola2-cliente-nube` 5a, reglas 1 a 4).
 * Todas las llaves de aquí son inventadas. Correr con: npx tsx --test pruebas/nube-config.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { exigirLlaveNoSecreta, leerConfigNube, nubeDisponible } from "../lib/nube/config";

const URL_BUENA = "https://abcdefghijklmnopqrst.supabase.co";
const PUBLICABLE = "sb_publishable_inventada-123_x";
const SECRETA = "sb_secret_inventada-456";

const jwt = (datos: object) =>
  ["{\"alg\":\"HS256\"}", JSON.stringify(datos), "firma-falsa"]
    .map((parte) => Buffer.from(parte).toString("base64url"))
    .join(".");
const ANON = jwt({ role: "anon", ref: "abc" });
const SERVICIO = jwt({ role: "service_role", ref: "abc" });

test("sin dirección o sin llave, la nube está apagada", () => {
  for (const entorno of [{}, { url: URL_BUENA }, { llave: PUBLICABLE }, { url: "", llave: "" }]) {
    assert.equal(leerConfigNube(entorno), null);
    assert.equal(nubeDisponible(entorno), false);
  }
  assert.equal(nubeDisponible({ url: URL_BUENA, llave: PUBLICABLE }), true);
});

test("sin argumentos lee las dos variables, con el nombre escrito entero", () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_BUENA;
  process.env.NEXT_PUBLIC_SUPABASE_LLAVE = PUBLICABLE;
  try {
    assert.deepEqual(leerConfigNube(), { url: URL_BUENA, llave: PUBLICABLE });
  } finally {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_LLAVE;
  }
  assert.equal(nubeDisponible(), false);
  // Next solo reemplaza al compilar el nombre literal: uno armado llegaría vacío al navegador.
  const fuente = readFileSync("lib/nube/config.ts", "utf8");
  assert.match(fuente, /process\.env\.NEXT_PUBLIC_SUPABASE_URL\b/);
  assert.match(fuente, /process\.env\.NEXT_PUBLIC_SUPABASE_LLAVE\b/);
});

test("solo se acepta https://<ref>.supabase.co, sin nada más", () => {
  for (const url of [
    "http://abc.supabase.co", "https://abc.supabase.co/", "https://abc.supabase.co:443",
    "https://abc.supabase.co:8443", "https://abc.supabase.co/rest/v1", "https://yo@abc.supabase.co",
    "https://abc.supabase.co?a=1", "https://abc.supabase.co#x", "https://abc.supabase.com",
    "https://abc.supabase.co.otro.net", "https://otro.net/abc.supabase.co", "https://a.b.supabase.co",
    "https://supabase.co", "https://abc.supabase.co ", "https://abcxsupabase.co",
  ]) {
    assert.equal(leerConfigNube({ url, llave: PUBLICABLE }), null, url);
  }
});

test("solo valen la llave publicable y la antigua con role anon", () => {
  assert.ok(nubeDisponible({ url: URL_BUENA, llave: PUBLICABLE }));
  assert.ok(nubeDisponible({ url: URL_BUENA, llave: ANON }));
  for (const llave of [
    SECRETA, SERVICIO, jwt({ role: "authenticated" }), jwt({ ref: "abc" }), "sb_publishable_",
    "sb_publishable_con espacio", `${PUBLICABLE}\n`, "cualquier-cosa", "a.b.c", `x ${ANON}`,
  ]) {
    assert.equal(leerConfigNube({ url: URL_BUENA, llave }), null, llave);
  }
});

test("una llave secreta detiene, en cualquiera de las dos variables, sin mostrarse", () => {
  for (const secreta of [SECRETA, SERVICIO, ` ${SECRETA}`, `Bearer ${SERVICIO}`]) {
    for (const entorno of [{ url: URL_BUENA, llave: secreta }, { url: secreta, llave: PUBLICABLE }]) {
      assert.throws(() => exigirLlaveNoSecreta(entorno), (error: Error) => {
        assert.match(error.message, /llave secreta/);
        assert.ok(!error.message.includes(secreta.trim()), "el error muestra la llave");
        assert.ok(!error.message.includes("inventada"), "el error muestra parte de la llave");
        return true;
      });
    }
  }
});

test("sin configuración, o con llaves públicas, no detiene nada", () => {
  for (const entorno of [{}, { url: URL_BUENA, llave: PUBLICABLE }, { url: URL_BUENA, llave: ANON },
    { url: "https://otro.ejemplo.net", llave: "cualquier-cosa" }]) {
    assert.doesNotThrow(() => exigirLlaveNoSecreta(entorno));
  }
});

test("next.config.ts no carga con una llave secreta", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_LLAVE = SECRETA;
  try {
    await assert.rejects(() => import("../next.config"), /llave secreta/);
  } finally {
    delete process.env.NEXT_PUBLIC_SUPABASE_LLAVE;
  }
});
