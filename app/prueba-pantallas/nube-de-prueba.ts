/**
 * La nube de `pruebas/` y los botones que hacen de «los demás». Sin React: se prueba en
 * `pruebas/prueba-pantallas.test.ts`.
 */
import { crearAppCuenta, type AppCuenta } from "@/lib/nube/app-cuenta";
import type { BaseLocal } from "@/lib/db/base-local";
import type { NubeFalsa, Peticion } from "@/pruebas/nube-falsa";
import type { Memoria } from "./aislar";

type ModuloNube = typeof import("@/pruebas/nube-falsa");

export function nubeDePrueba(modulo: ModuloNube, local: Memoria, sesion: Memoria, alVolverLaRed: () => void) {
  const nube: NubeFalsa = modulo.nubeFalsa();
  let rechaza = false;
  let sinSesion = false;
  let gemelo = false;
  let vez = 0;
  const activos = () => nube.baches.filter((b) => !b.deleted_at);

  /** Lo que mandaría otro equipo al guardar lo mismo, un momento antes. */
  function guardarElGemelo(p: Peticion) {
    const copia = structuredClone(p.cuerpo!) as Record<string, unknown> & { p_bache: Record<string, unknown> };
    copia.p_operacion_id = crypto.randomUUID();
    copia.p_confirmado_distinto = true;
    copia.p_bache.localId = `otro-${++vez}`;
    copia.p_bache.notasProceso = "Guardado por otra persona";
    nube.normal({ ...p, cuerpo: copia });
  }

  nube.interceptar = (p) => {
    if (p.ruta === "/auth/v1/verify") sinSesion = false;
    if (p.ruta === "/auth/v1/token" && sinSesion) {
      return modulo.json({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }, 400);
    }
    const alta = p.ruta.endsWith("/rpc/registrar_bache");
    if (rechaza && (alta || (p.ruta === "/rest/v1/baches" && p.metodo === "PATCH"))) {
      return modulo.json({ code: "23514", message: "new row violates check constraint (de prueba)" }, 400);
    }
    if (alta && gemelo) {
      gemelo = false;
      guardarElGemelo(p);
    }
    return undefined;
  };

  /** null: no hay con qué. */
  function primero() {
    return activos()[0] ?? null;
  }
  const SIN_BACHE = "Primero guarda un bache y espera a que diga «Todo subido».";

  return {
    nube,
    estado: () => ({ sinInternet: nube.caida, rechaza, archivada: nube.cervecerias.some((c) => c.archivada_en) }),
    crearApp: (base: BaseLocal, alCambiarBaches: () => void): AppCuenta => crearAppCuenta({
      base, alCambiarBaches,
      config: modulo.CONFIG,
      almacen: local,
      pestana: sesion,
      fetch: nube.fetch,
      reloj: {
        ahora: () => Date.now(),
        programar(ms, f) {
          const id = setTimeout(f, ms);
          return () => clearTimeout(id);
        },
      },
    }),
    internet(): string {
      nube.caida = !nube.caida;
      if (nube.caida) return "Sin internet.";
      alVolverLaRed();
      return "Volvió internet.";
    },
    vencerSesion(): string {
      if (!local.getItem("taphaus_sesion")) return "Primero entra a la cuenta.";
      sinSesion = true;
      modulo.vencer(local);
      alVolverLaRed();
      return "La sesión venció.";
    },
    rechazar(): string {
      rechaza = !rechaza;
      if (!rechaza) alVolverLaRed();
      return rechaza ? "La nube rechaza lo que se le mande." : "La nube vuelve a aceptar.";
    },
    archivar(): string {
      if (!nube.cervecerias.length) return "Primero crea la cervecería en «Cuenta».";
      const archivar = !nube.cervecerias.some((c) => c.archivada_en);
      for (const c of nube.cervecerias) c.archivada_en = archivar ? "2026-12-01" : null;
      alVolverLaRed();
      return archivar ? "La cervecería quedó archivada en la nube." : "La cervecería ya no está archivada.";
    },
    otroCambia(): string {
      const bache = primero();
      if (!bache) return SIN_BACHE;
      nube.tocar(bache.id, { notas_cata: `Cambiado por otra persona (${++vez})`, og_real: 1.04 + (vez % 20) / 1000 });
      alVolverLaRed();
      return `Otra persona cambió las notas de cata y la OG del bache ${bache.numero_bache}.`;
    },
    otroBorra(): string {
      const bache = primero();
      if (!bache) return SIN_BACHE;
      nube.tocar(bache.id, { deleted_at: new Date().toISOString() });
      alVolverLaRed();
      return `Otra persona borró el bache ${bache.numero_bache}.`;
    },
    otroGuardaIgual(): string {
      gemelo = true;
      return "El próximo bache que guardes ya lo habrá guardado otra persona.";
    },
    /** La nube vuelve a cuando no había nada, y lo dice cambiando de época. */
    restaurar(): string {
      if (!nube.cervecerias.length || !nube.baches.length) return SIN_BACHE;
      nube.restaurar({ recetas: [], baches: [], lineas: [], contadores: new Map(), consecutivos: new Map() });
      for (const c of nube.cervecerias) nube.epocas.set(String(c.id), `restaurada-${++vez}`);
      alVolverLaRed();
      return "La nube volvió a un respaldo de antes de tus baches.";
    },
  };
}
