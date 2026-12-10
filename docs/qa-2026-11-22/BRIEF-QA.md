# Ronda 2 de QA como usuario (léelo completo)

Calculadora cervecera «Bitácora de Olla» (TapHaus). Ya pasó una auditoría y arreglos (informes de la ronda 1 en /home/claude/auditoria/*.md y /home/claude/auditoria/ARREGLOS-*.md). Esta ronda busca lo que SIGUE fallando o lo que los arreglos rompieron, usándola como la usaría una persona real.

- Código: /home/claude/paila (Next.js estático + motor TS en lib/brewing + motor Rust en motor/ compilado a WebAssembly en public/motor; interfaz en components/bitacora). NO edites nada en /home/claude/paila.
- Sitio compilado: /home/claude/paila-qa-out. Sírvelo en TU puerto: `python3 -m http.server <puerto> --directory /home/claude/paila-qa-out` en segundo plano.
- Navegador: Playwright de Python con `executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]`. Mira las capturas con la herramienta Read: juzga lo que ve un usuario, no solo el DOM.
- `?motor=ts` en la URL fuerza el motor TypeScript; sin eso calcula el motor Rust (el pie de página dice cuál). Ambos deben dar lo mismo.
- Motor directo: `cd /home/claude/paila && npx tsx tu-script.ts`.

Entregable: `/home/claude/auditoria-2/<tu-area>.md` en español:
1. Tabla de hallazgos: ID, severidad (crítico = daña un lote, pierde datos o tumba la app / alto / medio / bajo), pantalla y archivo:línea si lo ubicas, pasos exactos para reproducir, qué pasa vs qué debería pasar, arreglo propuesto concreto.
2. Lo que funciona bien (corto).
3. Las 5 mejoras que más valoraría tu tipo de usuario.
Solo hallazgos reproducidos (con captura en /home/claude/auditoria-2/capturas/<tu-area>-*.png cuando sea visual). No repitas lo de la ronda 1 salvo que siga fallando. Al terminar responde con un resumen de 8 líneas.
