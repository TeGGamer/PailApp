-- Ayudas de las pruebas. Cada archivo de prueba lo incluye con \ir dentro de su BEGIN y
-- termina con ROLLBACK: nada queda en la base (ni el esquema `pruebas` ni los usuarios).
-- Se corre como el usuario dueño de las migraciones (postgres) en el proyecto de pruebas.

CREATE SCHEMA pruebas;
GRANT USAGE ON SCHEMA pruebas TO authenticated, anon;

-- Actuar como un usuario de Supabase (rol authenticated + su JWT). Para volver: RESET ROLE.
CREATE FUNCTION pruebas.como(p_uid uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('role', 'authenticated', true);
END;
$$;

-- Crea un usuario de prueba en auth.users (solo como postgres).
CREATE FUNCTION pruebas.usuario(p_uid uuid, p_email text)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO auth.users (id, email, aud, role)
  VALUES (p_uid, p_email, 'authenticated', 'authenticated');
$$;

-- Ejecuta `p_sql` y exige que falle con un mensaje que contenga `p_patron`.
-- Fuerza los triggers diferidos (SET CONSTRAINTS ALL IMMEDIATE) para ver el balance y la
-- regla del owner dentro de la prueba, y deshace todo lo de `p_sql`.
CREATE FUNCTION pruebas.falla(p_nombre text, p_sql text, p_patron text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_ok boolean := false;
BEGIN
  BEGIN
    EXECUTE p_sql;
    SET CONSTRAINTS ALL IMMEDIATE;
    v_ok := true;
    RAISE EXCEPTION 'pruebas: sin error';
  EXCEPTION WHEN OTHERS THEN
    IF v_ok THEN
      RAISE EXCEPTION 'FALLÓ «%»: se esperaba un error con «%» y pasó', p_nombre, p_patron;
    END IF;
    IF SQLERRM !~* p_patron THEN
      RAISE EXCEPTION 'FALLÓ «%»: error distinto. Esperado «%», llegó «%» (%)',
        p_nombre, p_patron, SQLERRM, SQLSTATE;
    END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;
  RAISE NOTICE 'ok · %', p_nombre;
END;
$$;

-- Ejecuta `p_sql` y exige que pase, incluidos los triggers diferidos. Lo hecho queda.
CREATE FUNCTION pruebas.pasa(p_nombre text, p_sql text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  RAISE NOTICE 'ok · %', p_nombre;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'FALLÓ «%»: % (%)', p_nombre, SQLERRM, SQLSTATE;
END;
$$;

-- Compara dos valores como texto.
CREATE FUNCTION pruebas.igual(p_nombre text, p_obtenido anyelement, p_esperado anyelement)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_obtenido IS DISTINCT FROM p_esperado THEN
    RAISE EXCEPTION 'FALLÓ «%»: se obtuvo «%», se esperaba «%»', p_nombre, p_obtenido, p_esperado;
  END IF;
  RAISE NOTICE 'ok · %', p_nombre;
END;
$$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pruebas TO authenticated, anon;

-- Usuarios fijos de todas las pruebas.
--   a1: owner de A · b1: owner de B · ab: cervecero en A y en B · lec: lectura en A
SELECT pruebas.usuario('00000000-0000-4000-a000-0000000000a1', 'a1@pruebas.paila');
SELECT pruebas.usuario('00000000-0000-4000-a000-0000000000b1', 'b1@pruebas.paila');
SELECT pruebas.usuario('00000000-0000-4000-a000-0000000000ab', 'ab@pruebas.paila');
SELECT pruebas.usuario('00000000-0000-4000-a000-00000000001e', 'lec@pruebas.paila');

-- Cervecería A (owner a1) con ab cervecero y lec de lectura.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000a1');
SELECT public.crear_cerveceria('cerv-a', 'Cervecería A', 'CO', 'America/Bogota', 'COP', 'Ana');
INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
SELECT id, '00000000-0000-4000-a000-0000000000ab', 'cervecero', 'Andrés' FROM public.cervecerias WHERE local_id = 'cerv-a';
INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
SELECT id, '00000000-0000-4000-a000-00000000001e', 'lectura', 'Lucía' FROM public.cervecerias WHERE local_id = 'cerv-a';
RESET ROLE;

-- Cervecería B (owner b1) con ab cervecero.
SELECT pruebas.como('00000000-0000-4000-a000-0000000000b1');
SELECT public.crear_cerveceria('cerv-b', 'Cervecería B', 'CO', 'America/Bogota', 'COP', 'Beto');
INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
SELECT id, '00000000-0000-4000-a000-0000000000ab', 'cervecero', 'Andrés' FROM public.cervecerias WHERE local_id = 'cerv-b';
RESET ROLE;

-- Ids a mano para las pruebas.
CREATE TABLE pruebas.ids AS
SELECT (SELECT id FROM public.cervecerias WHERE local_id = 'cerv-a') AS cerv_a,
       (SELECT id FROM public.cervecerias WHERE local_id = 'cerv-b') AS cerv_b;
GRANT SELECT ON pruebas.ids TO authenticated, anon;

-- Un bache mínimo para registrar_bache (camelCase, como ParamsRegistrarBache.bache).
CREATE FUNCTION pruebas.bache_json(p_local_id text, p_fecha date DEFAULT '2026-12-01',
                                   p_litros integer DEFAULT 20000, p_nombre text DEFAULT 'IPA de prueba')
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'localId', p_local_id, 'recipeLocalId', NULL, 'numeroProvisional', 'P-' || p_local_id,
    'nombreReceta', p_nombre, 'estiloId', 'american-ipa', 'estiloNombre', 'American IPA',
    'estiloPropioNombre', NULL, 'estado', 'fermentando', 'fechaCoccion', p_fecha,
    'litrosPlanMl', p_litros, 'ogPlan', 1.060, 'fgPlan', 1.012, 'ibuReal', 55, 'srm', 7,
    'moneda', 'COP', 'costoCompleto', true, 'trazas', '[]'::jsonb,
    'recetaCongelada', '{"nombre":"IPA de prueba"}'::jsonb);
$$;
GRANT EXECUTE ON FUNCTION pruebas.bache_json(text, date, integer, text) TO authenticated;
