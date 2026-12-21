# Base de datos de Paila · Ola 1

> **Estado: NO EJECUTADO.** Nada de esta carpeta se ha corrido todavía contra ninguna base.
> Faltan `psql` y la base de pruebas (`PAILA_PRUEBAS_DB_URL`). Hasta que corran
> `pruebas/ida_y_vuelta.sql` y `pruebas/06_concurrencia_manual.sql`, todo es un diseño escrito.

Spec: `.aura/specs/ola1-sql.md`. Contrato congelado: `lib/db/tipos-bd.ts` y `lib/db/unidades.ts`
(estos archivos no se tocan desde aquí).

## Requisitos

- PostgreSQL 15 o más reciente, con el esquema `auth` de Supabase (`auth.uid()` y `auth.users`)
  y los roles `anon`, `authenticated` y `service_role`.
- Se corre como el dueño de las migraciones (`postgres`).
- Sin la extensión `vector` (decisión 15).

## Orden

| Paso | Migración | Rollback |
|---|---|---|
| 1 | `migrations/001_base.sql`: cervecerías, miembros, insumos, recetas, baches, líneas, consecutivo y política H | `rollback/001_base.sql` |
| 2 | `migrations/002_envases_balance.sql`: envases (solo se agregan), balance en ml diferido y envíos a Hola | `rollback/002_envases_balance.sql` |
| 3 | `migrations/003_alergenos.sql`: catálogo de alérgenos, correcciones (solo se agregan) y vista efectiva | `rollback/003_alergenos.sql` |
| 4 | `migrations/004_rpc.sql`: las RPC de `RPC_FASE_0` | `rollback/004_rpc.sql` |

Los rollbacks se corren en orden inverso: 004, 003, 002 y 001. El de 001 borra los datos.

## Cómo probar (solo en el proyecto de pruebas)

Se usa únicamente la base de pruebas que aprobó Deivis, con el pooler de sesión. La URL vive solo
en la variable `PAILA_PRUEBAS_DB_URL`: **nunca se imprime, nunca se guarda en un archivo y nunca
se pega en un mensaje.** Nada de esto se corre contra el Supabase real.

```bash
# Ida y vuelta de las 4 migraciones y después las pruebas 01 a 05:
psql "$PAILA_PRUEBAS_DB_URL" -X -q -f supabase/pruebas/ida_y_vuelta.sql

# Si las migraciones ya están aplicadas, solo las pruebas:
psql "$PAILA_PRUEBAS_DB_URL" -X -q -f supabase/pruebas/correr.sql
```

- Cada prueba que pasa imprime `NOTICE: ok · <nombre>`. La primera que falla detiene todo y dice
  qué esperaba y qué llegó.
- Cada archivo de prueba abre una transacción y termina con `ROLLBACK`: los usuarios de prueba, el
  esquema `pruebas` y los datos no quedan en la base.
- `pruebas/06_concurrencia_manual.sql` necesita dos conexiones a la vez: dos owners que se quitan
  el rol al mismo tiempo, y el consecutivo concurrente. Son pasos a mano. Ese archivo **sí deja
  datos** y trae su bloque de limpieza.

| Archivo | Qué prueba |
|---|---|
| `00_ayudas.sql` | Ayudas comunes, usuarios de prueba y las cervecerías A y B |
| `01_aislamiento.sql` | RLS con dos cervecerías, vistas `security_invoker`, insumo de otra cervecería, `brewery_id` inmutable, permisos de `anon`, que la única DEFINER sea `es_miembro` |
| `02_bache_y_sync.sql` | Alta repetida (R1), consecutivo, duplicado de negocio (R2), bache cerrado inmutable, libres y costo |
| `03_envasado_hola.sql` | Merma negativa, umbral sin confirmar, firma del servidor, balance, envases que solo se agregan, reversa exacta, borrar con neto en Hola |
| `04_alergenos.sql` | Forma de los alérgenos, código retirado, correcciones por rol, motivo, vista efectiva |
| `05_politica_h.sql` | Al menos un owner, traspaso, archivo automático, reclamo de una cervecería ajena o archivada |
| `06_concurrencia_manual.sql` | Carreras con dos sesiones |

## Decisiones de diseño

- **Las garantías viven en las tablas, no en las RPC.** Las RPC son `SECURITY INVOKER`. Por eso
  `authenticated` conserva el INSERT, con RLS y triggers. En `bache_envases`, `envios_hola` y
  `bache_alergeno_correcciones` no tiene UPDATE, DELETE ni TRUNCATE, y un trigger los rechaza
  también para `service_role`. En las demás tablas, el UPDATE se concede por columna y nunca
  incluye `brewery_id`. Ver `ola1-guardas-arquitecto.md` §0.
- **Esquema `interno`.** Los helpers y las funciones de trigger viven en un esquema que PostgREST
  no expone. `authenticated` tiene `USAGE` para que la RLS y los triggers los puedan usar.
- **Lo que pone el servidor:** `id`, `version`, `updated_at`, el número del bache, la autoría con
  su nombre, la clave de idempotencia de Hola y la firma de la merma (`merma_confirmada_por` sale
  de `auth.uid()`, nunca del cliente).
- **El balance en ml es un trigger diferido.** Se comprueba al final de la transacción, así una
  operación puede escribir envases y mermas en varias sentencias.
- **Idempotencia (R1).** `operacion_id` es único por cervecería. Las operaciones compuestas derivan
  un id estable por fila con `md5(operacion_id || ':' || parte)`.

## Excepción: una sola función de trigger `SECURITY DEFINER`

Aprobada por Cerebro el 21-dic, con condiciones. La revisa Centinela.

- Es `interno.verificar_dueno_minimo()`, de la política H, con el archivado automático. Es la
  única, aparte de `public.es_miembro`.
- Por qué: cuando un owner se va por su cuenta, la RLS ya no le deja ver la cervecería ni a los
  demás miembros. Con INVOKER contaría 0 owners.
- Cómo está acotada:
  - `RETURNS trigger`, así que no se puede llamar como RPC;
  - `search_path = ''` y nombres calificados;
  - no la ejecuta nadie: un trigger no necesita EXECUTE para dispararse;
  - la lógica es la mínima: candado, conteo y archivar o fallar.
- La prueba `01_aislamiento.sql` comprueba que sigue siendo la única.

**Desvío de la condición de Cerebro, para que decida:** pidió quitarle todo a `authenticated` en
el esquema `interno`. Con USAGE revocado se rompen las escrituras. Las funciones de trigger
INVOKER resuelven `interno.*` por nombre al ejecutarse, y eso exige USAGE del rol que escribe. Por
eso `authenticated` conserva USAGE y EXECUTE. PUBLIC y `anon` no tienen nada. El esquema no se
expone en PostgREST, así que ningún cliente puede llamar a nada de `interno`.

## Columnas y funciones que no están en el contrato

| Qué | Por qué | Estado |
|---|---|---|
| `cervecerias.local_id` | Hace idempotente a `crear_cerveceria` cuando se reintenta sin conexión | Cerebro de acuerdo. PENDIENTE DEIVIS (contrato): `fix/contrato-cerveceria` @ f22ddb7, sin integrar |
| `cervecerias.fundada_en` | El primer owner se agrega una sola vez: un fundador expulsado no vuelve a entrar solo | Igual que `local_id` |
| `envios_hola.importado`, `primer_intento_en` y `ultimo_intento_en` | Pasar el registro local del Lote C sin reenviar lo que ya llegó (M1), y la ventana de conciliación (M6), según `lotec-arquitecto.md` | PENDIENTE DEIVIS (contrato) |
| `*.creado_por_nombre` en envases, envíos y correcciones | Copia del nombre del autor (decisión de autoría sin FK) | — |
| Firma de `crear_cerveceria` (sin `p_brewery_id`) y de `corregir_envasado` | Acordadas con Cerebro; `ParamsCorregirEnvasado` está en la misma rama de contrato | PENDIENTE DEIVIS (contrato) |

## Pendientes

- **PENDIENTE DEIVIS a**: `confirmar_revision` solo la hace un owner. Está así en la política de
  INSERT de `bache_alergeno_correcciones` y en la RPC.
- **PENDIENTE DEIVIS b**: purgar una cervecería archivada sin miembros. Hoy nadie la purga y un
  bache cerrado no se borra.
- **PENDIENTE DEIVIS c**: conservar el nombre de un ex miembro. Hoy se conserva la copia
  `creado_por_nombre`, y `creado_por` queda con el uuid, sin FK.
- **PENDIENTE DEIVIS (contrato)**: `local_id`, `fundada_en`, `ParamsCorregirEnvasado` y las tres columnas nuevas de `envios_hola` (tabla de arriba).

Fuera de esta ola: la Edge Function de Hola, `hola_items`, `cerveceria_vinculos`, `vector`, la
interfaz y la sincronización del cliente. `buscar_memoria_sensorial` existe solo como firma.
