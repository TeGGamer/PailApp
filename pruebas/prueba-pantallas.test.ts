/**
 * La página `/prueba-pantallas` (solo en la rama `prueba/pantallas-nube`): que no toque lo real y que
 * cada botón lleve a la pantalla que promete. Correr con: npx tsx --test pruebas/prueba-pantallas.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { aislar, memoria, nombreDePrueba } from "../app/prueba-pantallas/aislar";
import { nubeDePrueba } from "../app/prueba-pantallas/nube-de-prueba";
import { cambiarBache, registrarBache } from "../lib/almacen-baches";
import { nuevoIdLocal } from "../lib/almacen-insumos-propios";
import { contextoLocal } from "../lib/baches-pantalla";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { decidirConflicto, leerPendientes } from "../lib/decisiones-pantalla";
import type { AppCuenta } from "../lib/nube/app-cuenta";
import { baseEnMemoria } from "./base-en-memoria";
import * as modulo from "./nube-falsa";

const apps: AppCuenta[] = [];
afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.detener();
    await app.sesion.cerrarSesion();
  }
});

function ventanaFalsa(dejaCambiar = true) {
  const abiertas: string[] = [];
  const borradas: string[] = [];
  const real = {
    open: (n: string) => { abiertas.push(n); return {}; },
    deleteDatabase: (n: string) => {
      borradas.push(n);
      const pedido = {} as { onsuccess?: () => void };
      queueMicrotask(() => pedido.onsuccess?.());
      return pedido;
    },
    cmp: () => 0,
  };
  class Canal {
    constructor(public name: string) {}
  }
  const ventana: Record<string, unknown> = { BroadcastChannel: Canal };
  for (const [nombre, valor] of [["localStorage", "REAL"], ["sessionStorage", "REAL"], ["indexedDB", real]] as const) {
    Object.defineProperty(ventana, nombre, { configurable: true, get: () => valor });
  }
  if (!dejaCambiar) Object.defineProperty(ventana, "indexedDB", { configurable: false, get: () => real });
  return { ventana: ventana as unknown as Window, abiertas, borradas };
}

test("aislar: nada de la app llega a lo real", async () => {
  const { ventana, abiertas, borradas } = ventanaFalsa();
  const { local } = await aislar(ventana);
  assert.equal(ventana.localStorage, local);
  assert.notEqual(ventana.sessionStorage as unknown, "REAL");
  ventana.indexedDB.open("taphaus_bitacora_local", 1);
  ventana.indexedDB.deleteDatabase("taphaus_bitacora_local");
  ventana.indexedDB.open("otra");
  assert.deepEqual(abiertas, ["taphaus_prueba_pantallas", "taphaus_prueba_otra"]);
  assert.ok(borradas.every((n) => n.startsWith("taphaus_prueba_")), JSON.stringify(borradas));
  assert.equal(nombreDePrueba("taphaus_bitacora_local"), "taphaus_prueba_pantallas");
  // La librería de la sesión abre un canal entre pestañas: el de la prueba no es el de la app.
  const Canal = (ventana as unknown as { BroadcastChannel: typeof BroadcastChannel }).BroadcastChannel;
  assert.equal(new Canal("taphaus_sesion").name, "taphaus_prueba_taphaus_sesion");
});

test("aislar: si el navegador no deja cambiarlo, no se sigue", async () => {
  await assert.rejects(aislar(ventanaFalsa(false).ventana));
});

async function prueba() {
  const local = memoria(), sesion = memoria(), base = baseEnMemoria();
  // El botón avisa a la app que todavía no existe.
  const hecha: AppCuenta[] = [];
  const controles = nubeDePrueba(modulo, local, sesion, () => void hecha[0].alVolverLaRed());
  const app = controles.crearApp(base, () => {});
  hecha.push(app);
  apps.push(app);
  await app.abrir();
  await app.pedirCodigo("deivis@ejemplo.co");
  await app.confirmar(modulo.CODIGO);
  await app.quieto();
  if (app.estado().vista.que === "falta") await app.crear({ nombre: "La de prueba", nombrePersona: "Deivis" });
  await app.quieto();
  assert.equal(app.estado().vista.que, "dentro", app.estado().aviso ?? "");
  const sincronizar = async () => { await app.alVolverLaRed(); await app.quieto(); };
  const ctx = () => contextoLocal(base, "COP");
  const casos = async () => (await leerPendientes(base)).decisiones.map((d) => d.caso);
  const guardar = async () => {
    const b = await registrarBache(await ctx(), {
      receta: { ...RECETAS_EJEMPLO[0], id: "r-1" }, fechaCoccion: "2026-12-01",
      metricas: { og: 1.05, fg: 1.01, ibuRealAltura: 25, srm: 12 },
    }, nuevoIdLocal());
    await sincronizar();
    return b;
  };
  return { app, base, controles, ctx, sincronizar, casos, guardar };
}

test("los botones llevan a cada pantalla", async () => {
  // Cambio de otro y luego el propio sin internet: conflicto.
  let p = await prueba();
  assert.match(p.controles.otroCambia(), /Primero guarda/);
  const b = await p.guardar();
  p.controles.internet();
  await cambiarBache(await p.ctx(), b.localId, { notasCata: "mía" }, nuevoIdLocal());
  p.controles.otroCambia();
  await p.app.quieto();
  p.controles.internet();
  await p.sincronizar();
  const [choque] = await p.casos();
  assert.equal(choque?.que, "conflicto");

  // La nube rechaza un cambio y un bache nuevo.
  if (choque.que === "conflicto") await decidirConflicto(p.base, choque.visto, "nube");
  await p.sincronizar();
  p.controles.rechazar();
  await cambiarBache(await p.ctx(), b.localId, { notasCata: "rechazada" }, nuevoIdLocal());
  await p.sincronizar();
  assert.deepEqual((await p.casos()).map((c) => c.que), ["rechazado"]);

  // Respaldo viejo: ya no está en la nube.
  p = await prueba();
  await p.guardar();
  p.controles.restaurar();
  await p.sincronizar();
  assert.deepEqual((await p.casos()).map((c) => c.que), ["perdido"]);

  // Otra persona guarda el mismo.
  p = await prueba();
  p.controles.otroGuardaIgual();
  await p.guardar();
  assert.deepEqual((await p.casos()).map((c) => c.que), ["repetido"]);

  // Archivada: el cambio se rechaza diciendo por qué.
  p = await prueba();
  const otro = await p.guardar();
  p.controles.archivar();
  await cambiarBache(await p.ctx(), otro.localId, { notasCata: "x" }, nuevoIdLocal());
  await p.sincronizar();
  const [rechazo] = await p.casos();
  assert.equal(rechazo?.que === "rechazado" && rechazo.motivo, "La cervecería está archivada en la nube.");
  p.controles.archivar();

  // La sesión vence.
  p.controles.vencerSesion();
  await p.sincronizar();
  assert.equal(p.app.sincronizacion.estado().que, "vuelve_a_entrar");
});
