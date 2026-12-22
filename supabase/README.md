# Base de datos de Paila · Ola 1

> **Estado: probado en PostgreSQL 16 que imita a Supabase; falta un Supabase real.** El asesor
> corrió ahí `pruebas/ida_y_vuelta.sql`, los rollbacks y los casos de
> `pruebas/06_concurrencia_manual.sql` con dos sesiones. Lo escrito después de su última corrida no
> se da por probado. Ninguna migración se ha aplicado en un proyecto de Supabase.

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
# Ida y vuelta de las 4 migraciones y después las pruebas 01 a 05, 07 y 08:
psql "$PAILA_PRUEBAS_DB_URL" -X -q -f supabase/pruebas/ida_y_vuelta.sql

# Si las migraciones ya están aplicadas, solo las pruebas:
psql "$PAILA_PRUEBAS_DB_URL" -X -q -f supabase/pruebas/correr.sql
```

- Cada prueba que pasa imprime `NOTICE: ok · <nombre>`. La primera que falla detiene todo y dice
  qué esperaba y qué llegó.
- Cada archivo de prueba abre una transacción y termina con `ROLLBACK`: los usuarios de prueba, el
  esquema `pruebas` y los datos no quedan en la base.
- `pruebas/06_concurrencia_manual.sql` necesita dos conexiones a la vez: dos owners que se quitan
  el rol al mismo tiempo, el consecutivo concurrente, alguien que deja de ser miembro mientras
  escribe y dos miembros que deciden cosas incompatibles a la vez. Son pasos a mano. Ese archivo
  **sí deja datos** y trae su preparación y su bloque de limpieza.

| Archivo | Qué prueba |
|---|---|
| `00_ayudas.sql` | Ayudas comunes, usuarios de prueba y las cervecerías A y B |
| `01_aislamiento.sql` | RLS con dos cervecerías, vistas `security_invoker`, insumo de otra cervecería, `brewery_id` inmutable, permisos de `anon`, que la única DEFINER sea `es_miembro` |
| `02_bache_y_sync.sql` | Alta repetida (R1), consecutivo, duplicado de negocio (R2), bache cerrado inmutable, libres y costo |
| `03_envasado_hola.sql` | Merma negativa, umbral sin confirmar, firma del servidor, balance, envases que solo se agregan, reversa exacta, borrar con neto en Hola |
| `04_alergenos.sql` | Forma de los alérgenos, código retirado, correcciones por rol, motivo, vista efectiva |
| `05_politica_h.sql` | Al menos un owner, traspaso, archivo automático, reclamo de una cervecería ajena o archivada |
| `07_purga.sql` | La purga a los 30 días: antes no borra nada, después borra todo de esa cervecería y nada de otra |
| `08_contador.sql` | El contador de cambios, la época y `revision`: quién los pone, quién los ve y el bache cerrado |
| `06_concurrencia_manual.sql` | Carreras con dos sesiones, también el contador y las altas parecidas |

## Después de restaurar un respaldo

**Antes de abrir la app a nadie**, como `postgres`:

```sql
UPDATE public.cerveceria_cambios SET epoca = gen_random_uuid();
```

Al restaurar, el contador vuelve atrás y los equipos quedan por delante: no bajarían nada. Al ver
otra época bajan todo de nuevo. Es un uuid al azar y no un número porque, con 1, 2, 3, restaurar
dos veces el mismo respaldo repetiría el 2 y el equipo no lo notaría.

## Decisiones de diseño

- **Las garantías viven en las tablas, no en las RPC.** Las RPC son `SECURITY INVOKER`. Por eso
  `authenticated` conserva el INSERT, con RLS y triggers. En `bache_envases`, `envios_hola` y
  `bache_alergeno_correcciones` no tiene UPDATE, DELETE ni TRUNCATE, y un trigger los rechaza
  también para `service_role`. En las demás tablas, el UPDATE se concede por columna y nunca
  incluye `brewery_id`. Ver `ola1-guardas-arquitecto.md` §0.
- **Esquema `interno`.** Los helpers y las funciones de trigger viven en un esquema que PostgREST
  no expone. `authenticated` tiene `USAGE` para que la RLS y los triggers los puedan usar.
- **Para bajar sin perder cambios:** `cerveceria_cambios` lleva un contador por cervecería, y
  `baches`, `recetas` e `insumos_propios` guardan en `cambio` el número de su última escritura.
  Dos escrituras de la misma cervecería van una tras otra. Puede haber saltos; nunca repetidos.
- **Para subir sin pisar:** `revision` es un uuid nuevo en cada escritura, venga de donde venga.
- **Lo que pone el servidor:** `cambio`, `revision`, `id`, `version`, `updated_at`, el número del bache, la autoría con
  su nombre, la clave de idempotencia de Hola y la firma de la merma (`merma_confirmada_por` sale
  de `auth.uid()`, nunca del cliente).
- **Dos miembros a la vez.** Las dos partes toman el candado de la misma fila y vuelven a leer:
  la cervecería al archivar y al agregar un miembro; el bache al cerrarlo, borrarlo, marcar su
  costo completo, escribir sus líneas o insertar un envío. No ver la fila con la RLS puesta es un
  error.
- **Para la sincronización:** dos personas que cambian varias líneas del mismo bache en orden
  cruzado pueden recibir `40P01` (bloqueo mutuo). La base deshace una de las dos: hay que
  reintentarla. También pasa con **una** línea, si una transacción ya cambió el bache y otra cambia
  esa línea. Al editar varias cosas, tomar primero el bache y repetir la transacción completa.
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

**Desvío de la condición de Cerebro (aceptado el 21-dic):** pidió quitarle todo a `authenticated` en
el esquema `interno`. Con USAGE revocado se rompen las escrituras. Las funciones de trigger
INVOKER resuelven `interno.*` por nombre al ejecutarse, y eso exige USAGE del rol que escribe. Por
eso `authenticated` conserva USAGE y EXECUTE. PUBLIC y `anon` no tienen nada. El esquema no se
expone en PostgREST, así que ningún cliente puede llamar a nada de `interno`.

## Decisiones de Deivis (21-dic) y contrato aprobado

El contrato está aprobado e integrado: `feat/bd-paila` @ 36899e4. Lo que agregó, y dónde está en
el SQL:

| En el contrato | En el SQL |
|---|---|
| `Cerveceria.localId` y `fundadaEn` | `cervecerias.local_id` (hace idempotente a `crear_cerveceria`) y `fundada_en` (un fundador expulsado no vuelve a entrar solo) |
| `ParamsCorregirEnvasado` | `corregir_envasado(p_brewery_id, p_batch_id, p_operacion_id, p_revertir_ids, p_envases_nuevos, p_confirmar_umbral)` |
| `clavePresentacion()` | CHECK de `envios_hola.presentacion_clave` (`barril-20000ml`) |
| `EnvioHolaRegistrado.importado`, `primerIntentoEn`, `ultimoIntentoEn` y `ParamsImportarEnvioHola` | Columnas de `envios_hola`, puestas por el servidor; el INSERT acepta el estado del registro local, nunca `enviando` ni una reversa |

Las respuestas de Deivis:
- **a)** `confirmar_revision` y `quitar` los hace solo un owner; `agregar`, owner o cervecero. Está
  en la política de INSERT de `bache_alergeno_correcciones` y en la RPC.
- **b) Purga:** una cervecería archivada hace 30 días o más y sin miembros se purga entera con
  `interno.purgar_cervecerias_archivadas()`. Es la única excepción a «lo cerrado no se borra» y a
  «solo se agrega»: esas guardas preguntan `interno.en_purga()`, que sale de los datos.
  - La corre el servidor (`service_role` o `postgres`); `authenticated` no la ejecuta.
  - **Falta programarla** (pg_cron o una Edge Function, una vez al día): eso es de la Ola 2.
    Hasta entonces se corre a mano.
  - La copia descargable se le ofrece al último owner antes de irse: es de la app.
  - Hola es dueño de su stock: la purga no manda reversas ni toca nada allá.
- **c)** El nombre de un ex miembro queda en los registros cerrados: la copia `creado_por_nombre`
  (y `merma_confirmada_por_nombre`) no se borra; `creado_por` queda con el uuid, sin FK.
- **Correcciones de trazas:** fuera de la Ola 1.

Fuera del contrato, por diseño: `*.creado_por_nombre` en envases, envíos y correcciones (copia del
nombre del autor), y los helpers del esquema `interno`.

Fuera de esta ola: la Edge Function de Hola, `hola_items`, `cerveceria_vinculos`, `vector`, la
interfaz y la sincronización del cliente. `buscar_memoria_sensorial` existe solo como firma.
