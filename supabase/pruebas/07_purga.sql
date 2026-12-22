-- Pruebas 07 · purga de una cervecería archivada sin miembros, a los 30 días (respuesta b de
-- Deivis, 21-dic). La purga es la única vía que borra lo cerrado y lo que solo se agrega.
BEGIN;
\ir 00_ayudas.sql

-- Datos en B, con todo lo que una guarda protege: receta, insumo propio, bache cerrado con una
-- línea libre, envases con reversa, una corrección de alérgenos y un envío a Hola en éxito.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000b1');
INSERT INTO public.recetas (brewery_id, local_id, nombre, estilo_id, volumen_ml, esquema_version, payload)
SELECT cerv_b, 'rec-b', 'Porter de B', 'english-porter', 20000, 1, '{}'::jsonb FROM pruebas.ids;
INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, alergenos_estado)
SELECT cerv_b, 'ins-b-cafe', 'libre', 'Café', 'kg', 'COP', 'sin_alergenos' FROM pruebas.ids;
SELECT public.registrar_bache((SELECT cerv_b FROM pruebas.ids), gen_random_uuid(),
  pruebas.bache_json('pb-1', '2026-05-01') || '{"recipeLocalId":"rec-b"}'::jsonb,
  '[{"tipo":"libre","customIngredientLocalId":"ins-b-cafe","nombre":"Café","cantidad":1,
     "unidad":"kg","etapa":"maduracion"}]'::jsonb);
SELECT public.cerrar_envasado((SELECT cerv_b FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'pb-1'),
  gen_random_uuid(), 20000, 0, '[{"tipo":"barril","volumenMl":20000,"cantidad":1}]'::jsonb);
SELECT public.corregir_envasado((SELECT cerv_b FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'pb-1'),
  gen_random_uuid(), ARRAY(SELECT id FROM public.bache_envases WHERE volumen_ml = 20000),
  '[{"tipo":"barril","volumenMl":10000,"cantidad":2}]'::jsonb);
UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'pb-1';
SELECT public.corregir_alergenos_bache((SELECT cerv_b FROM pruebas.ids),
  (SELECT id FROM public.baches WHERE local_id = 'pb-1'), gen_random_uuid(), 'agregar', 'leche', NULL,
  'el café venía con leche');
INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta)
SELECT brewery_id, id, gen_random_uuid(), 'produccion', 'barril-10000ml', 'item-1', 'negocio-1', 'seccion-1', 2
  FROM public.baches WHERE local_id = 'pb-1';

-- Los diferidos de b1 se comprueban con b1 todavía miembro: desde PostgreSQL 18 corren con el rol
-- que escribió, y después de borrar su cuenta ya no vería sus propios baches.
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;

-- El único dueño se queda solo y borra su cuenta: B queda archivada (política H).
DELETE FROM public.cerveceria_miembros
 WHERE user_id = '00000000-0000-4000-a000-0000000000ab' AND brewery_id = (SELECT cerv_b FROM pruebas.ids);
RESET ROLE;
UPDATE public.envios_hola SET estado = 'enviando', intentos = 1;
UPDATE public.envios_hola SET estado = 'exito';
DELETE FROM auth.users WHERE id = '00000000-0000-4000-a000-0000000000b1';
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SELECT pruebas.igual('B archivada', (SELECT archivada_en IS NOT NULL FROM public.cervecerias WHERE local_id = 'cerv-b'), true);

-- 1. Antes de los 30 días no se purga, y las guardas siguen firmes.
SELECT pruebas.igual('recién archivada: no se purga', interno.purgar_cervecerias_archivadas(), 0);
SELECT pruebas.falla('antes de 30 días, un envase no se borra', $q$
  DELETE FROM public.bache_envases WHERE brewery_id = (SELECT cerv_b FROM pruebas.ids)
$q$, 'solo admite agregar');
SELECT pruebas.falla('antes de 30 días, un bache cerrado no se borra', $q$
  DELETE FROM public.baches WHERE local_id = 'pb-1'
$q$, 'no se borra|solo admite agregar');

-- Envejecer el archivo 31 días. El trigger de cervecerías no deja cambiar archivada_en, así que
-- se apaga solo para esta sentencia (y todo se deshace con el ROLLBACK).
ALTER TABLE public.cervecerias DISABLE TRIGGER cervecerias_guarda;
UPDATE public.cervecerias SET archivada_en = now() - interval '31 days' WHERE local_id = 'cerv-b';
ALTER TABLE public.cervecerias ENABLE TRIGGER cervecerias_guarda;

-- 2. authenticated no ejecuta la purga.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('authenticated no purga', $q$ SELECT interno.purgar_cervecerias_archivadas() $q$,
                     'permission denied');
RESET ROLE;

-- 3. A los 30 días se purga B entera, y A queda intacta.
SELECT pruebas.igual('una cervecería purgada', interno.purgar_cervecerias_archivadas(), 1);
SELECT pruebas.igual('B ya no existe',
  (SELECT count(*) FROM public.cervecerias WHERE id = (SELECT cerv_b FROM pruebas.ids)), 0::bigint);
SELECT pruebas.igual('nada de B queda en ninguna tabla',
  (SELECT (SELECT count(*) FROM public.baches                      WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.bache_insumos               WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.bache_envases               WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.envios_hola                 WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.bache_alergeno_correcciones WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.recetas                     WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.insumos_propios             WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.bache_consecutivos          WHERE brewery_id = i.cerv_b)
        + (SELECT count(*) FROM public.cerveceria_cambios          WHERE brewery_id = i.cerv_b)
     FROM pruebas.ids i), 0::bigint);
SELECT pruebas.igual('A sigue', (SELECT count(*) FROM public.cervecerias WHERE local_id = 'cerv-a'), 1::bigint);
SELECT pruebas.igual('una segunda pasada no purga nada', interno.purgar_cervecerias_archivadas(), 0);

ROLLBACK;
