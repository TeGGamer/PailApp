-- Rollback de 004_rpc.sql. Es el primero que se corre (orden: 004, 003, 002, 001).
-- No borra datos. Estado: NO EJECUTADO.

BEGIN;

DROP FUNCTION IF EXISTS public.corregir_alergenos_bache(uuid, uuid, uuid, text, text, text, text);
DROP FUNCTION IF EXISTS public.buscar_memoria_sensorial(uuid, text, integer);
DROP FUNCTION IF EXISTS public.historial_uso_insumo(uuid, text, uuid, text, date, date);
DROP FUNCTION IF EXISTS public.consultar_bache_exacto(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.corregir_envasado(uuid, uuid, uuid, uuid[], jsonb, boolean);
DROP FUNCTION IF EXISTS public.cerrar_envasado(uuid, uuid, uuid, integer, integer, jsonb, boolean);
DROP FUNCTION IF EXISTS public.registrar_bache(uuid, uuid, jsonb, jsonb, boolean);
DROP FUNCTION IF EXISTS public.buscar_baches_parecidos(uuid, uuid, text, date, integer);
DROP FUNCTION IF EXISTS public.crear_cerveceria(text, text, text, text, text, text);

DROP FUNCTION IF EXISTS interno.purgar_cervecerias_archivadas();
DROP FUNCTION IF EXISTS interno.ml_envase_nuevo(jsonb);
DROP FUNCTION IF EXISTS interno.resultado_envasado(integer, bigint, integer, numeric, boolean, text[]);
DROP FUNCTION IF EXISTS interno.exigir_escritura(uuid, text[]);
DROP FUNCTION IF EXISTS interno.operacion_hija(uuid, text);
DROP FUNCTION IF EXISTS interno.texto_arr(jsonb);

COMMIT;
