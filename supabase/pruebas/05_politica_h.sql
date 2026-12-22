-- Pruebas 05 · política H: al menos un owner, traspaso obligatorio, archivo automático cuando
-- no queda nadie, y nadie se queda con una cervecería archivada o ajena.
-- La carrera de dos owners a la vez necesita dos conexiones: 06_concurrencia_manual.sql.
BEGIN;
\ir 00_ayudas.sql

-- 1. Con otros miembros, el único owner no se va ni borra su cuenta: traspaso obligatorio.
SELECT pruebas.falla('único owner con miembros borra su cuenta', $q$
  DELETE FROM auth.users WHERE id = '00000000-0000-4000-a000-0000000000a1'
$q$, 'sin owner');
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.falla('único owner se baja el rol', $q$
  UPDATE public.cerveceria_miembros SET rol = 'cervecero'
   WHERE user_id = '00000000-0000-4000-a000-0000000000a1' AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
$q$, 'sin owner');
SELECT pruebas.falla('con miembros no se archiva', $q$
  UPDATE public.cervecerias SET archivada_en = now() WHERE local_id = 'cerv-a'
$q$, 'traspasa');

-- 2. Un cervecero no cambia roles.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');
SELECT pruebas.falla('cervecero no se asciende', $q$
  UPDATE public.cerveceria_miembros SET rol = 'owner'
   WHERE user_id = '00000000-0000-4000-a000-0000000000ab' AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
$q$, 'solo un owner');

-- 3. Traspaso en el orden que usa la app: primero subir al nuevo, después bajar al viejo.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT pruebas.pasa('traspaso: subir y después bajar', $q$
  UPDATE public.cerveceria_miembros SET rol = 'owner'
   WHERE user_id = '00000000-0000-4000-a000-0000000000ab' AND brewery_id = (SELECT cerv_a FROM pruebas.ids);
  UPDATE public.cerveceria_miembros SET rol = 'cervecero'
   WHERE user_id = '00000000-0000-4000-a000-0000000000a1' AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
$q$);

-- 4. Un owner que se va por su cuenta, quedando otro owner: pasa. Prueba la función de H,
--    que tiene que ver a los demás aunque quien se va ya no pueda (excepción DEFINER aprobada).
SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');
SELECT pruebas.pasa('ab devuelve el rol a a1', $q$
  UPDATE public.cerveceria_miembros SET rol = 'owner'
   WHERE user_id = '00000000-0000-4000-a000-0000000000a1' AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
$q$);
SELECT pruebas.pasa('ab (owner) se va de A y queda a1', $q$
  DELETE FROM public.cerveceria_miembros
   WHERE user_id = '00000000-0000-4000-a000-0000000000ab' AND brewery_id = (SELECT cerv_a FROM pruebas.ids)
$q$);

-- 5. El único dueño, sin otros miembros, borra su cuenta: la cervecería queda archivada.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000b1');
DELETE FROM public.cerveceria_miembros
 WHERE user_id = '00000000-0000-4000-a000-0000000000ab' AND brewery_id = (SELECT cerv_b FROM pruebas.ids);
RESET ROLE;
SELECT pruebas.pasa('el único dueño borra su cuenta', $q$
  DELETE FROM auth.users WHERE id = '00000000-0000-4000-a000-0000000000b1'
$q$);
SELECT pruebas.igual('B quedó archivada',
  (SELECT archivada_en IS NOT NULL FROM public.cervecerias WHERE local_id = 'cerv-b'), true);
SELECT pruebas.igual('B no tiene miembros',
  (SELECT count(*) FROM public.cerveceria_miembros WHERE brewery_id = (SELECT cerv_b FROM pruebas.ids)), 0::bigint);

-- 6. Nadie se queda con una cervecería archivada ni ajena.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000ab');
SELECT pruebas.falla('reclamar una cervecería archivada', $q$
  INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
  SELECT cerv_b, '00000000-0000-4000-a000-0000000000ab', 'owner', 'Andrés' FROM pruebas.ids
$q$, 'row-level security');
SELECT pruebas.falla('hacerse owner de una cervecería ajena', $q$
  INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
  SELECT cerv_a, '00000000-0000-4000-a000-0000000000ab', 'owner', 'Andrés' FROM pruebas.ids
$q$, 'row-level security');

-- 7. El fundador expulsado no vuelve a entrar solo (fundada_en).
RESET ROLE;
SELECT pruebas.usuario('00000000-0000-4000-a000-0000000000f1', 'f1@pruebas.paila');
SELECT pruebas.como('00000000-0000-4000-a000-0000000000f1');
SELECT public.crear_cerveceria('cerv-f', 'Cervecería F', 'CO', 'America/Bogota', 'COP', 'Fabio');
INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
SELECT id, '00000000-0000-4000-a000-0000000000a1', 'owner', 'Ana' FROM public.cervecerias WHERE local_id = 'cerv-f';
RESET ROLE;
CREATE TABLE pruebas.cerv_f AS SELECT id FROM public.cervecerias WHERE local_id = 'cerv-f';
GRANT SELECT ON pruebas.cerv_f TO authenticated;
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
DELETE FROM public.cerveceria_miembros
 WHERE user_id = '00000000-0000-4000-a000-0000000000f1' AND brewery_id = (SELECT id FROM pruebas.cerv_f);
SELECT pruebas.como('00000000-0000-4000-a000-0000000000f1');
SELECT pruebas.falla('el fundador expulsado no se re-agrega', $q$
  INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
  VALUES ((SELECT id FROM pruebas.cerv_f), '00000000-0000-4000-a000-0000000000f1', 'owner', 'Fabio')
$q$, 'row-level security');

-- 8. crear_cerveceria es idempotente por local_id.
SELECT pruebas.igual('crear dos veces devuelve la misma',
  public.crear_cerveceria('cerv-f2', 'Otra', 'CO', 'America/Bogota', 'COP', 'Fabio') -> 'cerveceria' ->> 'id',
  public.crear_cerveceria('cerv-f2', 'Otra', 'CO', 'America/Bogota', 'COP', 'Fabio') -> 'cerveceria' ->> 'id');

-- 9. Archivar estando solo y después intentar escribir: rechazado.
SELECT pruebas.pasa('el único miembro archiva', $q$
  UPDATE public.cervecerias SET archivada_en = now() WHERE local_id = 'cerv-f2'
$q$);
SELECT pruebas.falla('escribir en una cervecería archivada', $q$
  INSERT INTO public.insumos_propios (brewery_id, local_id, tipo, nombre, unidad_costo, moneda)
  SELECT id, 'ins-arch', 'libre', 'No', 'kg', 'COP' FROM public.cervecerias WHERE local_id = 'cerv-f2'
$q$, 'row-level security');

-- 9b. En una archivada, quien está solo no se baja el rol: nadie podría desarchivarla. Irse sí.
SELECT public.crear_cerveceria('cerv-f5', 'Cinco', 'CO', 'America/Bogota', 'COP', 'Fabio');
UPDATE public.cervecerias SET archivada_en = now() WHERE local_id = 'cerv-f5';
SELECT pruebas.falla('solo y archivada: no se baja a lectura', $q$
  UPDATE public.cerveceria_miembros SET rol = 'lectura'
   WHERE user_id = auth.uid() AND brewery_id = (SELECT id FROM public.cervecerias WHERE local_id = 'cerv-f5')
$q$, 'desarchívala primero');
SELECT pruebas.pasa('desarchivar, agregar a alguien y traspasar', $q$
  UPDATE public.cervecerias SET archivada_en = NULL WHERE local_id = 'cerv-f5';
  INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
  SELECT id, '00000000-0000-4000-a000-0000000000a1', 'owner', 'Ana'
    FROM public.cervecerias WHERE local_id = 'cerv-f5';
  UPDATE public.cerveceria_miembros SET rol = 'lectura'
   WHERE user_id = auth.uid() AND brewery_id = (SELECT id FROM public.cervecerias WHERE local_id = 'cerv-f5')
$q$);
SELECT public.crear_cerveceria('cerv-f4', 'Cuatro', 'CO', 'America/Bogota', 'COP', 'Fabio');
UPDATE public.cervecerias SET archivada_en = now() WHERE local_id = 'cerv-f4';
SELECT pruebas.pasa('solo y archivada: irse sí', $q$
  DELETE FROM public.cerveceria_miembros
   WHERE user_id = auth.uid() AND brewery_id = (SELECT id FROM public.cervecerias WHERE local_id = 'cerv-f4')
$q$);
RESET ROLE;
SELECT pruebas.igual('queda archivada y sin miembros',
  (SELECT c.archivada_en IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.cerveceria_miembros m WHERE m.brewery_id = c.id)
     FROM public.cervecerias c WHERE c.local_id = 'cerv-f4'), true);
SELECT pruebas.como('00000000-0000-4000-a000-0000000000f1');

-- 10. Zona horaria inválida.
SELECT pruebas.falla('zona horaria inventada', $q$
  SELECT public.crear_cerveceria('cerv-z', 'Z', 'CO', 'America/Ningunlado', 'COP', 'Fabio')
$q$, 'zona horaria');

-- 11. Dos decisiones a la vez, aquí en una sola sentencia: la RLS mira la foto de antes y el
--     trigger ya ve lo que hizo el WITH. Con dos sesiones de verdad: 06_concurrencia_manual.sql.
SELECT pruebas.falla('irse y desarchivar', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid()
       AND brewery_id = (SELECT id FROM public.cervecerias WHERE local_id = 'cerv-f2')
    RETURNING brewery_id)
  UPDATE public.cervecerias SET archivada_en = NULL
   WHERE id IN (SELECT brewery_id FROM salida)
$q$, 'quien escribe no es miembro');
SELECT public.crear_cerveceria('cerv-f3', 'Sola', 'CO', 'America/Bogota', 'COP', 'Fabio');
SELECT pruebas.falla('archivar y agregar a alguien', $q$
  WITH archivo AS (
    UPDATE public.cervecerias SET archivada_en = now() WHERE local_id = 'cerv-f3' RETURNING id)
  INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
  SELECT id, '00000000-0000-4000-a000-0000000000a1', 'cervecero', 'Ana' FROM archivo
$q$, 'no entra el miembro');
SELECT pruebas.falla('irse siendo el último owner y agregar a alguien', $q$
  WITH salida AS (
    DELETE FROM public.cerveceria_miembros
     WHERE user_id = auth.uid()
       AND brewery_id = (SELECT id FROM public.cervecerias WHERE local_id = 'cerv-f3')
    RETURNING brewery_id)
  INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
  SELECT brewery_id, '00000000-0000-4000-a000-0000000000a1', 'cervecero', 'Ana' FROM salida
$q$, 'no entra el miembro');

ROLLBACK;
