-- Rollback de 001_base.sql. Se corre DESPUÉS de los rollback 004, 003 y 002, en ese orden.
-- Borra datos: solo en el proyecto de pruebas (decisión 16/18b).
-- Estado: NO EJECUTADO.

BEGIN;

DROP TABLE IF EXISTS public.bache_insumos       CASCADE;
DROP TABLE IF EXISTS public.baches              CASCADE;
DROP TABLE IF EXISTS public.bache_consecutivos  CASCADE;
DROP TABLE IF EXISTS public.recetas             CASCADE;
DROP TABLE IF EXISTS public.insumos_propios     CASCADE;
DROP TABLE IF EXISTS public.cerveceria_cambios  CASCADE;
DROP TABLE IF EXISTS public.cerveceria_miembros CASCADE;
DROP TABLE IF EXISTS public.cervecerias         CASCADE;

DROP FUNCTION IF EXISTS public.asignar_numero_bache(uuid, integer);
DROP FUNCTION IF EXISTS public.es_miembro(uuid, text[]);

DROP FUNCTION IF EXISTS interno.verificar_dueno_minimo();
DROP FUNCTION IF EXISTS interno.miembros_fundar();
DROP FUNCTION IF EXISTS interno.miembros_candado();
DROP FUNCTION IF EXISTS interno.miembros_guarda();
DROP FUNCTION IF EXISTS interno.cervecerias_guarda();
DROP FUNCTION IF EXISTS interno.baches_costo_completo();
DROP FUNCTION IF EXISTS interno.bache_insumos_sin_candado();
DROP FUNCTION IF EXISTS interno.bache_insumos_libre_costo();
DROP FUNCTION IF EXISTS interno.bache_insumos_guarda();
DROP FUNCTION IF EXISTS interno.baches_al_borrar();
DROP FUNCTION IF EXISTS interno.en_purga(uuid);
DROP FUNCTION IF EXISTS interno.baches_al_actualizar();
DROP FUNCTION IF EXISTS interno.consecutivo_solo_sube();
DROP FUNCTION IF EXISTS interno.cambio_sin_permiso();
DROP FUNCTION IF EXISTS interno.marcar_cambio();
DROP FUNCTION IF EXISTS interno.cambios_guarda();
DROP FUNCTION IF EXISTS interno.baches_al_insertar();
DROP FUNCTION IF EXISTS interno.sync_al_actualizar();
DROP FUNCTION IF EXISTS interno.sync_al_insertar();
DROP FUNCTION IF EXISTS interno.nombre_autor(uuid);
DROP FUNCTION IF EXISTS interno.exigir_miembro(uuid);
DROP FUNCTION IF EXISTS interno.puede_escribir(uuid, text[]);
DROP FUNCTION IF EXISTS interno.alergenos_ok(text, text[], text);
DROP FUNCTION IF EXISTS interno.texto_ok(text, integer);
DROP FUNCTION IF EXISTS interno.normalizar_nombre(text);
DROP FUNCTION IF EXISTS interno.sin_repetidos(text[]);

-- RESTRICT: si quedó algo en `interno`, que falle y se vea.
DROP SCHEMA IF EXISTS interno RESTRICT;

COMMIT;
