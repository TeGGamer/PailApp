-- =====================================================================================
-- Paila · Ola 1 · 004_rpc.sql
-- RPC congeladas (RPC_FASE_0). es_miembro y asignar_numero_bache están en 001.
-- Todas: SECURITY INVOKER, search_path vacío, EXECUTE solo para authenticated y service_role.
-- Ninguna tiene poderes propios: la garantía vive en las tablas (guardas §0). La RPC da
-- errores legibles, idempotencia por operacion_id y resuelve los local_id dentro de la
-- cervecería (guarda 1, A2 de la revisión de la Fase 0).
--
-- Parámetros: los objetos jsonb llegan en camelCase, como en lib/db/tipos-bd.ts. Las filas
-- que devuelven van en snake_case, como las lee el cliente desde las tablas.
-- Estado: NO EJECUTADO. Rollback: supabase/rollback/004_rpc.sql
-- =====================================================================================

BEGIN;

-- -------------------------------------------------------------------------------------
-- Helpers internos
-- -------------------------------------------------------------------------------------
CREATE FUNCTION interno.texto_arr(p jsonb)
RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN p IS NULL OR jsonb_typeof(p) = 'null' THEN '{}'::text[]
              ELSE ARRAY(SELECT jsonb_array_elements_text(p)) END;
$$;

-- operacion_id derivado y estable para cada fila de una operación compuesta (R1).
CREATE FUNCTION interno.operacion_hija(p_operacion_id uuid, p_parte text)
RETURNS uuid
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  SELECT md5(p_operacion_id::text || ':' || p_parte)::uuid;
$$;

CREATE FUNCTION interno.exigir_escritura(p_brewery_id uuid, p_roles text[] DEFAULT ARRAY['owner', 'cervecero'])
RETURNS void
LANGUAGE plpgsql STABLE
SET search_path = ''
AS $$
BEGIN
  IF p_brewery_id IS NULL OR NOT interno.puede_escribir(p_brewery_id, p_roles) THEN
    RAISE EXCEPTION 'sin permiso para escribir en esta cervecería (o está archivada)'
      USING ERRCODE = '42501';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION interno.texto_arr(jsonb), interno.operacion_hija(uuid, text),
                          interno.exigir_escritura(uuid, text[])
  TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- crear_cerveceria(ParamsCrearCerveceria): la cervecería y su primer owner, en una sola
-- transacción (política H, guardas §3.5). Idempotente por (creado_por, local_id).
-- No lleva p_brewery_id: la crea (firma acordada con Cerebro). Usa local_id y fundada_en:
-- contrato aprobado (Cerveceria.localId y fundadaEn).
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.crear_cerveceria(
  p_local_id        text,
  p_nombre          text,
  p_pais            text,
  p_zona_horaria    text,
  p_moneda          text,
  p_nombre_mostrado text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  c public.cervecerias%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'crear una cervecería exige una sesión' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO c FROM public.cervecerias
   WHERE creado_por = auth.uid() AND local_id = p_local_id;
  IF FOUND THEN
    RETURN jsonb_build_object('estado', 'existente', 'cerveceria', to_jsonb(c));
  END IF;

  INSERT INTO public.cervecerias (local_id, nombre, pais, zona_horaria, moneda)
  VALUES (p_local_id, btrim(p_nombre), coalesce(p_pais, 'CO'),
          coalesce(p_zona_horaria, 'America/Bogota'), coalesce(p_moneda, 'COP'))
  RETURNING * INTO c;

  INSERT INTO public.cerveceria_miembros (brewery_id, user_id, rol, nombre_mostrado)
  VALUES (c.id, auth.uid(), 'owner', btrim(p_nombre_mostrado));

  SELECT * INTO c FROM public.cervecerias WHERE id = c.id;
  RETURN jsonb_build_object('estado', 'creada', 'cerveceria', to_jsonb(c));
END;
$$;

-- -------------------------------------------------------------------------------------
-- buscar_baches_parecidos(ParamsBuscarBachesParecidos) -> ResumenBacheCandidato[] (R2)
-- Misma cervecería, misma receta (o mismo nombre si no hay receta), ±1 día, ±10 % de litros.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.buscar_baches_parecidos(
  p_brewery_id     uuid,
  p_recipe_id      uuid,
  p_nombre_receta  text,
  p_fecha_coccion  date,
  p_litros_plan_ml integer)
RETURNS jsonb
LANGUAGE sql STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'batchId',         b.id,
           'numeroBache',     b.numero_bache,
           'nombreReceta',    b.nombre_receta,
           'fechaCoccion',    b.fecha_coccion,
           'litrosLoteMl',    b.litros_lote_ml,
           'creadoPorNombre', b.creado_por_nombre)
           ORDER BY b.fecha_coccion, b.numero_bache), '[]'::jsonb)
    FROM public.baches b
   WHERE b.brewery_id = p_brewery_id
     AND b.deleted_at IS NULL
     AND b.fecha_coccion BETWEEN p_fecha_coccion - 1 AND p_fecha_coccion + 1
     AND b.litros_plan_ml BETWEEN p_litros_plan_ml * 0.9 AND p_litros_plan_ml * 1.1
     AND (CASE WHEN p_recipe_id IS NOT NULL THEN b.recipe_id = p_recipe_id
               ELSE interno.normalizar_nombre(b.nombre_receta) = interno.normalizar_nombre(p_nombre_receta)
          END);
$$;

-- -------------------------------------------------------------------------------------
-- registrar_bache(ParamsRegistrarBache)
-- 0. Un candado por cervecería, siempre el primero: sin él, dos altas parecidas a la vez no se ven
--    entre sí y entran las dos sin aviso. Después vienen el consecutivo y el contador.
-- 1. Idempotente por (brewery_id, local_id): un alta repetida devuelve la existente (R1).
-- 2. Resuelve recipeLocalId y customIngredientLocalId SOLO dentro de p_brewery_id.
-- 3. Sin confirmadoDistinto, si hay parecidos no inserta y devuelve los candidatos (R2).
-- 4. El número lo asigna el servidor en orden de llegada (trigger de 001).
-- Devuelve { estado: 'registrado' | 'existente' | 'posible_duplicado', bache?, candidatos? }.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.registrar_bache(
  p_brewery_id          uuid,
  p_operacion_id        uuid,
  p_bache               jsonb,
  p_insumos             jsonb,
  p_confirmado_distinto boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  b            public.baches%ROWTYPE;
  v_local_id   text := p_bache ->> 'localId';
  v_recipe_id  uuid;
  v_candidatos jsonb;
  v_linea      jsonb;
  v_insumo_id  uuid;
  v_fecha      date := (p_bache ->> 'fechaCoccion')::date;
BEGIN
  PERFORM interno.exigir_escritura(p_brewery_id);
  IF p_operacion_id IS NULL OR v_local_id IS NULL THEN
    RAISE EXCEPTION 'faltan operacionId o localId' USING ERRCODE = '22023';
  END IF;

  -- Dura hasta confirmar. La segunda espera y, al consultar, ya ve el bache de la primera.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('paila.registrar_bache:' || p_brewery_id::text, 0));

  SELECT * INTO b FROM public.baches WHERE brewery_id = p_brewery_id AND local_id = v_local_id;
  IF FOUND THEN
    RETURN jsonb_build_object('estado', 'existente', 'bache', to_jsonb(b));
  END IF;

  IF p_bache ->> 'recipeLocalId' IS NOT NULL THEN
    SELECT r.id INTO v_recipe_id FROM public.recetas r
     WHERE r.brewery_id = p_brewery_id AND r.local_id = p_bache ->> 'recipeLocalId';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'la receta % no existe en esta cervecería (¿falta sincronizarla?)',
        p_bache ->> 'recipeLocalId' USING ERRCODE = '23503';
    END IF;
  END IF;

  v_candidatos := public.buscar_baches_parecidos(
    p_brewery_id, v_recipe_id, p_bache ->> 'nombreReceta', v_fecha,
    (p_bache ->> 'litrosPlanMl')::integer);
  IF jsonb_array_length(v_candidatos) > 0 AND NOT coalesce(p_confirmado_distinto, false) THEN
    RETURN jsonb_build_object('estado', 'posible_duplicado', 'candidatos', v_candidatos);
  END IF;

  INSERT INTO public.baches (
    brewery_id, local_id, recipe_id, numero_provisional, nombre_receta, estilo_id, estilo_nombre,
    estilo_propio_nombre, estado, fecha_coccion, fecha_empaque, coccion_local_id,
    confirmado_distinto_de, litros_plan_ml, litros_fermentador_reales_ml, og_plan, og_real,
    fg_plan, fg_real, abv_real, ibu_real, srm, ph_macerado_real, eficiencia_real_pct,
    moneda, costo_total, costo_litro_vendible, costo_completo, trazas, trazas_nota,
    receta_congelada, notas_proceso, notas_cata, resumen_agente, ultima_operacion_id)
  VALUES (
    p_brewery_id, v_local_id, v_recipe_id,
    p_bache ->> 'numeroProvisional', p_bache ->> 'nombreReceta', p_bache ->> 'estiloId',
    p_bache ->> 'estiloNombre', p_bache ->> 'estiloPropioNombre',
    coalesce(p_bache ->> 'estado', 'cocinando'), v_fecha, (p_bache ->> 'fechaEmpaque')::date,
    p_bache ->> 'coccionLocalId',
    CASE WHEN coalesce(p_confirmado_distinto, false)
         THEN ARRAY(SELECT (x ->> 'batchId')::uuid FROM jsonb_array_elements(v_candidatos) x)
         ELSE '{}'::uuid[] END,
    (p_bache ->> 'litrosPlanMl')::integer, (p_bache ->> 'litrosFermentadorRealesMl')::integer,
    (p_bache ->> 'ogPlan')::numeric, (p_bache ->> 'ogReal')::numeric,
    (p_bache ->> 'fgPlan')::numeric, (p_bache ->> 'fgReal')::numeric,
    (p_bache ->> 'abvReal')::numeric, (p_bache ->> 'ibuReal')::numeric, (p_bache ->> 'srm')::numeric,
    (p_bache ->> 'phMaceradoReal')::numeric, (p_bache ->> 'eficienciaRealPct')::numeric,
    p_bache ->> 'moneda', (p_bache ->> 'costoTotal')::numeric, (p_bache ->> 'costoLitroVendible')::numeric,
    coalesce((p_bache ->> 'costoCompleto')::boolean, false),
    interno.texto_arr(p_bache -> 'trazas'), p_bache ->> 'trazasNota',
    coalesce(p_bache -> 'recetaCongelada', '{}'::jsonb),
    coalesce(p_bache ->> 'notasProceso', ''), coalesce(p_bache ->> 'notasCata', ''),
    coalesce(p_bache ->> 'resumenAgente', ''), p_operacion_id)
  RETURNING * INTO b;

  FOR v_linea IN SELECT * FROM jsonb_array_elements(coalesce(p_insumos, '[]'::jsonb)) LOOP
    v_insumo_id := NULL;
    IF v_linea ->> 'customIngredientLocalId' IS NOT NULL THEN
      SELECT ip.id INTO v_insumo_id FROM public.insumos_propios ip
       WHERE ip.brewery_id = p_brewery_id AND ip.local_id = v_linea ->> 'customIngredientLocalId';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'el insumo % no existe en esta cervecería (¿falta sincronizarlo?)',
          v_linea ->> 'customIngredientLocalId' USING ERRCODE = '23503';
      END IF;
    END IF;

    INSERT INTO public.bache_insumos (
      brewery_id, batch_id, tipo, insumo_catalogo_id, custom_ingredient_id, nombre, es_propio,
      cantidad, unidad, uso, etapa, dia_relativo, minutos, alfa_acidos, lovibond, atenuacion_pct,
      cultivo_tipo, cultivo_papel, costo_unitario, unidad_costo, costo_linea, nota,
      alergenos_estado, alergenos, alergenos_detalle)
    VALUES (
      p_brewery_id, b.id, v_linea ->> 'tipo', v_linea ->> 'insumoCatalogoId', v_insumo_id,
      v_linea ->> 'nombre', coalesce((v_linea ->> 'esPropio')::boolean, v_insumo_id IS NOT NULL),
      (v_linea ->> 'cantidad')::numeric, v_linea ->> 'unidad', v_linea ->> 'uso', v_linea ->> 'etapa',
      (v_linea ->> 'diaRelativo')::smallint, (v_linea ->> 'minutos')::numeric,
      (v_linea ->> 'alfaAcidos')::numeric, (v_linea ->> 'lovibond')::numeric,
      (v_linea ->> 'atenuacionPct')::numeric, v_linea ->> 'cultivoTipo', v_linea ->> 'cultivoPapel',
      (v_linea ->> 'costoUnitario')::numeric, v_linea ->> 'unidadCosto',
      (v_linea ->> 'costoLinea')::numeric, v_linea ->> 'nota',
      coalesce(v_linea -> 'alergenos' ->> 'estado', 'sin_revisar'),
      interno.texto_arr(v_linea -> 'alergenos' -> 'codigos'),
      v_linea -> 'alergenos' ->> 'detalleOtros');
  END LOOP;

  SELECT * INTO b FROM public.baches WHERE id = b.id;      -- trae costo_completo actualizado
  RETURN jsonb_build_object('estado', 'registrado', 'bache', to_jsonb(b));
END;
$$;

-- -------------------------------------------------------------------------------------
-- Envasado: núcleo común de cerrar_envasado y corregir_envasado.
-- Calcula la merma de envasado (decisión 13), bloquea si da negativa y pide confirmar sobre
-- el umbral. Devuelve ResultadoVerificacionEnvasado.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION interno.resultado_envasado(
  p_litros_lote_ml integer, p_envasado_ml bigint, p_merma_fermentador_ml integer,
  p_umbral numeric, p_confirmar boolean, p_bloqueos text[])
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_merma_env  bigint := p_litros_lote_ml - p_merma_fermentador_ml - p_envasado_ml;
  v_pct        numeric;
  v_bloqueos   text[] := coalesce(p_bloqueos, '{}');
  v_requiere   boolean;
BEGIN
  IF p_litros_lote_ml IS NULL OR p_litros_lote_ml <= 0 THEN
    v_bloqueos := v_bloqueos || 'los litros del lote tienen que ser mayores que 0'::text;
  END IF;
  IF p_merma_fermentador_ml IS NULL OR p_merma_fermentador_ml < 0 THEN
    v_bloqueos := v_bloqueos || 'la merma del fermentador no puede ser negativa'::text;
  END IF;
  IF v_merma_env < 0 THEN
    v_bloqueos := v_bloqueos || format('se envasó más de lo que había: sobran %s ml', -v_merma_env);
  END IF;
  v_pct := CASE WHEN coalesce(p_litros_lote_ml, 0) > 0
                THEN round((coalesce(p_merma_fermentador_ml, 0) + greatest(v_merma_env, 0)) * 100.0
                           / p_litros_lote_ml, 2)
                ELSE 0 END;
  -- Se compara sin redondear, igual que interno.verificar_balance (002); v_pct solo se muestra.
  -- Sin litros válidos no hay nada que confirmar: ya hay un bloqueo.
  v_requiere := coalesce(p_litros_lote_ml > 0
                         AND (coalesce(p_merma_fermentador_ml, 0) + greatest(v_merma_env, 0)) * 100.0
                             > p_umbral * p_litros_lote_ml, false);
  RETURN jsonb_build_object(
    'ok', cardinality(v_bloqueos) = 0 AND (NOT v_requiere OR coalesce(p_confirmar, false)),
    'bloqueos', to_jsonb(v_bloqueos),
    'requiereConfirmacion', v_requiere,
    'resumen', jsonb_build_object(
      'litrosLoteMl', p_litros_lote_ml,
      'envasadoMl', p_envasado_ml,
      'mermaFermentadorMl', p_merma_fermentador_ml,
      'mermaEnvasadoMl', v_merma_env,
      'mermaTotalPct', v_pct::text,
      'umbralPct', p_umbral::text));
END;
$$;
GRANT EXECUTE ON FUNCTION interno.resultado_envasado(integer, bigint, integer, numeric, boolean, text[])
  TO authenticated, service_role;

-- Valida un EnvaseParaCerrar y devuelve sus ml (o un bloqueo).
CREATE FUNCTION interno.ml_envase_nuevo(p jsonb)
RETURNS bigint
LANGUAGE plpgsql IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF coalesce((p ->> 'cantidad')::integer, 0) <= 0 OR coalesce((p ->> 'volumenMl')::integer, 0) <= 0 THEN
    RAISE EXCEPTION 'cada envase necesita cantidad y volumen mayores que 0' USING ERRCODE = '22023';
  END IF;
  RETURN interno.ml_envase('alta', (p ->> 'cantidad')::integer, (p ->> 'volumenMl')::integer,
                           (p ->> 'unidadesPorCaja')::integer);
END;
$$;
GRANT EXECUTE ON FUNCTION interno.ml_envase_nuevo(jsonb) TO authenticated, service_role;

-- -------------------------------------------------------------------------------------
-- cerrar_envasado(ParamsCerrarEnvasado): primera carga de envases. El bache pasa a
-- `empacado`. Si hay bloqueos o falta confirmar el umbral, no escribe nada.
-- Idempotente: cada envase lleva un operacion_id derivado del de la operación.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.cerrar_envasado(
  p_brewery_id           uuid,
  p_batch_id             uuid,
  p_operacion_id         uuid,
  p_litros_lote_ml       integer,
  p_merma_fermentador_ml integer,
  p_envases              jsonb,
  p_confirmar_umbral     boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  b           public.baches%ROWTYPE;
  v_umbral    numeric;
  v_zona      text;
  v_envasado  bigint := 0;
  v_resultado jsonb;
  v_env       jsonb;
  v_i         integer := 0;
BEGIN
  PERFORM interno.exigir_escritura(p_brewery_id);

  SELECT * INTO b FROM public.baches
   WHERE id = p_batch_id AND brewery_id = p_brewery_id AND deleted_at IS NULL
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'bache no encontrado en esta cervecería' USING ERRCODE = '23503';
  END IF;
  SELECT c.umbral_merma_pct, c.zona_horaria INTO v_umbral, v_zona
    FROM public.cervecerias c WHERE c.id = p_brewery_id;

  -- Reintento de una operación ya aplicada: devuelve el estado actual.
  IF EXISTS (SELECT 1 FROM public.bache_envases e
              WHERE e.brewery_id = p_brewery_id
                AND e.operacion_id = interno.operacion_hija(p_operacion_id, 'a:1')) THEN
    SELECT coalesce(sum(n.litros_ml), 0) INTO v_envasado
      FROM public.bache_envases_neto n WHERE n.batch_id = b.id;
    RETURN interno.resultado_envasado(b.litros_lote_ml, v_envasado, b.merma_fermentador_ml,
                                      v_umbral, true, '{}') || jsonb_build_object('yaAplicado', true);
  END IF;

  IF b.estado NOT IN ('cocinando', 'fermentando') THEN
    RAISE EXCEPTION 'el bache ya está %: para cambiar envases se usa corregir_envasado', b.estado
      USING ERRCODE = '23514';
  END IF;
  -- p_envases en NULL deja las otras dos condiciones en NULL: se pregunta aparte.
  IF p_envases IS NULL OR jsonb_typeof(p_envases) <> 'array' OR jsonb_array_length(p_envases) = 0 THEN
    RAISE EXCEPTION 'hace falta al menos un envase' USING ERRCODE = '22023';
  END IF;

  FOR v_env IN SELECT * FROM jsonb_array_elements(p_envases) LOOP
    v_envasado := v_envasado + interno.ml_envase_nuevo(v_env);
  END LOOP;

  v_resultado := interno.resultado_envasado(p_litros_lote_ml, v_envasado, p_merma_fermentador_ml,
                                            v_umbral, p_confirmar_umbral, '{}');
  IF NOT (v_resultado ->> 'ok')::boolean THEN
    RETURN v_resultado;                          -- bloqueado o falta confirmar: no escribe
  END IF;

  -- Primero el bache: los envases solo entran en uno empacado (002). El balance es diferido y
  -- se comprueba al final de la transacción.
  UPDATE public.baches
     SET litros_lote_ml       = p_litros_lote_ml,
         merma_fermentador_ml = p_merma_fermentador_ml,
         merma_envasado_ml    = (v_resultado -> 'resumen' ->> 'mermaEnvasadoMl')::integer,
         estado               = 'empacado',
         fecha_empaque        = coalesce(fecha_empaque, (now() AT TIME ZONE v_zona)::date),
         ultima_operacion_id  = p_operacion_id
   WHERE id = b.id;

  FOR v_env IN SELECT * FROM jsonb_array_elements(p_envases) LOOP
    v_i := v_i + 1;
    INSERT INTO public.bache_envases (brewery_id, batch_id, operacion_id, movimiento, tipo,
                                      volumen_ml, unidad_en_caja, unidades_por_caja, cantidad)
    VALUES (p_brewery_id, b.id, interno.operacion_hija(p_operacion_id, 'a:' || v_i), 'alta',
            v_env ->> 'tipo', (v_env ->> 'volumenMl')::integer, v_env ->> 'unidadEnCaja',
            (v_env ->> 'unidadesPorCaja')::integer, (v_env ->> 'cantidad')::integer);
  END LOOP;

  -- Confirmar en una sentencia aparte: el trigger de 001 borra la confirmación cuando cambian
  -- las mermas, y firma con auth.uid() cuando pasa de NULL a un valor.
  IF (v_resultado ->> 'requiereConfirmacion')::boolean THEN
    UPDATE public.baches SET merma_confirmada_por = auth.uid() WHERE id = b.id;
  END IF;

  RETURN v_resultado;
END;
$$;

-- -------------------------------------------------------------------------------------
-- corregir_envasado: toda corrección es reversa de la fila vieja + alta nueva (P3).
-- Recalcula la merma de envasado; los litros del lote y la merma del fermentador no cambian.
-- Sirve también con el bache cerrado (2a: lo que ya fue a Hola se corrige por reversa).
-- Firma = ParamsCorregirEnvasado del contrato aprobado.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.corregir_envasado(
  p_brewery_id       uuid,
  p_batch_id         uuid,
  p_operacion_id     uuid,
  p_revertir_ids     uuid[],
  p_envases_nuevos   jsonb,
  p_confirmar_umbral boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  b           public.baches%ROWTYPE;
  v_umbral    numeric;
  v_neto      bigint;
  v_revertido bigint := 0;
  v_nuevo     bigint := 0;
  v_resultado jsonb;
  v_env       jsonb;
  v_id        uuid;
  v_i         integer := 0;
  r           public.bache_envases%ROWTYPE;
BEGIN
  PERFORM interno.exigir_escritura(p_brewery_id);

  SELECT * INTO b FROM public.baches
   WHERE id = p_batch_id AND brewery_id = p_brewery_id AND deleted_at IS NULL
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'bache no encontrado en esta cervecería' USING ERRCODE = '23503';
  END IF;
  IF b.estado NOT IN ('empacado', 'cerrado') THEN
    RAISE EXCEPTION 'el bache todavía no se envasó: se usa cerrar_envasado' USING ERRCODE = '23514';
  END IF;
  SELECT c.umbral_merma_pct INTO v_umbral FROM public.cervecerias c WHERE c.id = p_brewery_id;
  SELECT coalesce(sum(n.litros_ml), 0) INTO v_neto FROM public.bache_envases_neto n WHERE n.batch_id = b.id;

  IF EXISTS (SELECT 1 FROM public.bache_envases e
              WHERE e.brewery_id = p_brewery_id
                AND e.operacion_id IN (interno.operacion_hija(p_operacion_id, 'r:1'),
                                       interno.operacion_hija(p_operacion_id, 'a:1'))) THEN
    RETURN interno.resultado_envasado(b.litros_lote_ml, v_neto, b.merma_fermentador_ml,
                                      v_umbral, true, '{}') || jsonb_build_object('yaAplicado', true);
  END IF;

  FOREACH v_id IN ARRAY coalesce(p_revertir_ids, '{}') LOOP
    SELECT * INTO r FROM public.bache_envases e
     WHERE e.id = v_id AND e.batch_id = b.id AND e.movimiento = 'alta'
       AND NOT EXISTS (SELECT 1 FROM public.bache_envases x WHERE x.revierte_id = e.id);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'el envase % no es un alta vigente de este bache', v_id USING ERRCODE = '23514';
    END IF;
    v_revertido := v_revertido + interno.ml_envase('alta', r.cantidad, r.volumen_ml, r.unidades_por_caja);
  END LOOP;
  FOR v_env IN SELECT * FROM jsonb_array_elements(coalesce(p_envases_nuevos, '[]'::jsonb)) LOOP
    v_nuevo := v_nuevo + interno.ml_envase_nuevo(v_env);
  END LOOP;
  IF v_revertido = 0 AND v_nuevo = 0 THEN
    RAISE EXCEPTION 'la corrección no cambia nada' USING ERRCODE = '22023';
  END IF;

  v_resultado := interno.resultado_envasado(b.litros_lote_ml, v_neto - v_revertido + v_nuevo,
                                            b.merma_fermentador_ml, v_umbral, p_confirmar_umbral, '{}');
  IF NOT (v_resultado ->> 'ok')::boolean THEN
    RETURN v_resultado;
  END IF;

  FOREACH v_id IN ARRAY coalesce(p_revertir_ids, '{}') LOOP
    v_i := v_i + 1;
    INSERT INTO public.bache_envases (brewery_id, batch_id, operacion_id, movimiento, revierte_id,
                                      tipo, volumen_ml, unidad_en_caja, unidades_por_caja,
                                      cantidad, barril_id)
    SELECT e.brewery_id, e.batch_id, interno.operacion_hija(p_operacion_id, 'r:' || v_i), 'reversa',
           e.id, e.tipo, e.volumen_ml, e.unidad_en_caja, e.unidades_por_caja, e.cantidad, e.barril_id
      FROM public.bache_envases e WHERE e.id = v_id;
  END LOOP;
  v_i := 0;
  FOR v_env IN SELECT * FROM jsonb_array_elements(coalesce(p_envases_nuevos, '[]'::jsonb)) LOOP
    v_i := v_i + 1;
    INSERT INTO public.bache_envases (brewery_id, batch_id, operacion_id, movimiento, tipo,
                                      volumen_ml, unidad_en_caja, unidades_por_caja, cantidad)
    VALUES (p_brewery_id, b.id, interno.operacion_hija(p_operacion_id, 'a:' || v_i), 'alta',
            v_env ->> 'tipo', (v_env ->> 'volumenMl')::integer, v_env ->> 'unidadEnCaja',
            (v_env ->> 'unidadesPorCaja')::integer, (v_env ->> 'cantidad')::integer);
  END LOOP;

  UPDATE public.baches
     SET merma_envasado_ml   = (v_resultado -> 'resumen' ->> 'mermaEnvasadoMl')::integer,
         ultima_operacion_id = CASE WHEN estado = 'cerrado' THEN ultima_operacion_id ELSE p_operacion_id END
   WHERE id = b.id;
  IF (v_resultado ->> 'requiereConfirmacion')::boolean THEN
    UPDATE public.baches SET merma_confirmada_por = auth.uid() WHERE id = b.id;
  END IF;

  RETURN v_resultado;
END;
$$;

-- -------------------------------------------------------------------------------------
-- consultar_bache_exacto(ParamsConsultarBacheExacto): un bache con sus líneas, envases netos
-- y alérgenos efectivos. Para el agente y la ficha. NULL si no está (o no es de la cervecería).
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.consultar_bache_exacto(
  p_brewery_id uuid,
  p_batch_id   uuid DEFAULT NULL,
  p_codigo     text DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
           'bache',     to_jsonb(b),
           'insumos',   coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.etapa, i.tipo, i.nombre)
                                    FROM public.bache_insumos i WHERE i.batch_id = b.id), '[]'::jsonb),
           'envases',   coalesce((SELECT jsonb_agg(to_jsonb(n) ORDER BY n.tipo_unidad, n.volumen_ml)
                                    FROM public.bache_envases_neto n WHERE n.batch_id = b.id), '[]'::jsonb),
           'alergenos', (SELECT to_jsonb(a) FROM public.bache_alergenos_efectivos a WHERE a.batch_id = b.id))
    FROM public.baches b
   WHERE b.brewery_id = p_brewery_id
     AND (p_batch_id IS NOT NULL OR p_codigo IS NOT NULL)
     AND (p_batch_id IS NULL OR b.id = p_batch_id)
     AND (p_codigo IS NULL OR b.codigo = p_codigo)
   LIMIT 1;
$$;

-- -------------------------------------------------------------------------------------
-- historial_uso_insumo(ParamsHistorialUsoInsumo): en qué baches se usó un insumo.
-- Busca por id de catálogo, por insumo propio o por nombre normalizado. Sin baches borrados.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.historial_uso_insumo(
  p_brewery_id           uuid,
  p_insumo_catalogo_id   text DEFAULT NULL,
  p_custom_ingredient_id uuid DEFAULT NULL,
  p_nombre               text DEFAULT NULL,
  p_desde                date DEFAULT NULL,
  p_hasta                date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'batchId',      b.id,
           'codigo',       b.codigo,
           'fechaCoccion', b.fecha_coccion,
           'nombreReceta', b.nombre_receta,
           'estado',       b.estado,
           'linea',        to_jsonb(i))
           ORDER BY b.fecha_coccion DESC, b.numero_bache DESC), '[]'::jsonb)
    FROM public.bache_insumos i
    JOIN public.baches b ON b.id = i.batch_id AND b.brewery_id = i.brewery_id
   WHERE i.brewery_id = p_brewery_id
     AND b.deleted_at IS NULL
     AND (p_insumo_catalogo_id IS NOT NULL OR p_custom_ingredient_id IS NOT NULL OR p_nombre IS NOT NULL)
     AND (p_insumo_catalogo_id IS NULL OR i.insumo_catalogo_id = p_insumo_catalogo_id)
     AND (p_custom_ingredient_id IS NULL OR i.custom_ingredient_id = p_custom_ingredient_id)
     AND (p_nombre IS NULL OR interno.normalizar_nombre(i.nombre) = interno.normalizar_nombre(p_nombre))
     AND (p_desde IS NULL OR b.fecha_coccion >= p_desde)
     AND (p_hasta IS NULL OR b.fecha_coccion <= p_hasta);
$$;

-- -------------------------------------------------------------------------------------
-- buscar_memoria_sensorial: solo la firma (alcance A, decisión 15: sin embeddings).
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.buscar_memoria_sensorial(
  p_brewery_id uuid,
  p_texto      text,
  p_limite     integer DEFAULT 10)
RETURNS jsonb
LANGUAGE plpgsql STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'buscar_memoria_sensorial todavía no está implementada (alcance A)'
    USING ERRCODE = '0A000';
END;
$$;

-- -------------------------------------------------------------------------------------
-- corregir_alergenos_bache(ParamsCorregirAlergenosBache). La vía cómoda; la tabla ya valida
-- todo (rol, motivo, bache cerrado, código). Idempotente por operacion_id.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION public.corregir_alergenos_bache(
  p_brewery_id    uuid,
  p_batch_id      uuid,
  p_operacion_id  uuid,
  p_accion        text,
  p_codigo        text,
  p_detalle_otros text,
  p_motivo        text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  c public.bache_alergeno_correcciones%ROWTYPE;
BEGIN
  PERFORM interno.exigir_escritura(p_brewery_id);
  IF p_accion IN ('quitar', 'confirmar_revision') AND NOT public.es_miembro(p_brewery_id, ARRAY['owner']) THEN
    RAISE EXCEPTION 'solo un owner puede %', p_accion USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.bache_alergeno_correcciones (brewery_id, batch_id, operacion_id, accion,
                                                  codigo, detalle_otros, motivo)
  VALUES (p_brewery_id, p_batch_id, p_operacion_id, p_accion, p_codigo, p_detalle_otros, p_motivo)
  ON CONFLICT (brewery_id, operacion_id) DO NOTHING
  RETURNING * INTO c;

  IF NOT FOUND THEN
    SELECT * INTO c FROM public.bache_alergeno_correcciones
     WHERE brewery_id = p_brewery_id AND operacion_id = p_operacion_id;
    RETURN jsonb_build_object('estado', 'existente', 'correccion', to_jsonb(c));
  END IF;
  RETURN jsonb_build_object('estado', 'registrada', 'correccion', to_jsonb(c));
END;
$$;

-- -------------------------------------------------------------------------------------
-- Purga (respuesta b de Deivis, 21-dic): borra de verdad las cervecerías archivadas hace 30
-- días o más que no tienen miembros (interno.en_purga, 001). Las guardas de borrado la dejan
-- pasar solo en ese caso. Borra hijos antes que padres, así cada guarda ve la cervecería.
-- La copia descargable se le ofrece al último owner ANTES de irse (es de la app, no de acá).
-- Hola es dueño de su stock: la purga no le manda reversas ni toca nada allá.
-- La corre el servidor (service_role o postgres), una vez al día. Programarla (pg_cron o una
-- Edge Function) es de la Ola 2. authenticated no la ejecuta: además, sin miembros, la RLS no
-- le deja ver ni borrar nada de esa cervecería.
-- -------------------------------------------------------------------------------------
CREATE FUNCTION interno.purgar_cervecerias_archivadas()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_n  integer := 0;
BEGIN
  FOR v_id IN
    SELECT c.id FROM public.cervecerias c
     WHERE c.archivada_en <= now() - interval '30 days'
     ORDER BY c.archivada_en
       FOR UPDATE OF c SKIP LOCKED
  LOOP
    -- Con el candado tomado: si alguien entró en el medio, no se purga.
    IF NOT interno.en_purga(v_id) THEN
      CONTINUE;
    END IF;
    DELETE FROM public.envios_hola                 WHERE brewery_id = v_id;
    DELETE FROM public.bache_alergeno_correcciones WHERE brewery_id = v_id;
    DELETE FROM public.bache_envases               WHERE brewery_id = v_id;
    DELETE FROM public.bache_insumos               WHERE brewery_id = v_id;
    DELETE FROM public.baches                      WHERE brewery_id = v_id;
    DELETE FROM public.bache_consecutivos          WHERE brewery_id = v_id;
    DELETE FROM public.recetas                     WHERE brewery_id = v_id;
    DELETE FROM public.insumos_propios             WHERE brewery_id = v_id;
    DELETE FROM public.cerveceria_cambios          WHERE brewery_id = v_id;
    DELETE FROM public.cervecerias                 WHERE id = v_id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

-- -------------------------------------------------------------------------------------
-- EXECUTE: nunca PUBLIC ni anon (criterio 12)
-- -------------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.crear_cerveceria(text, text, text, text, text, text),
  public.buscar_baches_parecidos(uuid, uuid, text, date, integer),
  public.registrar_bache(uuid, uuid, jsonb, jsonb, boolean),
  public.cerrar_envasado(uuid, uuid, uuid, integer, integer, jsonb, boolean),
  public.corregir_envasado(uuid, uuid, uuid, uuid[], jsonb, boolean),
  public.consultar_bache_exacto(uuid, uuid, text),
  public.historial_uso_insumo(uuid, text, uuid, text, date, date),
  public.buscar_memoria_sensorial(uuid, text, integer),
  public.corregir_alergenos_bache(uuid, uuid, uuid, text, text, text, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.crear_cerveceria(text, text, text, text, text, text),
  public.buscar_baches_parecidos(uuid, uuid, text, date, integer),
  public.registrar_bache(uuid, uuid, jsonb, jsonb, boolean),
  public.cerrar_envasado(uuid, uuid, uuid, integer, integer, jsonb, boolean),
  public.corregir_envasado(uuid, uuid, uuid, uuid[], jsonb, boolean),
  public.consultar_bache_exacto(uuid, uuid, text),
  public.historial_uso_insumo(uuid, text, uuid, text, date, date),
  public.buscar_memoria_sensorial(uuid, text, integer),
  public.corregir_alergenos_bache(uuid, uuid, uuid, text, text, text, text)
TO authenticated, service_role;

-- Permisos de `interno` (acuerdo con Cerebro, 21-dic): nada para PUBLIC ni anon. authenticated
-- conserva USAGE y EXECUTE porque las funciones de trigger y las políticas son INVOKER y llaman
-- a `interno.*` por nombre. La única DEFINER no la ejecuta nadie: un trigger no necesita EXECUTE
-- para dispararse.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA interno FROM PUBLIC, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA interno TO authenticated, service_role;
REVOKE ALL ON FUNCTION interno.verificar_dueno_minimo() FROM authenticated, service_role;
REVOKE ALL ON FUNCTION interno.purgar_cervecerias_archivadas() FROM authenticated;

COMMIT;
