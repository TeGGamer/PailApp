-- Corre las pruebas automáticas (01 a 05, 07 y 08). Cada archivo abre su transacción y termina con
-- ROLLBACK: no deja datos. Uso, en el proyecto de pruebas y nunca en otro:
--   psql "$PAILA_PRUEBAS_DB_URL" -X -q -f supabase/pruebas/correr.sql
-- Cada prueba que pasa imprime «NOTICE: ok · <nombre>». La primera que falla corta todo.
\set ON_ERROR_STOP on
\ir 01_aislamiento.sql
\ir 02_bache_y_sync.sql
\ir 03_envasado_hola.sql
\ir 04_alergenos.sql
\ir 05_politica_h.sql
\ir 07_purga.sql
\ir 08_contador.sql
\echo 'pruebas 01 a 05, 07 y 08: todas pasaron'
