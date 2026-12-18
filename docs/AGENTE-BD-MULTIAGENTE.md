# Plan Maestro Multiagente · Base de Datos `PostgreSQL + pgvector`, Baches y Agente Cervecero (`Paila`)

> **Documento rector para el sistema multiagente («Cerebro / Coordinador + Agentes Obreros»).**
> **Proyecto:** `Paila` (`Bitácora de Olla`) — `D:\Aura\Taphaus Proyect\paila`
> **Fecha de diseño:** 2026-12-16 · **Autor:** Deivis + Arquitectura inicial

---

## 1. Propósito y Rol del «Agente Cerebro» (Coordinador)

Este documento define **qué se debe construir, por qué se diseñó así y cómo repartir el código entre múltiples IAs sin colisiones**.

El **Agente Cerebro (Coordinador)** dirige la ejecución y mantiene la coherencia del sistema:
1. Lee `AGENTS.md`, `docs/TRASPASO-siguiente-chat.md` y este archivo antes de repartir tareas.
2. **Congela los contratos compartidos** (tipos TypeScript y esquema SQL) antes de lanzar obreros en paralelo.
3. **Asigna archivos exclusivos a cada Obrero** siguiendo la matriz de propiedad de la sección 6. Ningún par de obreros puede editar el mismo archivo.
4. **No improvisa fórmulas ni salta validaciones:** cualquier cambio matemático exige paridad TS ↔ Rust (`motor/`) y autorización explícita de Deivis si toca carpetas protegidas (`motor/`, `src-tauri/`, `public/motor`, `lib/motor-rust`, `package.json`).
5. **Integra y verifica:** al cerrar cada Ola, el Cerebro conecta las piezas en los archivos compartidos, corre `npm.cmd run verificar` y entrega a Deivis un resumen corto y numerado para aprobar el siguiente lote.

---

## 2. Decisiones de Arquitectura Fijas (16-dic-2026)

1. **Cadena oficial del ecosistema:**
   `Paila (Recetas, Cocción, Baches, Costos)` → `Hola Negocios (ERP/POS administrativo vía API REST)` → `TapHaus Web (Vitrina pública sin /bodega)`.
2. **Base de datos propia de Paila (separada de Hola Negocios):**
   - `hola_negocios_api` prohíbe el uso de IA generativa en su repositorio y maneja sus migraciones SQL aparte.
   - Por tanto, **Paila tiene su propia base PostgreSQL + `pgvector` en Supabase**.
   - Paila y Hola se comunican únicamente por la API oficial de inventario (`lib/hola/puente-hola.ts`, contrato `paila.produccion.hola.v1`). Prohibido editar archivos dentro de `D:\Aura\Taphaus Proyect\hola_negocios_api`.
3. **Local-First / Offline-First innegociable:**
   - `next.config.ts` mantiene `output: "export"` y `trailingSlash: true`. **Prohibido** crear `app/api/**`, Server Actions o exponer llaves privadas en el frontend.
   - **Sin cuenta o sin señal Wi-Fi en planta:** Paila funciona 100 % en el dispositivo (`localStorage` con prefijo `taphaus_bitacora_`).
   - **Con cuenta e internet:** sincroniza en segundo plano con Supabase sin bloquear el día de olla.
4. **Seguridad:**
   - Los hallazgos de seguridad revisados el 16-dic-2026 se tramitan mediante **Issue con el equipo revisor**.
   - Ningún agente debe aplicar parches de seguridad ni tocar `src-tauri/` o `package.json` sin orden explícita de Deivis.
5. **Por qué `PostgreSQL + pgvector` en UNA sola base (y NO una base solo vectorial aparte):**
   - **Consultas SQL exactas (Tool Calling) para números y baches:** Si preguntas *«¿qué lúpulo y cuántos gramos usamos en la IPA del bache 4 del año?»*, una base puramente vectorial buscaría por similitud semántica, mezclaría fragmentos de la IPA del bache 3 con el bache 4 y alucinaría gramos o costos. Con tablas SQL normalizadas (`baches` + `bache_insumos`) el agente obtiene el dato exacto con 100 % de precisión.
   - **Columna vectorial (`pgvector`) dentro del mismo PostgreSQL para memoria sensorial:** Se usa **únicamente** sobre texto libre (`notas_proceso`, `notas_cata`, `resumen_agente`) para búsquedas abiertas (*«¿en qué baches sentimos aroma cítrico o problemas de espuma y cómo lo corregimos?»*).
   - **Ventaja operativa:** Una sola base de datos (Supabase), un solo sistema de permisos (`RLS`) y cero sincronizaciones dobles.

---

## 3. Línea Base Ya Construida y Verificada en `Paila` (16-dic-2026)

Todo lo siguiente ya existe y pasa `npm.cmd run verificar` (307 pruebas TS y 19 targets Rust en rama `feat/niveles`):

- **Cierres de lote y envases (TS + Rust/WASM):**
  - Barriles de `20 L`, `30 L` y `60 L` + botellas de `330 ml` y `750 ml`.
  - `lib/brewing/cierre-lote.ts` y `motor/src/cierre_lote.rs` (embarrilado bruto, barriles destapados para embotellar, disponible neto para venta, mermas de cocción/empaque y costos unitarios).
- **Conector hacia Hola Negocios:**
  - `lib/hola/puente-hola.ts` y `components/bitacora/cierre-lote-hola.tsx` con el paquete `paila.produccion.hola.v1`.
- **Insumos fuera de catálogo y auditoría de costos (TS + Rust/WASM):**
  - Maltas, lúpulos y levaduras propias (`ID_LEVADURA_PROPIA = "propia"` y `levaduraPropia` en TS y Rust/WASM) con precio opcional.
  - `lib/brewing/auditoria-costos.ts` detecta precios faltantes para avisar al cervecero antes de calcular márgenes de ganancia.
- **Historial actual de mediciones del día de olla:**
  - `lib/historial-cocciones.ts` (`taphaus_bitacora_cocciones_v1`), que calcula la eficiencia aprendida del equipo y debe **preservarse y enlazarse** con los nuevos Baches (no romperse).

---

## 4. Modelo de Datos Exacto (`PostgreSQL + pgvector` en Supabase)

Todas las tablas operativas usan UUID como clave primaria, `updated_at` / `deleted_at` para sincronización offline-first y políticas **Row Level Security (`RLS`)** filtradas por pertenencia a `brewery_id` (`cerveceria_miembros`).

### 4.1 `cervecerias` (`breweries`)
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `owner_user_id uuid NOT NULL REFERENCES auth.users(id)`
- `nombre text NOT NULL`
- `pais text NOT NULL DEFAULT 'CO'`
- `moneda text NOT NULL DEFAULT 'COP'`
- `altitud_metros integer NOT NULL DEFAULT 0`
- `hola_store_id uuid NULL`
- `hola_api_url text NULL`
- `created_at timestamptz NOT NULL DEFAULT now()`
- `updated_at timestamptz NOT NULL DEFAULT now()`

### 4.2 `cerveceria_miembros` (`brewery_members`)
Permite que el dueño, el cervecero de planta y socios compartan recetas y baches bajo RLS.
- `brewery_id uuid NOT NULL REFERENCES cervecerias(id) ON DELETE CASCADE`
- `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
- `rol text NOT NULL CHECK (rol IN ('owner', 'cervecero', 'lectura'))`
- `created_at timestamptz NOT NULL DEFAULT now()`
- `PRIMARY KEY (brewery_id, user_id)`

### 4.3 `insumos_propios` (`custom_ingredients`)
Catálogo reutilizable de maltas, lúpulos y levaduras creadas por la cervecería.
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `brewery_id uuid NOT NULL REFERENCES cervecerias(id) ON DELETE CASCADE`
- `local_id text NOT NULL`
- `tipo text NOT NULL CHECK (tipo IN ('fermentable', 'lupulo', 'levadura'))`
- `nombre text NOT NULL`
- `fabricante text NULL`
- `parametros jsonb NOT NULL` *(según tipo: `ppg`, `lovibond`, `noFermentable` | `alfaAcidos` | `tipo`, `atenuacionPct`, `tempMinC`, `tempMaxC`)*
- `costo_unitario numeric NULL`
- `unidad_costo text NOT NULL CHECK (unidad_costo IN ('kg', 'sobre'))`
- `moneda text NOT NULL`
- `notas text NOT NULL DEFAULT ''`
- `updated_at timestamptz NOT NULL DEFAULT now()`
- `deleted_at timestamptz NULL`
- `UNIQUE (brewery_id, local_id)`
- Índice de búsqueda: `(brewery_id, tipo, lower(nombre))`

### 4.4 `recetas` (`recipes`)
Recetas maestras vivas sincronizadas desde el dispositivo.
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `brewery_id uuid NOT NULL REFERENCES cervecerias(id) ON DELETE CASCADE`
- `local_id text NOT NULL`
- `nombre text NOT NULL`
- `estilo_id text NULL`
- `estilo_nombre text NULL`
- `volumen_litros numeric NOT NULL`
- `esquema_version integer NOT NULL`
- `payload jsonb NOT NULL` *(`RecetaCervecera` normalizada)*
- `updated_at timestamptz NOT NULL DEFAULT now()`
- `deleted_at timestamptz NULL`
- `UNIQUE (brewery_id, local_id)`
- Índice: `(brewery_id, updated_at DESC)`

### 4.5 `baches` (`batches`)
Foto inmutable de cada cocción real, su rendimiento en barriles/botellas, costos y memoria para el agente.
- **Identidad anual:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `brewery_id uuid NOT NULL REFERENCES cervecerias(id) ON DELETE CASCADE`
  - `recipe_id uuid NULL REFERENCES recetas(id) ON DELETE SET NULL`
  - `local_id text NOT NULL`
  - `anio integer NOT NULL`
  - `numero_bache integer NOT NULL` *(consecutivo anual: «Bache #4 de 2026»)*
  - `codigo text GENERATED ALWAYS AS (anio::text || '-' || lpad(numero_bache::text, 3, '0')) STORED`
  - `nombre_receta text NOT NULL`
  - `estilo_id text NULL`, `estilo_nombre text NULL`
  - `estado text NOT NULL CHECK (estado IN ('cocinando', 'fermentando', 'empacado', 'cerrado'))`
  - `fecha_coccion date NOT NULL`
  - `fecha_empaque date NULL`
  - `UNIQUE (brewery_id, anio, numero_bache)` y `UNIQUE (brewery_id, local_id)`
- **Mediciones planeadas vs reales:**
  - `litros_plan numeric NOT NULL`, `litros_fermentador_reales numeric NULL`
  - `og_plan numeric NOT NULL`, `og_real numeric NULL`
  - `fg_plan numeric NOT NULL`, `fg_real numeric NULL`
  - `abv_real numeric NULL`, `ibu_real numeric NOT NULL`, `srm numeric NOT NULL`
  - `ph_macerado_real numeric NULL`, `eficiencia_real_pct numeric NULL`
- **Empaque y mermas (espejo de `ResultadoCierreLote`):**
  - `barriles_20_brutos integer NOT NULL DEFAULT 0`, `barriles_30_brutos integer NOT NULL DEFAULT 0`, `barriles_60_brutos integer NOT NULL DEFAULT 0`
  - `barriles_20_a_botella integer NOT NULL DEFAULT 0`, `barriles_30_a_botella integer NOT NULL DEFAULT 0`, `barriles_60_a_botella integer NOT NULL DEFAULT 0`
  - `barriles_20_netos integer NOT NULL DEFAULT 0`, `barriles_30_netos integer NOT NULL DEFAULT 0`, `barriles_60_netos integer NOT NULL DEFAULT 0`
  - `formato_botella_ml integer NULL CHECK (formato_botella_ml IN (330, 750))`
  - `botellas_netas integer NOT NULL DEFAULT 0`
  - `litros_merma_coccion numeric NOT NULL DEFAULT 0`, `litros_merma_empaque numeric NOT NULL DEFAULT 0`
- **Costos y foto histórica:**
  - `moneda text NOT NULL`, `costo_total numeric NULL`, `costo_litro_vendible numeric NULL`, `costo_completo boolean NOT NULL DEFAULT false`
  - `receta_congelada jsonb NOT NULL`
- **Memoria para el Agente IA:**
  - `notas_proceso text NOT NULL DEFAULT ''`
  - `notas_cata text NOT NULL DEFAULT ''`
  - `resumen_agente text NOT NULL DEFAULT ''`
  - `embedding vector(1536) NULL` *(con índice `HNSW` usando `vector_cosine_ops`)*
  - `updated_at timestamptz NOT NULL DEFAULT now()`, `deleted_at timestamptz NULL`
- Índices adicionales: `(brewery_id, anio, numero_bache)`, `(brewery_id, lower(estilo_nombre))`, índice GIN tsvector español sobre `notas_proceso || ' ' || notas_cata || ' ' || resumen_agente`.

### 4.6 `bache_insumos` (`batch_ingredients`)
**Tabla clave para consultas exactas del Agente IA.** Guarda cada malta, lúpulo, levadura, sal o adición usada en ese bache en filas consultables por SQL.
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `batch_id uuid NOT NULL REFERENCES baches(id) ON DELETE CASCADE`
- `brewery_id uuid NOT NULL REFERENCES cervecerias(id) ON DELETE CASCADE`
- `tipo text NOT NULL CHECK (tipo IN ('fermentable', 'lupulo', 'levadura', 'sal', 'adicion'))`
- `insumo_catalogo_id text NULL`
- `custom_ingredient_id uuid NULL REFERENCES insumos_propios(id) ON DELETE SET NULL`
- `nombre text NOT NULL`
- `es_propio boolean NOT NULL DEFAULT false`
- `cantidad numeric NOT NULL`
- `unidad text NOT NULL CHECK (unidad IN ('kg', 'g', 'sobre', 'ml', 'unidad'))`
- `uso text NULL CHECK (uso IN ('macerado', 'hervor', 'fwh', 'whirlpool', 'dryhop', 'fermentacion'))`
- `minutos numeric NULL`
- `alfa_acidos numeric NULL`
- `lovibond numeric NULL`
- `atenuacion_pct numeric NULL`
- `costo_unitario numeric NULL`
- `costo_linea numeric NULL`
- Índices: `(batch_id)` y `(brewery_id, tipo, lower(nombre))`.

### 4.7 `envios_hola` (`hola_sync_logs`)
Bitácora de auditoría para evitar subir dos veces el mismo lote a Hola Negocios.
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `brewery_id uuid NOT NULL REFERENCES cervecerias(id) ON DELETE CASCADE`
- `batch_id uuid NOT NULL REFERENCES baches(id) ON DELETE CASCADE`
- `hola_store_id uuid NULL`
- `idempotency_key text NOT NULL UNIQUE`
- `paquete jsonb NOT NULL`
- `estado text NOT NULL CHECK (estado IN ('pendiente', 'exito', 'parcial', 'error'))`
- `respuesta jsonb NULL`
- `created_at timestamptz NOT NULL DEFAULT now()`

---

## 5. Arquitectura del Futuro Agente Cervecero IA

> **Regla de Oro:** El LLM **jamás** calcula OG, FG, IBU, agua, pH, carbonatación ni costos mentalmente. Para hechos históricos consulta SQL/RPC; para simular una nueva receta llama al motor determinista de Paila (`lib/brewing`).

Todas las herramientas reciben implícitamente el `brewery_id` del usuario autenticado (reforzado por RLS):

1. `consultar_bache_exacto(anio?, numero_bache?, estilo?, nombre_receta?)`
   - **Fuente:** `baches` + `bache_insumos` (SQL exacto).
   - **Responde:** qué lúpulos, maltas, levadura, gramos, minutos, OG/FG real, barriles y botellas salieron exactamente en un bache puntual (ej. *«IPA bache 4 de 2026»*).
2. `historial_uso_insumo(nombre, tipo?, anio?)`
   - **Fuente:** `bache_insumos` JOIN `baches`.
   - **Responde:** en qué baches se usó un insumo, gramos/kg acumulados, dosis promedio g/L y evolución de costo.
3. `comparar_baches(bache_a, bache_b)`
   - **Fuente:** `baches` + `bache_insumos`.
   - **Responde:** diferencias exactas de grano, lúpulo, eficiencia real, OG/FG, merma y costo/litro vendible entre dos cocciones.
4. `buscar_memoria_sensorial(pregunta, top_k)`
   - **Fuente:** búsqueda híbrida `pgvector` (`embedding`) + Full-Text Search español sobre `notas_proceso`, `notas_cata` y `resumen_agente`.
   - **Responde:** qué baches tuvieron cierto perfil sensorial, desviación o corrección de proceso.
5. `simular_receta_motor(receta_base, ajustes)`
   - **Fuente:** motor puro de Paila (`calcularTodo`, `calcularCierreLote`).
   - **Responde:** OG, IBU en altura, pH, sales y costos estimados con los parámetros reales de la cervecería antes de proponerle un cambio al cervecero.

---

## 6. Plan de Ejecución Multiagente («Cerebro + 4 Obreros» por Olas)

### 6.1 Matriz de Propiedad Exclusiva (Anti-Colisiones)

| Archivo o Carpeta | Dueño exclusivo | Cuándo se toca |
| :--- | :--- | :--- |
| `lib/db/tipos-bd.ts` | **Cerebro (Coordinador)** | Fase 0 (contratos congelados) |
| `supabase/migrations/*.sql`, `supabase/README.md` | **Obrero A (`Agente-SQL-Supabase`)** | Ola 1 |
| `lib/almacen-insumos-propios.ts`, `lib/almacen-baches.ts`, `pruebas/almacen-baches-insumos.test.ts` | **Obrero B (`Agente-Almacenes-Locales`)** | Ola 1 |
| `components/bitacora/historial-baches.tsx`, `components/bitacora/buscador-insumo.tsx` *(solo UI Mis Insumos)* | **Obrero C (`Agente-UI-Estampa`)** | Ola 2 (después de Fase 0 y Obrero B) |
| `lib/nube/cliente-supabase.ts`, `components/bitacora/panel-nube.tsx`, `pruebas/sincronizacion-nube.test.ts` | **Obrero D (`Agente-Sync-Supabase`)** | Ola 2 |
| `lib/brewing/types.ts`, `components/bitacora/calculos-planta.tsx`, `components/bitacora/constructor-receta.tsx`, `components/bitacora/bitacora-app.tsx` | **Cerebro (Coordinador)** | Solo al integrar cada Ola |
| `motor/`, `src-tauri/`, `public/motor`, `lib/motor-rust`, `package.json` | **Bloqueados (Requieren permiso expreso de Deivis)** | Nunca sin autorización |
| `supabase/functions/agente-cervecero/` | **Obrero E (`Agente-IA-Cervecero`)** | Ola 3 (solo tras validar Olas 1 y 2) |

### 6.2 Briefs por Fase y Obrero

1. **Fase 0 — Cerebro (Coordinador):**
   - Crea y congela `lib/db/tipos-bd.ts` con `InsumoPropioGuardado`, `BacheRegistrado`, `InsumoDeBache`, `EnvioHolaRegistrado` y `EstadoSincronizacion`, alineados 1:1 con las columnas de la sección 4 y con `ResultadoCierreLote`.
2. **Ola 1 — En paralelo (`Obrero A` + `Obrero B`):**
   - **Obrero A (`Agente-SQL-Supabase`):**
     - Crea `supabase/migrations/001_paila_base_pgvector.sql` (extensión `vector`, las 7 tablas, índices, `updated_at` trigger y RLS estricto por `brewery_id` vía `cerveceria_miembros`).
     - Crea `supabase/migrations/002_rpc_agente_cervecero.sql` (funciones RPC seguras para `consultar_bache_exacto`, `historial_uso_insumo` y `buscar_memoria_sensorial` híbrida).
     - Crea `supabase/README.md` con pasos exactos para aplicar en Supabase.
   - **Obrero B (`Agente-Almacenes-Locales`):**
     - Crea `lib/almacen-insumos-propios.ts` (clave `taphaus_bitacora_insumos_v1`) con CRUD local, `updatedAt`/`deletedAt` y saneo anti-prototype-pollution.
     - Crea `lib/almacen-baches.ts` (clave `taphaus_bitacora_baches_v1`) con consecutivo anual automático (`siguienteNumeroBache(anio)` → `#1, #2, #3...`), extracción automática de `InsumoDeBache[]` desde `RecetaCervecera`, enlace no destructivo con `lib/historial-cocciones.ts`, y generador de `resumenAgente` determinista.
     - Crea `pruebas/almacen-baches-insumos.test.ts` cubriendo consecutivo anual, borrado lógico, extracción de lúpulos/fermentables/levadura propia y respaldo completo.
3. **Ola 2 — En paralelo (`Obrero C` + `Obrero D`):**
   - **Obrero C (`Agente-UI-Estampa`):**
     - Crea `components/bitacora/historial-baches.tsx`: botón *«Guardar como Bache #N del año»* desde el cierre de lote, filtros por año/estilo/insumo y vista de ficha de bache (mediciones, insumos usados, barriles/botellas, mermas, notas de cata).
     - Extiende `components/bitacora/buscador-insumo.tsx` para elegir o guardar un insumo en «Mis insumos» reutilizables.
     - Cumple diseño *Estampa* (`estampa.css`), botones ≥ 48 px, cero emojis y **jamás** imprime el texto literal `"COP"` cuando la moneda activa es distinta (`pruebas/region.test.ts`).
   - **Obrero D (`Agente-Sync-Supabase`):**
     - Crea `lib/nube/cliente-supabase.ts` usando `fetch` nativo (cero dependencias nuevas en `package.json`) contra Auth + PostgREST/RPC de Supabase, con cola offline (`taphaus_bitacora_outbox_v1`) y resolución *last-write-wins* por `updated_at` / `deleted_at`.
     - Crea `components/bitacora/panel-nube.tsx` y `pruebas/sincronizacion-nube.test.ts` (con mocks de `fetch`, sin red real).
4. **Integración de Cierre de Olas — Cerebro (Coordinador):**
   - Conecta `HistorialBaches` y `PanelNube` en `calculos-planta.tsx` / `constructor-receta.tsx`.
   - Ejecuta `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"; npm.cmd run verificar`.
   - Entrega a Deivis un resumen corto y numerado con capturas/verificación antes de abrir la **Ola 3 (`Obrero E: Agente-IA-Cervecero`)**.

---

## 7. Checklist de Validación (Obligatorio al cerrar cada Ola)

1. `npm.cmd run verificar` termina con código `0` (`tsc --noEmit`, `eslint`, todas las pruebas TS, todas las pruebas Rust y `next build` estático).
2. Toda clave nueva de `localStorage` empieza con `taphaus_bitacora_` para quedar incluida automáticamente en `exportarRespaldoCompleto`.
3. `next.config.ts` sigue con `output: "export"` (sin `app/api/**`, Server Actions ni llaves secretas en cliente).
4. `pruebas/region.test.ts` sigue pasando (sin `"COP"` literal en componentes cuando la moneda es `USD`/`MXN`).
5. Ningún archivo fue tocado dentro de `hola_negocios_api`, ni en rutas bloqueadas (`motor/`, `src-tauri/`, `public/motor`, `lib/motor-rust`, `package.json`) sin permiso explícito de Deivis.
