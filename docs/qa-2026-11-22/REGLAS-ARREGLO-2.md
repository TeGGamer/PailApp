# Reglas para la ronda 2 de arreglos (léelas completas antes de tocar nada)

Proyecto: /home/claude/paila. Hay OTROS TRES agentes editando a la vez, cada uno dueño de otros archivos. Informes de esta ronda: /home/claude/auditoria-2/{novato,planta-pro,robustez,visual-acceso}.md (capturas en capturas/, scripts de reproducción en /home/claude/qa-novato, /home/claude/auditoria-2/planta-pro-scripts, /home/claude/qa-rob, /home/claude/qa-visual).

1. Edita SOLO tus archivos. Compartidos (solo Edit pequeño y aditivo, releyendo justo antes; nunca Write ni reformatear): `lib/brewing/types.ts`, `lib/brewing/ajustes-planta.ts`, `motor/src/tipos.rs`, `pruebas/motor.test.ts`. Campos nuevos opcionales.
2. EL MOTOR TIENE DOS VERSIONES QUE DEBEN DAR LO MISMO. Si cambias una función del motor TS (`lib/brewing/calculos.ts`, `ph.ts`, `agua.ts`, `planta.ts`, `alquimista-datos.ts`, `ajustes-planta.ts`) debes, en el mismo trabajo:
   a. portar el cambio al archivo Rust correspondiente (`motor/src/receta.rs`, `ph.rs`, `agua.rs`, `planta.rs`, `alquimista.rs`, `ajustes.rs`; y `despacho.rs` si cambian argumentos);
   b. regenerar SOLO los vectores de tu área (`npx tsx scripts/vectores/<area>.ts`) y añadir casos que cubran tu cambio;
   c. dejar pasando `cd motor && cargo test` (si falla algo de otra área, espera y reintenta) y `cargo clippy --all-targets` sin advertencias nuevas.
   Ver /home/claude/auditoria/REGLAS-PORT-RUST.md para el estilo del port. No corras `npm run motor:wasm` (lo hace el coordinador).
3. No ejecutes `next build` ni `npm install` en /home/claude/paila. Sí: `npx tsc --noEmit`, `npx eslint <tus archivos>`, `npx tsx --test pruebas/<archivo>.test.ts`, `npm test`. Errores de tipos de archivos ajenos: espera y reintenta.
4. Para navegador, compila una COPIA bajo /home/claude (no /tmp): `mkdir -p /home/claude/<area>-build && cd /home/claude/paila && tar --exclude=node_modules --exclude=.next --exclude=out --exclude=motor/target --exclude=src-tauri/target -cf - . | tar -xf - -C /home/claude/<area>-build && ln -sfn /home/claude/paila/node_modules /home/claude/<area>-build/node_modules && cd /home/claude/<area>-build && npx next build`. Sirve su out/ en tu puerto. Playwright: `executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]`.
5. Cada arreglo con prueba de regresión (`pruebas/<area>-2.test.ts`, node:test) que falle antes y pase después; los visuales, verificados con captura.
6. Español de Colombia en la interfaz, corto y claro; sistema visual Estampa (clases th-*).
7. Arregla todos los críticos y altos de tu encargo; medios y bajos si son claros. No construyas funciones grandes fuera del encargo.
8. Al terminar escribe `/home/claude/auditoria-2/ARREGLOS-<area>.md` (ID → cambio → verificación; pendientes y por qué) y responde con un resumen de 8 líneas.
