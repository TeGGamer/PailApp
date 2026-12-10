---
tags: [proyecto, reglas]
actualizado: 2026-11-24
---
# Cómo trabajamos

Reglas para cualquier IA (Claude, Gemini, Codex) o persona que trabaje en el proyecto.

## Cómo le gusta a Deivis
- Respuestas cortas, escaneables, en español y con pasos numerados.
- Un paso a la vez, diciendo siempre cuál es el siguiente paso exacto.
- Opinión directa, sin adornos: si algo está mal, se dice.
- En los cambios grandes, primero una propuesta por lotes que él aprueba con «sí 1, 2… no 3». Lo marcado **[decidir]** se le pregunta en una línea antes de programarlo.

## Cómo se trabaja el código
1. Se trabaja sobre una **copia**. Antes y después se corren typecheck, lint y pruebas.
2. **Un lote a la vez:**
   - lo que se reemplace se respalda en `Paila\respaldo-<fecha>`;
   - se revisa en un celular simulado a 390×844;
   - se guarda en el PC;
   - Deivis lo prueba con `abrir-en-celular.bat` antes de pasar al siguiente.
3. Al cerrar cada lote se actualiza el [[Traspaso (estado actual)]] y se anota la decisión en el [[Registro de decisiones]].
4. Si el chat se alarga, se avisa a tiempo para seguir en otro.
5. El trabajo de otra IA se revisa de forma independiente; no se confía en lo que dice que verificó.
6. No se agregan paquetes sin preguntar.
