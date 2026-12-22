-- Pruebas 03 · envasado (balance en ml, merma negativa, umbral), envases que solo se agregan,
-- reversa exacta y «no borrar con neto ≠ 0 enviado a Hola».
BEGIN;
\ir 00_ayudas.sql

SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-1', '2026-09-01', 100000), '[]'::jsonb);
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-2', '2026-08-01', 100000), '[]'::jsonb);

-- 1. Merma negativa: se bloquea y no escribe nada (100 L, se envasan 101 L).
SELECT pruebas.igual('merma negativa bloquea',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-1'),
     gen_random_uuid(), 100000, 0,
     '[{"tipo":"barril","volumenMl":50500,"cantidad":2}]'::jsonb) ->> 'ok')::boolean, false);
SELECT pruebas.igual('nada escrito tras el bloqueo', (SELECT count(*) FROM public.bache_envases), 0::bigint);

-- 2. Umbral sin confirmar (merma 20 % > 10 %): pide confirmación y no escribe.
SELECT pruebas.igual('umbral pide confirmación',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-1'),
     gen_random_uuid(), 100000, 10000,
     '[{"tipo":"barril","volumenMl":20000,"cantidad":4}]'::jsonb) ->> 'requiereConfirmacion')::boolean, true);
SELECT pruebas.igual('sigue sin envases', (SELECT count(*) FROM public.bache_envases), 0::bigint);
SELECT pruebas.igual('ni el bloqueo ni la falta de confirmación cambian el estado',
  (SELECT estado FROM public.baches WHERE local_id = 'e-1'), 'fermentando');

-- 3. Con confirmación: escribe y firma el servidor (criterio 11).
SELECT pruebas.igual('umbral confirmado',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-1'),
     '33333333-3333-4333-8333-333333333333', 100000, 10000,
     '[{"tipo":"barril","volumenMl":20000,"cantidad":3},
       {"tipo":"caja","volumenMl":330,"unidadEnCaja":"botella","unidadesPorCaja":24,"cantidad":2}]'::jsonb,
     true) ->> 'ok')::boolean, true);
SELECT pruebas.igual('merma calculada por el servidor (100000 - 10000 - 60000 - 15840)',
  (SELECT merma_envasado_ml FROM public.baches WHERE local_id = 'e-1'), 14160);
SELECT pruebas.igual('firma la confirmación quien llama',
  (SELECT merma_confirmada_por FROM public.baches WHERE local_id = 'e-1'),
  '00000000-0000-4000-a000-0000000000a1'::uuid);
SELECT pruebas.igual('repetir la operación devuelve yaAplicado',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-1'),
     '33333333-3333-4333-8333-333333333333', 100000, 10000,
     '[{"tipo":"barril","volumenMl":20000,"cantidad":3}]'::jsonb, true) ->> 'yaAplicado')::boolean, true);
SELECT pruebas.igual('neto de botellas de 330 ml',
  (SELECT unidades FROM public.bache_envases_neto n JOIN public.baches b ON b.id = n.batch_id
    WHERE b.local_id = 'e-1' AND n.tipo_unidad = 'botella' AND n.volumen_ml = 330), 48);

-- 4. El cliente no puede firmar por otro: el servidor reemplaza el valor.
UPDATE public.baches SET merma_confirmada_por = NULL WHERE local_id = 'e-1';
SELECT pruebas.falla('sin confirmación, el balance diferido rechaza', $q$ SET CONSTRAINTS ALL IMMEDIATE $q$,
                     'nadie la confirmó');
UPDATE public.baches SET merma_confirmada_por = '00000000-0000-4000-a000-0000000000b1' WHERE local_id = 'e-1';
SELECT pruebas.igual('la firma es de auth.uid()',
  (SELECT merma_confirmada_por FROM public.baches WHERE local_id = 'e-1'),
  '00000000-0000-4000-a000-0000000000a1'::uuid);

-- 5. Balance: una merma inventada no cuadra.
SELECT pruebas.falla('merma inventada', $q$
  UPDATE public.baches SET merma_envasado_ml = 1 WHERE local_id = 'e-1'
$q$, 'no cuadra el balance');

-- 6. Envases: solo se agregan.
SELECT pruebas.falla('UPDATE de un envase', $q$ UPDATE public.bache_envases SET cantidad = 9 $q$,
                     'permission denied');
SELECT pruebas.falla('DELETE de un envase', $q$ DELETE FROM public.bache_envases $q$, 'permission denied');
RESET ROLE;
SELECT pruebas.falla('UPDATE de un envase como postgres', $q$ UPDATE public.bache_envases SET cantidad = 9 $q$,
                     'solo admite agregar');
-- Sin eventos diferidos pendientes; si no, PostgreSQL rechaza el TRUNCATE antes que el trigger.
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SELECT pruebas.falla('TRUNCATE de envases', $q$ TRUNCATE public.bache_envases CASCADE $q$, 'solo admite agregar');

-- 7. Una reversa copia exactamente la fila que revierte.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('reversa que no copia la fila', $q$
  INSERT INTO public.bache_envases (brewery_id, batch_id, operacion_id, movimiento, revierte_id, tipo, volumen_ml, cantidad)
  SELECT e.brewery_id, e.batch_id, gen_random_uuid(), 'reversa', e.id, e.tipo, e.volumen_ml, 1
    FROM public.bache_envases e WHERE e.tipo = 'barril' LIMIT 1
$q$, 'copia exactamente');

-- 8. corregir_envasado: un barril de 20 L pasa a 40 botellas de 500 ml. Cuadra igual.
SELECT pruebas.igual('corrección por reversa + alta',
  (public.corregir_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-1'),
     gen_random_uuid(),
     ARRAY(SELECT id FROM public.bache_envases WHERE tipo = 'barril'),
     '[{"tipo":"barril","volumenMl":20000,"cantidad":2},
       {"tipo":"botella","volumenMl":500,"cantidad":40}]'::jsonb,
     true) ->> 'ok')::boolean, true);
SELECT pruebas.igual('merma de envasado sin cambio', (SELECT merma_envasado_ml FROM public.baches WHERE local_id = 'e-1'), 14160);

-- 9. Envío a Hola y borrado: con neto ≠ 0 en Hola no se marca deleted_at.
INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta)
SELECT brewery_id, id, '44444444-4444-4444-8444-444444444444', 'produccion', 'barril-20000ml',
       'item-1', 'negocio-1', 'seccion-1', 2
  FROM public.baches WHERE local_id = 'e-1';
SELECT pruebas.igual('la clave la pone el servidor',
  (SELECT idempotency_key FROM public.envios_hola), 'paila:44444444-4444-4444-8444-444444444444');
SELECT pruebas.falla('el cliente no cambia el estado del envío', $q$
  UPDATE public.envios_hola SET estado = 'exito'
$q$, 'permission denied');
RESET ROLE;                                          -- la Edge Function (Ola 2) usa service_role
UPDATE public.envios_hola SET estado = 'enviando', intentos = 1;
UPDATE public.envios_hola SET estado = 'exito';
SELECT pruebas.falla('exito es final', $q$ UPDATE public.envios_hola SET estado = 'error' $q$, 'no permitida');

SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('no se borra con neto en Hola', $q$
  UPDATE public.baches SET deleted_at = now() WHERE local_id = 'e-1'
$q$, 'reversa completa');

-- La reversa completa (-2) deja el neto en 0 y entonces sí se puede marcar borrado.
INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta)
SELECT brewery_id, id, gen_random_uuid(), 'reversa', 'barril-20000ml', 'item-1', 'negocio-1', 'seccion-1', -2
  FROM public.baches WHERE local_id = 'e-1';
RESET ROLE;
UPDATE public.envios_hola SET estado = 'enviando' WHERE tipo_envio = 'reversa';
UPDATE public.envios_hola SET estado = 'exito' WHERE tipo_envio = 'reversa';
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.igual('la reversa creada en Paila llega a exito sin ser importada',
  (SELECT estado || '/' || importado::text FROM public.envios_hola WHERE tipo_envio = 'reversa'), 'exito/false');
SELECT pruebas.pasa('con neto 0 en Hola se puede borrar', $q$
  UPDATE public.baches SET deleted_at = now() WHERE local_id = 'e-1'
$q$);

-- 10. Un envío dudoso también impide borrar.
SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-2'),
  gen_random_uuid(), 100000, 2000, '[{"tipo":"barril","volumenMl":49000,"cantidad":2}]'::jsonb);
INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta)
SELECT brewery_id, id, gen_random_uuid(), 'produccion', 'barril-49000ml', 'item-2', 'negocio-1', 'seccion-1', 2
  FROM public.baches WHERE local_id = 'e-2';
RESET ROLE;
UPDATE public.envios_hola SET estado = 'enviando' WHERE presentacion_clave = 'barril-49000ml';
UPDATE public.envios_hola SET estado = 'dudosa'   WHERE presentacion_clave = 'barril-49000ml';
SELECT pruebas.falla('de dudosa no se vuelve a enviando', $q$
  UPDATE public.envios_hola SET estado = 'enviando' WHERE presentacion_clave = 'barril-49000ml'
$q$, 'no permitida');
-- Transiciones que usa el Lote C (M2 de lotec-arquitecto.md).
SELECT pruebas.pasa('dudosa -> pendiente («No llegó»)', $q$
  UPDATE public.envios_hola SET estado = 'pendiente' WHERE presentacion_clave = 'barril-49000ml'
$q$);
SELECT pruebas.pasa('enviando -> pendiente (401 o 429)', $q$
  UPDATE public.envios_hola SET estado = 'enviando', intentos = 2 WHERE presentacion_clave = 'barril-49000ml';
  UPDATE public.envios_hola SET estado = 'pendiente' WHERE presentacion_clave = 'barril-49000ml'
$q$);
UPDATE public.envios_hola SET estado = 'enviando', intentos = 3 WHERE presentacion_clave = 'barril-49000ml';
UPDATE public.envios_hola SET estado = 'dudosa'   WHERE presentacion_clave = 'barril-49000ml';
SELECT pruebas.falla('los intentos no bajan', $q$
  UPDATE public.envios_hola SET intentos = 1 WHERE presentacion_clave = 'barril-49000ml'
$q$, 'solo suben');
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('dudosa impide borrar', $q$
  UPDATE public.baches SET deleted_at = now() WHERE local_id = 'e-2'
$q$, 'en curso o dudosos');

-- 11. Importar el registro local del Lote C sin perder el estado (M1, ParamsImportarEnvioHola).
SELECT pruebas.pasa('importar un envío que ya llegó', $q$
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta,
                                  estado, intentos, hola_movimiento_id, ultimo_intento_en)
  SELECT brewery_id, id, '66666666-6666-4666-8666-666666666666', 'produccion', 'botella-330ml',
         'item-3', 'negocio-1', 'seccion-1', 24, 'exito', 1, 'mov-viejo', now() - interval '3 days'
    FROM public.baches WHERE local_id = 'e-2'
$q$);
SELECT pruebas.igual('el importado conserva exito',
  (SELECT estado || '/' || importado::text FROM public.envios_hola
    WHERE operacion_id = '66666666-6666-4666-8666-666666666666'), 'exito/true');
SELECT pruebas.falla('no se importa una reversa en exito', $q$
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta,
                                  estado, intentos, hola_movimiento_id)
  SELECT brewery_id, id, gen_random_uuid(), 'reversa', 'botella-330ml', 'item-3', 'negocio-1',
         'seccion-1', -24, 'exito', 1, 'mov-falso' FROM public.baches WHERE local_id = 'e-2'
$q$, 'reversa no se importa');
SELECT pruebas.falla('ni en pendiente con intentos', $q$
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta,
                                  estado, intentos)
  SELECT brewery_id, id, gen_random_uuid(), 'reversa', 'botella-330ml', 'item-3', 'negocio-1',
         'seccion-1', -24, 'pendiente', 1 FROM public.baches WHERE local_id = 'e-2'
$q$, 'reversa no se importa');
SELECT pruebas.falla('no se importa en curso', $q$
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta, estado, intentos)
  SELECT brewery_id, id, gen_random_uuid(), 'produccion', 'botella-750ml', 'item-4', 'negocio-1',
         'seccion-1', 6, 'enviando', 1 FROM public.baches WHERE local_id = 'e-2'
$q$, 'no se importa en curso');
SELECT pruebas.falla('importado sin intentos', $q$
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta, estado)
  SELECT brewery_id, id, gen_random_uuid(), 'produccion', 'botella-750ml', 'item-4', 'negocio-1',
         'seccion-1', 6, 'dudosa' FROM public.baches WHERE local_id = 'e-2'
$q$, 'al menos un intento');
SELECT pruebas.pasa('un envío nuevo nace limpio aunque el cliente mande error y tiempos', $q$
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta,
                                  ultimo_error, primer_intento_en)
  SELECT brewery_id, id, '77777777-7777-4777-8777-777777777777', 'produccion', 'botella-750ml',
         'item-4', 'negocio-1', 'seccion-1', 6, 'inventado', now() FROM public.baches WHERE local_id = 'e-2'
$q$);
SELECT pruebas.igual('nuevo: sin importar, sin error ni tiempos',
  (SELECT format('%s/%s/%s/%s', estado, importado, ultimo_error IS NULL, primer_intento_en IS NULL)
     FROM public.envios_hola WHERE operacion_id = '77777777-7777-4777-8777-777777777777'),
  'pendiente/f/t/t');

-- 12. Tiempos de intento: los pone el servidor al pasar a enviando (M6).
RESET ROLE;
UPDATE public.envios_hola SET estado = 'enviando', intentos = 1
 WHERE operacion_id = '77777777-7777-4777-8777-777777777777';
SELECT pruebas.igual('primer y último intento puestos',
  (SELECT primer_intento_en IS NOT NULL AND ultimo_intento_en = now() FROM public.envios_hola
    WHERE operacion_id = '77777777-7777-4777-8777-777777777777'), true);
UPDATE public.envios_hola SET primer_intento_en = '2000-01-01'
 WHERE operacion_id = '77777777-7777-4777-8777-777777777777';
SELECT pruebas.igual('nadie escribe los tiempos a mano',
  (SELECT primer_intento_en > '2000-01-02' FROM public.envios_hola
    WHERE operacion_id = '77777777-7777-4777-8777-777777777777'), true);

-- 13. La clave de presentación es la canónica del contrato (M4, clavePresentacion).
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('clave vieja del Lote C rechazada', $q$
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta)
  SELECT brewery_id, id, gen_random_uuid(), 'produccion', 'keg-20l', 'item-5', 'negocio-1', 'seccion-1', 1
    FROM public.baches WHERE local_id = 'e-2'
$q$, 'presentacion_clave');

-- 14. E-026 S1: el umbral se compara sin redondear, en la RPC igual que en el balance.
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-3', '2026-07-01', 100000), '[]'::jsonb);
SELECT pruebas.igual('10,004 % pide confirmación',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-3'),
     gen_random_uuid(), 100000, 0,
     '[{"tipo":"barril","volumenMl":89996,"cantidad":1}]'::jsonb) ->> 'requiereConfirmacion')::boolean, true);
SELECT pruebas.pasa('10,004 % confirmado cierra y el balance pasa', $q$
  SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-3'),
    gen_random_uuid(), 100000, 0, '[{"tipo":"barril","volumenMl":89996,"cantidad":1}]'::jsonb, true)
$q$);
SELECT pruebas.igual('quedó empacado', (SELECT estado FROM public.baches WHERE local_id = 'e-3'), 'empacado');

-- El límite exacto no se confirma.
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-4', '2026-06-01', 100000), '[]'::jsonb);
SELECT pruebas.pasa('10,000 % cierra sin confirmar', $q$
  SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-4'),
    gen_random_uuid(), 100000, 0, '[{"tipo":"barril","volumenMl":90000,"cantidad":1}]'::jsonb)
$q$);
SELECT pruebas.igual('quedó empacado sin firma',
  (SELECT estado = 'empacado' AND merma_confirmada_por IS NULL FROM public.baches WHERE local_id = 'e-4'), true);

-- 15. E-026 S2: de empacado solo se pasa a cerrado, sea owner o cervecero.
SELECT pruebas.falla('owner: empacado no vuelve a fermentando', $q$
  UPDATE public.baches SET estado = 'fermentando' WHERE local_id = 'e-3'
$q$, 'no se reabre');
SELECT pruebas.falla('owner: empacado no vuelve a cocinando', $q$
  UPDATE public.baches SET estado = 'cocinando' WHERE local_id = 'e-3'
$q$, 'no se reabre');
RESET ROLE;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');
SELECT pruebas.falla('cervecero: empacado no vuelve a fermentando', $q$
  UPDATE public.baches SET estado = 'fermentando' WHERE local_id = 'e-3'
$q$, 'no se reabre');
SELECT pruebas.falla('cervecero: empacado no vuelve a cocinando', $q$
  UPDATE public.baches SET estado = 'cocinando' WHERE local_id = 'e-3'
$q$, 'no se reabre');
SELECT pruebas.pasa('empacado puede quedarse empacado', $q$
  UPDATE public.baches SET estado = 'empacado', notas_proceso = 'etiquetado' WHERE local_id = 'e-4'
$q$);
SELECT pruebas.pasa('empacado pasa a cerrado', $q$
  UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'e-4'
$q$);
RESET ROLE;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');

-- 16. E-026 S3: un bache borrado no sale a Hola, aunque el envío ya estuviera pendiente.
INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta)
SELECT brewery_id, id, '88888888-8888-4888-8888-888888888888', 'produccion', 'barril-89996ml',
       'item-6', 'negocio-1', 'seccion-1', 1 FROM public.baches WHERE local_id = 'e-3';
SELECT pruebas.pasa('se borra con el envío pendiente', $q$
  UPDATE public.baches SET deleted_at = now() WHERE local_id = 'e-3'
$q$);
RESET ROLE;                                          -- service_role en la Ola 2
SELECT pruebas.falla('un bache borrado no sale a Hola', $q$
  UPDATE public.envios_hola SET estado = 'enviando', intentos = 1
   WHERE operacion_id = '88888888-8888-4888-8888-888888888888'
$q$, 'está borrado');

-- 17. Parte 1b: un bache sin empacar no admite envases, ni con un INSERT directo.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-5', '2026-05-01', 100000), '[]'::jsonb);
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-6', '2026-04-01', 100000) || '{"estado":"cocinando"}'::jsonb,
                              '[]'::jsonb);
SELECT pruebas.falla('INSERT directo con el bache fermentando', $q$
  INSERT INTO public.bache_envases (brewery_id, batch_id, operacion_id, movimiento, tipo, volumen_ml, cantidad)
  SELECT brewery_id, id, gen_random_uuid(), 'alta', 'barril', 20000, 1 FROM public.baches WHERE local_id = 'e-5'
$q$, 'todavía no está empacado');
SELECT pruebas.falla('INSERT directo con el bache cocinando', $q$
  INSERT INTO public.bache_envases (brewery_id, batch_id, operacion_id, movimiento, tipo, volumen_ml, cantidad)
  SELECT brewery_id, id, gen_random_uuid(), 'alta', 'barril', 20000, 1 FROM public.baches WHERE local_id = 'e-6'
$q$, 'todavía no está empacado');

-- 18. Parte 1b: el umbral se juzga al envasar. e-5 queda con 5 % sin firma y e-6 con 20 %
--     firmado; después el owner baja el umbral a 2 %.
SELECT pruebas.pasa('envasar e-5 con 5 %', $q$
  SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-5'),
    gen_random_uuid(), 100000, 0, '[{"tipo":"barril","volumenMl":95000,"cantidad":1}]'::jsonb)
$q$);
SELECT pruebas.pasa('envasar e-6 con 20 % confirmado', $q$
  SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-6'),
    gen_random_uuid(), 100000, 0, '[{"tipo":"barril","volumenMl":80000,"cantidad":1}]'::jsonb, true)
$q$);
SELECT pruebas.pasa('el owner baja el umbral', $q$
  UPDATE public.cervecerias SET umbral_merma_pct = 2 WHERE id = (SELECT cerv_a FROM pruebas.ids)
$q$);
SELECT pruebas.igual('quedó en 2 %',
  (SELECT umbral_merma_pct = 2 FROM public.cervecerias WHERE id = (SELECT cerv_a FROM pruebas.ids)), true);
SELECT pruebas.pasa('sin firma: cambiar las notas de cata pasa', $q$
  UPDATE public.baches SET notas_cata = 'limpia' WHERE local_id = 'e-5'
$q$);
SELECT pruebas.falla('cambiar las mermas sin confirmar se rechaza con el umbral nuevo', $q$
  UPDATE public.baches SET merma_fermentador_ml = 100, merma_envasado_ml = 4900 WHERE local_id = 'e-5'
$q$, 'nadie la confirmó');
SELECT pruebas.falla('quitar una confirmación que hace falta se rechaza', $q$
  UPDATE public.baches SET merma_confirmada_por = NULL WHERE local_id = 'e-6'
$q$, 'nadie la confirmó');
SELECT pruebas.pasa('sin firma: de empacado se pasa a cerrado', $q$
  UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'e-5'
$q$);
SELECT pruebas.pasa('sin firma: se puede marcar borrado', $q$
  UPDATE public.baches SET deleted_at = now() WHERE local_id = 'e-5'
$q$);

-- 19. No hay bache empacado sin envases, aunque la pérdida total esté firmada.
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-7', '2026-03-01', 100000), '[]'::jsonb);
SELECT pruebas.falla('cerrar_envasado con los envases en NULL', $q$
  SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-7'),
    '99999999-9999-4999-8999-999999999999', 100000, 100000, NULL, true)
$q$, 'hace falta al menos un envase');
SELECT pruebas.falla('UPDATE directo a empacado sin envases, con la pérdida total firmada', $q$
  UPDATE public.baches SET estado = 'empacado', litros_lote_ml = 100000,
         merma_fermentador_ml = 100000, merma_envasado_ml = 0
   WHERE local_id = 'e-7';
  UPDATE public.baches SET merma_confirmada_por = auth.uid() WHERE local_id = 'e-7'
$q$, 'al menos un envase');
SELECT pruebas.pasa('cierre normal de e-7', $q$
  SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-7'),
    '99999999-9999-4999-8999-999999999999', 100000, 0,
    '[{"tipo":"barril","volumenMl":99000,"cantidad":1}]'::jsonb)
$q$);
SELECT pruebas.igual('su reintento responde yaAplicado',
  (public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-7'),
     '99999999-9999-4999-8999-999999999999', 100000, 0,
     '[{"tipo":"barril","volumenMl":99000,"cantidad":1}]'::jsonb) ->> 'yaAplicado')::boolean, true);
SELECT pruebas.pasa('revertir todos los envases sigue siendo válido', $q$
  SELECT public.corregir_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-7'),
    gen_random_uuid(),
    ARRAY(SELECT e.id FROM public.bache_envases e JOIN public.baches b ON b.id = e.batch_id
           WHERE b.local_id = 'e-7' AND e.movimiento = 'alta'),
    '[]'::jsonb, true)
$q$);
SELECT pruebas.igual('quedó con neto cero',
  (SELECT coalesce(sum(n.litros_ml), 0) FROM public.bache_envases_neto n JOIN public.baches b ON b.id = n.batch_id
    WHERE b.local_id = 'e-7'), 0::numeric);
SELECT pruebas.pasa('con todo revertido se puede cerrar', $q$
  UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'e-7'
$q$);


-- 20. Irse de la cervecería en la misma transacción no salta el balance.
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('e-8', '2026-02-01', 100000), '[]'::jsonb);
RESET ROLE;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');
SELECT pruebas.falla('empacar sin envases e irse en la misma transacción', $q$
  UPDATE public.baches SET estado = 'empacado' WHERE local_id = 'e-8';
  DELETE FROM public.cerveceria_miembros
   WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
$q$, 'empacado exige|ya no es miembro');

-- 21. Los bloqueos vuelven como respuesta, no como error, y no escriben nada.
SELECT version AS v21 FROM public.baches WHERE local_id = 'e-8' \gset
SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-8'),
  gen_random_uuid(), 0, 0, '[{"tipo":"barril","volumenMl":20000,"cantidad":1}]'::jsonb) AS r_cero \gset
SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-8'),
  gen_random_uuid(), NULL, 0, '[{"tipo":"barril","volumenMl":20000,"cantidad":1}]'::jsonb) AS r_nulo \gset
SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-8'),
  gen_random_uuid(), 100000, -1, '[{"tipo":"barril","volumenMl":20000,"cantidad":1}]'::jsonb) AS r_merma \gset
SELECT pruebas.igual('lote 0 devuelve el bloqueo',
  (:'r_cero'::jsonb -> 'bloqueos') ? 'los litros del lote tienen que ser mayores que 0', true);
SELECT pruebas.igual('lote 0: ok = false', (:'r_cero'::jsonb ->> 'ok')::boolean, false);
SELECT pruebas.igual('lote NULL devuelve el bloqueo',
  (:'r_nulo'::jsonb -> 'bloqueos') ? 'los litros del lote tienen que ser mayores que 0', true);
SELECT pruebas.igual('lote NULL: ok = false', (:'r_nulo'::jsonb ->> 'ok')::boolean, false);
SELECT pruebas.igual('merma negativa del fermentador devuelve el bloqueo',
  (:'r_merma'::jsonb -> 'bloqueos') ? 'la merma del fermentador no puede ser negativa', true);
SELECT pruebas.igual('merma negativa del fermentador: ok = false', (:'r_merma'::jsonb ->> 'ok')::boolean, false);
SELECT pruebas.igual('los tres no cambiaron el estado',
  (SELECT estado FROM public.baches WHERE local_id = 'e-8'), 'fermentando');
SELECT pruebas.igual('ni la versión',
  (SELECT version FROM public.baches WHERE local_id = 'e-8'), :v21);
SELECT pruebas.igual('ni escribieron envases',
  (SELECT count(*) FROM public.bache_envases e JOIN public.baches b ON b.id = e.batch_id
    WHERE b.local_id = 'e-8'), 0::bigint);

-- 22. Las guardas de los baches no se saltan si quien escribe se va en la misma sentencia: el
--     DELETE del WITH ya lo ve la consulta del trigger, pero no la RLS de la sentencia. El mensaje
--     es el de la guarda, no el de la comprobación diferida del balance.
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SELECT pruebas.falla('irse y borrar un bache con envíos a Hola', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  UPDATE public.baches SET deleted_at = now()
   WHERE local_id = 'e-2' AND brewery_id IN (SELECT brewery_id FROM salida)
$q$, 'quien escribe no es miembro');
SELECT pruebas.falla('irse y envasar en un bache sin empacar', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  INSERT INTO public.bache_envases (brewery_id, batch_id, operacion_id, movimiento, tipo, volumen_ml, cantidad)
  SELECT b.brewery_id, b.id, gen_random_uuid(), 'alta', 'barril', 20000, 1
    FROM public.baches b JOIN salida s ON s.brewery_id = b.brewery_id WHERE b.local_id = 'e-8'
$q$, 'quien escribe no es miembro');
SELECT pruebas.falla('irse y agregar una línea a un bache cerrado', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, nombre, cantidad, unidad, etapa)
  SELECT b.brewery_id, b.id, 'adicion', 'Clarificante', 1, 'g', 'hervor'
    FROM public.baches b JOIN salida s ON s.brewery_id = b.brewery_id WHERE b.local_id = 'e-7'
$q$, 'quien escribe no es miembro');
SELECT pruebas.falla('irse y marcar el costo como completo', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  UPDATE public.baches SET costo_completo = true
   WHERE local_id = 'e-8' AND brewery_id IN (SELECT brewery_id FROM salida)
$q$, 'quien escribe no es miembro');

-- 23. Cambiar una línea cerrada, archivar con otros dentro y dejar completo el costo con un libre.
RESET ROLE;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
  pruebas.bache_json('e-9', '2026-01-01', 100000),
  '[{"tipo":"adicion","nombre":"Clarificante","cantidad":1,"unidad":"g","etapa":"hervor"}]'::jsonb);
SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'e-9'),
  gen_random_uuid(), 100000, 0, '[{"tipo":"barril","volumenMl":99000,"cantidad":1}]'::jsonb);
UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'e-9';
INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
SELECT cerv_a, 'ins-cacao', 'libre', 'Cacao', 'kg', 'COP' FROM pruebas.ids;
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
RESET ROLE;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');
SELECT pruebas.falla('irse y cambiar una línea de un bache cerrado', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  UPDATE public.bache_insumos SET cantidad = 2
   WHERE nombre = 'Clarificante' AND brewery_id IN (SELECT brewery_id FROM salida)
     AND batch_id = (SELECT id FROM public.baches WHERE local_id = 'e-9')
$q$, 'quien escribe no es miembro');
RESET ROLE;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('irse y archivar con otros miembros dentro', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  UPDATE public.cervecerias SET archivada_en = now()
   WHERE id IN (SELECT brewery_id FROM salida)
$q$, 'quien escribe no es miembro');
-- Bajarse de rol solo puede un owner, y tiene que quedar otro.
UPDATE public.cerveceria_miembros SET rol = 'owner'
 WHERE user_id = '00000000-0000-4000-a000-0000000000ab' AND brewery_id = (SELECT cerv_a FROM pruebas.ids);
SELECT pruebas.falla('bajar a lectura y agregar un libre a un bache con costo completo', $q$
  WITH baja AS (
    UPDATE public.cerveceria_miembros SET rol = 'lectura'
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  INSERT INTO public.bache_insumos (brewery_id, batch_id, tipo, custom_ingredient_id, nombre, cantidad, unidad, etapa)
  SELECT b.brewery_id, b.id, 'libre', i.id, 'Cacao', 1, 'kg', 'maduracion'
    FROM public.baches b
    JOIN baja s ON s.brewery_id = b.brewery_id
    JOIN public.insumos_propios i ON i.brewery_id = b.brewery_id AND i.local_id = 'ins-cacao'
   WHERE b.local_id = 'e-8'
$q$, 'no se pudo marcar el costo');

-- 24. Cambiar una línea a libre también deja el costo incompleto.
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
  pruebas.bache_json('e-10', '2026-10-15', 100000),
  '[{"tipo":"adicion","nombre":"Panela","cantidad":1,"unidad":"g","etapa":"hervor"}]'::jsonb);
SELECT pruebas.igual('antes del cambio el costo está completo',
  (SELECT costo_completo FROM public.baches WHERE local_id = 'e-10'), true);
UPDATE public.bache_insumos
   SET tipo = 'libre', custom_ingredient_id = (SELECT id FROM public.insumos_propios WHERE local_id = 'ins-cacao')
 WHERE nombre = 'Panela';
SELECT pruebas.igual('una línea cambiada a libre deja el costo incompleto',
  (SELECT costo_completo FROM public.baches WHERE local_id = 'e-10'), false);

-- 25. Bajar a lectura a mitad de una escritura que pide el candado del bache: la RLS de la
--     sentencia todavía la deja pasar, así que la frena el candado.
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
SELECT pruebas.falla('bajar a lectura y cambiar una línea', $q$
  WITH baja AS (
    UPDATE public.cerveceria_miembros SET rol = 'lectura'
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  UPDATE public.bache_insumos SET cantidad = 2
   WHERE nombre = 'Panela' AND brewery_id IN (SELECT brewery_id FROM baja)
$q$, 'no se pudo tomar el bache');
SELECT pruebas.falla('bajar a lectura y quitar una línea', $q$
  WITH baja AS (
    UPDATE public.cerveceria_miembros SET rol = 'lectura'
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  DELETE FROM public.bache_insumos
   WHERE nombre = 'Panela' AND brewery_id IN (SELECT brewery_id FROM baja)
$q$, 'no se pudo tomar el bache');
SELECT pruebas.falla('bajar a lectura y enviar a Hola', $q$
  WITH baja AS (
    UPDATE public.cerveceria_miembros SET rol = 'lectura'
     WHERE user_id = auth.uid() AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
    RETURNING brewery_id)
  INSERT INTO public.envios_hola (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave,
                                  hola_item_id, hola_negocio_id, hola_seccion_id, quantity_delta)
  SELECT b.brewery_id, b.id, gen_random_uuid(), 'produccion', 'barril-99000ml', 'item-9', 'negocio-1',
         'seccion-1', 1
    FROM public.baches b JOIN baja s ON s.brewery_id = b.brewery_id WHERE b.local_id = 'e-9'
$q$, 'ya no puede enviar');

ROLLBACK;
