<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Bitácora de Olla (Paila) · léeme primero

Para cualquier IA que trabaje aquí (Claude, Gemini, Codex…):

1. Lee `D:\Aura\Taphaus Proyect\paila\.aura\board.md` (qué está en curso, en qué rama y el siguiente paso) y `.aura\specs\plan-fase0.md` (el plan aprobado). Si no tienes `.aura` porque no está en git, empieza por `docs/TRASPASO-siguiente-chat.md`, que es histórico (16-dic).
2. Propuesta de niveles (lotes 1–4 y 5a–5d hechos; 6 y 7 sin aprobar): `docs/PROPUESTA-niveles-2026-12-10.md`.
3. El dueño es Deivis. Escríbele en español, corto y en pasos numerados (tiene TDA). Los cambios grandes van primero como propuesta por lotes que él aprueba («sí 1, 2… no 3»).
4. Reglas fijas:
   - No cambies una fórmula en TS sin hacer lo mismo en Rust (`motor/`). Los vectores comparan los dos motores.
   - No instales ni actualices dependencias.
   - No toques `motor/`, `src-tauri/`, `public/motor`, `lib/motor-rust` ni `package.json` sin que Deivis lo pida.
   - Windows: usa `npm.cmd` / `npx.cmd`. Antes de entregar: `npm.cmd run verificar`.
5. **Arquitectura vigente (16-dic-2026) y misión Multiagente:**
   - Cadena del ecosistema: `Paila (Recetas, Cocción, Baches, Costos)` → `Hola Negocios (ERP/POS administrativo vía API)` → `TapHaus Web (Vitrina pública sin /bodega)`. **Prohibido** usar IA o editar archivos dentro de `D:\Aura\Taphaus Proyect\hola_negocios_api`.
   - **Misión activa Multiagente, alcance A (18-dic-2026):** BD PostgreSQL en Supabase + Baches + Mis Insumos + sync + envío a Hola desde el servidor. **Por ahora sin `pgvector` y sin Agente Cervecero IA** (la Ola 3 queda fuera; `bache_memoria` solo como nombre). El plan aprobado manda sobre `docs/AGENTE-BD-MULTIAGENTE.md` donde se contradigan: `D:\Aura\Taphaus Proyect\paila\.aura\specs\plan-fase0.md`. Lee los dos antes de planear o ejecutar cambios.
   - En trabajo multiagente, cada agente toca solo los archivos que le da **su spec aprobada** (`.aura/specs/`). La matriz de `docs/AGENTE-BD-MULTIAGENTE.md` es histórica: donde se contradigan, manda la spec. Los nombres y tipos de la base los manda `lib/db/tipos-bd.ts`.
   - Los hallazgos de seguridad del 16-dic se tramitan por Issue aparte: **no** implementes parches de seguridad sin orden explícita de Deivis.

## Trabajo con agentes de Aura (agregado el 2026-12-17)

Si trabajas como agente de Aura (Cerebro, Forja, Yunque, Lupa o Escriba):

1. Este AGENTS.md manda sobre tu prompt. Después lee `.aura/project.md`: comando de verificación, zonas prohibidas, decisiones pendientes y cómo integrarse con Hola.
2. La sesión de Aura se abre en `paila` (Cerebro) o en el worktree asignado (los demás), **nunca** en la raíz `D:\Aura\Taphaus Proyect`, porque ahí está `hola_negocios_api`.
   - **`.aura/` no está en git** (está en `.gitignore`). Todos los agentes leen y escriben `.aura` por su ruta absoluta, `D:\Aura\Taphaus Proyect\paila\.aura`, **nunca** dentro de su worktree. Ahí viven `project.md`, `emparejamiento.md`, specs, tablero y traspasos.
3. Dónde va cada cosa:
   - Specs: `.aura/specs/<slug>.md`.
   - Tablero: `.aura/board.md`.
   - Traspasos: `.aura/traspasos/<agente>.md`, con la plantilla `D:\Aura\Taphaus Proyect\herramientas\canario\TRASPASO-PLANTILLA.md`.
4. Canario de contexto: `D:\Aura\Taphaus Proyect\herramientas\canario\estado.json`.
   - **Ámbar:** actualiza tu traspaso y sigue.
   - **Rojo:** termina el paso en curso, completa el traspaso y avísale a Cerebro.
5. Los oficios del equipo (21-dic-2026):
   - **Cerebro:** planea, diseña datos y contratos, asigna, corre el Gate e integra.
   - **Forja:** builder principal. También escribe el SQL.
   - **Yunque:** segundo builder, para tareas chicas y cerradas.
   - **Lupa:** revisa y valida el código antes de integrar, incluida la seguridad (RLS, RPC, llaves y sync). No revisa lo que escribió su mismo modelo.
   - **Escriba:** documenta lo ya integrado, por encargo.

   Ya no hay Arquitecto ni Centinela. Donde un documento diga Arquitecto, el diseño es de Cerebro y el SQL de Forja; donde diga Centinela, es Lupa.
