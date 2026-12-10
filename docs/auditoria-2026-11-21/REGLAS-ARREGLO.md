# Reglas comunes para los agentes de arreglo (léelas antes de tocar nada)

Proyecto: /home/claude/paila (Next.js estático + TypeScript). Hay OTROS TRES agentes editando el mismo proyecto a la vez, cada uno dueño de otros archivos.

1. Edita SOLO tus archivos propios (lista en tu encargo). Archivos compartidos: `lib/brewing/types.ts`, `lib/brewing/ajustes-planta.ts`, `lib/brewing/catalogo-insumos.ts`, `components/estampa/estampa.css`, `pruebas/motor.test.ts`. En esos solo cambios pequeños y aditivos con la herramienta Edit (nunca Write ni reescribir el archivo, nunca reformatear), y vuelve a leer el archivo justo antes de cada Edit. Campos nuevos en tipos: opcionales (`campo?: tipo`) para no romper a los demás.
2. No ejecutes `next build` ni `npm install` (lo hace el coordinador al final). Sí puedes: `npx tsc --noEmit`, `npx eslint <tus archivos>`, `npx tsx --test pruebas/<tu-archivo>.test.ts`, `npm test`. Si un error de tipos viene de un archivo que no es tuyo, espera un minuto y reintenta; no lo arregles.
3. Para probar en navegador puedes compilar en una COPIA: `rsync -a --exclude node_modules --exclude .next --exclude out /home/claude/paila/ /tmp/<tu-area>-build/ && ln -s /home/claude/paila/node_modules /tmp/<tu-area>-build/node_modules && cd /tmp/<tu-area>-build && npx next build`, y servir su `out/` en tu puerto. Playwright de Python con `executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]`.
4. Cada arreglo con prueba de regresión en `pruebas/<tu-area>.test.ts` (node:test + assert, como pruebas/motor.test.ts) que falle con el código viejo y pase con el nuevo. Si un arreglo cambia valores que ya verifica motor.test.ts, ajusta ese caso con un Edit mínimo y explica por qué.
5. Textos de interfaz en español de Colombia, cortos y claros. Conserva el sistema visual Estampa (clases th-*).
6. El motor (lib/brewing) debe quedar con funciones puras, sin acceso a window/DOM: se va a portar a Rust. Sin redondeos intermedios innecesarios; documenta fórmulas y fuentes en comentarios breves.
7. Arregla todos los críticos y altos de tu área. Medios y bajos si son claros y acotados. No construyas funciones grandes nuevas que no estén en tu encargo.
8. Al terminar escribe `/home/claude/auditoria/ARREGLOS-<tu-area>.md`: tabla ID → qué se cambió (archivo) → cómo se verificó; y lo que quedó pendiente y por qué. Responde con un resumen de 8 líneas.
