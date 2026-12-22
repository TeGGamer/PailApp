-- Pruebas 01 · aislamiento entre cervecerías (guarda 1, criterios 2, 3 y 12).
-- Correr con psql en el proyecto de pruebas: \ir 01_aislamiento.sql (ver README).
BEGIN;
\ir 00_ayudas.sql

-- Datos: un insumo propio en B y un bache en A.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000b1');
INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
SELECT cerv_b, 'ins-b-cacao', 'libre', 'Cacao de B', 'kg', 'COP' FROM pruebas.ids;

SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('bache-a-1'), '[]'::jsonb);

-- 1. Un insumo de otra cervecería no entra en una línea (FK compuesta), aunque ab sea
--    miembro de las dos.
SELECT pruebas.falla('insumo de otra cervecería por INSERT directo', $q$
  INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, custom_ingredient_id, nombre,
                                    cantidad, unidad, etapa)
  SELECT b.brewery_id, b.id, 'libre', ip.id, 'Cacao', 1, 'kg', 'maduracion'
    FROM public.baches b, public.insumos_propios ip
   WHERE b.local_id = 'bache-a-1' AND ip.local_id = 'ins-b-cacao'
$q$, 'bache_insumos_insumo_fk');

-- 2. Por la RPC, el local_id se resuelve solo dentro de la cervecería.
SELECT pruebas.falla('insumo de otra cervecería por registrar_bache', $q$
  SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
    pruebas.bache_json('bache-a-2', '2026-11-01'),
    '[{"tipo":"libre","customIngredientLocalId":"ins-b-cacao","nombre":"Cacao","cantidad":1,
       "unidad":"kg","etapa":"maduracion"}]'::jsonb)
$q$, 'no existe en esta cervecería');

-- 3. brewery_id no se cambia por UPDATE (ab es miembro de A y de B).
SELECT pruebas.falla('UPDATE de brewery_id', $q$
  UPDATE public.baches SET brewery_id = (SELECT cerv_b FROM pruebas.ids) WHERE local_id = 'bache-a-1'
$q$, 'permission denied');

-- 4. Insertar con el brewery_id de otra cervecería: lo frena la RLS.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('INSERT en cervecería ajena', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
  SELECT cerv_b, 'ins-x', 'libre', 'Intruso', 'kg', 'COP' FROM pruebas.ids
$q$, 'row-level security');

-- 5. El rol lectura no escribe.
SELECT pruebas.como('00000000-0000-4000-a000-00000000001e');
SELECT pruebas.falla('lectura no escribe', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
  SELECT cerv_a, 'ins-lec', 'libre', 'No', 'kg', 'COP' FROM pruebas.ids
$q$, 'row-level security');

-- 6. Cada uno ve solo lo suyo, también por las vistas (security_invoker).
SELECT pruebas.como('00000000-0000-4000-a000-0000000000b1');
SELECT pruebas.igual('B no ve baches de A', (SELECT count(*) FROM public.baches), 0::bigint);
SELECT pruebas.igual('B no ve alérgenos efectivos de A',
                     (SELECT count(*) FROM public.bache_alergenos_efectivos), 0::bigint);
SELECT pruebas.igual('B no ve envases netos de A',
                     (SELECT count(*) FROM public.bache_envases_neto), 0::bigint);
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.igual('A ve su bache en la vista de alérgenos',
                     (SELECT count(*) FROM public.bache_alergenos_efectivos), 1::bigint);
SELECT pruebas.igual('A no ve el insumo de B', (SELECT count(*) FROM public.insumos_propios), 0::bigint);

-- 7. El cliente no elige id ni version.
SELECT pruebas.falla('el cliente no fija version', $q$
  UPDATE public.baches SET version = 99 WHERE local_id = 'bache-a-1'
$q$, 'permission denied');

-- 8. anon no ejecuta RPC ni lee tablas.
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pruebas.falla('anon no ejecuta RPC', $q$
  SELECT public.registrar_bache(gen_random_uuid(), gen_random_uuid(), '{}'::jsonb, '[]'::jsonb)
$q$, 'permission denied');
SELECT pruebas.falla('anon no lee baches', $q$ SELECT count(*) FROM public.baches $q$, 'permission denied');
RESET ROLE;

-- 9. Solo es_miembro es SECURITY DEFINER en public; en interno solo la función de trigger H.
SELECT pruebas.igual('DEFINER en public',
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef), 'es_miembro');
SELECT pruebas.igual('DEFINER en interno (excepción aprobada)',
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p
    WHERE p.pronamespace = 'interno'::regnamespace AND p.prosecdef), 'verificar_dueno_minimo');

SELECT pruebas.igual('anon sin USAGE en interno', has_schema_privilege('anon', 'interno', 'USAGE'), false);
SELECT pruebas.igual('nadie ejecuta la DEFINER de H',
  has_function_privilege('authenticated', 'interno.verificar_dueno_minimo()', 'EXECUTE'), false);

-- 10. Las vistas son security_invoker.
SELECT pruebas.igual('vistas security_invoker',
  (SELECT count(*) FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'v'
      AND c.relname IN ('bache_envases_neto', 'bache_alergenos_efectivos')
      AND c.reloptions @> ARRAY['security_invoker=true']), 2::bigint);

-- 11. RLS activa en las 11 tablas de TABLAS_OLA_1 y en la del contador.
SELECT pruebas.igual('RLS en todas las tablas',
  (SELECT count(*) FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity
      AND c.relname IN ('cervecerias', 'cerveceria_miembros', 'alergenos', 'insumos_propios',
                        'recetas', 'baches', 'bache_insumos', 'bache_envases',
                        'bache_consecutivos', 'envios_hola', 'bache_alergeno_correcciones', 'cerveceria_cambios')), 12::bigint);

ROLLBACK;
