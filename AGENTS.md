<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Bitácora de Olla (Paila) · léeme primero

Para cualquier IA que trabaje aquí (Claude, Gemini, Codex…):

1. Lee `docs/TRASPASO-siguiente-chat.md`: qué se hizo, en qué rama se trabaja y el siguiente paso. Empieza por «Hecho el 10-dic».
2. Propuesta de niveles (lotes 1–4 y 5a–5d hechos; 6 y 7 sin aprobar): `docs/PROPUESTA-niveles-2026-12-10.md`.
3. El dueño es Deivis. Escríbele en español, corto y en pasos numerados (tiene TDA). Los cambios grandes van primero como propuesta por lotes que él aprueba («sí 1, 2… no 3»).
4. Reglas fijas:
   - No cambies una fórmula en TS sin hacer lo mismo en Rust (`motor/`). Los vectores comparan los dos motores.
   - No instales ni actualices dependencias.
   - No toques `motor/`, `src-tauri/`, `public/motor`, `lib/motor-rust` ni `package.json` sin que Deivis lo pida.
   - Windows: usa `npm.cmd` / `npx.cmd`. Antes de entregar: `npm.cmd run verificar`.
