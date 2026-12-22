-- Pruebas 02 · bache cerrado inmutable, R1 (operacion_id y alta repetida), consecutivo y
-- duplicados de negocio (R2).
BEGIN;
\ir 00_ayudas.sql

SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');

-- 1. Alta repetida (R1): el mismo local_id devuelve el existente, sin duplicar.
SELECT pruebas.igual('primer registro',
  public.registrar_bache((SELECT cerv_a FROM pruebas.ids), '11111111-1111-4111-8111-111111111111',
                         pruebas.bache_json('b-1'), '[]'::jsonb) ->> 'estado', 'registrado');
SELECT pruebas.igual('reintento del mismo alta',
  public.registrar_bache((SELECT cerv_a FROM pruebas.ids), '11111111-1111-4111-8111-111111111111',
                         pruebas.bache_json('b-1'), '[]'::jsonb) ->> 'estado', 'existente');
SELECT pruebas.igual('una sola fila', (SELECT count(*) FROM public.baches WHERE local_id = 'b-1'), 1::bigint);

-- 2. Consecutivo: lo asigna el servidor, en orden de llegada, por año.
SELECT pruebas.igual('número 1 de 2026', (SELECT codigo FROM public.baches WHERE local_id = 'b-1'), '2026-001');

-- 3. Duplicado de negocio (R2): misma receta, ±1 día, ±10 % de litros.
SELECT pruebas.igual('posible duplicado',
  public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                         pruebas.bache_json('b-2', '2026-12-02', 21000), '[]'::jsonb) ->> 'estado',
  'posible_duplicado');
SELECT pruebas.igual('«Es otro» lo registra y lo audita',
  (public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                          pruebas.bache_json('b-2', '2026-12-02', 21000), '[]'::jsonb, true)
     -> 'bache' ->> 'codigo'), '2026-002');
SELECT pruebas.igual('confirmado_distinto_de guarda el candidato',
  (SELECT cardinality(confirmado_distinto_de) FROM public.baches WHERE local_id = 'b-2'), 1);

-- 4. El consecutivo no baja.
SELECT pruebas.falla('el consecutivo no baja', $q$
  UPDATE public.bache_consecutivos SET ultimo_numero = 0
   WHERE brewery_id = (SELECT cerv_a FROM pruebas.ids) AND anio = 2026
$q$, 'solo sube');

-- 5. version y updated_at los pone el servidor.
UPDATE public.baches SET notas_proceso = 'hervor de 60 min' WHERE local_id = 'b-1';
SELECT pruebas.igual('version sube', (SELECT version FROM public.baches WHERE local_id = 'b-1'), 2);
SELECT pruebas.falla('autoría no se cambia', $q$
  UPDATE public.baches SET creado_por_nombre = 'Otro' WHERE local_id = 'b-1'
$q$, 'permission denied');

-- 6. Cerrar: empacar con cerrar_envasado y pasar a cerrado.
SELECT pruebas.igual('envasado ok',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids),
                          (SELECT id FROM public.baches WHERE local_id = 'b-1'),
                          '22222222-2222-4222-8222-222222222222', 20000, 500,
                          '[{"tipo":"barril","volumenMl":19500,"unidadEnCaja":null,
                             "unidadesPorCaja":null,"cantidad":1}]'::jsonb) ->> 'ok')::boolean, true);
SELECT pruebas.pasa('cerrar el bache', $q$
  UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'b-1'
$q$);

-- 7. Bache cerrado (2a): solo cambian notas_cata y deleted_at.
SELECT pruebas.falla('cerrado: no cambia la OG', $q$
  UPDATE public.baches SET og_real = 1.070 WHERE local_id = 'b-1'
$q$, 'bache cerrado');
SELECT pruebas.falla('cerrado: no vuelve atrás', $q$
  UPDATE public.baches SET estado = 'empacado' WHERE local_id = 'b-1'
$q$, 'bache cerrado');
SELECT pruebas.falla('cerrado: sus líneas no cambian', $q$
  INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, nombre, cantidad, unidad, etapa)
  SELECT brewery_id, id, 'lupulo', 'Citra', 100, 'g', 'fermentacion' FROM public.baches WHERE local_id = 'b-1'
$q$, 'bache cerrado');
SELECT pruebas.pasa('cerrado: notas de cata sí', $q$
  UPDATE public.baches SET notas_cata = 'cítrica, seca' WHERE local_id = 'b-1'
$q$);
RESET ROLE;
SELECT pruebas.falla('cerrado: no se borra ni como postgres', $q$
  DELETE FROM public.baches WHERE local_id = 'b-1'
$q$, 'no se borra');

-- 8. Reintento de cerrar_envasado con el mismo operacion_id: no duplica envases.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.igual('reintento de envasado ya aplicado',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids),
                          (SELECT id FROM public.baches WHERE local_id = 'b-1'),
                          '22222222-2222-4222-8222-222222222222', 20000, 500,
                          '[{"tipo":"barril","volumenMl":19500,"cantidad":1}]'::jsonb) ->> 'yaAplicado')::boolean,
  true);
SELECT pruebas.igual('un solo envase', (SELECT count(*) FROM public.bache_envases), 1::bigint);

-- 9. Un bache con libres no tiene el costo completo (respuesta c).
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('b-3', '2026-10-01', 40000, 'Pastry Stout'), '[]'::jsonb);
INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
SELECT cerv_a, 'ins-donas', 'libre', 'Donas', 'unidad', 'COP' FROM pruebas.ids;
INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, custom_ingredient_id, nombre, cantidad, unidad, etapa)
SELECT b.brewery_id, b.id, 'libre', ip.id, 'Donas', 24, 'unidad', 'maduracion'
  FROM public.baches b, public.insumos_propios ip WHERE b.local_id = 'b-3' AND ip.local_id = 'ins-donas';
SELECT pruebas.igual('libre => costo incompleto',
  (SELECT costo_completo FROM public.baches WHERE local_id = 'b-3'), false);
SELECT pruebas.falla('un libre exige su insumo', $q$
  INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, nombre, cantidad, unidad, etapa)
  SELECT brewery_id, id, 'libre', 'Sin insumo', 1, 'kg', 'hervor' FROM public.baches WHERE local_id = 'b-3'
$q$, 'nace de un insumo propio');

-- 9b. Pasar a libre pide insumo, igual que nacer libre. Una que ya es libre puede quedarse sin él.
INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, nombre, cantidad, unidad, etapa)
SELECT brewery_id, id, 'adicion', 'Panela', 1, 'kg', 'hervor' FROM public.baches WHERE local_id = 'b-3';
SELECT pruebas.falla('pasar a libre sin insumo', $q$
  UPDATE public.bache_insumos SET tipo = 'libre' WHERE nombre = 'Panela'
$q$, 'nace de un insumo propio');
SELECT pruebas.pasa('pasar a libre con insumo', $q$
  UPDATE public.bache_insumos
     SET tipo = 'libre', custom_ingredient_id = (SELECT id FROM public.insumos_propios WHERE local_id = 'ins-donas')
   WHERE nombre = 'Panela'
$q$);
SELECT pruebas.pasa('una libre se queda sin insumo y se sigue editando', $q$
  UPDATE public.bache_insumos SET custom_ingredient_id = NULL, cantidad = 2 WHERE nombre = 'Panela'
$q$);

-- 10. Estilo propio nunca sobre `sin-estilo` (respuesta b).
SELECT pruebas.falla('estilo propio sobre sin-estilo', $q$
  UPDATE public.baches SET estilo_id = 'sin-estilo', estilo_propio_nombre = 'De la casa' WHERE local_id = 'b-3'
$q$, 'baches_estilo_propio_base');

-- 11. E-026 S4: el código lleva al menos 3 cifras y no recorta. El consecutivo se adelanta
--     como postgres (solo sube).
RESET ROLE;
UPDATE public.bache_consecutivos SET ultimo_numero = 6
 WHERE brewery_id = (SELECT cerv_a FROM pruebas.ids) AND anio = 2026;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('b-7', '2026-02-01', 70000), '[]'::jsonb);
SELECT pruebas.igual('código del bache 7',
  (SELECT codigo FROM public.baches WHERE local_id = 'b-7'), '2026-007');
RESET ROLE;
UPDATE public.bache_consecutivos SET ultimo_numero = 998
 WHERE brewery_id = (SELECT cerv_a FROM pruebas.ids) AND anio = 2026;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('b-999', '2026-03-01', 70000), '[]'::jsonb);
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('b-1000', '2026-04-01', 70000), '[]'::jsonb);
SELECT pruebas.igual('código del bache 999',
  (SELECT codigo FROM public.baches WHERE local_id = 'b-999'), '2026-999');
SELECT pruebas.igual('código del bache 1000',
  (SELECT codigo FROM public.baches WHERE local_id = 'b-1000'), '2026-1000');

-- 12. E-026 L1: cada línea guarda en qué unidad está su costo, sin convertir nada.
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('b-costo', '2026-05-01', 70000),
  '[{"tipo":"lupulo","nombre":"Citra","cantidad":55,"unidad":"g","etapa":"hervor",
     "costoUnitario":"165000","unidadCosto":"kg"},
    {"tipo":"sal","nombre":"Gypsum","cantidad":4,"unidad":"g","etapa":"macerado",
     "costoUnitario":null,"unidadCosto":null}]'::jsonb);
SELECT pruebas.igual('lúpulo en g con costo por kg',
  (SELECT concat_ws('/', i.unidad, i.unidad_costo, i.costo_unitario::integer)
     FROM public.bache_insumos i JOIN public.baches b ON b.id = i.batch_id
    WHERE b.local_id = 'b-costo' AND i.nombre = 'Citra'), 'g/kg/165000');
SELECT pruebas.igual('sin costo no hay unidad de costo',
  (SELECT count(*) FROM public.bache_insumos i JOIN public.baches b ON b.id = i.batch_id
    WHERE b.local_id = 'b-costo' AND i.costo_unitario IS NULL AND i.unidad_costo IS NULL), 1::bigint);
SELECT pruebas.falla('registrar_bache: costo sin unidad', $q$
  SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                                pruebas.bache_json('b-sin-unidad', '2026-07-01', 70000),
    '[{"tipo":"lupulo","nombre":"Citra","cantidad":55,"unidad":"g","etapa":"hervor",
       "costoUnitario":"165000"}]'::jsonb)
$q$, 'bache_insumos_costo_con_unidad');
SELECT pruebas.falla('unidad de costo sin costo', $q$
  UPDATE public.bache_insumos SET unidad_costo = 'kg' WHERE nombre = 'Gypsum'
$q$, 'bache_insumos_costo_con_unidad');
SELECT pruebas.falla('costo sin unidad de costo', $q$
  UPDATE public.bache_insumos SET costo_unitario = 10 WHERE nombre = 'Gypsum'
$q$, 'bache_insumos_costo_con_unidad');
SELECT pruebas.falla('unidad de costo desconocida', $q$
  UPDATE public.bache_insumos SET unidad_costo = 'libra' WHERE nombre = 'Citra'
$q$, 'bache_insumos_unidad_costo_check');
-- El cliente puede escribir la columna también fuera de la RPC.
SELECT pruebas.pasa('cambiar costo y unidad', $q$
  UPDATE public.bache_insumos SET costo_unitario = 3, unidad_costo = 'g' WHERE nombre = 'Gypsum'
$q$);
SELECT pruebas.pasa('línea directa con su unidad de costo', $q$
  INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, nombre, cantidad, unidad, etapa,
                                    costo_unitario, unidad_costo)
  SELECT brewery_id, id, 'adicion', 'Clarificante', 1, 'unidad', 'hervor', 500, 'unidad'
    FROM public.baches WHERE local_id = 'b-costo'
$q$);

ROLLBACK;
