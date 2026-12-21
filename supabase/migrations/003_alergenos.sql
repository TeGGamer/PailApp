-- =====================================================================================
-- Paila · Ola 1 · 003_alergenos.sql
-- Catálogo global `alergenos` (12 códigos), validación de códigos (E-023 E), correcciones que
-- solo se agregan (guarda 2 de Centinela, E-024) y la vista bache_alergenos_efectivos.
--
-- Contrato: ALERGENOS_INICIALES, AlergenosDeInsumo, CorreccionAlergenoBache,
-- AlergenosEfectivosBache. Diseño: ola1-guardas-arquitecto.md §2.
-- Estado: NO EJECUTADO. Rollback: supabase/rollback/003_alergenos.sql
-- =====================================================================================

BEGIN;

-- -------------------------------------------------------------------------------------
-- Catálogo global. Agregar un alérgeno es una fila; un código no se renombra ni se borra,
-- se marca activo = false (E-021). Los clientes solo leen.
-- -------------------------------------------------------------------------------------
CREATE TABLE public.alergenos (
  codigo             text PRIMARY KEY CHECK (codigo ~ '^[a-z][a-z0-9_]{1,39}$'),
  nombre             text NOT NULL CHECK (interno.texto_ok(nombre, 80)),
  mostrar_en_vitrina boolean NOT NULL,
  activo             boolean NOT NULL DEFAULT true
);

INSERT INTO public.alergenos (codigo, nombre, mostrar_en_vitrina, activo) VALUES
  ('gluten',       'Gluten',                          true,  true),
  ('crustaceos',   'Crustáceos',                      true,  true),
  ('huevo',        'Huevo',                           true,  true),
  ('pescado',      'Pescado',                         true,  true),
  ('mani',         'Maní',                            true,  true),
  ('soya',         'Soya',                            true,  true),
  ('leche',        'Leche (incluye lactosa)',         true,  true),
  ('nueces_arbol', 'Frutos secos (nueces de árbol)',  true,  true),
  ('sulfitos',     'Sulfitos (≥ 10 mg/kg)',           true,  true),
  ('moluscos',     'Moluscos',                        false, true),
  ('sesamo',       'Sésamo',                          false, true),
  ('otros',        'Otros (con detalle)',             false, true);

-- Un código no se borra ni se renombra; `otros` nunca sale en la vitrina.
CREATE FUNCTION interno.alergenos_catalogo_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'un código de alérgeno no se borra: se marca activo = false' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.codigo IS DISTINCT FROM OLD.codigo THEN
    RAISE EXCEPTION 'un código de alérgeno no se renombra' USING ERRCODE = '42501';
  END IF;
  IF NEW.codigo = 'otros' AND NEW.mostrar_en_vitrina THEN
    RAISE EXCEPTION '«otros» nunca se muestra en la vitrina (E-021)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER alergenos_catalogo_guarda BEFORE INSERT OR UPDATE OR DELETE ON public.alergenos
  FOR EACH ROW EXECUTE FUNCTION interno.alergenos_catalogo_guarda();
CREATE TRIGGER alergenos_catalogo_sin_truncate BEFORE TRUNCATE ON public.alergenos
  FOR EACH STATEMENT EXECUTE FUNCTION interno.solo_agregar();

-- -------------------------------------------------------------------------------------
-- Validación de códigos (E-023 E, regla corregida). `text[]` no admite FK por elemento.
--  * insumos_propios: los códigos NUEVOS (los de NEW que no estaban en OLD) tienen que existir
--    y estar activos; los que ya estaban solo tienen que existir. Editar un insumo que
--    conserva un código retirado pasa.
--  * bache_insumos: la copia es una foto; el código solo tiene que existir.
--  * baches.trazas: misma regla que el insumo.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION interno.codigos_validos(p_nuevos text[], p_anteriores text[], p_exigir_activo boolean)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_codigo text;
BEGIN
  FOREACH v_codigo IN ARRAY coalesce(p_nuevos, '{}') LOOP
    IF NOT EXISTS (SELECT 1 FROM public.alergenos a WHERE a.codigo = v_codigo) THEN
      RAISE EXCEPTION 'código de alérgeno desconocido: %', v_codigo USING ERRCODE = '23503';
    END IF;
    IF p_exigir_activo AND NOT (v_codigo = ANY (coalesce(p_anteriores, '{}')))
       AND NOT EXISTS (SELECT 1 FROM public.alergenos a WHERE a.codigo = v_codigo AND a.activo) THEN
      RAISE EXCEPTION 'código de alérgeno retirado: % (no se puede agregar)', v_codigo
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
END;
$$;
GRANT EXECUTE ON FUNCTION interno.codigos_validos(text[], text[], boolean) TO authenticated, service_role;

CREATE FUNCTION interno.insumos_validar_alergenos()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM interno.codigos_validos(
    NEW.alergenos,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.alergenos ELSE '{}'::text[] END,
    true);
  RETURN NEW;
END;
$$;
CREATE TRIGGER insumos_propios_alergenos BEFORE INSERT OR UPDATE OF alergenos ON public.insumos_propios
  FOR EACH ROW EXECUTE FUNCTION interno.insumos_validar_alergenos();

CREATE FUNCTION interno.lineas_validar_alergenos()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM interno.codigos_validos(NEW.alergenos, '{}'::text[], false);
  RETURN NEW;
END;
$$;
CREATE TRIGGER bache_insumos_alergenos BEFORE INSERT OR UPDATE OF alergenos ON public.bache_insumos
  FOR EACH ROW EXECUTE FUNCTION interno.lineas_validar_alergenos();

CREATE FUNCTION interno.baches_validar_trazas()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM interno.codigos_validos(
    NEW.trazas,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.trazas ELSE '{}'::text[] END,
    true);
  RETURN NEW;
END;
$$;
CREATE TRIGGER baches_trazas BEFORE INSERT OR UPDATE OF trazas ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.baches_validar_trazas();

-- -------------------------------------------------------------------------------------
-- bache_alergeno_correcciones  (contrato: CorreccionAlergenoBache). Guarda 2 de Centinela.
-- Solo admite agregar: un trigger rechaza UPDATE, DELETE y TRUNCATE, también a service_role.
-- -------------------------------------------------------------------------------------
CREATE TABLE public.bache_alergeno_correcciones (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secuencia         bigint GENERATED ALWAYS AS IDENTITY,          -- orden, sin depender del reloj
  brewery_id        uuid NOT NULL,
  batch_id          uuid NOT NULL,
  operacion_id      uuid NOT NULL,
  accion            text NOT NULL CHECK (accion IN ('agregar', 'quitar', 'confirmar_revision')),
  codigo            text NULL REFERENCES public.alergenos (codigo),
  detalle_otros     text NULL CHECK (detalle_otros IS NULL OR char_length(detalle_otros) <= 200),
  motivo            text NOT NULL CHECK (char_length(btrim(motivo)) BETWEEN 5 AND 500),
  creado_por        uuid NULL DEFAULT auth.uid(),
  creado_por_nombre text NOT NULL DEFAULT 'Sistema',
  creado_en         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT correcciones_bache_fk FOREIGN KEY (batch_id, brewery_id)
    REFERENCES public.baches (id, brewery_id) ON DELETE CASCADE,
  CONSTRAINT correcciones_codigo CHECK ((accion = 'confirmar_revision') = (codigo IS NULL)),
  CONSTRAINT correcciones_detalle CHECK (
    (accion = 'agregar' AND codigo = 'otros')
    = (detalle_otros IS NOT NULL AND char_length(btrim(detalle_otros)) > 0)),
  UNIQUE (brewery_id, operacion_id),                                -- R1
  UNIQUE (secuencia)
);
CREATE INDEX correcciones_bache_idx ON public.bache_alergeno_correcciones (batch_id, secuencia);

-- Al insertar: autoría, nombre y hora del servidor; el bache tiene que estar cerrado y sin
-- borrar (antes de cerrar se editan las líneas); `agregar` exige un código activo.
CREATE FUNCTION interno.correcciones_al_insertar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.id := gen_random_uuid();
  NEW.creado_por := auth.uid();
  NEW.creado_por_nombre := interno.nombre_autor(NEW.brewery_id);
  NEW.creado_en := now();
  IF NOT EXISTS (SELECT 1 FROM public.baches b
                  WHERE b.id = NEW.batch_id AND b.brewery_id = NEW.brewery_id
                    AND b.estado = 'cerrado' AND b.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'las correcciones son para baches cerrados; antes de cerrar se editan las líneas'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.accion = 'agregar' AND NOT EXISTS (
       SELECT 1 FROM public.alergenos a WHERE a.codigo = NEW.codigo AND a.activo) THEN
    RAISE EXCEPTION 'código de alérgeno retirado: % (no se puede agregar)', NEW.codigo
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER correcciones_al_insertar BEFORE INSERT ON public.bache_alergeno_correcciones
  FOR EACH ROW EXECUTE FUNCTION interno.correcciones_al_insertar();
CREATE TRIGGER correcciones_solo_agregar BEFORE UPDATE OR DELETE ON public.bache_alergeno_correcciones
  FOR EACH ROW EXECUTE FUNCTION interno.solo_agregar();
CREATE TRIGGER correcciones_sin_truncate BEFORE TRUNCATE ON public.bache_alergeno_correcciones
  FOR EACH STATEMENT EXECUTE FUNCTION interno.solo_agregar();

-- -------------------------------------------------------------------------------------
-- Vista bache_alergenos_efectivos (contrato: AlergenosEfectivosBache). security_invoker.
-- Por código gana la ÚLTIMA corrección (por secuencia); sin correcciones valen las líneas.
-- alergenos_revisados: hay líneas y ninguna quedó sin_revisar, o hubo un confirmar_revision.
-- tiene_alergenos_ocultos: algún código efectivo con mostrar_en_vitrina = false.
-- -------------------------------------------------------------------------------------
CREATE VIEW public.bache_alergenos_efectivos
WITH (security_invoker = true) AS
WITH lineas AS (
  SELECT i.batch_id, unnest(i.alergenos) AS codigo
    FROM public.bache_insumos i
),
ultima AS (
  SELECT DISTINCT ON (c.batch_id, c.codigo) c.batch_id, c.codigo, c.accion, c.detalle_otros
    FROM public.bache_alergeno_correcciones c
   WHERE c.codigo IS NOT NULL
   ORDER BY c.batch_id, c.codigo, c.secuencia DESC
),
efectivos AS (
  SELECT l.batch_id, l.codigo FROM lineas l
   WHERE NOT EXISTS (SELECT 1 FROM ultima u
                      WHERE u.batch_id = l.batch_id AND u.codigo = l.codigo AND u.accion = 'quitar')
  UNION
  SELECT u.batch_id, u.codigo FROM ultima u WHERE u.accion = 'agregar'
)
SELECT b.id         AS batch_id,
       b.brewery_id,
       coalesce((SELECT array_agg(e.codigo ORDER BY e.codigo)
                   FROM efectivos e WHERE e.batch_id = b.id), '{}')            AS codigos,
       coalesce((SELECT array_agg(e.codigo ORDER BY e.codigo)
                   FROM efectivos e JOIN public.alergenos a ON a.codigo = e.codigo
                  WHERE e.batch_id = b.id AND a.mostrar_en_vitrina), '{}')     AS codigos_visibles,
       (   (EXISTS (SELECT 1 FROM public.bache_insumos i WHERE i.batch_id = b.id)
            AND NOT EXISTS (SELECT 1 FROM public.bache_insumos i
                             WHERE i.batch_id = b.id AND i.alergenos_estado = 'sin_revisar'))
        OR EXISTS (SELECT 1 FROM public.bache_alergeno_correcciones c
                    WHERE c.batch_id = b.id AND c.accion = 'confirmar_revision'))
                                                                               AS alergenos_revisados,
       EXISTS (SELECT 1 FROM efectivos e JOIN public.alergenos a ON a.codigo = e.codigo
                WHERE e.batch_id = b.id AND NOT a.mostrar_en_vitrina)          AS tiene_alergenos_ocultos,
       CASE WHEN EXISTS (SELECT 1 FROM efectivos e WHERE e.batch_id = b.id AND e.codigo = 'otros')
            THEN coalesce((SELECT array_agg(DISTINCT d.detalle ORDER BY d.detalle) FROM (
                   SELECT i.alergenos_detalle AS detalle FROM public.bache_insumos i
                    WHERE i.batch_id = b.id AND i.alergenos_detalle IS NOT NULL
                   UNION ALL
                   SELECT c.detalle_otros FROM public.bache_alergeno_correcciones c
                    WHERE c.batch_id = b.id AND c.accion = 'agregar' AND c.codigo = 'otros'
                 ) d), '{}')
            ELSE '{}'::text[] END                                              AS detalles_otros,
       b.trazas
  FROM public.baches b;

-- =====================================================================================
-- RLS y privilegios
-- =====================================================================================
ALTER TABLE public.alergenos                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bache_alergeno_correcciones ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.alergenos, public.bache_alergeno_correcciones, public.bache_alergenos_efectivos
  FROM PUBLIC, anon, authenticated;

-- Catálogo: solo lectura para los clientes; se escribe por migración.
GRANT SELECT ON public.alergenos TO authenticated;
CREATE POLICY alergenos_select ON public.alergenos FOR SELECT TO authenticated USING (true);

GRANT SELECT ON public.bache_alergeno_correcciones, public.bache_alergenos_efectivos TO authenticated;
GRANT INSERT (brewery_id, batch_id, operacion_id, accion, codigo, detalle_otros, motivo)
  ON public.bache_alergeno_correcciones TO authenticated;

CREATE POLICY correcciones_select ON public.bache_alergeno_correcciones FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
-- agregar: owner o cervecero; quitar: solo owner (Deivis, 21-dic).
-- PENDIENTE DEIVIS a: confirmar_revision va solo con owner (propuesta de Arquitecto). Si Deivis
-- decide otra cosa, cambia solo esta línea.
CREATE POLICY correcciones_insert ON public.bache_alergeno_correcciones FOR INSERT TO authenticated
  WITH CHECK (
    interno.puede_escribir(brewery_id, ARRAY['owner', 'cervecero'])
    AND creado_por = auth.uid()
    AND (accion = 'agregar' OR public.es_miembro(brewery_id, ARRAY['owner']))
  );

-- Permisos de `interno` (acuerdo con Cerebro, 21-dic): nada para PUBLIC ni anon. authenticated
-- conserva USAGE y EXECUTE porque las funciones de trigger y las políticas son INVOKER y llaman
-- a `interno.*` por nombre. La única DEFINER no la ejecuta nadie: un trigger no necesita EXECUTE
-- para dispararse.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA interno FROM PUBLIC, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA interno TO authenticated, service_role;
REVOKE ALL ON FUNCTION interno.verificar_dueno_minimo() FROM authenticated, service_role;

COMMIT;
