---
tags: [proyecto, flutter, barriles]
actualizado: 2026-11-24
estado: en pausa (último avance conocido, oct-2026)
---
# Mi cervecería (Flutter)

App de [[TapHaus]] para la cervecería, centrada en el **ciclo del barril**: vacío → lleno → afuera → lavar/revisar → vacío.

- **Carpeta:** `D:\Claude\taphaus_app`. No se debe tocar `D:\Claude\taphaus`.
- **Plataformas:** Android y Windows primero; iOS después.
- **Pantallas:** Hoy, Sacar, Recibir, ¿Dónde está mi cerveza? y Mis barriles.
- **Datos:** locales detrás de un repositorio, listos para pasar a Supabase.
- **Stack:** Flutter, Riverpod, go_router, shared_preferences, intl y Lucide.
- **Decisiones del brief:**
  - En el celular, «Registrar» abre Sacar.
  - En Sacar es obligatorio elegir los barriles.
  - Mis barriles usa los estados del brief.
  - Hoy muestra 4 cifras en una rejilla de 2×2.
- **Último avance conocido:** paso 1 hecho (estructura, tema Estampa y fuentes). La revisión independiente encontró 3 fallas en lo que Codex dijo haber verificado. **Regla que salió de ahí:** revisar siempre de forma independiente el trabajo de otra IA.

> [!note] Relación con el [[Módulo Cervecerías]]
> El diseño de barriles de esta app y de `/bodega` se **reutiliza** en Bitácora. No se hace una tercera app.
