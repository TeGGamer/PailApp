-- Ida y vuelta de cada migración (criterio de la spec): aplica N, la deshace con su rollback,
-- comprueba que no quedó nada y la vuelve a aplicar. Termina con las 4 aplicadas y corre las
-- pruebas. SOLO en el proyecto de pruebas:
--   psql "$PAILA_PRUEBAS_DB_URL" -X -q -f supabase/pruebas/ida_y_vuelta.sql
\set ON_ERROR_STOP on

\ir ../migrations/001_base.sql
\ir ../rollback/001_base.sql
DO $$ BEGIN
  IF NOT (to_regnamespace('interno') IS NULL AND to_regclass('public.baches') IS NULL) THEN
    RAISE EXCEPTION '001 dejó restos al deshacerse';
  END IF;
  RAISE NOTICE 'ok · 001 vuelve limpio';
END $$;
\ir ../migrations/001_base.sql

\ir ../migrations/002_envases_balance.sql
\ir ../rollback/002_envases_balance.sql
DO $$ BEGIN
  IF NOT (to_regclass('public.bache_envases') IS NULL AND to_regclass('public.envios_hola') IS NULL) THEN
    RAISE EXCEPTION '002 dejó restos al deshacerse';
  END IF;
  RAISE NOTICE 'ok · 002 vuelve limpio';
END $$;
\ir ../migrations/002_envases_balance.sql

\ir ../migrations/003_alergenos.sql
\ir ../rollback/003_alergenos.sql
DO $$ BEGIN
  IF NOT (to_regclass('public.alergenos') IS NULL AND to_regclass('public.bache_alergeno_correcciones') IS NULL) THEN
    RAISE EXCEPTION '003 dejó restos al deshacerse';
  END IF;
  RAISE NOTICE 'ok · 003 vuelve limpio';
END $$;
\ir ../migrations/003_alergenos.sql

\ir ../migrations/004_rpc.sql
\ir ../rollback/004_rpc.sql
DO $$ BEGIN
  IF NOT (to_regprocedure('public.registrar_bache(uuid,uuid,jsonb,jsonb,boolean)') IS NULL) THEN
    RAISE EXCEPTION '004 dejó restos al deshacerse';
  END IF;
  RAISE NOTICE 'ok · 004 vuelve limpio';
END $$;
\ir ../migrations/004_rpc.sql

\ir correr.sql
