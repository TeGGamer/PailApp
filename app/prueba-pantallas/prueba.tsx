"use client";

import { useEffect, useState, type ComponentType } from "react";
import { aislar } from "./aislar";

type Controles = ReturnType<typeof import("./nube-de-prueba").nubeDePrueba>;
interface Lista {
  App: ComponentType<{ modo: "sencillo" }>;
  controles: Controles;
  codigo: string;
}

async function preparar(sql: string): Promise<Lista> {
  const { local, sesion } = await aislar(window);
  // La nube de prueba lee las reglas de la base; en el navegador no hay archivos.
  Object.assign(window, { SQL_BASE_DE_PRUEBA: sql });
  const modulo = await import("@/pruebas/nube-falsa");
  const { nubeDePrueba } = await import("./nube-de-prueba");
  const controles = nubeDePrueba(modulo, local, sesion, () => window.dispatchEvent(new Event("online")));
  Object.assign(window, { PAILA_NUBE_DE_PRUEBA: { crearAppDeNavegador: controles.crearApp } });
  const { BitacoraApp } = await import("@/components/bitacora/bitacora-app");
  return { App: BitacoraApp, controles, codigo: modulo.CODIGO };
}

/** Una sola vez por carga de la página. */
let preparada: Promise<Lista> | null = null;

export function PruebaPantallas({ sql }: { sql: string }) {
  const [lista, setLista] = useState<Lista | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [nota, setNota] = useState("");

  useEffect(() => {
    let vivo = true;
    preparada ??= preparar(sql);
    preparada.then((l) => { if (vivo) setLista(l); })
      .catch((e: unknown) => { if (vivo) setFallo(e instanceof Error ? e.message : String(e)); });
    return () => { vivo = false; };
  }, [sql]);

  if (fallo) return <p role="alert" style={{ padding: 16 }}>{fallo}</p>;
  if (!lista) return <p style={{ padding: 16 }}>Preparando la prueba…</p>;
  const { App, controles, codigo } = lista;
  const { sinInternet, rechaza, archivada } = controles.estado();
  const boton = (texto: string, al: () => string) => (
    <button type="button" className="th-btn-secundario" onClick={() => setNota(al())}>{texto}</button>
  );

  return (
    <>
      <div style={{ paddingBottom: "16rem" }}>
        <App modo="sencillo" />
      </div>
      <details open style={{
        position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 100, maxHeight: "45vh", overflow: "auto",
        background: "#fff8e1", color: "#111", borderTop: "3px solid #b45309", padding: 8,
      }}>
        <summary style={{ fontWeight: 800 }}>PRUEBA · nada es real · código: {codigo}</summary>
        <p>Entra con cualquier correo en «Cuenta», arriba. «Mis baches» está al final. No cambies de nivel.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
          {boton(sinInternet ? "Volver internet" : "Sin internet", controles.internet)}
          {boton("Dejar vencer la sesión", controles.vencerSesion)}
          {boton(rechaza ? "La nube acepta otra vez" : "La nube rechaza", controles.rechazar)}
          {boton(archivada ? "Desarchivar la cervecería" : "Archivar la cervecería", controles.archivar)}
          {boton("Otra persona cambia el bache 1", controles.otroCambia)}
          {boton("Otra persona lo borra", controles.otroBorra)}
          {boton("Otra persona guarda el mismo", controles.otroGuardaIgual)}
          {boton("Restaurar un respaldo viejo", controles.restaurar)}
          <button type="button" className="th-btn-secundario" onClick={() => window.location.reload()}>
            Empezar de cero
          </button>
        </div>
        <p role="status" style={{ fontWeight: 700, marginTop: 8 }}>{nota}</p>
      </details>
    </>
  );
}
