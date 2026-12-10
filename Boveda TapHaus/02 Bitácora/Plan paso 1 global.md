---
tags: [bitacora, plan]
actualizado: 2026-11-24
copia_de: claude/PLAN-paso1-global-2026-11-24.md
---
> [!info] Plan aprobado del paso 1
> El lote 1 está hecho ([[Lote 1 · Región y moneda]]). Sigue el lote 2 ([[Pendientes]]).

# Plan del paso 1: Bitácora para cualquier cervecero del mundo

Fecha: 24-nov-2026. Deivis aceptó arrancar con este paso. Se hace por lotes, y cada uno se prueba en el celular antes de seguir. Si un lote tiene una decisión abierta (marcada **[decidir]**), pregúntasela a Deivis en una línea antes de programarlo. Primero lee [[Traspaso (estado actual)]], que explica el proyecto, el stack y la forma de trabajar.

## Decisiones ya tomadas por Deivis
- **Quitar el «candado de Medellín»**, pero sin borrar lo colombiano. Queda un **núcleo neutro** más un **paquete Colombia** (datos aparte) que se activa al elegir Colombia.
- **Agua en dos columnas:** «Tu agua» (perfiles propios creados desde el reporte de su ciudad) y «Agua objetivo» (aguas famosas + los perfiles por estilo que ya existen). La app compara y propone el ajuste.
- **El ajuste es por fórmulas, no por IA.** Con IA solo, más adelante, leer el PDF del acueducto, y eso requiere un servidor de TapHaus. En la v1 los datos se escriben a mano con un formulario guiado.
- **«Punto dulce» de sales:** usa el mismo calculador, con prioridades (abajo).
- **No decir que la app es la primera con cálculo de altura:** Brewfather, BeerSmith y Brewer's Friend también ajustan por altitud. El diferencial es que la altitud va activa por defecto y en todo (priming, whirlpool, agua de empaste), en español y con las ciudades andinas listas.
- **Botellas rápidas en Envasado:** tocar el lote o barril y ver «≈ 52 botellas de 330 ml = 2 cajas de 24 + 4».
- **Puerta abierta al POS de TapHaus:** definir ya el formato `lote.json`. Todavía no hay botón de conexión.

## Estado actual que hay que cambiar (verificado en el código)
- **Altitud:** sale de `zonas-colombia.ts`: 5 zonas de Colombia más «Altitud y clima a mano». **No se usa GPS** (no hay `geolocation` en el código). El selector es `components/bitacora/selector-zona.tsx`.
- **Agua de origen:** `PERFILES_AGUA_ORIGEN` (EPM, Oriente, Santa Elena, EAAB, ósmosis) más «Mi reporte de agua» (`ID_AGUA_PROPIA`, `aguaPropia`), en `ajustes-planta.ts` → `aguaOrigenDe`.
  - **Error de base:** la zona «a mano» usa el agua de EPM.
  - **Error de base:** Sencillo no muestra el selector de agua (`QuimicaAgua` solo en Pro, `verPro("maceracion")`), así que en Sencillo siempre es Medellín sin verlo.
- **Agua objetivo:** `PERFILES_AGUA_OBJETIVO` en `zonas-colombia.ts`, solo por estilo (West Coast, Hazy, Pale/Amber, Stout, Pilsner). No hay aguas famosas.
- **Calculador de sales:** `autocalcularSalesParaObjetivo` en `lib/brewing/agua.ts`. **No calcula diluciones** con ósmosis.
- **La química compartida** está en `lib/brewing/quimica-receta.ts` (la usan la pestaña Agua y el día de olla).
- **Impuestos:** `lib/brewing/planta.ts`, con el 48 % de impuesto al consumo (Ley 223) más IVA, en `IMPUESTOS…`. Hoy entran en los costos.
- **Precios:** el catálogo está en pesos (`costoKgCop`, en `catalogo-insumos.ts`). La plata se muestra con `cop()` en `calculos-planta.tsx`. Los números usan punto decimal y punto de miles (ver QA: «$7.421» junto a «1.060»).
- **Envasado:** `planta.ts` ~248 ya calcula la merma (%) y los litros que llegan al envase. No cuenta botellas.

## Lotes

### 1. Región y moneda — HECHO el 24-nov (ver el traspaso)
- Decisión: se mantiene `costoKgCop` (y todo «…Cop») como «precio en la moneda elegida», sin migración.
- **Primera vez:** la app pregunta «¿Dónde cocinas?» (país). Colombia activa el paquete Colombia (zonas, aguas, impuestos, precios de proveedores en COP). Otro país usa el núcleo neutro.
- **Moneda** (COP, USD, MXN, ARS, CLP, PEN, EUR…) con el formato del país usando `Intl.NumberFormat`.
- **Impuestos apagados por defecto.** Se encienden con «Vendo mi cerveza» y un preset Colombia o un % propio.
- **Fuera de Colombia el catálogo no trae precios:** cada quien pone los suyos. Cuidado: hoy el campo se llama `costoKgCop`; se decide si renombrarlo con migración en `normalizar` o mantenerlo como «precio en la moneda elegida». **[decidir con criterio técnico; avisar]**
- El paquete Colombia va en un archivo de datos aparte (por ejemplo `lib/regiones/colombia.ts`), listo para sumar México, Perú…

### 2. Altitud y clima (reemplaza «Zona») — decidido el 24-nov
- **Botón «Usar mi ubicación»** (Deivis pidió que la altitud se configure sola con el GPS). Se pide permiso solo al tocar el botón, nunca al abrir la app. Se guardan los metros, no las coordenadas. El orden:
  1. Si el teléfono entrega `coords.altitude` y es razonable (de −50 a 5.000 m), se usa.
  2. Si no (computador, o el teléfono no da altitud), se toma la **ciudad más cercana de la lista** con lat/lon, sin internet (distancia haversine, hasta unos 75 km). Se muestra «≈ 1.495 m (cerca de Medellín)».
  3. Si no hay ciudad cerca o el GPS falla, se pide escribir los metros.
- **Sin API de elevación externa:** se mantienen el modo offline, el costo cero y no hay licencias. Open-Meteo queda descartado (su versión gratis no es comercial).
- El error de altitud del GPS (decenas de metros) no importa: 100 m mueven el hervor unos 0,3 °C.
- Siempre se puede editar a mano.
- En Tauri Android, revisar el permiso de ubicación (`ACCESS_FINE_LOCATION` o `ACCESS_COARSE_LOCATION`) y probarlo en la app instalada.
- **Lista ampliada** (aprox., con lat/lon de cada ciudad):
  - Colombia: Bogotá 2.640 · Medellín 1.495 · Manizales 2.150 · Pasto 2.530 · Tunja 2.820 · Cali 1.000
  - México: CDMX 2.240 · Toluca 2.660 · Puebla 2.135 · Guadalajara 1.565 · Querétaro 1.820
  - Ecuador: Quito 2.850 · Cuenca 2.560
  - Perú: Cusco 3.400 · Arequipa 2.335 · Lima 150
  - Bolivia: La Paz 3.640 · Cochabamba 2.560 · Sucre 2.810
  - Chile y Argentina: Santiago 570 · Mendoza 750 · Buenos Aires 25
  - España: Madrid 650
  - EE. UU.: Denver 1.610 · Boulder 1.655 · Fort Collins 1.525 · Colorado Springs 1.840 · Salt Lake City 1.290 · Albuquerque 1.620 · Santa Fe 2.135 · Flagstaff 2.105
  - Además, «Nivel del mar» y «Escribir metros».
  - Verificar las altitudes y las coordenadas antes de cerrar el lote.
- **No usar Open-Meteo:** su versión gratis es solo para uso no comercial.
- La temperatura ambiente sigue manual.

### 3. Tu agua
- Perfiles propios que se crean, editan y borran, guardados y reutilizables entre recetas.
- **Formulario guiado** con conversión de unidades: mg/L o ppm; dureza total y alcalinidad «como CaCO₃» (HCO₃ = alcalinidad × 1.22; la dureza se reparte entre Ca y Mg con una proporción típica y se avisa); meq/L.
- **Perfiles rápidos:**
  - «No sé»: perfil moderado con aviso de que el pH es aproximado.
  - Ósmosis o destilada.
  - **Kit de dureza y alcalinidad (GH/KH de acuario):** con dos números se estiman Ca, Mg y HCO₃.
- **También en Sencillo**, de forma simple.

### 4. Agua objetivo y ajuste
- **Aguas famosas:** Pilsen, Múnich, Dortmund, Viena, Burton, Dublín, Londres, Edimburgo, con una nota de que son referencias históricas aproximadas (Burton varía mucho según la fuente). Más las de estilo que ya existen.
- **Vista lado a lado** (tu agua | objetivo), con la diferencia ion por ion.
- **Receta para llegar: dilución con ósmosis (nuevo) + sales + ácido.** Las sales solo suman iones; para bajar hay que diluir.
- **«Punto dulce», en este orden:**
  1. pH del macerado en rango (alcalinidad residual).
  2. Calcio de 50 a 150 ppm.
  3. Proporción sulfato/cloruro según el estilo (lupulada, unos 2–3:1; maltosa, unos 1:2).
  4. Lo más cerca posible del objetivo, sin pasar los máximos.
- **Probar contra la química actual:** si se cambia un cálculo, cambiarlo en TS y Rust (`motor/`) y regenerar los vectores.

### 5. Botellas rápidas (Envasado)
- Botón sobre el lote o barril. Da las botellas a partir de los litros reales al envase (ya descontada la merma).
- Tamaño: 330, 355, 500 o 650 ml, o lata de 473. Unidades por caja: 24 por defecto (6 y 12 opcionales).
- Resultado tipo «≈ 52 botellas de 330 ml = 2 cajas de 24 + 4 sueltas».
- Ojo: «20 L = 2 cajas» solo cuadra con unos 4 L de pérdida.

### 6. Puerta al POS
- Definir el formato `lote.json`: receta, fecha, litros, envases, ABV, IBU, OG/FG reales y costo por litro.
- Funciones de exportar y validar, con pruebas. **Sin botón de conexión todavía.**
- El paquete Colombia queda como el lugar donde vivirá la conexión con TapHaus.

## Después del paso 1 (decidido por Deivis el 24-nov en la noche)
- **Primero se terminan los lotes 2 a 6 de este plan.**
- Después, el **módulo Cervecerías dentro de Bitácora (Paila)**, pensado para nanocervecerías y brewpubs que pagan en dólares (ver [[Estrategia de ingresos]]). El orden:
  1. **Lotes de producción:** receta congelada, mediciones reales, litros envasados y costo real.
  2. Inventario de insumos con descuento por lote.
  3. Barriles (reutilizando el diseño de «Mi cervecería» y /bodega).
  4. Borrador del informe trimestral del TTB (5130.26) con el impuesto estimado (3,50 USD/barril; 1 barril = 31 galones).
  5. Nube multiusuario.
- **El módulo va en español e inglés desde el día uno:** textos en un diccionario y unidades de EE. UU. (galones, barriles, °F, lb/oz).

## Lo que viene después (no es este paso)
Lotes como entidad (evolución de `lib/historial-cocciones.ts`) con un respaldo que incluya el historial, «Mis cervezas» y envases, la despensa de insumos, el puente por archivo hacia la bodega de TapHaus, el puente en vivo con cuenta, leer PDFs del acueducto con IA, unidades imperiales e inglés. También queda pendiente «momento» en las otras adiciones (whirlpool, fermentador, envasado), para café, flor de jamaica, etc.
