-- Pruebas 04 · alérgenos: forma (CHECK), códigos retirados (E-023 E), correcciones que solo
-- se agregan con sus roles (guarda 2) y la vista efectiva.
BEGIN;
\ir 00_ayudas.sql

-- 1. Catálogo: 12 códigos, 9 visibles, solo lectura para los clientes.
SELECT pruebas.igual('12 códigos iniciales', (SELECT count(*) FROM public.alergenos), 12::bigint);
SELECT pruebas.igual('9 visibles', (SELECT count(*) FROM public.alergenos WHERE mostrar_en_vitrina), 9::bigint);
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('el cliente no escribe el catálogo', $q$
  INSERT INTO public.alergenos VALUES ('mostaza', 'Mostaza', false, true)
$q$, 'permission denied');

-- 2. Forma: con_alergenos ⇔ códigos; otros ⇔ detalle; sin repetidos.
SELECT pruebas.falla('con_alergenos sin códigos', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, alergenos_estado)
  SELECT cerv_a, 'x1', 'libre', 'X', 'kg', 'COP', 'con_alergenos' FROM pruebas.ids
$q$, 'insumos_propios_alergenos_ok');
SELECT pruebas.falla('otros sin detalle', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, alergenos_estado, alergenos)
  SELECT cerv_a, 'x2', 'libre', 'X', 'kg', 'COP', 'con_alergenos', '{otros}' FROM pruebas.ids
$q$, 'insumos_propios_alergenos_ok');
SELECT pruebas.falla('códigos repetidos', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, alergenos_estado, alergenos)
  SELECT cerv_a, 'x3', 'libre', 'X', 'kg', 'COP', 'con_alergenos', '{mani,mani}' FROM pruebas.ids
$q$, 'insumos_propios_alergenos_ok');
SELECT pruebas.falla('código desconocido', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, alergenos_estado, alergenos)
  SELECT cerv_a, 'x4', 'libre', 'X', 'kg', 'COP', 'con_alergenos', '{kryptonita}' FROM pruebas.ids
$q$, 'desconocido');

-- Datos: un insumo con sésamo, antes de retirarlo.
INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, alergenos_estado, alergenos)
SELECT cerv_a, 'ins-tahini', 'libre', 'Tahini', 'kg', 'COP', 'con_alergenos', '{sesamo}' FROM pruebas.ids;
INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, alergenos_estado)
SELECT cerv_a, 'ins-cacao', 'libre', 'Cacao', 'kg', 'COP', 'sin_alergenos' FROM pruebas.ids;

-- 3. Código retirado (E-023 E).
RESET ROLE;
UPDATE public.alergenos SET activo = false WHERE codigo = 'sesamo';
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.pasa('editar un insumo que conserva un código retirado', $q$
  UPDATE public.insumos_propios SET nombre = 'Tahini tostado', alergenos = '{sesamo}' WHERE local_id = 'ins-tahini'
$q$);
SELECT pruebas.falla('agregar un código retirado', $q$
  UPDATE public.insumos_propios SET alergenos_estado = 'con_alergenos', alergenos = '{sesamo}' WHERE local_id = 'ins-cacao'
$q$, 'retirado');
SELECT pruebas.pasa('copiar al bache un código retirado', $q$
  SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
    pruebas.bache_json('al-1', '2026-07-01'),
    '[{"tipo":"libre","customIngredientLocalId":"ins-tahini","nombre":"Tahini","cantidad":1,
       "unidad":"kg","etapa":"maduracion",
       "alergenos":{"estado":"con_alergenos","codigos":["sesamo"],"detalleOtros":null}},
      {"tipo":"fermentable","insumoCatalogoId":"pale-ale","nombre":"Pale Ale","cantidad":5,
       "unidad":"kg","uso":"macerado","etapa":"macerado",
       "alergenos":{"estado":"con_alergenos","codigos":["gluten"],"detalleOtros":null}},
      {"tipo":"adicion","nombre":"Clarificante","cantidad":5,"unidad":"g","etapa":"hervor"}]'::jsonb)
$q$);

-- Cerrar el bache para poder corregir.
SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'al-1'),
  gen_random_uuid(), 20000, 0, '[{"tipo":"barril","volumenMl":20000,"cantidad":1}]'::jsonb);
UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'al-1';

-- 4. Vista efectiva antes de corregir: el clarificante quedó sin revisar.
SELECT pruebas.igual('códigos efectivos', (SELECT codigos FROM public.bache_alergenos_efectivos), '{gluten,sesamo}'::text[]);
SELECT pruebas.igual('visibles', (SELECT codigos_visibles FROM public.bache_alergenos_efectivos), '{gluten}'::text[]);
SELECT pruebas.igual('sin revisar', (SELECT alergenos_revisados FROM public.bache_alergenos_efectivos), false);
SELECT pruebas.igual('hay ocultos (sésamo)', (SELECT tiene_alergenos_ocultos FROM public.bache_alergenos_efectivos), true);

-- 5. Correcciones: roles (Deivis, 21-dic).
SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');           -- cervecero
SELECT pruebas.falla('cervecero no quita', $q$
  SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'quitar', 'gluten', NULL,
    'no lleva cebada')
$q$, 'solo un owner');
SELECT pruebas.falla('cervecero no quita ni por INSERT directo', $q$
  INSERT INTO public.bache_alergeno_correcciones (brewery_id, batch_id, operacion_id, accion, codigo, motivo)
  SELECT brewery_id, id, gen_random_uuid(), 'quitar', 'gluten', 'no lleva cebada' FROM public.baches WHERE local_id = 'al-1'
$q$, 'row-level security');
SELECT pruebas.pasa('cervecero agrega', $q$
  SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-1'), '55555555-5555-4555-8555-555555555555',
    'agregar', 'mani', NULL, 'el cacao venía con maní')
$q$);
SELECT pruebas.igual('operacion_id repetido no duplica',
  public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-1'), '55555555-5555-4555-8555-555555555555',
    'agregar', 'mani', NULL, 'el cacao venía con maní') ->> 'estado', 'existente');

SELECT pruebas.como('00000000-0000-4000-a000-00000000001e');           -- lectura
SELECT pruebas.falla('lectura no corrige', $q$
  SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'agregar', 'huevo', NULL, 'por las dudas')
$q$, 'sin permiso');

SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');           -- owner
SELECT pruebas.falla('motivo de 4 caracteres', $q$
  SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'agregar', 'huevo', NULL, 'ups.')
$q$, 'motivo');
SELECT pruebas.falla('otros sin detalle', $q$
  SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'agregar', 'otros', NULL, 'falta el detalle')
$q$, 'correcciones_detalle');
SELECT pruebas.falla('agregar un código retirado', $q$
  SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'agregar', 'sesamo', NULL, 'repetir sésamo')
$q$, 'retirado');

-- Agregar, quitar y volver a agregar maní: gana la última.
SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
  (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'quitar', 'mani', NULL, 'era otro lote de cacao');
SELECT pruebas.igual('maní quitado', (SELECT 'mani' = ANY (codigos) FROM public.bache_alergenos_efectivos), false);
SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
  (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'agregar', 'mani', NULL, 'sí era ese lote');
SELECT pruebas.igual('maní de vuelta', (SELECT 'mani' = ANY (codigos) FROM public.bache_alergenos_efectivos), true);

-- PENDIENTE DEIVIS a: confirmar_revision solo owner.
SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
  (SELECT id FROM public.baches WHERE local_id = 'al-1'), gen_random_uuid(), 'confirmar_revision', NULL, NULL,
  'el clarificante es sílice, sin alérgenos');
SELECT pruebas.igual('revisado tras confirmar', (SELECT alergenos_revisados FROM public.bache_alergenos_efectivos), true);

-- 6. Solo se agrega: UPDATE, DELETE y TRUNCATE rechazados, también como postgres.
SELECT pruebas.falla('UPDATE de una corrección', $q$ UPDATE public.bache_alergeno_correcciones SET motivo = 'otro motivo' $q$,
                     'permission denied');
SELECT pruebas.falla('DELETE de una corrección', $q$ DELETE FROM public.bache_alergeno_correcciones $q$, 'permission denied');
RESET ROLE;
SELECT pruebas.falla('UPDATE como postgres', $q$ UPDATE public.bache_alergeno_correcciones SET motivo = 'otro motivo' $q$,
                     'solo admite agregar');
SELECT pruebas.falla('DELETE como postgres', $q$ DELETE FROM public.bache_alergeno_correcciones $q$, 'solo admite agregar');
SELECT pruebas.falla('TRUNCATE', $q$ TRUNCATE public.bache_alergeno_correcciones $q$, 'solo admite agregar');

-- 7. Correcciones solo en baches cerrados.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('al-2', '2026-06-01'), '[]'::jsonb);
SELECT pruebas.falla('corrección en bache abierto', $q$
  SELECT public.corregir_alergenos_bache((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'al-2'), gen_random_uuid(), 'agregar', 'huevo', NULL, 'lleva merengue')
$q$, 'baches cerrados');

-- 8. Trazas: códigos del catálogo.
SELECT pruebas.falla('traza desconocida', $q$
  UPDATE public.baches SET trazas = '{kryptonita}' WHERE local_id = 'al-2'
$q$, 'desconocido');

ROLLBACK;
