-- Pruebas 08 · contador de cambios, época y revisión (contrato ola2 §4).
-- La bajada con dos sesiones: 06_concurrencia_manual.sql.
BEGIN;
\ir 00_ayudas.sql

CREATE TABLE pruebas.visto (nombre text PRIMARY KEY, cambio bigint, revision uuid);
GRANT ALL ON pruebas.visto TO authenticated;
CREATE FUNCTION pruebas.contador()
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT c.ultimo FROM public.cerveceria_cambios c, pruebas.ids i WHERE c.brewery_id = i.cerv_a;
$$;
CREATE FUNCTION pruebas.anotar(p_nombre text)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO pruebas.visto
  SELECT p_nombre, b.cambio, b.revision FROM public.baches b WHERE b.local_id = 'r-1'
  ON CONFLICT (nombre) DO UPDATE SET cambio = EXCLUDED.cambio, revision = EXCLUDED.revision;
$$;
GRANT EXECUTE ON FUNCTION pruebas.contador(), pruebas.anotar(text) TO authenticated;

SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');

-- 1. El contador sube en el alta, el cambio y la baja, también de recetas e insumos.
INSERT INTO public.recetas (brewery_id, local_id, nombre, estilo_id, volumen_ml, esquema_version, payload)
SELECT cerv_a, 'rec-1', 'Porter', 'english-porter', 20000, 1, '{}'::jsonb FROM pruebas.ids;
SELECT pruebas.igual('la primera escritura deja el contador en 1', pruebas.contador(), 1::bigint);
SELECT pruebas.igual('y la fila lleva ese número',
  (SELECT cambio FROM public.recetas WHERE local_id = 'rec-1'), 1::bigint);
INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
SELECT cerv_a, 'ins-1', 'libre', 'Cacao', 'kg', 'COP' FROM pruebas.ids;
SELECT pruebas.igual('insumo: sube',
  (SELECT cambio FROM public.insumos_propios WHERE local_id = 'ins-1'), 2::bigint);
SELECT public.registrar_bache((SELECT cerv_a FROM pruebas.ids), gen_random_uuid(),
                              pruebas.bache_json('r-1'), '[]'::jsonb);
SELECT pruebas.igual('alta de bache: sube', pruebas.contador(), 3::bigint);
SELECT pruebas.anotar('alta');

-- 2. revision cambia en cada escritura, aunque no traiga una operación nueva.
UPDATE public.baches SET fg_real = 1.011 WHERE local_id = 'r-1';
SELECT pruebas.igual('solo la FG: revision nueva',
  (SELECT b.revision <> v.revision AND b.cambio > v.cambio AND b.ultima_operacion_id IS NOT NULL
     FROM public.baches b, pruebas.visto v WHERE b.local_id = 'r-1' AND v.nombre = 'alta'), true);
SELECT pruebas.anotar('fg');
UPDATE public.baches SET deleted_at = now() WHERE local_id = 'r-1';
SELECT pruebas.igual('solo la baja: revision nueva y número nuevo',
  (SELECT b.revision <> v.revision AND b.cambio > v.cambio
     FROM public.baches b, pruebas.visto v WHERE b.local_id = 'r-1' AND v.nombre = 'fg'), true);
UPDATE public.baches SET deleted_at = NULL WHERE local_id = 'r-1';

-- 3. El cliente no elige cambio, revision, ultimo ni epoca.
SELECT pruebas.falla('el cliente no elige cambio', $q$
  UPDATE public.baches SET cambio = 999 WHERE local_id = 'r-1'
$q$, 'permission denied');
SELECT pruebas.falla('el cliente no elige revision', $q$
  UPDATE public.baches SET revision = gen_random_uuid() WHERE local_id = 'r-1'
$q$, 'permission denied');
SELECT pruebas.falla('tampoco en un alta', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda, cambio)
  SELECT cerv_a, 'ins-2', 'libre', 'No', 'kg', 'COP', 999 FROM pruebas.ids
$q$, 'permission denied');
SELECT pruebas.falla('ultimo no salta', $q$
  UPDATE public.cerveceria_cambios SET ultimo = ultimo + 5
$q$, 'de uno en uno');
SELECT pruebas.falla('ultimo no baja', $q$
  UPDATE public.cerveceria_cambios SET ultimo = ultimo - 1
$q$, 'de uno en uno');
SELECT pruebas.falla('el cliente no cambia la época', $q$
  UPDATE public.cerveceria_cambios SET epoca = gen_random_uuid()
$q$, 'permission denied');
SELECT pruebas.falla('el cliente no borra el contador', $q$
  DELETE FROM public.cerveceria_cambios
$q$, 'permission denied');

-- 4. Un miembro de solo lectura ve el contador y no lo mueve.
SELECT pruebas.como('00000000-0000-4000-a000-00000000001e');
SELECT pruebas.igual('lectura ve el contador', (SELECT count(*) FROM public.cerveceria_cambios), 1::bigint);
UPDATE public.cerveceria_cambios SET ultimo = ultimo + 1;
SELECT pruebas.igual('lectura no lo mueve', pruebas.contador(), 6::bigint);

-- 5. Otra cervecería no lo ve, no lo mueve y no lo crea; su error es el de su tabla.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000b1');
SELECT pruebas.igual('B no ve el contador de A', (SELECT count(*) FROM public.cerveceria_cambios), 0::bigint);
UPDATE public.cerveceria_cambios SET ultimo = ultimo + 1;
SELECT pruebas.falla('B no escribe en el contador de A', $q$
  INSERT INTO public.cerveceria_cambios (brewery_id, ultimo) SELECT cerv_a, 1 FROM pruebas.ids
$q$, 'row-level security');
SELECT pruebas.falla('una escritura ajena falla por su tabla', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
  SELECT cerv_a, 'ins-b', 'libre', 'Intruso', 'kg', 'COP' FROM pruebas.ids
$q$, 'row-level security policy for table "insumos_propios"');
RESET ROLE;
SELECT pruebas.igual('el contador de A no se movió', pruebas.contador(), 6::bigint);

-- 6. La época la cambia el servidor, sin mover el número, y no junto con él.
SELECT pruebas.falla('época y número a la vez, no', $q$
  UPDATE public.cerveceria_cambios SET epoca = gen_random_uuid(), ultimo = ultimo + 1
$q$, 'de uno en uno');
SELECT pruebas.pasa('postgres cambia la época', $q$
  UPDATE public.cerveceria_cambios SET epoca = gen_random_uuid()
$q$);
SELECT pruebas.igual('sin mover el número', pruebas.contador(), 6::bigint);
SELECT pruebas.falla('el contador nace en 1', $q$
  INSERT INTO public.cerveceria_cambios (brewery_id, ultimo) SELECT cerv_b, 7 FROM pruebas.ids
$q$, 'nace en 1');

-- 7. Bache cerrado: lo que se podía cambiar se sigue pudiendo.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.cerrar_envasado((SELECT cerv_a FROM pruebas.ids), (SELECT id FROM public.baches WHERE local_id = 'r-1'),
  gen_random_uuid(), 20000, 500, '[{"tipo":"barril","volumenMl":19500,"cantidad":1}]'::jsonb);
UPDATE public.baches SET estado = 'cerrado' WHERE local_id = 'r-1';
SELECT pruebas.anotar('cerrado');
SELECT pruebas.pasa('cerrado: las notas de cata', $q$
  UPDATE public.baches SET notas_cata = 'seca' WHERE local_id = 'r-1'
$q$);
SELECT pruebas.pasa('cerrado: corregir el envasado', $q$
  SELECT public.corregir_envasado((SELECT cerv_a FROM pruebas.ids),
    (SELECT id FROM public.baches WHERE local_id = 'r-1'), gen_random_uuid(),
    ARRAY(SELECT id FROM public.bache_envases), '[{"tipo":"barril","volumenMl":9750,"cantidad":2}]'::jsonb)
$q$);
SELECT pruebas.igual('y cada una sube el número y cambia la revision',
  (SELECT b.cambio >= v.cambio + 2 AND b.revision <> v.revision
     FROM public.baches b, pruebas.visto v WHERE b.local_id = 'r-1' AND v.nombre = 'cerrado'), true);

-- 8. Cambiar una receta o un insumo propio también sube el número, no solo el alta.
INSERT INTO pruebas.visto
SELECT 'antes de la receta', pruebas.contador(), revision FROM public.recetas WHERE local_id = 'rec-1';
UPDATE public.recetas SET nombre = 'Porter de invierno' WHERE local_id = 'rec-1';
SELECT pruebas.igual('receta cambiada: número y revision nuevos',
  (SELECT r.cambio = v.cambio + 1 AND pruebas.contador() = r.cambio AND r.revision <> v.revision
     FROM public.recetas r, pruebas.visto v WHERE r.local_id = 'rec-1' AND v.nombre = 'antes de la receta'), true);
INSERT INTO pruebas.visto
SELECT 'antes del insumo', pruebas.contador(), revision FROM public.insumos_propios WHERE local_id = 'ins-1';
UPDATE public.insumos_propios SET nombre = 'Cacao tostado' WHERE local_id = 'ins-1';
SELECT pruebas.igual('insumo cambiado: número y revision nuevos',
  (SELECT i.cambio = v.cambio + 1 AND pruebas.contador() = i.cambio AND i.revision <> v.revision
     FROM public.insumos_propios i, pruebas.visto v WHERE i.local_id = 'ins-1' AND v.nombre = 'antes del insumo'), true);

ROLLBACK;
