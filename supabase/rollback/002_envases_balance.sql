-- Rollback de 002_envases_balance.sql. Se corre después de los rollback 004 y 003.
-- Borra datos: solo en el proyecto de pruebas. Estado: NO EJECUTADO.

BEGIN;

DROP TRIGGER IF EXISTS baches_borrar_con_hola ON public.baches;
DROP TRIGGER IF EXISTS baches_balance ON public.baches;

DROP VIEW  IF EXISTS public.bache_envases_neto;
DROP TABLE IF EXISTS public.envios_hola   CASCADE;
DROP TABLE IF EXISTS public.bache_envases CASCADE;

DROP FUNCTION IF EXISTS interno.baches_borrar_con_hola();
DROP FUNCTION IF EXISTS interno.envios_al_actualizar();
DROP FUNCTION IF EXISTS interno.envios_al_insertar();
DROP FUNCTION IF EXISTS interno.envios_candado();
DROP FUNCTION IF EXISTS interno.balance_trigger();
DROP FUNCTION IF EXISTS interno.verificar_balance(uuid, uuid, boolean);
DROP FUNCTION IF EXISTS interno.solo_agregar();
DROP FUNCTION IF EXISTS interno.envases_al_insertar();
DROP FUNCTION IF EXISTS interno.ml_envase(text, integer, integer, integer);

COMMIT;
