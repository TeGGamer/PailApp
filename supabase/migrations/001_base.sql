-- =====================================================================================
-- Paila · Ola 1 · 001_base.sql
-- Tablas base, RLS, es_miembro, R1 (versión y operación), consecutivo anual, bache cerrado
-- inmutable y política H (al menos un owner).
--
-- Contrato: lib/db/tipos-bd.ts (feat/bd-paila @ 6364fad). camelCase allá, snake_case acá.
-- Requiere PostgreSQL >= 15 (ON DELETE SET NULL (col), security_invoker) y el esquema `auth`
-- de Supabase (auth.uid(), auth.users). Sin extensión `vector` (decisión 4).
-- Estado: NO EJECUTADO. Falta psql + PAILA_PRUEBAS_DB_URL (decisión 18b).
-- Rollback: supabase/rollback/001_base.sql
-- =====================================================================================

BEGIN;

-- -------------------------------------------------------------------------------------
-- Esquema interno: helpers y funciones de trigger. PostgREST no lo expone, así que nada
-- de acá es una RPC. Las RPC congeladas (RPC_FASE_0) viven en `public`.
-- -------------------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS interno;
REVOKE ALL ON SCHEMA interno FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA interno TO authenticated, service_role;

-- Supabase da por defecto privilegios amplios en `public` a anon y authenticated. Acá los
-- concedemos a mano, tabla por tabla y columna por columna.

-- -------------------------------------------------------------------------------------
-- Helpers inmutables (se usan en CHECK y columnas generadas)
-- -------------------------------------------------------------------------------------

-- true si el arreglo no tiene NULL ni elementos repetidos.
CREATE FUNCTION interno.sin_repetidos(p text[])
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT p IS NOT NULL
     AND array_position(p, NULL) IS NULL
     AND cardinality(p) = (SELECT count(DISTINCT x) FROM unnest(p) AS x);
$$;

-- Minúsculas, sin tildes y con espacios colapsados. Para el aviso «¿Es este?» (E-023 C).
CREATE FUNCTION interno.normalizar_nombre(p text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT pg_catalog.regexp_replace(
           pg_catalog.btrim(
             pg_catalog.translate(
               pg_catalog.lower(p),
               'áàäâãéèëêíìïîóòöôõúùüûñç',
               'aaaaaeeeeiiiiooooouuuunc')),
           '\s+', ' ', 'g');
$$;

-- Texto con contenido y con tope de largo (los topes salen de LIMITES_TEXTO).
CREATE FUNCTION interno.texto_ok(p text, p_max integer)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT p IS NOT NULL
     AND char_length(pg_catalog.btrim(p)) BETWEEN 1 AND p_max;
$$;

-- Reglas de forma de los alérgenos (iguales a erroresAlergenos() en TS):
--   con_alergenos <=> hay códigos; «otros» <=> detalle con texto; sin repetidos; detalle <= 200.
CREATE FUNCTION interno.alergenos_ok(p_estado text, p_codigos text[], p_detalle text)
RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT p_estado IN ('sin_revisar', 'sin_alergenos', 'con_alergenos')
     AND interno.sin_repetidos(p_codigos)
     AND ((p_estado = 'con_alergenos') = (cardinality(p_codigos) > 0))
     AND (('otros' = ANY (p_codigos))
          = (p_detalle IS NOT NULL AND char_length(pg_catalog.btrim(p_detalle)) > 0))
     AND (p_detalle IS NULL OR char_length(p_detalle) <= 200);
$$;

GRANT EXECUTE ON FUNCTION interno.sin_repetidos(text[]),
                          interno.normalizar_nombre(text),
                          interno.texto_ok(text, integer),
                          interno.alergenos_ok(text, text[], text)
  TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- cervecerias  (contrato: Cerveceria)
-- Sin owner_user_id (el dueño es un rol), sin hola_store_id ni hola_api_url (E-019 8 y 9).
-- -------------------------------------------------------------------------------------
CREATE TABLE public.cervecerias (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- local_id y fundada_en: contrato aprobado por Deivis (Cerveceria.localId y fundadaEn).
  local_id         text NOT NULL CHECK (interno.texto_ok(local_id, 100)),
  nombre           text NOT NULL CHECK (interno.texto_ok(nombre, 120)),
  pais             text NOT NULL DEFAULT 'CO' CHECK (pais ~ '^[A-Z]{2}$'),
  zona_horaria     text NOT NULL DEFAULT 'America/Bogota',
  moneda           text NOT NULL DEFAULT 'COP' CHECK (moneda ~ '^[A-Z]{3}$'),
  altitud_metros   integer NOT NULL DEFAULT 0 CHECK (altitud_metros BETWEEN -500 AND 6000),
  umbral_merma_pct numeric(5,2) NOT NULL DEFAULT 10 CHECK (umbral_merma_pct BETWEEN 0 AND 100),
  creado_por       uuid NOT NULL DEFAULT auth.uid(),       -- sin FK (punto 9)
  fundada_en       timestamptz NULL,                        -- se marca al entrar el primer owner
  archivada_en     timestamptz NULL,                        -- política H
  creado_en        timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creado_por, local_id)
);

-- -------------------------------------------------------------------------------------
-- cerveceria_miembros  (contrato: MiembroCerveceria)
-- -------------------------------------------------------------------------------------
CREATE TABLE public.cerveceria_miembros (
  brewery_id      uuid NOT NULL REFERENCES public.cervecerias (id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  rol             text NOT NULL CHECK (rol IN ('owner', 'cervecero', 'lectura')),
  nombre_mostrado text NOT NULL CHECK (interno.texto_ok(nombre_mostrado, 80)),
  creado_en       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (brewery_id, user_id)
);
CREATE INDEX cerveceria_miembros_user_idx ON public.cerveceria_miembros (user_id);

-- -------------------------------------------------------------------------------------
-- es_miembro: la ÚNICA función SECURITY DEFINER expuesta (decisión 5, criterio 2).
-- Sin roles: ¿es miembro? Con roles: ¿es miembro con alguno de esos roles?
-- STABLE, search_path vacío, devuelve solo boolean.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.es_miembro(p_brewery_id uuid, p_roles text[] DEFAULT NULL)
RETURNS boolean
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.cerveceria_miembros m
     WHERE m.brewery_id = p_brewery_id
       AND m.user_id = auth.uid()
       AND (p_roles IS NULL OR m.rol = ANY (p_roles))
  );
$$;
REVOKE ALL ON FUNCTION public.es_miembro(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_miembro(uuid, text[]) TO authenticated, service_role;

-- ¿Puede escribir? Miembro con rol de escritura y cervecería no archivada. INVOKER.
CREATE FUNCTION interno.puede_escribir(p_brewery_id uuid,
                                       p_roles text[] DEFAULT ARRAY['owner', 'cervecero'])
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT public.es_miembro(p_brewery_id, p_roles)
     AND EXISTS (SELECT 1 FROM public.cervecerias c
                  WHERE c.id = p_brewery_id AND c.archivada_en IS NULL);
$$;
GRANT EXECUTE ON FUNCTION interno.puede_escribir(uuid, text[]) TO authenticated, service_role;

-- Para las guardas INVOKER que toman «no vi la fila» como permiso. La sentencia pasa la RLS con su
-- foto inicial y la consulta del trigger usa otra más nueva: si la membresía se borra entre las
-- dos, la guarda no ve nada. Se llama DESPUÉS de sus consultas. Quien no tiene RLS (service_role,
-- postgres, la purga y las cascadas de las FK) queda fuera. VOLATILE, para que mire de nuevo.
CREATE FUNCTION interno.exigir_miembro(p_brewery_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF row_security_active('public.baches') AND NOT public.es_miembro(p_brewery_id) THEN
    RAISE EXCEPTION 'quien escribe no es miembro de la cervecería: no se guarda' USING ERRCODE = '42501';
  END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION interno.exigir_miembro(uuid) TO authenticated, service_role;

-- Nombre de autoría: sale de la fila de miembro, nunca del cliente (punto 9).
CREATE FUNCTION interno.nombre_autor(p_brewery_id uuid)
RETURNS text
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    (SELECT m.nombre_mostrado FROM public.cerveceria_miembros m
      WHERE m.brewery_id = p_brewery_id AND m.user_id = auth.uid()),
    'Sistema');
$$;
GRANT EXECUTE ON FUNCTION interno.nombre_autor(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- cerveceria_cambios: para bajar sin perder ningún cambio (contrato ola2 §4). `ultimo` es el
-- número del último cambio de la cervecería; la fila queda tomada hasta confirmar, así que el
-- orden de los números es el orden de confirmación. `epoca` se cambia a mano al restaurar.
-- -------------------------------------------------------------------------------------
CREATE TABLE public.cerveceria_cambios (
  brewery_id uuid PRIMARY KEY REFERENCES public.cervecerias (id) ON DELETE CASCADE,
  ultimo     bigint NOT NULL CHECK (ultimo >= 1),
  epoca      uuid NOT NULL DEFAULT gen_random_uuid()
);

-- -------------------------------------------------------------------------------------
-- insumos_propios  (contrato: InsumoPropioGuardado)
-- -------------------------------------------------------------------------------------
CREATE TABLE public.insumos_propios (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id          uuid NOT NULL REFERENCES public.cervecerias (id) ON DELETE CASCADE,
  local_id            text NOT NULL CHECK (interno.texto_ok(local_id, 100)),
  tipo                text NOT NULL CHECK (tipo IN ('fermentable', 'lupulo', 'levadura', 'libre')),
  nombre              text NOT NULL CHECK (interno.texto_ok(nombre, 120)),
  nombre_normalizado  text GENERATED ALWAYS AS (interno.normalizar_nombre(nombre)) STORED,
  fabricante          text NULL CHECK (fabricante IS NULL OR char_length(fabricante) <= 120),
  parametros          jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(parametros) = 'object'),
  costo_unitario      numeric(18,4) NULL CHECK (costo_unitario IS NULL OR costo_unitario >= 0),
  unidad_costo        text NOT NULL CHECK (unidad_costo IN ('kg', 'sobre', 'g', 'ml', 'unidad')),
  moneda              text NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  notas               text NOT NULL DEFAULT '' CHECK (char_length(notas) <= 500),
  alergenos_estado    text NOT NULL DEFAULT 'sin_revisar',
  alergenos           text[] NOT NULL DEFAULT '{}',
  alergenos_detalle   text NULL,
  version             integer NOT NULL DEFAULT 1,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  deleted_at          timestamptz NULL,
  ultima_operacion_id uuid NULL,
  cambio              bigint NOT NULL,                    -- lo pone el servidor (marcar_cambio)
  revision            uuid NOT NULL,                      -- nueva en cada escritura
  CONSTRAINT insumos_propios_alergenos_ok
    CHECK (interno.alergenos_ok(alergenos_estado, alergenos, alergenos_detalle)),
  UNIQUE (brewery_id, local_id),
  UNIQUE (id, brewery_id)                                   -- destino de FK compuestas (guarda 1)
);
-- Índice NO único: dos dispositivos sin conexión pueden crear «Cacao» (E-023 C).
CREATE INDEX insumos_propios_nombre_idx
  ON public.insumos_propios (brewery_id, tipo, nombre_normalizado);
CREATE INDEX insumos_propios_cambio_idx ON public.insumos_propios (brewery_id, cambio);

-- -------------------------------------------------------------------------------------
-- recetas  (contrato: RecetaNube)
-- -------------------------------------------------------------------------------------
CREATE TABLE public.recetas (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id           uuid NOT NULL REFERENCES public.cervecerias (id) ON DELETE CASCADE,
  local_id             text NOT NULL CHECK (interno.texto_ok(local_id, 100)),
  nombre               text NOT NULL CHECK (interno.texto_ok(nombre, 200)),
  estilo_id            text NOT NULL CHECK (interno.texto_ok(estilo_id, 80)),
  estilo_nombre        text NULL CHECK (estilo_nombre IS NULL OR char_length(estilo_nombre) <= 120),
  estilo_propio_nombre text NULL CHECK (estilo_propio_nombre IS NULL
                                        OR interno.texto_ok(estilo_propio_nombre, 80)),
  volumen_ml           integer NOT NULL CHECK (volumen_ml > 0),
  esquema_version      integer NOT NULL CHECK (esquema_version >= 1),
  payload              jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  version              integer NOT NULL DEFAULT 1,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  deleted_at           timestamptz NULL,
  ultima_operacion_id  uuid NULL,
  cambio               bigint NOT NULL,
  revision             uuid NOT NULL,
  -- Un estilo propio nunca usa `sin-estilo` como base (respuesta b de Deivis).
  CONSTRAINT recetas_estilo_propio_base
    CHECK (estilo_propio_nombre IS NULL OR estilo_id <> 'sin-estilo'),
  UNIQUE (brewery_id, local_id),
  UNIQUE (id, brewery_id)
);
CREATE INDEX recetas_actualizadas_idx ON public.recetas (brewery_id, updated_at DESC);
CREATE INDEX recetas_cambio_idx ON public.recetas (brewery_id, cambio);

-- -------------------------------------------------------------------------------------
-- bache_consecutivos: número anual asignado por el servidor en orden de llegada (1a).
-- -------------------------------------------------------------------------------------
CREATE TABLE public.bache_consecutivos (
  brewery_id    uuid NOT NULL REFERENCES public.cervecerias (id) ON DELETE CASCADE,
  anio          integer NOT NULL CHECK (anio BETWEEN 2000 AND 2200),
  ultimo_numero integer NOT NULL DEFAULT 0 CHECK (ultimo_numero >= 0),
  PRIMARY KEY (brewery_id, anio)
);

-- -------------------------------------------------------------------------------------
-- baches  (contrato: BacheRegistrado)
-- -------------------------------------------------------------------------------------
CREATE TABLE public.baches (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id                  uuid NOT NULL REFERENCES public.cervecerias (id) ON DELETE CASCADE,
  local_id                    text NOT NULL CHECK (interno.texto_ok(local_id, 100)),
  -- Identidad
  recipe_id                   uuid NULL,
  numero_bache                integer NULL CHECK (numero_bache IS NULL OR numero_bache > 0),
  numero_provisional          text NOT NULL CHECK (interno.texto_ok(numero_provisional, 40)),
  anio                        integer NULL CHECK (anio IS NULL OR anio BETWEEN 2000 AND 2200),
  codigo                      text GENERATED ALWAYS AS (
                                CASE WHEN anio IS NULL OR numero_bache IS NULL THEN NULL
                                     ELSE anio::text || '-' || lpad(numero_bache::text,
                                       greatest(3, length(numero_bache::text)), '0') END
                              ) STORED,
  nombre_receta               text NOT NULL CHECK (interno.texto_ok(nombre_receta, 200)),
  estilo_id                   text NOT NULL CHECK (interno.texto_ok(estilo_id, 80)),
  estilo_nombre               text NULL CHECK (estilo_nombre IS NULL OR char_length(estilo_nombre) <= 120),
  estilo_propio_nombre        text NULL CHECK (estilo_propio_nombre IS NULL
                                               OR interno.texto_ok(estilo_propio_nombre, 80)),
  estado                      text NOT NULL CHECK (estado IN ('cocinando', 'fermentando', 'empacado', 'cerrado')),
  fecha_coccion               date NOT NULL,
  fecha_empaque               date NULL,
  coccion_local_id            text NULL CHECK (coccion_local_id IS NULL OR char_length(coccion_local_id) <= 100),
  confirmado_distinto_de      uuid[] NOT NULL DEFAULT '{}',
  -- Mediciones (volúmenes en ml enteros)
  litros_plan_ml              integer NOT NULL CHECK (litros_plan_ml > 0),
  litros_fermentador_reales_ml integer NULL CHECK (litros_fermentador_reales_ml IS NULL
                                                   OR litros_fermentador_reales_ml >= 0),
  og_plan                     numeric(6,4) NOT NULL CHECK (og_plan > 0),
  og_real                     numeric(6,4) NULL CHECK (og_real IS NULL OR og_real > 0),
  fg_plan                     numeric(6,4) NOT NULL CHECK (fg_plan > 0),
  fg_real                     numeric(6,4) NULL CHECK (fg_real IS NULL OR fg_real > 0),
  abv_real                    numeric(5,2) NULL CHECK (abv_real IS NULL OR abv_real BETWEEN 0 AND 100),
  ibu_real                    numeric(6,2) NOT NULL CHECK (ibu_real >= 0),
  srm                         numeric(6,2) NOT NULL CHECK (srm >= 0),
  ph_macerado_real            numeric(4,2) NULL CHECK (ph_macerado_real IS NULL OR ph_macerado_real BETWEEN 0 AND 14),
  eficiencia_real_pct         numeric(5,2) NULL CHECK (eficiencia_real_pct IS NULL
                                                       OR eficiencia_real_pct BETWEEN 0 AND 100),
  -- Mermas en ml (la de envasado la calcula cerrar_envasado; el balance lo exige 002)
  litros_lote_ml              integer NULL,
  merma_fermentador_ml        integer NULL,
  merma_envasado_ml           integer NULL,
  merma_confirmada_por        uuid NULL,                  -- lo pone el servidor (criterio 11)
  merma_confirmada_por_nombre text NULL,
  merma_confirmada_en         timestamptz NULL,
  -- Costos (decisión 9)
  moneda                      text NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  costo_total                 numeric(18,2) NULL CHECK (costo_total IS NULL OR costo_total >= 0),
  costo_litro_vendible        numeric(18,4) NULL CHECK (costo_litro_vendible IS NULL
                                                        OR costo_litro_vendible >= 0),
  costo_completo              boolean NOT NULL DEFAULT false,
  -- Alérgenos del bache (respuesta g + E-024). Los códigos los valida 003.
  trazas                      text[] NOT NULL DEFAULT '{}',
  trazas_nota                 text NULL CHECK (trazas_nota IS NULL OR char_length(trazas_nota) <= 300),
  -- Memoria (sin embedding: decisión 4)
  receta_congelada            jsonb NOT NULL CHECK (jsonb_typeof(receta_congelada) = 'object'),
  notas_proceso               text NOT NULL DEFAULT '' CHECK (char_length(notas_proceso) <= 20000),
  notas_cata                  text NOT NULL DEFAULT '' CHECK (char_length(notas_cata) <= 20000),
  resumen_agente              text NOT NULL DEFAULT '' CHECK (char_length(resumen_agente) <= 20000),
  -- Autoría (punto 9: sin FK a auth.users)
  creado_por                  uuid NULL DEFAULT auth.uid(),
  creado_por_nombre           text NOT NULL DEFAULT 'Sistema',
  -- Sync (R1)
  version                     integer NOT NULL DEFAULT 1,
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  deleted_at                  timestamptz NULL,
  ultima_operacion_id         uuid NULL,
  cambio                      bigint NOT NULL,
  revision                    uuid NOT NULL,
  CONSTRAINT baches_receta_fk FOREIGN KEY (recipe_id, brewery_id)
    REFERENCES public.recetas (id, brewery_id) ON DELETE SET NULL (recipe_id),
  CONSTRAINT baches_estilo_propio_base
    CHECK (estilo_propio_nombre IS NULL OR estilo_id <> 'sin-estilo'),
  CONSTRAINT baches_numero_completo CHECK ((anio IS NULL) = (numero_bache IS NULL)),
  CONSTRAINT baches_trazas_ok CHECK (interno.sin_repetidos(trazas)),
  CONSTRAINT baches_mermas_no_negativas CHECK (
        (litros_lote_ml IS NULL OR litros_lote_ml > 0)
    AND (merma_fermentador_ml IS NULL OR merma_fermentador_ml >= 0)
    AND (merma_envasado_ml IS NULL OR merma_envasado_ml >= 0)),
  UNIQUE (brewery_id, local_id),
  UNIQUE (id, brewery_id),
  UNIQUE (brewery_id, anio, numero_bache)
);
CREATE INDEX baches_fecha_idx  ON public.baches (brewery_id, fecha_coccion);
CREATE INDEX baches_receta_idx ON public.baches (brewery_id, recipe_id);
CREATE INDEX baches_cambio_idx ON public.baches (brewery_id, cambio);

-- -------------------------------------------------------------------------------------
-- bache_insumos  (contrato: InsumoDeBache). Foto: copia nombre, unidad, costo y alérgenos.
-- -------------------------------------------------------------------------------------
CREATE TABLE public.bache_insumos (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id           uuid NOT NULL,
  batch_id             uuid NOT NULL,
  tipo                 text NOT NULL CHECK (tipo IN ('fermentable', 'lupulo', 'levadura', 'sal', 'adicion', 'libre')),
  insumo_catalogo_id   text NULL CHECK (insumo_catalogo_id IS NULL OR char_length(insumo_catalogo_id) <= 100),
  custom_ingredient_id uuid NULL,
  nombre               text NOT NULL CHECK (interno.texto_ok(nombre, 120)),
  es_propio            boolean NOT NULL DEFAULT false,
  cantidad             numeric(14,4) NOT NULL CHECK (cantidad > 0),
  unidad               text NOT NULL CHECK (unidad IN ('kg', 'g', 'sobre', 'ml', 'unidad')),
  uso                  text NULL CHECK (uso IS NULL OR uso IN ('macerado', 'hervor', 'fwh', 'whirlpool', 'dryhop', 'fermentacion')),
  etapa                text NOT NULL CHECK (etapa IN ('macerado', 'pre_hervor', 'hervor', 'whirlpool',
                                                      'fermentacion', 'maduracion', 'envasado')),
  dia_relativo         smallint NULL CHECK (dia_relativo IS NULL OR dia_relativo BETWEEN 0 AND 3650),
  minutos              numeric(7,2) NULL CHECK (minutos IS NULL OR minutos >= 0),
  alfa_acidos          numeric(5,2) NULL CHECK (alfa_acidos IS NULL OR alfa_acidos BETWEEN 0 AND 100),
  lovibond             numeric(7,2) NULL CHECK (lovibond IS NULL OR lovibond >= 0),
  atenuacion_pct       numeric(5,2) NULL CHECK (atenuacion_pct IS NULL OR atenuacion_pct BETWEEN 0 AND 100),
  cultivo_tipo         text NULL CHECK (cultivo_tipo IS NULL OR cultivo_tipo IN
                                        ('cerveza', 'vino_uva', 'kveik', 'brett', 'bacteria', 'salvaje', 'mezcla')),
  cultivo_papel        text NULL CHECK (cultivo_papel IS NULL OR cultivo_papel IN ('primaria', 'secundaria')),
  costo_unitario       numeric(18,4) NULL CHECK (costo_unitario IS NULL OR costo_unitario >= 0),
  -- E-026 L1: precio por esta unidad, que puede no ser la de la línea (g, a precio por kg).
  unidad_costo         text NULL CHECK (unidad_costo IS NULL OR unidad_costo IN ('kg', 'sobre', 'g', 'ml', 'unidad')),
  costo_linea          numeric(18,2) NULL CHECK (costo_linea IS NULL OR costo_linea >= 0),
  nota                 text NULL CHECK (nota IS NULL OR char_length(nota) <= 500),
  alergenos_estado     text NOT NULL DEFAULT 'sin_revisar',
  alergenos            text[] NOT NULL DEFAULT '{}',
  alergenos_detalle    text NULL,
  CONSTRAINT bache_insumos_bache_fk FOREIGN KEY (batch_id, brewery_id)
    REFERENCES public.baches (id, brewery_id) ON DELETE CASCADE,
  -- Guarda 1 (Centinela, E-024): el insumo propio no cruza de cervecería.
  CONSTRAINT bache_insumos_insumo_fk FOREIGN KEY (custom_ingredient_id, brewery_id)
    REFERENCES public.insumos_propios (id, brewery_id) ON DELETE SET NULL (custom_ingredient_id),
  CONSTRAINT bache_insumos_costo_con_unidad
    CHECK ((costo_unitario IS NULL) = (unidad_costo IS NULL)),
  CONSTRAINT bache_insumos_cultivo_solo_levadura
    CHECK (tipo = 'levadura' OR (cultivo_tipo IS NULL AND cultivo_papel IS NULL)),
  CONSTRAINT bache_insumos_alergenos_ok
    CHECK (interno.alergenos_ok(alergenos_estado, alergenos, alergenos_detalle))
);
CREATE INDEX bache_insumos_bache_idx  ON public.bache_insumos (batch_id);
CREATE INDEX bache_insumos_nombre_idx ON public.bache_insumos (brewery_id, tipo, lower(nombre));
CREATE INDEX bache_insumos_propio_idx ON public.bache_insumos (brewery_id, custom_ingredient_id)
  WHERE custom_ingredient_id IS NOT NULL;
CREATE INDEX bache_insumos_catalogo_idx ON public.bache_insumos (brewery_id, insumo_catalogo_id)
  WHERE insumo_catalogo_id IS NOT NULL;

-- =====================================================================================
-- Triggers
-- =====================================================================================

-- R1 y decisión 2: el servidor pone id, version, updated_at y revision. El cliente no los elige.
CREATE FUNCTION interno.sync_al_insertar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.id := gen_random_uuid();
  NEW.version := 1;
  NEW.updated_at := now();
  NEW.revision := gen_random_uuid();
  RETURN NEW;
END;
$$;

CREATE FUNCTION interno.sync_al_actualizar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.brewery_id IS DISTINCT FROM OLD.brewery_id THEN
    RAISE EXCEPTION 'id y brewery_id no se cambian' USING ERRCODE = '42501';
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  NEW.revision := gen_random_uuid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER insumos_propios_sync_ins BEFORE INSERT ON public.insumos_propios
  FOR EACH ROW EXECUTE FUNCTION interno.sync_al_insertar();
CREATE TRIGGER insumos_propios_sync_upd BEFORE UPDATE ON public.insumos_propios
  FOR EACH ROW EXECUTE FUNCTION interno.sync_al_actualizar();
CREATE TRIGGER recetas_sync_ins BEFORE INSERT ON public.recetas
  FOR EACH ROW EXECUTE FUNCTION interno.sync_al_insertar();
CREATE TRIGGER recetas_sync_upd BEFORE UPDATE ON public.recetas
  FOR EACH ROW EXECUTE FUNCTION interno.sync_al_actualizar();
CREATE TRIGGER baches_sync_ins BEFORE INSERT ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.sync_al_insertar();
CREATE TRIGGER baches_sync_upd BEFORE UPDATE ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.sync_al_actualizar();

-- Autoría y número de bache al insertar. El número lo asigna el servidor en orden de llegada.
CREATE FUNCTION interno.baches_al_insertar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.creado_por := auth.uid();
  NEW.creado_por_nombre := interno.nombre_autor(NEW.brewery_id);
  NEW.merma_confirmada_por := NULL;
  NEW.merma_confirmada_por_nombre := NULL;
  NEW.merma_confirmada_en := NULL;
  NEW.merma_envasado_ml := NULL;
  IF NEW.estado NOT IN ('cocinando', 'fermentando') THEN
    RAISE EXCEPTION 'un bache nace cocinando o fermentando; se empaca con cerrar_envasado'
      USING ERRCODE = '23514';
  END IF;
  NEW.anio := extract(year FROM NEW.fecha_coccion)::integer;
  NEW.numero_bache := public.asignar_numero_bache(NEW.brewery_id, NEW.anio);
  RETURN NEW;
END;
$$;

-- Consecutivo anual. Atómico: INSERT … ON CONFLICT DO UPDATE toma el candado de la fila.
-- Es una RPC congelada (RPC_FASE_0); el trigger de baches la usa.
CREATE FUNCTION public.asignar_numero_bache(p_brewery_id uuid, p_anio integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_numero integer;
BEGIN
  -- Sin sesión (auth.uid() NULL) solo llega el servidor: service_role o una migración.
  IF auth.uid() IS NOT NULL AND NOT interno.puede_escribir(p_brewery_id) THEN
    RAISE EXCEPTION 'sin permiso para escribir en esta cervecería' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.bache_consecutivos AS c (brewery_id, anio, ultimo_numero)
  VALUES (p_brewery_id, p_anio, 1)
  ON CONFLICT (brewery_id, anio) DO UPDATE SET ultimo_numero = c.ultimo_numero + 1
  RETURNING c.ultimo_numero INTO v_numero;
  RETURN v_numero;
END;
$$;
REVOKE ALL ON FUNCTION public.asignar_numero_bache(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.asignar_numero_bache(uuid, integer) TO authenticated, service_role;

CREATE TRIGGER baches_al_insertar BEFORE INSERT ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.baches_al_insertar();

-- El consecutivo solo sube: nadie lo baja para repetir números.
CREATE FUNCTION interno.consecutivo_solo_sube()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.ultimo_numero < OLD.ultimo_numero
     OR NEW.brewery_id IS DISTINCT FROM OLD.brewery_id
     OR NEW.anio IS DISTINCT FROM OLD.anio THEN
    RAISE EXCEPTION 'el consecutivo solo sube' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER bache_consecutivos_solo_sube BEFORE UPDATE ON public.bache_consecutivos
  FOR EACH ROW EXECUTE FUNCTION interno.consecutivo_solo_sube();

-- El contador solo sube, de uno en uno, y nace en 1. La época se cambia sin moverlo; a
-- authenticated no se le concede esa columna.
CREATE FUNCTION interno.cambios_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.ultimo <> 1 THEN
      RAISE EXCEPTION 'el contador nace en 1' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.brewery_id IS DISTINCT FROM OLD.brewery_id
     OR NEW.ultimo NOT IN (OLD.ultimo, OLD.ultimo + 1)
     OR (NEW.epoca IS DISTINCT FROM OLD.epoca AND NEW.ultimo <> OLD.ultimo) THEN
    RAISE EXCEPTION 'el contador solo sube, de uno en uno' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER cerveceria_cambios_guarda BEFORE INSERT OR UPDATE ON public.cerveceria_cambios
  FOR EACH ROW EXECUTE FUNCTION interno.cambios_guarda();

-- Cada alta y cada cambio toman el siguiente número, igual que el consecutivo. Por nombre (zz)
-- corre después de baches_al_actualizar, que en un cerrado compara la fila entera, y de
-- baches_al_insertar: el orden de los candados es consecutivo y después contador.
-- Corre antes que la RLS de la tabla. A quien no puede escribir no se le toca el contador: se
-- marca con 0 y habla la RLS de siempre.
CREATE FUNCTION interno.marcar_cambio()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF row_security_active('public.cerveceria_cambios') AND NOT interno.puede_escribir(NEW.brewery_id) THEN
    NEW.cambio := 0;
    RETURN NEW;
  END IF;
  INSERT INTO public.cerveceria_cambios AS c (brewery_id, ultimo)
  VALUES (NEW.brewery_id, 1)
  ON CONFLICT (brewery_id) DO UPDATE SET ultimo = c.ultimo + 1
  RETURNING c.ultimo INTO NEW.cambio;
  RETURN NEW;
END;
$$;

-- El 0 que la RLS dejó pasar es de quien perdió el permiso a mitad: su foto de la sentencia
-- todavía lo tenía. Sin número nuevo nadie bajaría ese cambio, así que no se guarda.
CREATE FUNCTION interno.cambio_sin_permiso()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'quien escribe ya no puede escribir en la cervecería: no se guarda'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER insumos_propios_zz_cambio BEFORE INSERT OR UPDATE ON public.insumos_propios
  FOR EACH ROW EXECUTE FUNCTION interno.marcar_cambio();
CREATE TRIGGER recetas_zz_cambio BEFORE INSERT OR UPDATE ON public.recetas
  FOR EACH ROW EXECUTE FUNCTION interno.marcar_cambio();
CREATE TRIGGER baches_zz_cambio BEFORE INSERT OR UPDATE ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.marcar_cambio();
CREATE TRIGGER insumos_propios_zz_sin_permiso AFTER INSERT OR UPDATE ON public.insumos_propios
  FOR EACH ROW WHEN (NEW.cambio = 0) EXECUTE FUNCTION interno.cambio_sin_permiso();
CREATE TRIGGER recetas_zz_sin_permiso AFTER INSERT OR UPDATE ON public.recetas
  FOR EACH ROW WHEN (NEW.cambio = 0) EXECUTE FUNCTION interno.cambio_sin_permiso();
CREATE TRIGGER baches_zz_sin_permiso AFTER INSERT OR UPDATE ON public.baches
  FOR EACH ROW WHEN (NEW.cambio = 0) EXECUTE FUNCTION interno.cambio_sin_permiso();

-- Bache: reglas al actualizar.
--  * Lo que pone el servidor no lo cambia el cliente (número, año, autoría).
--  * Confirmar la merma (criterio 11): si cambia cualquier merma, la confirmación se borra.
--    Confirmar es pasar merma_confirmada_por de NULL a cualquier valor: el servidor lo
--    reemplaza por auth.uid(), con nombre y hora propios. Por eso cerrar_envasado escribe las
--    mermas y confirma en dos sentencias.
--  * Bache cerrado (2a): solo cambian notas_cata, deleted_at y, por corregir_envasado,
--    merma_envasado_ml y la confirmación. El balance de 002 hace que esa merma no se pueda
--    inventar.
CREATE FUNCTION interno.baches_al_actualizar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_mermas_cambian boolean;
BEGIN
  IF NEW.numero_bache IS DISTINCT FROM OLD.numero_bache
     OR NEW.anio IS DISTINCT FROM OLD.anio
     OR NEW.creado_por IS DISTINCT FROM OLD.creado_por
     OR NEW.creado_por_nombre IS DISTINCT FROM OLD.creado_por_nombre THEN
    RAISE EXCEPTION 'número, año y autoría los pone el servidor' USING ERRCODE = '42501';
  END IF;
  IF NEW.fecha_coccion IS DISTINCT FROM OLD.fecha_coccion
     AND extract(year FROM NEW.fecha_coccion) <> OLD.anio THEN
    RAISE EXCEPTION 'la fecha de cocción no puede cambiar de año: el número ya es de ese año'
      USING ERRCODE = '23514';
  END IF;

  -- Empacado no se reabre: los envases ya están y los cambios van por corregir_envasado.
  IF OLD.estado = 'empacado' AND NEW.estado NOT IN ('empacado', 'cerrado') THEN
    RAISE EXCEPTION 'un bache empacado no se reabre: los envases se cambian con corregir_envasado'
      USING ERRCODE = '23514';
  END IF;

  v_mermas_cambian := NEW.litros_lote_ml IS DISTINCT FROM OLD.litros_lote_ml
                   OR NEW.merma_fermentador_ml IS DISTINCT FROM OLD.merma_fermentador_ml
                   OR NEW.merma_envasado_ml IS DISTINCT FROM OLD.merma_envasado_ml;

  IF v_mermas_cambian OR NEW.merma_confirmada_por IS NULL THEN
    NEW.merma_confirmada_por := NULL;
    NEW.merma_confirmada_por_nombre := NULL;
    NEW.merma_confirmada_en := NULL;
  ELSIF OLD.merma_confirmada_por IS NULL THEN
    -- Confirmación nueva: la firma el servidor, nunca el valor que mandó el cliente.
    NEW.merma_confirmada_por := auth.uid();
    NEW.merma_confirmada_por_nombre := interno.nombre_autor(NEW.brewery_id);
    NEW.merma_confirmada_en := now();
  ELSE
    NEW.merma_confirmada_por := OLD.merma_confirmada_por;
    NEW.merma_confirmada_por_nombre := OLD.merma_confirmada_por_nombre;
    NEW.merma_confirmada_en := OLD.merma_confirmada_en;
  END IF;

  IF OLD.estado = 'cerrado' THEN
    -- `codigo` es generada: en un trigger BEFORE todavía no está calculada en NEW.
    IF (to_jsonb(NEW) - ARRAY['notas_cata', 'deleted_at', 'merma_envasado_ml',
                              'merma_confirmada_por', 'merma_confirmada_por_nombre',
                              'merma_confirmada_en', 'version', 'updated_at',
                              'ultima_operacion_id', 'codigo'])
       IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['notas_cata', 'deleted_at', 'merma_envasado_ml',
                              'merma_confirmada_por', 'merma_confirmada_por_nombre',
                              'merma_confirmada_en', 'version', 'updated_at',
                              'ultima_operacion_id', 'codigo']) THEN
      RAISE EXCEPTION 'bache cerrado: solo cambian notas_cata y deleted_at (decisión 2a)'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER baches_al_actualizar BEFORE UPDATE ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.baches_al_actualizar();

-- Purga (respuesta b de Deivis, 21-dic): una cervecería archivada hace 30 días o más y sin
-- miembros se purga. Es la única excepción a «lo cerrado no se borra» y a «solo se agrega»: las
-- guardas de borrado preguntan esto. Sale de los datos, no de una variable de sesión, así que
-- nadie lo puede fingir: sin miembros, ningún authenticated pasa la RLS de esa cervecería.
-- La purga la hace interno.purgar_cervecerias_archivadas() (004).
CREATE FUNCTION interno.en_purga(p_brewery_id uuid)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.cervecerias c
     WHERE c.id = p_brewery_id
       AND c.archivada_en <= now() - interval '30 days'
       AND NOT EXISTS (SELECT 1 FROM public.cerveceria_miembros m WHERE m.brewery_id = c.id));
$$;

-- Un bache cerrado no se borra nunca (se marca deleted_at; y si fue a Hola, 002 lo frena),
-- salvo en la purga de su cervecería.
CREATE FUNCTION interno.baches_al_borrar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.estado = 'cerrado' AND NOT interno.en_purga(OLD.brewery_id) THEN
    RAISE EXCEPTION 'un bache cerrado no se borra (decisión 2a)' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER baches_al_borrar BEFORE DELETE ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.baches_al_borrar();

-- Líneas del bache: con el bache cerrado no cambia nada, salvo el SET NULL de la FK del insumo
-- (guardas §1.6: si se borra el insumo, la línea conserva su copia). Un libre exige el insumo
-- al crearse (trigger, no CHECK, para que el SET NULL siga funcionando).
CREATE FUNCTION interno.bache_insumos_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_estado text;
  v_batch  uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.batch_id ELSE NEW.batch_id END;
BEGIN
  -- El bache se toma con candado: quien lo cierra o marca el costo completo espera, y al revés.
  -- NO KEY UPDATE y no SHARE: después se actualiza, y dos altas de libres se trabarían entre sí.
  SELECT b.estado INTO v_estado FROM public.baches b WHERE b.id = v_batch FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    -- Sin permiso de escritura no se puede tomar: se lee sin candado y lo frena la RLS, o
    -- bache_insumos_sin_candado si el permiso se perdió a mitad.
    SELECT b.estado INTO v_estado FROM public.baches b WHERE b.id = v_batch;
  END IF;
  PERFORM interno.exigir_miembro(CASE WHEN TG_OP = 'DELETE' THEN OLD.brewery_id ELSE NEW.brewery_id END);

  IF TG_OP = 'INSERT' THEN
    NEW.id := gen_random_uuid();
    IF NEW.tipo = 'libre' AND NEW.custom_ingredient_id IS NULL THEN
      RAISE EXCEPTION 'un ingrediente libre nace de un insumo propio (D21.5)' USING ERRCODE = '23514';
    END IF;
    IF v_estado = 'cerrado' THEN
      RAISE EXCEPTION 'bache cerrado: no se agregan líneas' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.brewery_id IS DISTINCT FROM OLD.brewery_id
       OR NEW.batch_id IS DISTINCT FROM OLD.batch_id THEN
      RAISE EXCEPTION 'id, brewery_id y batch_id no se cambian' USING ERRCODE = '42501';
    END IF;
    IF v_estado = 'cerrado'
       AND NOT (OLD.custom_ingredient_id IS NOT NULL AND NEW.custom_ingredient_id IS NULL
                AND (to_jsonb(NEW) - 'custom_ingredient_id') = (to_jsonb(OLD) - 'custom_ingredient_id')) THEN
      RAISE EXCEPTION 'bache cerrado: sus líneas no cambian' USING ERRCODE = '23514';
    END IF;
    -- Solo al pasar a libre: una que ya lo es se queda sin insumo cuando lo borran (SET NULL).
    IF NEW.tipo = 'libre' AND OLD.tipo <> 'libre' AND NEW.custom_ingredient_id IS NULL THEN
      RAISE EXCEPTION 'un ingrediente libre nace de un insumo propio (D21.5)' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  -- DELETE (el borrado en cascada de un bache abierto pasa; el de uno cerrado ya lo frenó baches)
  IF v_estado = 'cerrado' AND NOT interno.en_purga(OLD.brewery_id) THEN
    RAISE EXCEPTION 'bache cerrado: sus líneas no se borran' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER bache_insumos_guarda BEFORE INSERT OR UPDATE OR DELETE ON public.bache_insumos
  FOR EACH ROW EXECUTE FUNCTION interno.bache_insumos_guarda();

-- Un bache con libres no tiene el costo completo (D21.5 + respuesta c).
CREATE FUNCTION interno.bache_insumos_libre_costo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  UPDATE public.baches SET costo_completo = false
   WHERE id = NEW.batch_id AND costo_completo;
  -- Sin RLS a favor el UPDATE no toca nada: quien ya no es miembro, quien bajó a lectura o una
  -- cervecería archivada. En los dos últimos el bache todavía se ve.
  PERFORM interno.exigir_miembro(NEW.brewery_id);
  IF EXISTS (SELECT 1 FROM public.baches WHERE id = NEW.batch_id AND costo_completo) THEN
    RAISE EXCEPTION 'no se pudo marcar el costo como incompleto: no se guarda' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER bache_insumos_libre_costo AFTER INSERT OR UPDATE OF tipo ON public.bache_insumos
  FOR EACH ROW WHEN (NEW.tipo = 'libre') EXECUTE FUNCTION interno.bache_insumos_libre_costo();

-- A quien bajan a lectura, o le archivan la cervecería, a mitad de la escritura no se le devuelve
-- la fila al pedir el candado, y sin candado no se sabe si cerraron el bache: no se guarda. Va en
-- AFTER, detrás de la RLS, y por nombre corre después de bache_insumos_libre_costo.
CREATE FUNCTION interno.bache_insumos_sin_candado()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF row_security_active('public.baches') THEN
    PERFORM 1 FROM public.baches
      WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.batch_id ELSE NEW.batch_id END
      FOR NO KEY UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no se pudo tomar el bache: no se guarda' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER bache_insumos_sin_candado AFTER INSERT OR UPDATE OR DELETE ON public.bache_insumos
  FOR EACH ROW EXECUTE FUNCTION interno.bache_insumos_sin_candado();

CREATE FUNCTION interno.baches_costo_completo()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.costo_completo AND EXISTS (
       SELECT 1 FROM public.bache_insumos i WHERE i.batch_id = NEW.id AND i.tipo = 'libre') THEN
    RAISE EXCEPTION 'un bache con ingredientes libres no tiene el costo completo' USING ERRCODE = '23514';
  END IF;
  PERFORM interno.exigir_miembro(NEW.brewery_id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER baches_costo_completo BEFORE UPDATE OF costo_completo ON public.baches
  FOR EACH ROW EXECUTE FUNCTION interno.baches_costo_completo();

-- -------------------------------------------------------------------------------------
-- Cervecerías y miembros (política H)
-- -------------------------------------------------------------------------------------
CREATE FUNCTION interno.cervecerias_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = NEW.zona_horaria) THEN
    RAISE EXCEPTION 'zona horaria desconocida: %', NEW.zona_horaria USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.id := gen_random_uuid();
    NEW.creado_por := auth.uid();
    NEW.fundada_en := NULL;
    NEW.archivada_en := NULL;
    NEW.creado_en := now();
    NEW.updated_at := now();
    IF NEW.creado_por IS NULL THEN
      RAISE EXCEPTION 'crear una cervecería exige una sesión' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.creado_por IS DISTINCT FROM OLD.creado_por
     OR NEW.creado_en IS DISTINCT FROM OLD.creado_en OR NEW.local_id IS DISTINCT FROM OLD.local_id THEN
    RAISE EXCEPTION 'id, local_id y autoría no se cambian' USING ERRCODE = '42501';
  END IF;
  -- fundada_en: una sola vez, de NULL a ahora, y solo si ya hay un owner.
  IF NEW.fundada_en IS DISTINCT FROM OLD.fundada_en THEN
    IF OLD.fundada_en IS NOT NULL OR NOT public.es_miembro(NEW.id, ARRAY['owner']) THEN
      RAISE EXCEPTION 'fundada_en se marca una sola vez' USING ERRCODE = '42501';
    END IF;
    NEW.fundada_en := now();
  END IF;
  -- Archivar (política H): solo si no quedan otros miembros. Desarchivar: lo hace un owner.
  IF NEW.archivada_en IS DISTINCT FROM OLD.archivada_en THEN
    IF NEW.archivada_en IS NOT NULL THEN
      IF OLD.archivada_en IS NOT NULL THEN
        NEW.archivada_en := OLD.archivada_en;
      ELSIF EXISTS (SELECT 1 FROM public.cerveceria_miembros m
                     WHERE m.brewery_id = NEW.id AND m.user_id IS DISTINCT FROM auth.uid()) THEN
        RAISE EXCEPTION 'con otros miembros no se archiva: primero se traspasa (política H)'
          USING ERRCODE = '23514';
      ELSE
        PERFORM interno.exigir_miembro(NEW.id);         -- sin ser miembro no se ven los demás
        NEW.archivada_en := now();
      END IF;
    ELSE
      -- Irse y desarchivar a la vez dejaba una cervecería activa y sin nadie, que no se purga.
      PERFORM interno.exigir_miembro(NEW.id);
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER cervecerias_guarda BEFORE INSERT OR UPDATE ON public.cervecerias
  FOR EACH ROW EXECUTE FUNCTION interno.cervecerias_guarda();

-- Miembros: solo un owner cambia roles (un miembro puede cambiar su propio nombre).
CREATE FUNCTION interno.miembros_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.creado_en := now();
    RETURN NEW;
  END IF;
  IF NEW.brewery_id IS DISTINCT FROM OLD.brewery_id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.creado_en IS DISTINCT FROM OLD.creado_en THEN
    RAISE EXCEPTION 'brewery_id y user_id no se cambian' USING ERRCODE = '42501';
  END IF;
  IF NEW.rol IS DISTINCT FROM OLD.rol AND auth.uid() IS NOT NULL
     AND NOT public.es_miembro(NEW.brewery_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'solo un owner cambia roles' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER miembros_guarda BEFORE INSERT OR UPDATE ON public.cerveceria_miembros
  FOR EACH ROW EXECUTE FUNCTION interno.miembros_guarda();

-- Al entrar el primer owner, la cervecería queda fundada (cierra el alta de §3.5).
CREATE FUNCTION interno.miembros_fundar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  UPDATE public.cervecerias SET fundada_en = now()
   WHERE id = NEW.brewery_id AND fundada_en IS NULL;
  RETURN NULL;
END;
$$;
CREATE TRIGGER miembros_fundar AFTER INSERT ON public.cerveceria_miembros
  FOR EACH ROW WHEN (NEW.rol = 'owner') EXECUTE FUNCTION interno.miembros_fundar();

-- Agregar a alguien toma la cervecería con candado, el mismo orden que archivar y que la regla del
-- último owner: ninguno de los dos pasa sin ver al otro. La condición va en la consulta del candado
-- para que, al terminar la espera, se evalúe sobre la fila nueva. Va en AFTER: quien crea la
-- cervecería ya es owner y puede tomarlo.
CREATE FUNCTION interno.miembros_candado()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NOT row_security_active('public.cervecerias') THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.cervecerias
    WHERE id = NEW.brewery_id AND archivada_en IS NULL
    FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT public.es_miembro(NEW.brewery_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'la cervecería está archivada o quien escribe ya no es owner: no entra el miembro'
      USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER miembros_candado AFTER INSERT ON public.cerveceria_miembros
  FOR EACH ROW EXECUTE FUNCTION interno.miembros_candado();

-- Política H: siempre queda al menos un owner (guardas §3).
-- * Diferido: un traspaso (ascender a B y bajar a A) pasa en cualquier orden.
-- * Candado FOR UPDATE sobre la cervecería antes de contar: dos owners que se quitan el rol a
--   la vez quedan en fila, y el segundo ve el cambio del primero (READ COMMITTED: cada
--   sentencia de plpgsql toma una foto nueva).
-- * Sin owners y sin ningún miembro: la cervecería se archiva sola (el único dueño borró su
--   cuenta o se fue). Sin owners pero con miembros: error, el traspaso es obligatorio.
-- * Una archivada solo puede quedar sin owner si queda sin nadie: quien está solo y se baja el
--   rol la dejaría sin quién la desarchive.
-- EXCEPCIÓN APROBADA (Cerebro, 21-dic; la revisa Centinela). Es SECURITY DEFINER porque,
-- cuando un owner se va por su cuenta, la RLS
-- ya no le deja ver la cervecería ni a los demás miembros, y contaría 0. Es una función de
-- trigger (no se puede llamar como RPC), en el esquema `interno` y con search_path vacío.
CREATE FUNCTION interno.verificar_dueno_minimo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owners   integer;
  v_miembros integer;
  v_archivada timestamptz;
BEGIN
  SELECT c.archivada_en INTO v_archivada
    FROM public.cervecerias c WHERE c.id = OLD.brewery_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;               -- la cervecería misma se está borrando
  END IF;

  SELECT count(*) FILTER (WHERE m.rol = 'owner'), count(*)
    INTO v_owners, v_miembros
    FROM public.cerveceria_miembros m WHERE m.brewery_id = OLD.brewery_id;

  IF v_owners > 0 OR (v_archivada IS NOT NULL AND v_miembros = 0) THEN
    RETURN NULL;
  END IF;
  IF v_miembros = 0 THEN
    UPDATE public.cervecerias SET archivada_en = now() WHERE id = OLD.brewery_id;
    RETURN NULL;
  END IF;
  -- En una archivada no se agrega a nadie: ahí «primero se traspasa» no se puede cumplir.
  IF v_archivada IS NOT NULL THEN
    RAISE EXCEPTION 'la cervecería se queda sin owner: desarchívala primero, o sal de la cervecería (política H)'
      USING ERRCODE = '23514';
  END IF;
  RAISE EXCEPTION 'la cervecería se queda sin owner: primero se traspasa el rol (política H)'
    USING ERRCODE = '23514';
END;
$$;
REVOKE ALL ON FUNCTION interno.verificar_dueno_minimo() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER miembros_dueno_minimo_del
  AFTER DELETE ON public.cerveceria_miembros
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.rol = 'owner')
  EXECUTE FUNCTION interno.verificar_dueno_minimo();
CREATE CONSTRAINT TRIGGER miembros_dueno_minimo_upd
  AFTER UPDATE OF rol ON public.cerveceria_miembros
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.rol = 'owner' AND NEW.rol <> 'owner')
  EXECUTE FUNCTION interno.verificar_dueno_minimo();

-- =====================================================================================
-- RLS y privilegios (criterios 2 y 3)
-- =====================================================================================
ALTER TABLE public.cervecerias         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cerveceria_miembros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.insumos_propios     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recetas             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bache_consecutivos  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.baches              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bache_insumos       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cerveceria_cambios  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cervecerias, public.cerveceria_miembros, public.insumos_propios,
              public.recetas, public.bache_consecutivos, public.baches, public.bache_insumos,
              public.cerveceria_cambios
  FROM PUBLIC, anon, authenticated;

-- cervecerias -----------------------------------------------------------------------
GRANT SELECT ON public.cervecerias TO authenticated;
GRANT INSERT (local_id, nombre, pais, zona_horaria, moneda, altitud_metros, umbral_merma_pct)
  ON public.cervecerias TO authenticated;
GRANT UPDATE (nombre, pais, zona_horaria, moneda, altitud_metros, umbral_merma_pct,
              fundada_en, archivada_en)
  ON public.cervecerias TO authenticated;
-- Sin DELETE: la purga la hace el servidor (interno.purgar_cervecerias_archivadas, 004).

CREATE POLICY cervecerias_select ON public.cervecerias FOR SELECT TO authenticated
  USING (public.es_miembro(id) OR (creado_por = auth.uid() AND fundada_en IS NULL));
CREATE POLICY cervecerias_insert ON public.cervecerias FOR INSERT TO authenticated
  WITH CHECK (creado_por = auth.uid());
CREATE POLICY cervecerias_update ON public.cervecerias FOR UPDATE TO authenticated
  USING (public.es_miembro(id, ARRAY['owner']))
  WITH CHECK (public.es_miembro(id, ARRAY['owner']));

-- cerveceria_miembros -----------------------------------------------------------------
GRANT SELECT ON public.cerveceria_miembros TO authenticated;
GRANT INSERT (brewery_id, user_id, rol, nombre_mostrado) ON public.cerveceria_miembros TO authenticated;
GRANT UPDATE (rol, nombre_mostrado) ON public.cerveceria_miembros TO authenticated;
GRANT DELETE ON public.cerveceria_miembros TO authenticated;

CREATE POLICY miembros_select ON public.cerveceria_miembros FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
-- Alta: un owner agrega miembros; o el creador se agrega como primer owner UNA sola vez
-- (cervecería sin fundar y no archivada). Invitar por código es de la Ola 2 (ADR-001).
CREATE POLICY miembros_insert ON public.cerveceria_miembros FOR INSERT TO authenticated
  WITH CHECK (
    interno.puede_escribir(brewery_id, ARRAY['owner'])
    OR (user_id = auth.uid() AND rol = 'owner'
        AND EXISTS (SELECT 1 FROM public.cervecerias c
                     WHERE c.id = brewery_id AND c.creado_por = auth.uid()
                       AND c.fundada_en IS NULL AND c.archivada_en IS NULL))
  );
CREATE POLICY miembros_update ON public.cerveceria_miembros FOR UPDATE TO authenticated
  USING (public.es_miembro(brewery_id, ARRAY['owner']) OR user_id = auth.uid())
  WITH CHECK (public.es_miembro(brewery_id, ARRAY['owner']) OR user_id = auth.uid());
-- Un owner saca a cualquiera; cualquiera se va solo. El trigger diferido cuida al último owner.
CREATE POLICY miembros_delete ON public.cerveceria_miembros FOR DELETE TO authenticated
  USING (public.es_miembro(brewery_id, ARRAY['owner']) OR user_id = auth.uid());

-- Tablas de datos de la cervecería ------------------------------------------------------
GRANT SELECT ON public.insumos_propios, public.recetas, public.baches, public.bache_insumos,
                public.bache_consecutivos TO authenticated;

GRANT INSERT (brewery_id, local_id, tipo, nombre, fabricante, parametros, costo_unitario,
              unidad_costo, moneda, notas, alergenos_estado, alergenos, alergenos_detalle,
              deleted_at, ultima_operacion_id)
  ON public.insumos_propios TO authenticated;
GRANT UPDATE (tipo, nombre, fabricante, parametros, costo_unitario, unidad_costo, moneda, notas,
              alergenos_estado, alergenos, alergenos_detalle, deleted_at, ultima_operacion_id)
  ON public.insumos_propios TO authenticated;

GRANT INSERT (brewery_id, local_id, nombre, estilo_id, estilo_nombre, estilo_propio_nombre,
              volumen_ml, esquema_version, payload, deleted_at, ultima_operacion_id)
  ON public.recetas TO authenticated;
GRANT UPDATE (nombre, estilo_id, estilo_nombre, estilo_propio_nombre, volumen_ml,
              esquema_version, payload, deleted_at, ultima_operacion_id)
  ON public.recetas TO authenticated;

GRANT INSERT (brewery_id, local_id, recipe_id, numero_provisional, nombre_receta, estilo_id,
              estilo_nombre, estilo_propio_nombre, estado, fecha_coccion, fecha_empaque,
              coccion_local_id, confirmado_distinto_de, litros_plan_ml,
              litros_fermentador_reales_ml, og_plan, og_real, fg_plan, fg_real, abv_real,
              ibu_real, srm, ph_macerado_real, eficiencia_real_pct, moneda, costo_total,
              costo_litro_vendible, costo_completo, trazas, trazas_nota, receta_congelada,
              notas_proceso, notas_cata, resumen_agente, ultima_operacion_id)
  ON public.baches TO authenticated;
-- litros_lote_ml, mermas y su confirmación: el balance diferido de 002 impide inventarlas.
GRANT UPDATE (recipe_id, nombre_receta, estilo_id, estilo_nombre, estilo_propio_nombre, estado,
              fecha_coccion, fecha_empaque, coccion_local_id, confirmado_distinto_de,
              litros_plan_ml, litros_fermentador_reales_ml, og_plan, og_real, fg_plan, fg_real,
              abv_real, ibu_real, srm, ph_macerado_real, eficiencia_real_pct,
              litros_lote_ml, merma_fermentador_ml, merma_envasado_ml, merma_confirmada_por,
              moneda, costo_total, costo_litro_vendible, costo_completo, trazas, trazas_nota,
              receta_congelada, notas_proceso, notas_cata, resumen_agente, deleted_at,
              ultima_operacion_id)
  ON public.baches TO authenticated;

GRANT INSERT (brewery_id, batch_id, tipo, insumo_catalogo_id, custom_ingredient_id, nombre,
              es_propio, cantidad, unidad, uso, etapa, dia_relativo, minutos, alfa_acidos,
              lovibond, atenuacion_pct, cultivo_tipo, cultivo_papel, costo_unitario, unidad_costo,
              costo_linea, nota, alergenos_estado, alergenos, alergenos_detalle)
  ON public.bache_insumos TO authenticated;
GRANT UPDATE (tipo, insumo_catalogo_id, custom_ingredient_id, nombre, es_propio, cantidad,
              unidad, uso, etapa, dia_relativo, minutos, alfa_acidos, lovibond, atenuacion_pct,
              cultivo_tipo, cultivo_papel, costo_unitario, unidad_costo, costo_linea, nota,
              alergenos_estado, alergenos, alergenos_detalle)
  ON public.bache_insumos TO authenticated;
GRANT DELETE ON public.bache_insumos TO authenticated;     -- antes de cerrar se editan líneas

GRANT INSERT (brewery_id, anio, ultimo_numero) ON public.bache_consecutivos TO authenticated;
GRANT UPDATE (ultimo_numero) ON public.bache_consecutivos TO authenticated;

-- El contador: `epoca` no se concede.
GRANT SELECT ON public.cerveceria_cambios TO authenticated;
GRANT INSERT (brewery_id, ultimo) ON public.cerveceria_cambios TO authenticated;
GRANT UPDATE (ultimo) ON public.cerveceria_cambios TO authenticated;

-- Políticas: leer = miembro; escribir = owner o cervecero de una cervecería no archivada.
CREATE POLICY insumos_propios_select ON public.insumos_propios FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY insumos_propios_insert ON public.insumos_propios FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id));
CREATE POLICY insumos_propios_update ON public.insumos_propios FOR UPDATE TO authenticated
  USING (interno.puede_escribir(brewery_id)) WITH CHECK (interno.puede_escribir(brewery_id));

CREATE POLICY recetas_select ON public.recetas FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY recetas_insert ON public.recetas FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id));
CREATE POLICY recetas_update ON public.recetas FOR UPDATE TO authenticated
  USING (interno.puede_escribir(brewery_id)) WITH CHECK (interno.puede_escribir(brewery_id));

CREATE POLICY baches_select ON public.baches FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY baches_insert ON public.baches FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id));
CREATE POLICY baches_update ON public.baches FOR UPDATE TO authenticated
  USING (interno.puede_escribir(brewery_id)) WITH CHECK (interno.puede_escribir(brewery_id));

CREATE POLICY bache_insumos_select ON public.bache_insumos FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY bache_insumos_insert ON public.bache_insumos FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id));
CREATE POLICY bache_insumos_update ON public.bache_insumos FOR UPDATE TO authenticated
  USING (interno.puede_escribir(brewery_id)) WITH CHECK (interno.puede_escribir(brewery_id));
CREATE POLICY bache_insumos_delete ON public.bache_insumos FOR DELETE TO authenticated
  USING (interno.puede_escribir(brewery_id));

CREATE POLICY consecutivos_select ON public.bache_consecutivos FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY consecutivos_insert ON public.bache_consecutivos FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id));
CREATE POLICY consecutivos_update ON public.bache_consecutivos FOR UPDATE TO authenticated
  USING (interno.puede_escribir(brewery_id)) WITH CHECK (interno.puede_escribir(brewery_id));

CREATE POLICY cambios_select ON public.cerveceria_cambios FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY cambios_insert ON public.cerveceria_cambios FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id));
CREATE POLICY cambios_update ON public.cerveceria_cambios FOR UPDATE TO authenticated
  USING (interno.puede_escribir(brewery_id)) WITH CHECK (interno.puede_escribir(brewery_id));

-- Permisos de `interno` (acuerdo con Cerebro, 21-dic): nada para PUBLIC ni anon. authenticated
-- conserva USAGE y EXECUTE porque las funciones de trigger y las políticas son INVOKER y llaman
-- a `interno.*` por nombre. La única DEFINER no la ejecuta nadie: un trigger no necesita EXECUTE
-- para dispararse.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA interno FROM PUBLIC, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA interno TO authenticated, service_role;
REVOKE ALL ON FUNCTION interno.verificar_dueno_minimo() FROM authenticated, service_role;

COMMIT;
