---
tags: [estrategia, monetizacion]
actualizado: 2026-11-24
copia_de: claude/ESTRATEGIA-monetizacion-2026-11-24.md
---
> [!info] Resumen de las investigaciones
> El detalle de cada agente está en [[Mercado y potencial]], [[Competencia y precios]], [[B2B y camino rápido]] y [[Cobro internacional y requisitos]].

# Estrategia de ingresos: Bitácora de Olla y TapHaus (24-nov-2026)

Evalúa el plan de Gemini ([[Plan de Gemini (benchmark)]], 24-nov 04:49) frente a la meta de Deivis: lanzar gratis y luego vender una membresía en EE. UU. y el mundo, con ingresos pronto.

Se hizo con 4 agentes de investigación (mercado, competencia, B2B y cobro) y una revisión del código. Las cifras marcadas [E] son estimaciones; el resto tiene fuente al final. No es asesoría legal ni tributaria.

## Veredicto en 5 líneas
1. **Gratis como puerta de entrada: sí.** Pero el plan de Gemini, como plan de negocio, no cuadra con la meta. Regala todo, monetiza solo en /bodega, no trae inglés ni unidades imperiales, y no mide ni capta usuarios.
2. **La membresía de consumo en EE. UU. y el mundo tiene techo bajo y es lenta.** En el escenario base da unos 230 USD/mes a los 24 meses. Llegar a 1.000 USD/mes exige unos 13.000 usuarios activos [E]. El hobby se encoge (la AHA perdió la mitad de sus socios entre 2019 y 2025) y el líder, Brewfather, factura unos 74 k USD/mes después de 7 años.
3. **El mes que viene esto no da dinero.** No hay usuarios, ni inglés, ni cobro. Stripe no opera en Colombia y Lemon Squeezy cerró las altas el 16-nov-2026.
4. **Lo que da dinero en semanas es vender en persona en Medellín:** implementación y mensualidad de /bodega, talleres de costeo (48 % + IVA y la reforma tributaria) y consultoría.
5. **Bitácora debe funcionar como imán de contactos y puente a /bodega.** La membresía de consumo se valida con lista de espera y preventa **antes** de construir la nube.

## Lo que está bien en el plan de Gemini (se conserva)
- La regla de costo: lo que corre en el dispositivo va gratis e ilimitado; lo que gasta servidor lleva límite o se cobra. Nada de IA abierta gratis.
- La exportación estática es innegociable, y la paridad TS/Rust se exige solo en las fórmulas.
- La fase 1 es barata y útil: exportar BeerXML y BeerJSON (imán para quien migra), PDF real, insumos y perfiles de equipo propios, y cierre de la deuda de QA.
- El puente por archivo hacia /bodega es el mismo `lote.json` del lote 6 de nuestro PLAN.

## Lo que no cuadra o está mal
1. **No deja nada que vender al consumidor.** Promete que Bitácora «seguirá siendo gratis» y en la fase 3 regala, con cuota, lo único cobrable de forma robusta: nube, sincronización, IoT y API. En una PWA o en Tauri, cualquier bloqueo local se salta editando el código o el localStorage. Solo se puede cobrar lo que depende de un servidor.
2. **Regalar los paywalls no diferencia: solo iguala a Grainfather.** Grainfather ya es 100 % gratis con recetas ilimitadas, PDF e IoT, y lo financia vendiendo equipos; nosotros no tenemos ese subsidio. Brewfather Free ya trae química de agua con pH, y Brewtarget importa y exporta BeerXML y BeerJSON gratis.
3. **No trae inglés ni unidades imperiales en ninguna fase**, así que en EE. UU. no se puede vender. El código hoy: `lang="es"`, sin i18n y sin °F, galones ni libras en la interfaz.
4. **Todo está pensado en Colombia** (costeo «en COP», inventario «en COP»). Ignora el paso global ya aprobado: región, moneda, altitud y agua de cualquier país.
5. **No hay analítica, cuentas ni captura de correo hasta la fase 3.** La app ni siquiera está publicada. Hoy no hay forma de saber si alguien la usa.
6. **Cero ingresos en las fases 1 y 2 (unos 6 sprints)**, y la fase 2 está subestimada: IndexedDB, lotes completos e inventario son meses de trabajo.
7. **Errores de dato:**
   - Brewfather Free no es una prueba de 30 días: es gratis para siempre, con 25 recetas y 25 lotes. Los 30 días son la prueba de Premium.
   - Que «ningún competidor resuelve la altitud» es falso: Brewer's Friend, Brewfather, BeerSmith y Brewtist ajustan por altitud. Lo que nadie hace es aplicar la altitud a todo, incluida la presión del regulador al carbonatar; ese sí es nuestro hueco.
   - Que la química de agua avanzada de Brewer's Friend sea «solo Premium» no se sostiene: su calculadora es pública.

## Modelo recomendado
| Nivel | Qué incluye | Precio | Cuándo |
|---|---|---|---|
| **Gratis para siempre** | Todas las calculadoras, recetas ilimitadas en el dispositivo, altitud integral, agua y pH, costeo con impuestos locales, alarmas del día de olla, exportar e importar | 0 | Ya |
| **Bitácora Nube** (consumo, EN y ES) | Sincronización y respaldo entre dispositivos, historial de versiones en la nube, compartir recetas (clubes y BJCP) y, después, IoT (iSpindel, Tilt, RAPT) | Unos 2,99 USD/mes o 24,99 USD/año (franja de 20–30 USD/año; empujar el plan anual por el cargo fijo de Paddle) [E] | Solo si la preventa lo valida |
| **TapHaus para cervecerías** (B2B, ES) | /bodega (clientes, barriles, despachos, cobros), costeo e informe de despachos por departamento como apoyo a la declaración del impuesto al consumo | Plan fundador: implementación de COP 300–600 mil y COP 120–150 mil/mes [E]; fuera de Colombia, 29–49 USD/mes | Ya |

- Decir «las calculadoras son gratis para siempre», **no** «Bitácora es gratis para siempre».
- Renombrar el modo «Pro» a «Avanzado» antes de cobrar, para no confundirlo con un plan de pago.

## Paso a paso
**Semanas 1–4: dinero (en paralelo con el producto)**
1. Hacer una lista de 30 cervecerías de Medellín y Antioquia, empezando por las de la aceleradora ANDI del Futuro. Contactar a 10.
2. Ofrecer el «Plan Fundador /bodega» y un taller de pago, «¿Cuánto te cuesta de verdad una pinta?» (COP 80–150 mil por persona), usando Bitácora.
3. Antes de prometer el informe de despachos, confirmar con un contador qué exige hoy la declaración del impuesto al consumo (el Decreto 2141 de 1996, según su vigencia en el DUR 1625).
4. Meta: 2–3 cervecerías pagando más un taller, COP 1,5–3 M [E].

**Semanas 1–3: producto mínimo para medir (barato)**
1. Publicar Bitácora con dominio propio en Cloudflare Pages (gratis).
2. Poner analítica sin cookies: Cloudflare Web Analytics o Umami, gratis.
3. Agregar un formulario «Avísame» con dos casillas: «Soy cervecería» y «Quiero Bitácora Nube». Es la lista de espera y el embudo hacia /bodega.
4. Seguir el paso global: el lote 2 (altitud) y el lote 6 (`lote.json`, que es el puente a /bodega y sirve al B2B).

**Meses 2–3: validar la membresía sin construir la nube**
1. Inglés e imperial (6–10 días [E]): una landing en inglés con el gancho de la altitud integral para Colorado, Utah y Nuevo México, más la lista de espera.
2. Preventa con Paddle (precio de fundador anual), que exige términos, privacidad y reembolsos publicados.
3. Hacer la fase 1 de Gemini: exportar BeerXML y BeerJSON, PDF, perfiles de equipo e insumos propios, y QA.

**Meses 3–6: construir solo si se valida**
- **Umbral para construir la nube [E]:** 300 correos en la lista o 30 preventas.
- Si se cumple: cuentas con Supabase, sincronización, Paddle (web y Windows) y Google Play Billing (Android). Son unos 27–46 días [E].
- Infraestructura: unos 26 USD/mes si solo abren cuenta los que pagan [E].
- Si en el mes 6 no se llega al umbral, se cierra la vía del consumidor y se va con todo al B2B.

**Lo que se saca o se pospone del plan de Gemini**
- IoT gratis, API gratis y versionado gratis: pasan a Nube, o se posponen.
- Migrar a IndexedDB: después, y solo si la necesitan los lotes o Nube.
- Inventario y lotes completos antes de validar.

## Cobro desde Colombia (resumen)
- **Stripe y Stripe Managed Payments:** no aceptan Colombia.
- **Lemon Squeezy:** cerró las altas nuevas; descartado.
- **Stripe Atlas (LLC en EE. UU.):** no compensa a este precio (500 USD + 500/año, y riesgo de multa con el Form 5472).
- **Recomendado:**
  - Paddle: 5 % + 0,50 USD, actúa como vendedor registrado (*merchant of record*), acepta personas naturales y es lo que usa Brewfather.
  - Plan B más barato: Creem (3,9 % + 0,40 USD).
  - Android: Google Play Billing (15 %).
  - Clientes colombianos del B2B: Wompi o Mercado Pago.
- **Persona natural:**
  - RUT con actividad de software.
  - No responsable de IVA por debajo de 3.500 UVT (≈ COP 183 M).
  - La exportación de servicios está exenta de IVA (art. 481-c; requiere inscribirse como exportador en el RUT).
  - Declarar renta desde 1.400 UVT (≈ COP 73 M).
  - El régimen simple, cuando ya haya ventas.
  - Todo esto se valida con un contador.

## Decisiones de Deivis (24-nov, noche)
- **El objetivo es cobrar en dólares**, olvidándose por ahora de vender en Medellín.
  - El cervecero casero no paga 15 USD al mes; las nanocervecerías, brewpubs y taprooms de EE. UU. sí.
  - Precios de referencia: Beer30 Lite 30 USD/mes, BrewERP 29 USD/mes, Breww 34,99 USD/mes, Kegshoe 40 USD/mes.
  - Precio propuesto: 19 USD/mes o 190 USD/año, con un precio de fundador de 15 USD/mes para las primeras 30 cervecerías.
- **El dolor que justifica pagar es el informe trimestral del TTB** (TTB F 5130.26 o 5130.9, para quien pagó 50.000 USD o menos de impuestos el año anterior) y el impuesto de 3,50 USD por barril.
- **Se trabaja primero lo funcional y después se decide.** El orden:
  1. Terminar los lotes 2 a 6 del paso global.
  2. Módulo Cervecerías dentro de Bitácora: primero Lotes; luego inventario, barriles, borrador del TTB y nube.
  3. El módulo va en español e inglés desde el día uno.
- **Recomendación pendiente:** usar la demo de Lotes para hablar con 15 cervecerías de EE. UU. (r/TheBrewery, ProBrewer, grupos de nanocervecerías) antes de construir la nube y el cobro.
- **Idea abierta: Ecuador.** Tiene dólares, español, Quito a unos 2.850 m y no hay TTB. Sirve como primer mercado de prueba.

## Datos clave
- **Brewfather (Warpkode AS):** 9,24 M NOK de ingresos en 2025 (≈ 0,89 M USD; ≈ 30–35 k pagadores [E]). Premium 29,99 USD/año; Premium Plus 49,99 USD/año. El plan gratis tiene 25 recetas y 25 lotes con todas las calculadoras.
- **Brewer's Friend:** prueba de 5 recetas y 5 lotes. Premium 6 USD/mes o 42 USD/año. Plus 15 USD/mes o 135 USD/año. Pro 49,99 USD/mes o 539,99 USD/año.
- **BeerSmith 4:** Gold 19,95 USD/año (subió en enero de 2026).
- **Grainfather:** 100 % gratis, sin plan de pago; no ajusta por altitud.
- **Conversión freemium:** mediana del 2,1 % y cuartil superior del 4,5 % a 35 días. Solo el 17,3 % de las apps llega a 1.000 USD/mes en 2 años (RevenueCat 2026).
- **Cervecerías:**
  - Colombia: 150–250. La artesanal pesa el 0,5 % del consumo y 3 Cordilleras tiene el 48 % de ese segmento.
  - México: 1.000–4.000 (las cifras se contradicen).
  - Argentina: 1.500–2.500 (el 70 % produce menos de 10.000 L al mes y el 75 % vende sin distribuidor).
  - Brasil: 1.954.
- **Software para cervecerías:** Beer30 Lite desde 30 USD/mes, BrewPlanner 45–105 USD/mes, Kegshoe 40 USD/mes, Ollie 201–366 USD/mes. En LatAm no hay un vertical dominante: se usan ERP genéricos (Siigo desde COP 136.869/mes, Odoo).
- **Ojo:** no se pudo verificar que «The Craft Drinks Lab» exista como distribuidor en Colombia, y fue la referencia de precios de la auditoría del 17-nov. Hay que revisar las fuentes de precios del catálogo.

## Fuentes principales
- Brewfather: https://docs.brewfather.app/account/subscription · https://brewfather.app · ingresos de Warpkode: https://21st.ai/en/companies/382883/no/floro/computer-programming-consultancy-and-related-activities/org-number-921463146-warpkode-as/summary
- Brewer's Friend: https://www.brewersfriend.com/pricing/ · BeerSmith: https://beersmith.com/blog/2026/01/03/beersmith-4-and-pricing-updates/ · Grainfather: https://us.grainfather.com/pages/app-showcase
- AHA, socios en 2025: https://homebrewersassociation.org/wp-content/uploads/2025/04/ZymurgyLive_TownHall_FullQA.pdf · Brulosophy 2026: https://brulosophy.com/2026/05/25/2026-general-homebrewer-survey-results/
- RevenueCat SOSA 2026: https://www.revenuecat.com/state-of-subscription-apps-2026/
- Stripe por país: https://stripe.com/es/global · cierre de Lemon Squeezy: https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy · Paddle: https://www.paddle.com/pricing · Creem: https://creem.io/pricing
- Supabase: https://supabase.com/pricing · prueba cerrada de Google Play: https://support.google.com/googleplay/android-developer/answer/14151465
- Cervecerías en Colombia: https://forbes.co/2026/10/23/negocios/la-historia-detras-de-la-marca-que-transformo-el-consumo-de-cerveza-artesanal-en-colombia/ · Argentina: https://www.vinetur.com/20260730105048/el-75-de-las-cervecerias-artesanales-argentinas-vende-sin-distribuidores.html
- Beer30 Lite: https://www.brewbound.com/pr/2026/04/14/the-5th-ingredient-introduces-beer30-lite-making-brewery-management-software-accessible-to-small-brewers · Decreto 2141/1996: https://normograma.dian.gov.co/dian/compilacion/docs/decreto_2141_1996.htm
- No responsables de IVA 2026: https://actualicese.com/condiciones-para-seguir-operando-como-no-responsables-de-iva-inc-e-impuestos-saludables-en-2026/
