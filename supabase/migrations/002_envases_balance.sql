-- =====================================================================================
-- Paila · Ola 1 · 002_envases_balance.sql
-- bache_envases (solo admite agregar), envios_hola, vista bache_envases_neto, balance en ml
-- con trigger diferido, umbral de merma confirmado y «no borrar con neto ≠ 0 en Hola».
--
-- Diseño: diseno-fase0-arquitecto.md P3; guardas §0 (INSERT con RLS y triggers; UPDATE,
-- DELETE y TRUNCATE revocados). Contrato: EnvaseDeBache, EnvaseNeto, EnvioHolaRegistrado.
-- Estado: NO EJECUTADO. Rollback: supabase/rollback/002_envases_balance.sql
-- =====================================================================================

BEGIN;

-- -------------------------------------------------------------------------------------
-- bache_envases  (contrato: EnvaseDeBache)
-- -------------------------------------------------------------------------------------
CREATE TABLE public.bache_envases (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id        uuid NOT NULL,
  batch_id          uuid NOT NULL,
  operacion_id      uuid NOT NULL,
  movimiento        text NOT NULL CHECK (movimiento IN ('alta', 'reversa')),
  revierte_id       uuid NULL,
  tipo              text NOT NULL CHECK (tipo IN ('barril', 'botella', 'lata', 'caja')),
  volumen_ml        integer NOT NULL CHECK (volumen_ml > 0),         -- en caja: de cada unidad
  unidad_en_caja    text NULL CHECK (unidad_en_caja IS NULL OR unidad_en_caja IN ('botella', 'lata')),
  unidades_por_caja integer NULL CHECK (unidades_por_caja IS NULL OR unidades_por_caja > 0),
  cantidad          integer NOT NULL CHECK (cantidad > 0),           -- el signo lo da movimiento
  barril_id         uuid NULL,                                       -- hueco para P2, sin FK
  creado_por        uuid NULL DEFAULT auth.uid(),
  creado_por_nombre text NOT NULL DEFAULT 'Sistema',
  creado_en         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bache_envases_bache_fk FOREIGN KEY (batch_id, brewery_id)
    REFERENCES public.baches (id, brewery_id) ON DELETE CASCADE,
  CONSTRAINT bache_envases_revierte_fk FOREIGN KEY (revierte_id, brewery_id)
    REFERENCES public.bache_envases (id, brewery_id),
  CONSTRAINT bache_envases_caja
    CHECK ((tipo = 'caja') = (unidades_por_caja IS NOT NULL AND unidad_en_caja IS NOT NULL)),
  CONSTRAINT bache_envases_reversa CHECK ((movimiento = 'reversa') = (revierte_id IS NOT NULL)),
  CONSTRAINT bache_envases_barril CHECK (barril_id IS NULL OR tipo = 'barril'),
  UNIQUE (brewery_id, operacion_id),                                 -- R1
  UNIQUE (id, brewery_id)
);
-- Una fila se revierte una sola vez.
CREATE UNIQUE INDEX bache_envases_revierte_unico ON public.bache_envases (revierte_id)
  WHERE revierte_id IS NOT NULL;
CREATE INDEX bache_envases_bache_idx ON public.bache_envases (batch_id);

-- ml netos de una fila (con signo).
CREATE FUNCTION interno.ml_envase(p_movimiento text, p_cantidad integer, p_volumen_ml integer,
                                  p_unidades_por_caja integer)
RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT (CASE WHEN p_movimiento = 'reversa' THEN -1 ELSE 1 END)::bigint
         * p_cantidad * p_volumen_ml * coalesce(p_unidades_por_caja, 1);
$$;
GRANT EXECUTE ON FUNCTION interno.ml_envase(text, integer, integer, integer)
  TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- Vista bache_envases_neto (contrato: EnvaseNeto). security_invoker: respeta la RLS.
-- Una caja cuenta como sus unidades sueltas del mismo volumen (R3).
-- -------------------------------------------------------------------------------------
CREATE VIEW public.bache_envases_neto
WITH (security_invoker = true) AS
SELECT e.brewery_id,
       e.batch_id,
       coalesce(e.unidad_en_caja, e.tipo)                                        AS tipo_unidad,
       e.volumen_ml,
       sum((CASE WHEN e.movimiento = 'reversa' THEN -1 ELSE 1 END)
           * e.cantidad * coalesce(e.unidades_por_caja, 1))::integer              AS unidades,
       sum(interno.ml_envase(e.movimiento, e.cantidad, e.volumen_ml, e.unidades_por_caja))::bigint
                                                                                  AS litros_ml
  FROM public.bache_envases e
 GROUP BY e.brewery_id, e.batch_id, coalesce(e.unidad_en_caja, e.tipo), e.volumen_ml;

-- -------------------------------------------------------------------------------------
-- Triggers de bache_envases
-- -------------------------------------------------------------------------------------

-- Al insertar: el servidor pone id, autoría y hora. Una reversa copia exactamente la fila que
-- revierte (misma cervecería, mismo bache, solo un `alta`). El bache no puede estar borrado y
-- tiene que estar empacado o cerrado: cerrar_envasado lo empaca antes de insertar.
CREATE FUNCTION interno.envases_al_insertar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  r public.bache_envases%ROWTYPE;
BEGIN
  NEW.id := gen_random_uuid();
  NEW.creado_por := auth.uid();
  NEW.creado_por_nombre := interno.nombre_autor(NEW.brewery_id);
  NEW.creado_en := now();

  IF EXISTS (SELECT 1 FROM public.baches b WHERE b.id = NEW.batch_id AND b.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'el bache está borrado' USING ERRCODE = '23514';
  END IF;
  -- Sin FOR SHARE: de empacado o cerrado no se vuelve a un estado abierto (001).
  IF EXISTS (SELECT 1 FROM public.baches b
              WHERE b.id = NEW.batch_id AND b.estado NOT IN ('empacado', 'cerrado')) THEN
    RAISE EXCEPTION 'el bache todavía no está empacado: los envases entran con cerrar_envasado'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.movimiento = 'reversa' THEN
    SELECT * INTO r FROM public.bache_envases o
     WHERE o.id = NEW.revierte_id AND o.brewery_id = NEW.brewery_id;
    IF NOT FOUND OR r.batch_id <> NEW.batch_id OR r.movimiento <> 'alta' THEN
      RAISE EXCEPTION 'una reversa revierte un alta del mismo bache' USING ERRCODE = '23514';
    END IF;
    IF (r.tipo, r.volumen_ml, r.unidad_en_caja, r.unidades_por_caja, r.cantidad, r.barril_id)
       IS DISTINCT FROM
       (NEW.tipo, NEW.volumen_ml, NEW.unidad_en_caja, NEW.unidades_por_caja, NEW.cantidad, NEW.barril_id) THEN
      RAISE EXCEPTION 'una reversa copia exactamente la fila que revierte' USING ERRCODE = '23514';
    END IF;
  END IF;
  PERFORM interno.exigir_miembro(NEW.brewery_id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER bache_envases_al_insertar BEFORE INSERT ON public.bache_envases
  FOR EACH ROW EXECUTE FUNCTION interno.envases_al_insertar();

-- Solo se agrega: UPDATE, DELETE y TRUNCATE se rechazan siempre, también a service_role.
-- (El DELETE en cascada de un bache abierto que se borra de verdad también se rechaza: un
-- bache con envases se marca deleted_at.) Única excepción: el DELETE de la purga de una
-- cervecería archivada (interno.en_purga, 001).
CREATE FUNCTION interno.solo_agregar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_LEVEL = 'ROW' AND TG_OP = 'DELETE' AND interno.en_purga(OLD.brewery_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '%: solo admite agregar filas (% rechazado)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;
CREATE TRIGGER bache_envases_solo_agregar BEFORE UPDATE OR DELETE ON public.bache_envases
  FOR EACH ROW EXECUTE FUNCTION interno.solo_agregar();
CREATE TRIGGER bache_envases_sin_truncate BEFORE TRUNCATE ON public.bache_envases
  FOR EACH STATEMENT EXECUTE FUNCTION interno.solo_agregar();

-- -------------------------------------------------------------------------------------
-- Balance en ml (P3, opción a): trigger diferido sobre baches y bache_envases.
-- Al COMMIT, si el bache está empacado o cerrado:
--   litros_lote_ml = Σ neto_ml + merma_fermentador_ml + merma_envasado_ml
--   mermas >= 0 (el CHECK de 001) y ningún formato con unidades netas negativas.
-- Eso se comprueba siempre. El umbral de merma se juzga al envasar, no en cada cambio:
--   merma total > umbral de la cervecería  =>  merma_confirmada_por NOT NULL,
-- solo cuando el bache pasa de un estado abierto a empacado o cerrado, o cuando cambian
-- litros_lote_ml, las mermas o la confirmación. Así, bajar el umbral no traba baches ya hechos.
-- Cubre a cualquier vía de escritura, incluida service_role.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION interno.verificar_balance(p_batch_id uuid, p_brewery_id uuid, p_juzgar_umbral boolean)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  b         public.baches%ROWTYPE;
  v_neto    bigint;
  v_umbral  numeric;
BEGIN
  SELECT * INTO b FROM public.baches WHERE id = p_batch_id;
  IF NOT FOUND THEN
    -- Con la RLS de quien escribe, «no está» también es «ya no es miembro»: ahí no se deja pasar.
    IF auth.uid() IS NOT NULL AND NOT public.es_miembro(p_brewery_id) THEN
      RAISE EXCEPTION 'quien escribe ya no es miembro de la cervecería: no se guarda' USING ERRCODE = '42501';
    END IF;
    RETURN;
  END IF;
  IF b.estado NOT IN ('empacado', 'cerrado') THEN
    RETURN;
  END IF;

  IF b.litros_lote_ml IS NULL OR b.merma_fermentador_ml IS NULL OR b.merma_envasado_ml IS NULL THEN
    RAISE EXCEPTION 'bache %: empacado exige litros del lote y las dos mermas', b.codigo
      USING ERRCODE = '23514';
  END IF;

  SELECT coalesce(sum(interno.ml_envase(e.movimiento, e.cantidad, e.volumen_ml, e.unidades_por_caja)), 0)
    INTO v_neto
    FROM public.bache_envases e WHERE e.batch_id = p_batch_id;

  IF EXISTS (SELECT 1 FROM public.bache_envases_neto n
              WHERE n.batch_id = p_batch_id AND n.unidades < 0) THEN
    RAISE EXCEPTION 'bache %: un formato quedó con unidades negativas', b.codigo USING ERRCODE = '23514';
  END IF;

  IF b.litros_lote_ml <> v_neto + b.merma_fermentador_ml + b.merma_envasado_ml THEN
    RAISE EXCEPTION 'bache %: no cuadra el balance (lote % ml ≠ envasado % ml + mermas % ml + % ml)',
      b.codigo, b.litros_lote_ml, v_neto, b.merma_fermentador_ml, b.merma_envasado_ml
      USING ERRCODE = '23514';
  END IF;

  -- Aunque las mermas expliquen todo el lote: sin un alta no queda ni envase que corregir ni la
  -- fila que identifica el reintento. Los envases solo se agregan, así que revertirlos todos
  -- conserva las altas.
  IF NOT EXISTS (SELECT 1 FROM public.bache_envases e
                  WHERE e.batch_id = p_batch_id AND e.movimiento = 'alta') THEN
    RAISE EXCEPTION 'bache %: empacado exige al menos un envase', b.codigo USING ERRCODE = '23514';
  END IF;

  IF NOT p_juzgar_umbral THEN
    RETURN;
  END IF;

  SELECT c.umbral_merma_pct INTO v_umbral FROM public.cervecerias c WHERE c.id = b.brewery_id;
  -- La columna es NOT NULL: si no se leyó, dejó de ser miembro a mitad de esta comprobación.
  IF v_umbral IS NULL THEN
    RAISE EXCEPTION 'quien escribe ya no es miembro de la cervecería: no se guarda' USING ERRCODE = '42501';
  END IF;
  IF (b.merma_fermentador_ml + b.merma_envasado_ml) * 100.0 > v_umbral * b.litros_lote_ml
     AND b.merma_confirmada_por IS NULL THEN
    RAISE EXCEPTION 'bache %: la merma supera el umbral de % %% y nadie la confirmó', b.codigo, v_umbral
      USING ERRCODE = '23514';
  END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION interno.verificar_balance(uuid, uuid, boolean) TO authenticated, service_role;

-- Un cambio de envases no juzga el umbral: si cambia el total, el balance obliga a cambiar la
-- merma, y eso lo juzga la fila del bache. Los IF van anidados porque OLD solo existe en el
-- UPDATE de baches.
CREATE FUNCTION interno.balance_trigger()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_juzgar boolean := true;
BEGIN
  IF TG_TABLE_NAME = 'baches' THEN
    IF TG_OP = 'UPDATE' THEN
      v_juzgar := OLD.estado NOT IN ('empacado', 'cerrado')
        OR (NEW.litros_lote_ml, NEW.merma_fermentador_ml, NEW.merma_envasado_ml,
            NEW.merma_confirmada_por)
           IS DISTINCT FROM
           (OLD.litros_lote_ml, OLD.merma_fermentador_ml, OLD.merma_envasado_ml,
            OLD.merma_confirmada_por);
    END IF;
    PERFORM interno.verificar_balance(NEW.id, NEW.brewery_id, v_juzgar);
  ELSE
    PERFORM interno.verificar_balance(NEW.batch_id, NEW.brewery_id, false);
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER baches_balance
  AFTER INSERT OR UPDATE ON public.baches
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION interno.balance_trigger();
CREATE CONSTRAINT TRIGGER bache_envases_balance
  AFTER INSERT ON public.bache_envases
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION interno.balance_trigger();

-- -------------------------------------------------------------------------------------
-- envios_hola  (contrato: EnvioHolaRegistrado). Una fila por operación. Sin token ni
-- respuesta cruda: el token de Hola nunca se guarda (decisión 11).
-- -------------------------------------------------------------------------------------
CREATE TABLE public.envios_hola (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brewery_id         uuid NOT NULL,
  batch_id           uuid NOT NULL,
  operacion_id       uuid NOT NULL,
  idempotency_key    text NOT NULL,
  tipo_envio         text NOT NULL CHECK (tipo_envio IN ('produccion', 'reversa')),
  -- Clave canónica clavePresentacion(tipoUnidad, volumenMl) de lib/db/unidades.ts (M4),
  -- p. ej. `barril-20000ml`. Las claves viejas del Lote C se traducen antes de importar.
  presentacion_clave text NOT NULL CHECK (presentacion_clave ~ '^(barril|botella|lata)-[1-9][0-9]*ml$'),
  hola_item_id       text NOT NULL CHECK (interno.texto_ok(hola_item_id, 100)),
  vinculo_id         uuid NULL,                     -- sin FK hasta cerveceria_vinculos (Ola 2)
  hola_negocio_id    text NOT NULL CHECK (interno.texto_ok(hola_negocio_id, 100)),
  hola_seccion_id    text NOT NULL CHECK (interno.texto_ok(hola_seccion_id, 100)),
  quantity_delta     integer NOT NULL CHECK (quantity_delta <> 0),
  estado             text NOT NULL DEFAULT 'pendiente'
                       CHECK (estado IN ('pendiente', 'enviando', 'exito', 'error', 'dudosa')),
  intentos           integer NOT NULL DEFAULT 0 CHECK (intentos >= 0),
  ultimo_error       text NULL CHECK (ultimo_error IS NULL OR char_length(ultimo_error) <= 1000),
  hola_movimiento_id text NULL CHECK (hola_movimiento_id IS NULL OR char_length(hola_movimiento_id) <= 100),
  -- importado, primer_intento_en y ultimo_intento_en: contrato aprobado (EnvioHolaRegistrado,
  -- M1 y M6 de lotec-arquitecto.md).
  -- importado: la fila vino del registro local del Lote C con su estado (lo pone el servidor).
  importado          boolean NOT NULL DEFAULT false,
  -- Para la ventana de la conciliación (C1): `since` sale del primero, la ventana del último.
  primer_intento_en  timestamptz NULL,
  ultimo_intento_en  timestamptz NULL,
  creado_por         uuid NULL DEFAULT auth.uid(),
  creado_por_nombre  text NOT NULL DEFAULT 'Sistema',
  creado_en          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT envios_hola_bache_fk FOREIGN KEY (batch_id, brewery_id)
    REFERENCES public.baches (id, brewery_id) ON DELETE CASCADE,
  -- La reversa resta y la producción suma (decisión 14: la reversa va como adjustment).
  CONSTRAINT envios_hola_signo CHECK ((tipo_envio = 'reversa') = (quantity_delta < 0)),
  CONSTRAINT envios_hola_clave CHECK (idempotency_key = 'paila:' || operacion_id::text),
  CONSTRAINT envios_hola_intentos_orden CHECK (
    primer_intento_en IS NULL OR ultimo_intento_en IS NULL OR primer_intento_en <= ultimo_intento_en),
  UNIQUE (brewery_id, operacion_id),
  UNIQUE (brewery_id, idempotency_key)
);
CREATE INDEX envios_hola_bache_idx ON public.envios_hola (batch_id, estado);

-- Al insertar, la clave y la autoría las pone el servidor. Hay dos casos:
--   * Un envío nuevo nace `pendiente`, sin intentos, sin error y sin tiempos.
--   * M1 (ParamsImportarEnvioHola): una operación del registro local del Lote C trae su
--     estado (`exito`, `dudosa`, `error`, o `pendiente` con intentos). Se conserva para no
--     reenviar lo que ya llegó a Hola, y queda `importado = true`. `enviando` nunca se importa:
--     el Lote C lo pasa a `dudosa` al reabrir. Los tiempos de una fila importada son del reloj
--     del cliente. Solo sirven de pista para `since`, que lleva un margen amplio (C1).
CREATE FUNCTION interno.envios_al_insertar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.id := gen_random_uuid();
  NEW.idempotency_key := 'paila:' || NEW.operacion_id::text;
  NEW.estado := coalesce(NEW.estado, 'pendiente');
  NEW.intentos := coalesce(NEW.intentos, 0);
  NEW.importado := NEW.estado <> 'pendiente' OR NEW.intentos > 0;
  IF NEW.estado = 'enviando' THEN
    RAISE EXCEPTION 'envios_hola: un envío no se importa en curso; el registro local lo pasa a dudosa'
      USING ERRCODE = '23514';
  END IF;
  -- El registro local del Lote C solo guarda cantidades de 1 o más: ninguna reversa importada es
  -- legítima, y una en éxito dejaría borrar un bache que sí está en Hola.
  IF NEW.importado AND NEW.tipo_envio = 'reversa' THEN
    RAISE EXCEPTION 'envios_hola: una reversa no se importa; se crea en Paila'
      USING ERRCODE = '23514';
  END IF;
  IF NOT NEW.importado THEN
    NEW.ultimo_error := NULL;
    NEW.hola_movimiento_id := NULL;
    NEW.primer_intento_en := NULL;
    NEW.ultimo_intento_en := NULL;
  ELSIF NEW.intentos < 1 THEN
    RAISE EXCEPTION 'envios_hola: un envío importado en % tiene al menos un intento', NEW.estado
      USING ERRCODE = '23514';
  ELSIF NEW.primer_intento_en > now() + interval '1 day' OR NEW.ultimo_intento_en > now() + interval '1 day' THEN
    RAISE EXCEPTION 'envios_hola: la hora del intento importado está en el futuro'
      USING ERRCODE = '22008';
  END IF;
  NEW.creado_por := auth.uid();
  NEW.creado_por_nombre := interno.nombre_autor(NEW.brewery_id);
  NEW.creado_en := now();
  IF NOT EXISTS (SELECT 1 FROM public.baches b
                  WHERE b.id = NEW.batch_id AND b.deleted_at IS NULL
                    AND b.estado IN ('empacado', 'cerrado')) THEN
    RAISE EXCEPTION 'solo se envía a Hola un bache empacado o cerrado, y no borrado'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER envios_hola_al_insertar BEFORE INSERT ON public.envios_hola
  FOR EACH ROW EXECUTE FUNCTION interno.envios_al_insertar();

-- El mismo candado que toma envios_al_actualizar: si otro está borrando el bache, se espera y se
-- vuelve a mirar sobre la fila nueva. Vale también para service_role.
CREATE FUNCTION interno.envios_candado()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.baches
    WHERE id = NEW.batch_id AND deleted_at IS NULL AND estado IN ('empacado', 'cerrado')
    FOR SHARE;
  IF FOUND THEN
    RETURN NULL;
  END IF;
  -- Sin la fila: o perdió el permiso a mitad, o el bache ya no se puede enviar.
  IF row_security_active('public.baches') AND NOT interno.puede_escribir(NEW.brewery_id) THEN
    RAISE EXCEPTION 'quien escribe ya no puede enviar: no se guarda' USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'envios_hola: el bache está borrado, no se envía' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER envios_hola_candado AFTER INSERT ON public.envios_hola
  FOR EACH ROW EXECUTE FUNCTION interno.envios_candado();

-- Actualizar el estado es del servidor (Edge Function con service_role, Ola 2): authenticated
-- no tiene UPDATE. Aun así, la máquina de estados vale para todos:
--   * solo cambian estado, intentos, ultimo_error y hola_movimiento_id;
--   * `exito` es final;
--   * enviando -> pendiente: Hola respondió 401 o 429, que llegan antes de escribir (E-011
--     puntos 5 y 6), así que se puede reintentar;
--   * de `dudosa` no se vuelve a `enviando` sin pasar por una confirmación (Lote C):
--     dudosa -> exito | error | pendiente (confirmada a mano, «Llegó» o «No llegó», o por la
--     consulta de movimientos).
CREATE FUNCTION interno.envios_al_actualizar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['estado', 'intentos', 'ultimo_error', 'hola_movimiento_id',
                            'primer_intento_en', 'ultimo_intento_en'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['estado', 'intentos', 'ultimo_error', 'hola_movimiento_id',
                            'primer_intento_en', 'ultimo_intento_en']) THEN
    RAISE EXCEPTION 'envios_hola: solo cambian estado, intentos, ultimo_error y hola_movimiento_id'
      USING ERRCODE = '42501';
  END IF;
  -- Los tiempos de intento los pone el servidor (M6): nadie los escribe a mano.
  NEW.primer_intento_en := OLD.primer_intento_en;
  NEW.ultimo_intento_en := OLD.ultimo_intento_en;
  IF NEW.estado IS DISTINCT FROM OLD.estado AND NOT (
       (OLD.estado = 'pendiente' AND NEW.estado IN ('enviando', 'error'))
    OR (OLD.estado = 'enviando'  AND NEW.estado IN ('exito', 'error', 'dudosa', 'pendiente'))
    OR (OLD.estado = 'error'     AND NEW.estado IN ('enviando', 'pendiente'))
    OR (OLD.estado = 'dudosa'    AND NEW.estado IN ('exito', 'error', 'pendiente'))) THEN
    RAISE EXCEPTION 'envios_hola: transición % -> % no permitida', OLD.estado, NEW.estado
      USING ERRCODE = '23514';
  END IF;
  IF NEW.intentos < OLD.intentos THEN
    RAISE EXCEPTION 'envios_hola: los intentos solo suben' USING ERRCODE = '23514';
  END IF;
  IF NEW.estado = 'enviando' AND OLD.estado <> 'enviando' THEN
    -- Un bache borrado no sale a Hola. FOR SHARE pone en fila el borrado y el envío simultáneos.
    PERFORM 1 FROM public.baches b
      WHERE b.id = NEW.batch_id AND b.deleted_at IS NULL FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'envios_hola: el bache está borrado, no se envía' USING ERRCODE = '23514';
    END IF;
    NEW.ultimo_intento_en := now();
    NEW.primer_intento_en := coalesce(OLD.primer_intento_en, now());
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER envios_hola_al_actualizar BEFORE UPDATE ON public.envios_hola
  FOR EACH ROW EXECUTE FUNCTION interno.envios_al_actualizar();
CREATE TRIGGER envios_hola_sin_borrar BEFORE DELETE ON public.envios_hola
  FOR EACH ROW EXECUTE FUNCTION interno.solo_agregar();
CREATE TRIGGER envios_hola_sin_truncate BEFORE TRUNCATE ON public.envios_hola
  FOR EACH STATEMENT EXECUTE FUNCTION interno.solo_agregar();

-- -------------------------------------------------------------------------------------
-- Condición de Deivis en la 2(a): no se marca deleted_at en un bache que tiene neto ≠ 0 en
-- Hola (suma de envíos en éxito por presentación), ni con envíos en curso o dudosos.
-- Para borrarlo, primero va la reversa completa.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION interno.baches_borrar_con_hola()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.envios_hola h
              WHERE h.batch_id = NEW.id AND h.estado IN ('enviando', 'dudosa')) THEN
    RAISE EXCEPTION 'el bache tiene envíos a Hola en curso o dudosos: no se borra'
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.envios_hola h
              WHERE h.batch_id = NEW.id AND h.estado = 'exito'
              GROUP BY h.presentacion_clave HAVING sum(h.quantity_delta) <> 0) THEN
    RAISE EXCEPTION 'el bache ya está en Hola: primero se manda la reversa completa (decisión 2a)'
      USING ERRCODE = '23514';
  END IF;
  PERFORM interno.exigir_miembro(NEW.brewery_id);       -- sin ser miembro no se ven los envíos
  RETURN NEW;
END;
$$;
CREATE TRIGGER baches_borrar_con_hola BEFORE UPDATE OF deleted_at ON public.baches
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION interno.baches_borrar_con_hola();

-- =====================================================================================
-- RLS y privilegios (§0: INSERT con RLS y triggers; UPDATE, DELETE y TRUNCATE revocados)
-- =====================================================================================
ALTER TABLE public.bache_envases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envios_hola   ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.bache_envases, public.envios_hola, public.bache_envases_neto
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.bache_envases, public.envios_hola, public.bache_envases_neto TO authenticated;
GRANT INSERT (brewery_id, batch_id, operacion_id, movimiento, revierte_id, tipo, volumen_ml,
              unidad_en_caja, unidades_por_caja, cantidad, barril_id)
  ON public.bache_envases TO authenticated;
GRANT INSERT (brewery_id, batch_id, operacion_id, tipo_envio, presentacion_clave, hola_item_id,
              vinculo_id, hola_negocio_id, hola_seccion_id, quantity_delta,
              -- Solo para importar el registro local (ParamsImportarEnvioHola, M1).
              estado, intentos, ultimo_error, hola_movimiento_id,
              primer_intento_en, ultimo_intento_en)
  ON public.envios_hola TO authenticated;

CREATE POLICY bache_envases_select ON public.bache_envases FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY bache_envases_insert ON public.bache_envases FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id) AND creado_por = auth.uid());

CREATE POLICY envios_hola_select ON public.envios_hola FOR SELECT TO authenticated
  USING (public.es_miembro(brewery_id));
CREATE POLICY envios_hola_insert ON public.envios_hola FOR INSERT TO authenticated
  WITH CHECK (interno.puede_escribir(brewery_id) AND creado_por = auth.uid());

-- Permisos de `interno` (acuerdo con Cerebro, 21-dic): nada para PUBLIC ni anon. authenticated
-- conserva USAGE y EXECUTE porque las funciones de trigger y las políticas son INVOKER y llaman
-- a `interno.*` por nombre. La única DEFINER no la ejecuta nadie: un trigger no necesita EXECUTE
-- para dispararse.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA interno FROM PUBLIC, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA interno TO authenticated, service_role;
REVOKE ALL ON FUNCTION interno.verificar_dueno_minimo() FROM authenticated, service_role;

COMMIT;
