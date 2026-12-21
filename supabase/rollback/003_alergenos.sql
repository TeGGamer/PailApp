-- Rollback de 003_alergenos.sql. Se corre después del rollback 004.
-- Borra datos: solo en el proyecto de pruebas. Estado: NO EJECUTADO.

BEGIN;

DROP VIEW  IF EXISTS public.bache_alergenos_efectivos;
DROP TABLE IF EXISTS public.bache_alergeno_correcciones CASCADE;

DROP TRIGGER IF EXISTS baches_trazas ON public.baches;
DROP TRIGGER IF EXISTS bache_insumos_alergenos ON public.bache_insumos;
DROP TRIGGER IF EXISTS insumos_propios_alergenos ON public.insumos_propios;

DROP TABLE IF EXISTS public.alergenos CASCADE;

DROP FUNCTION IF EXISTS interno.correcciones_al_insertar();
DROP FUNCTION IF EXISTS interno.baches_validar_trazas();
DROP FUNCTION IF EXISTS interno.lineas_validar_alergenos();
DROP FUNCTION IF EXISTS interno.insumos_validar_alergenos();
DROP FUNCTION IF EXISTS interno.codigos_validos(text[], text[], boolean);
DROP FUNCTION IF EXISTS interno.alergenos_catalogo_guarda();

COMMIT;
