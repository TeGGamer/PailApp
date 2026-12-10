# Auditoría: receta, volúmenes, altitud e IBU (Bitácora de Olla)

Fecha: 2026-11-20. Alcance: `lib/brewing/calculos.ts` (física de altitud, termodinámica y balance hídrico, métricas de receta), `lib/brewing/alquimista-datos.ts` (rescate de densidad), y en la interfaz `constructor-receta.tsx`, `calculadora-maceracion.tsx`, `selector-zona.tsx`, `campo-numero.tsx`, `bitacora-app.tsx` y `cronometro-hervor.tsx`. No se editó nada en `/home/claude/paila`.

Cada número de este informe sale de código ejecutado. Los scripts están en `/home/claude/auditoria/pruebas-receta-ibu/`. Se corren con `cd /home/claude/paila && npx tsx /home/claude/auditoria/pruebas-receta-ibu/<script>.ts`; las pruebas de navegador (`ui1.py`, `ui2.py`) necesitan el servidor en el puerto 3101. Las referencias independientes están en `base.ts`: Tinseth clásico, Rager, Morey, Daniels, ABV por Hall/Balling, ABV "alternativo", calorías ASBC, ebullición por ISA + Antoine y el factor de altitud de Garetz.

## 0. Lo que está bien (verificado, no tocar)

| Qué | App | Referencia independiente |
|---|---|---|
| Punto de ebullición 0 / 1495 / 2600 / 4500 m | 100.0 / 95.0 / 91.4 / 85.1 °C | ISA + Antoine: 100.00 / 95.04 / 91.36 / 85.01 °C |
| Presión 2600 m | 73.7 kPa | ISA 73.7 kPa |
| Pérdida de una carga de 60 min por altitud | 1495 m: 0.868 · 2125 m: 0.799 · 2600 m: 0.746 | Garetz (*Using Hops*): 0.849 · 0.798 · 0.763 (±2 % hasta 2600 m; desde 3300 m la app es más pesimista: 0.659 contra 0.718) |
| Tinseth a nivel del mar | APA de 20 L: 35.4 IBU | Tinseth clásico: 35.4 IBU (idéntico) |
| OG con eficiencia a fermentador | 1.054 / 1.047 / 1.045 | Cálculo PPG a mano: 1.0538 / 1.0468 / 1.0449 |
| SRM Morey | 7.4 (MCU sobre volumen post-hervor) | Morey sobre el volumen al fermentador: 7.9. La app usa el volumen donde de verdad está disuelto el color; es aceptable |
| Agua de empaste (Palmer, métrico 0.41) | Lager en Bogotá con grano a 14 °C: 72.0 °C; en Cartagena con grano a 28 °C: 70.1 °C | (0.41/3)·(65−14)+65 = 71.97 °C |
| ABV con 131.25 hasta OG 1.070 | 5.78 % (1.054 → 1.010) | Hall/ASBC: 5.80 % |

El modelo de altitud (constante de Tinseth escalada por la energía de activación de Malowicki y Shellhammer) es defendible y coincide con Garetz en el rango colombiano. Los fallos están en cómo se usa ese modelo y en el balance de extracto y volumen alrededor de él.

## 1. Tabla de hallazgos

Severidad: **crítico** = un número equivocado que arruina un lote · **alto** · **medio** · **bajo**.

| ID | Sev. | Archivo:línea | Qué ve el cervecero | App vs correcto (referencia) | Arreglo propuesto |
|---|---|---|---|---|---|
| **R1** | **crítico** | `lib/brewing/calculos.ts:251-260` (`guPreHervor` sale de `guFinal`, que ya incluye los azúcares) | La "densidad pre-hervor esperada" (Macerado y olla → "Antes de hervir", y lo que espera el rescate) cuenta la panela, el DME o la dextrosa que todavía no se han echado. | Pale de 20 L con 5 kg de malta y 1 kg de panela: la app espera **1.063**; el mosto real antes de la panela marca **1.048**, por conservación del extracto de grano solamente (`t3-presugar.ts`, `t9-arreglos.ts`). Ese cervecero lee 1.048 y cree que le faltan 15 puntos. Imperial stout con 0.7 kg de panela: 1.089 contra 1.0795. | Separar los puntos: `ptsGrano = Σ_{no azúcar} lb·ppg·ef`, `ptsAzucar = Σ_{azúcar} lb·ppg`. Luego `guGrano = ptsGrano/galFinal`, `guAz = ptsAzucar/galPostHervorFrio`, `OG = 1+(guGrano+guAz)/1000`, `guPreHervor = guGrano·VpostFrio/VpreFrio`. Mostrar las dos cifras: "pre-hervor (solo grano)" y "OG con azúcares". |
| **R2** | **crítico** | `components/bitacora/alquimista-ia.tsx:145-163` y `:78-84`, más `lib/brewing/alquimista-datos.ts:369-420` | "Sumar N g de panela a la receta" mete la panela de rescate en la receta. Por R1 el objetivo pre-hervor sube, la lectura guardada no cambia y el panel vuelve a pedir más panela, cada vez el doble. | **Verificado en el navegador** (`ui2.py`, Machete de 50 L, lectura 1.049 contra 1.055): vuelta 0 pide 1005 g y la OG de la cabecera pasa a 1.066; vuelta 1 pide 2010 g y la OG pasa a 1.080; vuelta 2 pide 4187 g y la OG pasa a **1.109**. Con un solo clic la receta ya promete OG 1.066 y ABV 7.1 %, cuando el lote real (eficiencia más baja + panela) queda en ~1.060. | (a) Arreglar R1, así el objetivo no se mueve con el azúcar. (b) No guardar el rescate en la receta (el plan): registrarlo en el lote (bitácora del día), o marcar ese ítem `rescate: true` y excluirlo del objetivo pre-hervor. (c) Después de aplicar, poner la lectura en el valor corregido y mostrar "corregido" en vez de volver a calcular. Prueba de regresión: después de aplicar la dosis sugerida, `estado` debe ser `"exacta"`. |
| **R3** | **alto** | `components/bitacora/bitacora-app.tsx:85-97, 227-233` | Importar un JSON con un campo numérico escrito como texto (por ejemplo `"perdidaTrubLitros": "2"`, algo común en exportaciones de otras herramientas o ediciones a mano) tumba la app. Como la receta queda en localStorage, la app **sigue caída después de recargar**. | **Verificado en el navegador** (`ui2.py` + `receta-mala.json`): `TypeError: (…volumenFinalLitros + …perdidaTrubLitros).toFixed is not a function`, y la pantalla muestra "This page couldn't load" también después de recargar. En el motor (`t7-extremos.ts`): volumen 0 da OG 1.612 y ABV 65.5 %; trub de −21 da 605 IBU; alfa de −10 da −17.7 IBU; NaN se propaga a OG, IBU y agua. | Validar cada campo numérico al importar (`Number.isFinite`, rango) y rechazar o normalizar, con la misma tabla de rangos que la UI (volumen 5–5000, trub 0–500, etc.). Envolver los cálculos de `BitacoraApp` en un límite de error que ofrezca "descartar receta dañada". En Rust: tipos validados (ver §3). |
| **R4** | **alto** | `components/bitacora/campo-numero.tsx:23-28` (`replace(",", ".")` + `Number`) | En Colombia "1.000" significa mil. La app lo lee como 1. | **Verificado en el navegador** (`ui1.py`): escribir `1.000` en "Litros al fermentador" deja 5 L (ajustado al mínimo) y **divide la receta por 10**. Volver a 50 L no la restaura: Caramunich de 0.55 → 0.06 → **0.6 kg** (+9 %). Escribir `1.500` en gramos de lúpulo deja **1.5 g** y la IBU baja de 52 a 27. `1.000,5` se ignora sin aviso. `Number` además acepta `1e3` (1000) y `0x10` (16). | Parser por regla: si hay coma y punto, el punto es de miles; si solo hay puntos con grupos de 3 dígitos (`^\d{1,3}(\.\d{3})+$`), son miles; la coma es decimal. Rechazar exponentes y hex con `/^-?\d+([.,]\d+)?$/` después de normalizar. Mostrar el valor interpretado ("= 1000 L") antes de confirmar. En el volumen con escalado, pedir confirmación si el factor es < 0.5 o > 2. |
| **R5** | **alto** | `components/bitacora/constructor-receta.tsx:104-128` | "Escalar insumos" multiplica maltas, lúpulos y levadura, pero no el equipo (trub, evaporación, espacio muerto), y redondea las maltas a 10 g. La OG se conserva porque la eficiencia es "a fermentador"; la IBU y el agua no. | `t5-escala.ts`: receta de 10 hL (trub 60 L, evaporación 50 L/h) llevada a piloto de 20 L: **IBU 24.9 → 7.0**, SRM 3.4 → 1.5 (0.2 kg de Carafa III × 0.02 = 0.004 se redondea a **0 kg**), pre-hervor de **133 L para un lote de 20 L**. Al revés, Socavón de 50 → 1000 L: la evaporación sigue en 4.2 L/h (0.4 %/h) y el lavado sale en 580 L. Una planta real evapora ~50 L/h, termina con ~950 L y OG ~1.056. Ida y vuelta 50 → 5 → 50 L: Caraaroma 0.65 → 0.7 kg y cebada tostada 0.45 → 0.5 kg (+11 %); SRM 30.9 → 32.9. | Un **perfil de equipo** separado de la receta (ver §2.1). Al escalar, elegir el equipo de destino o escalar trub, evaporación y espacio muerto en proporción, con aviso. Escalar sobre el volumen post-hervor (V+trub) para conservar IBU y OG a la vez. Guardar una "receta maestra" en % de grist y g/hL de lúpulo, sin redondeo acumulado, y redondear solo para mostrar (kg con 3 decimales por debajo de 1 kg). No permitir que un insumo > 0 quede en 0. |
| **R6** | **alto** | `lib/brewing/calculos.ts:326-333`; botón en `constructor-receta.tsx:343-363` | El panel dice "a nivel del mar daría X IBU" y ofrece "Sumar N g al amargor". El cálculo solo recupera el déficit **de cada carga de amargor**. Las adiciones tardías (que pierden más en altura) quedan sin compensar y el total se queda corto. | `t4-compensa.ts`: Machete en Bogotá: 45.0 IBU, objetivo 62.1. La app suma 19 g y llega a **52.8 IBU (−15 %)**; hacían falta **+42 g** de Magnum (62.2 IBU). Machete en Medellín: +8 g da 56.0 (−10 %), hacían falta +21 g. Lager de 1.044 en Bogotá: +14 g da 19.8 (−12 %), hacían falta +23 g. | `Δg = (IBU_mar − IBU_alt) / (IBU_alt de la carga principal / g de esa carga)`, aplicado a la carga ≥30 min de más IBU (o repartido en proporción entre las cargas de amargor). Verificado: Machete en Bogotá +42 g da 62.2 contra 62.1. Renombrar el campo `gramosCompensacionPorAdicion` en `types`/interfaz, porque hoy promete "recuperar los IBU del nivel del mar". |
| **R7** | medio | `components/bitacora/selector-zona.tsx:22-38` | Al cambiar de zona después de compensar, `compensacionAltitud` pasa a `null` sin devolver los gramos. Se pierde el "Deshacer" y el lúpulo extra se queda. | `t4-compensa.ts`: compensada en Bogotá y pasada a nivel del mar da **72.5 IBU** contra 62.1 de la receta original. Después se puede volver a compensar en otra zona encima de la anterior. | Al cambiar zona o volumen con una compensación activa, primero restaurar `compensacionAltitud` y después recalcular, o guardar la receta "base nivel del mar" y derivar los gramos por zona. |
| **R8** | medio | `lib/brewing/calculos.ts:299-319` | Las adiciones de hervor solo cuentan sus minutos de hervor. No suman nada durante el whirlpool o hop stand ni durante el enfriamiento, y la de 0 min (flameout) cuenta como 1 min. BeerSmith 2.3 tiene la opción "Estimate Boil Hop Util in the Whirlpool" y un campo de tiempo de whirlpool. | Con la propia cinética de la app (`t6-tiempos.ts`), 20 min de whirlpool a 85 °C multiplican la IBU de una adición de 15 min por **×1.40 en Medellín y ×1.58 en Bogotá**, y la de 5 min por ×2.37 y ×2.92. Machete (Citra a 15 min + whirlpool) se subestima. 100 g de Citra a 0 min en 20 L dan 5.6 IBU con cualquier whirlpool. | Campo global `minutosWhirlpool` + `tempWhirlpoolC`. Para cada adición de hervor: `minEq = min·razonHervor + minutosWhirlpool·razonWhirlpool` y `util = bf·(1−e^{−0.04·minEq})/4.15`, opcionalmente con el enfriamiento en tramos. Para las adiciones de whirlpool, usar sus propios minutos. |
| **R9** | medio | (no existe) `calculos.ts:145-166`; costeo `calculos.ts:731` | El dry hop no descuenta volumen. Una NEIPA con 20 g/L muestra 20 L "al fermentador" que también se envasan (el costeo trae 8 % de merma por defecto). | Barth-Haas: 1 kg de pellets absorbe hasta **14 L** de cerveza. Con 400 g en 20 L son ~3–5.6 L (**15–28 %**), no 8 %. El lúpulo en olla (200 g de whirlpool) tampoco sube el trub, que es fijo. | Pérdida por lúpulo en L/kg configurable (olla: ~ 0.4–1 L/100 g; dry hop: 0.6–1.4 L/100 g, a calibrar) → "volumen envasable" y merma del costeo calculados. Alertar cuando el dry hop pase de ~8 g/L. |
| **R10** | medio | `lib/brewing/calculos.ts:76-81, 126-130` | La capacidad térmica del macerador es una constante casera (keggle de 10 kg = 1.2 kcal/°C) que no escala con el tamaño. | `t9-arreglos.ts`, 10 hL con 190 kg de grano en macerador de acero frío: ajuste de **0.1 °C**, empaste a 69.8 °C. Con un tanque de ~400 kg de acero (0.12 kcal/kg·°C) serían **73.2 °C**. El empaste quedaría ~3 °C por debajo (61 en vez de 64 °C). | Campo "masa del macerador (kg)" y material (acero 0.12, plástico 0.4 kcal/kg·°C), más "precalentado sí/no", dentro del perfil de equipo. |
| **R11** | medio | `lib/brewing/calculos.ts:122`; `calculadora-maceracion.tsx:165-176` | No hay modo BIAB / macerado sin lavado. La relación agua/grano está limitada a 6 L/kg, y con relación alta el aviso dice "Baja la relación". | Lager de 1.044 en 20 L (3.95 kg de grano): el volumen completo pide (28.9+4.0+1.0)/3.95 = **8.6 L/kg**, que no se puede ingresar. El equipo "all-in-one" no cambia el balance. | Modo "sin lavado / volumen completo": `aguaEmpaste = preHervor + absorción + espacio muerto`, relación libre hasta ~10 L/kg y absorción BIAB por defecto ~0.6 L/kg (escurrida). Agregar lavado por tandas (batch sparge). |
| R12 | bajo | `calculos.ts:307` vs `cronometro-hervor.tsx:55` | Una adición con más minutos que el hervor (90 min en un hervor de 60, o tras acortar el hervor) se calcula con 90, pero el cronómetro la pone al arranque (60). | 29.4 IBU calculados contra 27.5 reales (+7 %) (`t6-tiempos.ts`). | `minutos = min(lup.minutos, tiempoHervorMin)` en el motor, con aviso en la fila. |
| R13 | bajo | `calculos.ts:286-289`; `cronometro-hervor.tsx:76` | Whirlpool a 95 °C en Bogotá (hierve a 91.4 °C): el motor lo limita a 91.4 sin avisar, el campo sigue mostrando 95 y el cronómetro dice "Baja a 95 °C". | 45.2 IBU con 95 y con 91.4 (igual). | Limitar el campo a `puntoEbullicionC` y avisarlo. |
| R14 | bajo | `calculos.ts:251-256` | Los azúcares de olla se reparten en el volumen al fermentador, pero se disuelven en todo el post-hervor (con el trub). | 1 kg de panela en 20 L + 2 L de trub: OG 1.073 contra **1.0719** (aporte de azúcar +10 %). En un lote de 5 L con 3 L de trub, +60 %. | `guAz = ptsAzucar / galPostHervorFrio` (incluido en el arreglo de R1). |
| R15 | bajo | `calculos.ts:274, 348-351` | ABV y calorías en cervezas fuertes. | ABV (OG−FG)·131.25: 1.112 → 1.022 da **11.81 %** contra Hall/ASBC **12.07 %**; 1.120 → 1.030: 11.81 contra 12.10. Calorías por 330 ml: 1.100 → 1.025 dan 324 contra 307 (+5.5 %); 1.120 → 1.030 dan 396 contra 370 (+7 %), porque el ABW de 76.08/(1.775−OG) no coincide con el de Hall. Hasta OG 1.070 la diferencia es ≤ 0.06 % de ABV y ≤ 5 kcal. | Para etiqueta: OE y AE en °P exactos (`−616.868+1111.14·SG−630.272·SG²+135.997·SG³`), `q = 0.22+0.001·OE`, `RE = (q·OE+AE)/(1+q)`, `ABW = (OE−RE)/(2.0665−0.010665·OE)`, `ABV = ABW·FG/0.791`, y calorías con ese ABW y ese RE. No usar la fórmula "alternativa" (a 1.112 sobreestima: 13.29 %). |
| R16 | bajo | `calculos.ts:145-166` | El agua total se calcula como pre-hervor **caliente** + pérdidas, pero el agua se mide fría. | APA de 20 L: 32.7 L. Con volúmenes fríos coherentes serían 31.6 L (−1.1 L). Lo compensa en parte el volumen del extracto disuelto (~3.1 kg → ~1.9 L), que tampoco se modela. Funciona como "calibración implícita" a través de la absorción. | Documentarlo en la ayuda ("los volúmenes de olla son en caliente; ajusta la absorción con tus medidas") o modelar el pre-hervor a ~72 °C (factor 0.977) y el volumen de extracto (0.62 L/kg). |

Fuentes externas usadas:
- [BeerSmith 2.3, whirlpool y no-chill](https://beersmith.com/blog/2016/09/15/whirlpool-and-no-chill-hop-features-in-beersmith-2-3/): "Estimate Boil Hop Util in the Whirlpool", tiempo de whirlpool y corte a 85 °C.
- [Barth-Haas, pérdidas por dry hop](https://barthhaas.com/ressources/blog/blog-article/what-can-you-do-to-make-your-brewing-more-efficient-without-sacrificing-the-natural-flavor-of-hops): "1 kg of hop pellets can absorb up to 14 liters of beer".
- Las demás referencias (Tinseth, Rager, Morey, Daniels, Palmer, Garetz, Hall, ASBC, Antoine/ISA) se implementaron en `base.ts` desde sus fórmulas publicadas.

Orden sugerido de arreglo: **R1 + R2** (antes de publicar: afectan a toda receta con panela, que es la seña de identidad), **R3**, **R4**, **R6**, **R5** (exige el perfil de equipo), el resto después.

## 2. Qué echaría de menos un cervecero profesional (por valor)

1. **Perfil de equipo separado de la receta**: volumen de olla y macerador, trub, evaporación en L/h, espacio muerto, masa del macerador, pérdida por lúpulo y eficiencia de la casa. Una receta en % de grist y g/hL se proyecta sobre el equipo elegido (piloto 20 L ↔ planta 10 hL) conservando OG, IBU y color. Hoy es el mayor obstáculo para usarla en planta (R5, R10).
2. **Plan contra lote real**: registrar volumen y densidad medidos en cada etapa (pre-hervor, post-hervor, fermentador y envasado), calcular la eficiencia de macerado y la de planta reales y sugerir el ajuste para el próximo lote. Los rescates van al lote, no a la receta (R2).
3. **Whirlpool / hop stand completo**: tiempo global, temperatura (limitada al punto de ebullición local), aporte de las adiciones de hervor durante el reposo y curva de enfriamiento. A 2600 m pesa más que a nivel del mar (R8).
4. **Pérdidas por lúpulo y volumen envasable**: L/kg en olla y en dry hop, dry hop en g/L o g/hL, volumen final esperado y su efecto en el costo por litro (R9).
5. **BIAB, sin lavado y lavado por tandas**, con los volúmenes de cada tanda (R11).
6. **Volumen del macerado contra capacidad del macerador** (agua + ~0.67 L/kg de grano) y de la olla en pre-hervor, con alerta de rebose. Hoy una imperial stout de 1.100 no avisa nada.
7. **Macerado escalonado**: infusiones de escalón y mash-out con agua al punto de ebullición local, y decocción. La ecuación de infusión ya existe en `alquimista-datos.ts:457`, pero solo para el rescate.
8. **Eficiencia que baja con la densidad**: aviso o tabla (por ejemplo −1 punto de eficiencia por cada ~4 puntos de OG sobre 1.060) o separar eficiencia de macerado y pérdidas.
9. **Atenuación según el grist**: azúcar 100 % fermentable, cristal, avena y dextrina menos, y tolerancia alcohólica de la cepa. Hoy la FG ignora que la panela seca la cerveza.
10. **Fórmulas de IBU alternativas y calibración**: Rager y mIBU/SMPH para comparar, más un "factor de utilización de mi planta" a partir de IBU medidos en laboratorio.
11. **Unidades de planta**: hL, kg de lúpulo, g/hL, °P en lugar de SG y separador de miles (R4).
12. **Cronómetro completo**: recordatorio de FWH al llenar la olla y calendario de dry hop.

## 3. Notas para el port a Rust

### Funciones puras y portables
- `razonTasaIsomerizacion`, `factorTiempoTinseth`, `calcularFisicaAltitud`, `calcularTermodinamicaYAgua`, `calcularMetricasReceta`, `calcularCarbonatacionAltura`, `corregirRefractometro`, `corregirDensimetroPorTemperatura`, `calcularCosteoLote` (todas en `calculos.ts`), y `calcularRescateDensidadPreHervor` y `calcularRescateTemperaturaMaceracion` (en `alquimista-datos.ts`). No tienen E/S ni estado.
- Dependencias ocultas que conviene volver parámetros:
  - `calcularMetricasReceta` busca la levadura en `CATALOGO_LEVADURAS` (`calculos.ts:262`): pasar `atenuacion_pct`.
  - `calcularFisicaAltitud` usa `obtenerZonaPorId`, que devuelve Medellín si el id no existe (`zonas-colombia.ts:70`): una zona inválida debe ser un error.
- Hay **clamps silenciosos dentro del motor** que hay que replicar exactos o reemplazar por validación explícita (`Result<_, ErrorEntrada>`):
  - eficiencia 35–95 %; relación 1.8–6 L/kg; absorción ≥ 0.4 L/kg
  - altitud manual 0–4500 m; temperatura ambiente 2–40 °C
  - whirlpool entre 60 °C y el punto de ebullición; atenuación 50–95 %; ajuste de macerado ±4
  - SRM 1.5–60 (2.0 si MCU = 0); galones ≥ 0.5; litros post-hervor y pre-hervor ≥ 1
  - adición de hervor ≥ 1 min
- **Redondeo intermedio**: los volúmenes salen con `Number(x.toFixed(1))` y esos valores redondeados alimentan los cálculos siguientes (por ejemplo, la IBU usa `volumenPostHervorFrioLitros` ya redondeado). Para reproducir los valores de referencia de abajo, el port debe redondear en los mismos puntos. Lo recomendable es calcular sin redondear y redondear solo al presentar, y regenerar los valores de referencia una sola vez con esa decisión.
  - `toFixed` y `Math.round` no equivalen a `f64::round` (JS redondea .5 hacia +∞ y `f64::round` lo aleja del cero; hay casos de borde binarios como `1.005.toFixed(2) = "1.00"`).
- Tipos: usar nuevos tipos validados (`Litros(f64)` finito ≥ 0, `Porcentaje`, `Celsius`) para que NaN, negativos o texto no entren nunca (R3). El JSON importado se deserializa con `serde`; un número escrito como texto falla en el parseo en vez de romper el cálculo.
- Ya en el port, separar `MetricasReceta` en `extracto_grano` y `extracto_azucar` (R1/R14), y la compensación en "por carga" y "total" (R6).

### Casos de prueba a conservar (entrada → salida esperada, motor actual)

Física de altitud (`t1-altitud.ts`):

| Entrada | Salida |
|---|---|
| 0 m | Teb 100.0 °C, 101.3 kPa, factor 60 min 1.000 |
| 1495 m (Medellín) | 95.0 °C, 84.6 kPa, ΔPSI 2.4, factor 0.868, razón 0.6495 |
| 2600 m (Bogotá) | 91.4 °C, 73.7 kPa, 10.69 PSI abs, ΔPSI 4.0, factor 0.746, razón 0.4725 |
| 4500 m | 85.1 °C, 57.7 kPa, factor 0.520 |
| `razonTasaIsomerizacion(85)` | 0.2642 |

Recetas de ejemplo (`t10-golden.ts`; se recomienda congelarlas tal cual):

| Receta | Teb | Empaste | Lavado | Pre-hervor | OG / pre | FG | ABV | IBU (mar) | SRM | kcal | Compensación |
|---|---|---|---|---|---|---|---|---|---|---|---|
| machete-tropical-ipa | 95 | 71.4 °C · 38.8 L | 35.2 L | 59.7 L | 1.060 / 1.055 | 1.011 | 6.4 | 52.2 (62.1) | 7.7 | 185 | l-1 +8 |
| socavon-nocturno-stout | 92.9 | 75.9 °C · 35.5 L | 36.9 L | 58.9 L | 1.053 / 1.049 | 1.014 | 5.1 | 29.6 (38.5) | 30.9 | 164 | l-201 +14 |
| bruma-santa-elena-hazy | 91.7 | 73.2 °C · 19.0 L | 18.4 L | 31.3 L | 1.054 / 1.048 | 1.012 | 5.5 | 36.0 (38.2) | 4.1 | 166 | l-301 +5 |
| rubia-aburra-lager | 95 | 71.8 °C · 31.3 L | 40.1 L | 60.3 L | 1.048 / 1.043 | 1.008 | 5.3 | 31.8 (37.9) | 3.8 | 146 | l-401 +8 |

Casos de esta auditoría (`t2-casos.ts`):

| Caso | Salida |
|---|---|
| A. APA de 20 L en Medellín (4.5 kg pale + 0.3 kg C45, 20 g Magnum a 60 + 30 g Cascade a 10, ef. 72 %, r 3, nevera, trub 2, evap. 4 L/h) | OG 1.054, FG 1.010, ABV 5.8, IBU 29.5 (mar 35.4 = Tinseth clásico), SRM 7.4, empaste 74.8 °C (+2.8 por nevera), lavado 18.3 L, agua total 32.7 L, kcal 165 |
| B. 10 hL lager en Medellín (190 kg pils, 900 g Magnum a 60 + 2 kg Saaz a 10, ef. 78 %, evap. 50 L/h, trub 60 L) | OG 1.047, FG 1.007, IBU 28.0 (mar 33.4), empaste 69.7 °C, empaste 570 L, lavado 803.5 L, total 1373.5 L, compensación +136 g |
| C. Lager de 1.044 (3.95 kg pils, Saaz 40 g a 60 + 30 g a 15, hervor 90) en Bogotá | OG 1.045, IBU 15.7, empaste 72.0 °C |
| C. La misma en Cartagena | OG 1.045, IBU 22.6, empaste 70.1 °C. El volumen es idéntico porque la evaporación es la medida |
| D. Imperial stout (ef. 65 %, 0.7 kg de panela) | OG 1.112, FG 1.022, ABV 11.8, IBU 62.4, SRM 59.2 |
| E. NEIPA de 20 L con 400 g de dry hop | IBU 60.5, de los cuales 51.2 vienen del whirlpool a 85 °C; el dry hop aporta 0 IBU y 0 L de pérdida |

Pruebas de regresión para los arreglos (deben **fallar hoy** y pasar después):

| Prueba | Esperado |
|---|---|
| R1: pale de 5 kg + 1 kg de panela en 20 L (ef. 72, trub 2, evap. 4, hervor 60) | pre-hervor **1.048** (hoy 1.063), OG **1.072** (hoy 1.073) |
| R2: después de aplicar la panela de rescate sugerida, recalcular el rescate con la misma lectura | `estado = "exacta"` (hoy pide el doble) |
| R4: parser | `"1.000"` → 1000; `"1.000,5"` → 1000.5; `"20,5"` → 20.5; `"1e3"` y `"0x10"` → rechazados |
| R5: escalar la receta de 10 hL a 20 L con un equipo de 20 L | IBU 24.9 ± 0.5; ningún insumo con kg > 0 queda en 0 |
| R6: Machete en Bogotá, compensación total | +42 g de Magnum ⇒ 62.2 IBU (objetivo 62.1) |
| R6: Machete en Medellín | +21 g |
| R6: Rubia en Medellín | +11 g ⇒ 37.7 (objetivo 37.9) |
| R3: receta con `perdidaTrubLitros: "2"` | error de validación, sin pánico ni NaN |
| R3: volumen 0 / NaN | error, no OG 1.612 |

Pruebas existentes: `npx tsx --test pruebas/*.test.ts` pasa 9/9 hoy, pero ninguna cubre volúmenes, IBU por altitud, escalado ni azúcares. Hay que portarlas junto con las de arriba.
