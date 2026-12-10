# Auditoría de planta: fermentación, carbonatación, envasado, costos, sustituciones y rescate

Bitácora de Olla (`/home/claude/paila`), revisada el 2026-11-20. Solo auditoría: no se tocó el proyecto.
Todo lo que sigue sale de código ejecutado. Los scripts están en `/tmp/copia-paila/audit/`: `carb.ts`, `warm.ts`, `refrac.ts`, `rescate-costos.ts`, `co2.ts` y `ui.py` (Playwright contra `out/` servido en el puerto 3104).

## Referencias independientes usadas

| Tema | Referencia propia |
|---|---|
| Presión atmosférica | Atmósfera estándar ISA: 101.325·(1−2.25577e-5·h)^5.25588 kPa |
| Volúmenes de CO₂ ↔ presión | Ajuste de AJ deLange (publicado en BYO): V = P_abs·(0.01821 + 0.090115·e^(−(T°F−32)/43.11)) − 0.003342 |
| Priming | Estequiometría. Sacarosa + H₂O → 4 CO₂, y 1 vol = 1.977 g CO₂/L, lo que da 3.84 g/L por volumen. Dextrosa monohidratada ×1.158 y anhidra ×1.053 respecto a la sacarosa. Panela (80 % sacarosa + 8 % azúcar invertido) ≈ ×1.14. Miel (≈17 % agua) ≈ ×1.35 |
| Línea de chopera | Tabla de la Homebrewers Association (derivada del DBQM): vinilo 3/16" = 3.00 psi/ft, 1/4" = 0.85 psi/ft. Restar 0.5 psi por cada pie que el grifo esté por encima del barril |
| Refractómetro | Cúbica de Terrill escrita aparte, más Terrill lineal como contraste. ABV de Hall: ABW = 76.08(OG−FG)/(1.775−OG) y ABV = ABW·FG/0.794 |
| Densímetro | Densidad del agua de Kell (1975), como ρ(20)/ρ(T) |
| Infusión | Balance calórico con el grano equivalente a 0.41 L de agua por kg |
| Impuestos | Ley 223 de 1995. Impuesto al consumo de cervezas del 48 %, de los cuales 8 puntos van a salud (Decreto 127/2010, parágrafo del art. 190). La base es el precio de venta al detallista (circular de la Gobernación de Antioquia, 2022). Según el Oficio DIAN 6454/2019 y el art. 225 de la Ley 223, la base del IVA es el precio sin el impuesto al consumo. IVA general del 19 % |

## Lo que está bien (comprobado)

- **Presión en altura.** Medellín 84.6 kPa y Δ +2.4 psi; Bogotá 73.7 kPa y Δ +4.0 psi; Pasto (manual, 2527 m) 74.4 kPa y Δ +3.9 psi. Coincide con ISA a ±0.05 kPa. Sumar ΔP al manómetro es físicamente correcto, porque la solubilidad depende de la presión absoluta y el manómetro mide relativo al aire local.
- **Presión de barril entre −2 y 10 °C.** Coincide con deLange a ±0.1 psi en las cuatro zonas: el CO₂ que realmente queda disuelto es el pedido ±0.01 vol.
- **Caso pedido: barril de 50 L a 3 °C en Bogotá, 2.5 vol.** La app da 14.9 psi; la referencia, 14.92 psi.
- **CO₂ residual.** La app escala la curva por P_local/P_mar (Henry), y queda a +0.02/+0.04 vol de deLange a 1 atm local. Bogotá con fermentación a 20 °C: 0.63 vol.
- **Priming.** La sacarosa a 4.0 g/L·vol queda un 4 % por encima de la estequiometría (es el margen habitual). La dextrosa sale a 4.36 g/L·vol contra 4.45 de la monohidratada teórica (−2 %). La panela sale a 4.48 contra ≈4.39. Caso pedido, 20 L a 2.8 vol en Medellín: 166 g de azúcar, 181 g de dextrosa y 186 g de panela.
- **Refractómetro.** La cúbica de Terrill y Brix→SG son idénticas a la referencia. Caso pedido 18 → 7 °Bx con WCF 1.04: OG 1.071, FG 1.008, AA 88.7 %, ABV 8.3 %.
- **Densímetro.** El polinomio clásico queda a ±0.0005 de la densidad del agua entre 5 y 100 °C. Ejemplo: 1.050 leído a 60 °C se corrige a 1.066.
- **Rescate.** Los gramos de DME, panela y dextrosa coinciden con la fórmula de puntos·galones/PPG. La infusión de agua hirviendo coincide con el balance calórico: en Bogotá, 63 → 66.5 °C con 10 kg y 30 L pide 4.8 L. Usa bien los 91.4 °C de ebullición local; a nivel del mar serían 3.6 L.
- **Costeo.** Maltas, lúpulos, levadura, operativos y litros envasados reproducen la suma independiente al peso: Machete, 50 L, $331.145; 1000 L con merma del 12 %, $5.672.900 sobre 880 L.

## 1. Hallazgos

| ID | Sev. | Archivo:línea | Qué ve el cervecero | App vs correcto (referencia) | Arreglo concreto |
|---|---|---|---|---|---|
| **P1** | **crítico** | `components/bitacora/alquimista-ia.tsx:145-164, 273-275` + `lib/brewing/alquimista-datos.ts:368-430` (el objetivo sale de `metricas.densidadPreHervor`, que incluye los azúcares, `calculos.ts:250-257`) | Pulsa «Sumar 1005 g de panela a la receta» y la app le pide de inmediato 2010 g. Otro clic y le pide 4187 g. | Comprobado en el navegador. La lectura sigue en 1.049 y el objetivo sube de 1.055 a 1.061 y luego a 1.074: el objetivo se mueve con cada corrección. Aunque eche la panela de verdad y vuelva a medir (1.055), la app ahora espera 1.061 y le pide otros 1005 g. Si sigue la app, la OG de la receta pasa de 1.060 a 1.080 | El objetivo del rescate debe calcularse sin los ítems de rescate: marcarlos con `esRescate: true` y excluirlos en `calcularMetricasReceta` para el objetivo, o bien no tocar la receta y registrar la corrección en el lote. Tras aplicar, mostrar «corrección aplicada: densidad esperada 1.055» y deshabilitar el botón |
| **P2** | **alto** | `components/bitacora/calculos-planta.tsx:26-32, 115`; `lib/brewing/calculos.ts:574-578` | «Azúcar para 50 L en botella». El priming se calcula con los litros al fermentador, no con los que se embotellan | Merma del 8 % (valor por defecto), Medellín, objetivo 2.8 vol: quedan **2.98 vol** reales. Caso pedido, 1000 L con merma del 12 %: 8.320 g para 1000 L sobre 880 L embotellados dan **3.08 vol**, por encima del umbral de 3 vol que la propia app usa para avisar de botellas que estallan | Pasar `litrosEnvasados` (volumen × (1 − merma)), o mejor un campo «Litros que voy a embotellar» que arranque con ese valor. Cambiar la etiqueta para que diga «para X L en el balde de embotellado» |
| **P3** | **alto** | `lib/brewing/calculos.ts:741-743`; `calculos-planta.tsx:290, 294-296` | «Pinta sugerida $14.000 (antes de impuestos)». No hay impuesto al consumo ni IVA en ninguna parte del motor (grep vacío) | La pinta de Machete tiene $3.405 de costo de líquido. Si se cobran $14.000 al público con impuestos incluidos (48 % al consumo + 19 % de IVA sobre la base sin el consumo, carga ≈ 1.67 × la base neta), el líquido pesa el **40.6 %** del ingreso neto, no el 24 %. Para conservar el 24 % neto habría que cobrar ≈ **$23.400** | Módulo tributario parametrizable: tarifa de consumo (48 %), base (precio al detallista), IVA (19 %) y canal (taproom, bar o distribuidor). Mostrar precio neto, impuestos y precio al público. Las tasas deben ser configurables y con aviso de «verifica con tu contador»; la base exacta depende de cómo factura cada cervecería |
| **P4** | **medio** | `lib/brewing/alquimista-datos.ts:400-429` | El rescate dice «Faltan 5 puntos… Opción 2: hervir +80 min, pierdes 6 L de cerveza» aunque el extracto esté completo y el problema sea solo exceso de agua | Caso con el 10 % más de agua (65.7 L a 1.050, el mismo extracto que el plan). Hervir más no pierde cerveza frente al plan: esos litros extra eran agua. Si sigue la opción 1 (921 g de panela) termina con **55.7 L a 1.059** cuando el plan era 50 L, sin aviso de capacidad del fermentador. La app nunca compara el extracto total (GU × V medido) con el esperado | Calcular `extractoMedido = GU_med·V` y `extractoPlan = GU_obj·V_plan`. Si el extracto está completo, recomendar hervir más y decir que no se pierde nada. Si falta extracto, ofrecer azúcar o concentrar. «Pierdes X L» debe darse en litros fríos (×0.96) y respecto al plan |
| **P5** | **medio** | `lib/brewing/catalogo-insumos.ts` (precios); `ajustes-planta.ts:24-28`; `calculos.ts:722-726` | Lote de 1000 L: «Operativo» $50.000, el mismo gas y la misma limpieza que en 50 L. La mano de obra viene en $0 | Con los valores por defecto el costo por litro excluye mano de obra, CO₂, priming, etiqueta, arriendo y depreciación. La nota lo dice, pero el número se presenta como «Por litro envasado». A 1000 L los costos fijos no escalan: el gas sale a $32 por litro | Campos de costo por litro o por hora: gas y energía por L, horas × tarifa, CO₂ por kg. Avisar cuando el volumen cambia ×5 o más y los costos operativos no se han tocado. Mostrar también un «costo sin mano de obra», bien etiquetado |
| **P6** | **medio** | `calculos.ts:716-720`; `constructor-receta.tsx:124, 201-202` | 1000 L: «Levadura $1.170.000» (60 sobres de 11.5 g), el 20.6 % del costo del lote | Escalar por sobres a precio de detal infla el costo a escala de planta. No hay opción de ladrillo de 500 g ni de reinoculación (repitch), que en planta deja la levadura cerca de cero en generaciones 2 a 8. No verifiqué precios de ladrillo en Colombia | Formato del insumo (sobre de 11.5 g, ladrillo de 500 g, líquida) con precio por formato; «generación de levadura» con costo prorrateado; cálculo en gramos y no en sobres |
| **P7** | **medio** | `lib/brewing/alquimista-datos.ts:51-338` | Sustituciones con «fidelidad 97 %», «Stock Medellín» y «ajusta ×1.10 para conservar exactamente las unidades de alfa» | La aritmética de color y alfa está bien: Maris 3.66 °L, Golden Promise 2.24 °L, Special B 147.6 °L, Honey 21.6 °L, Galaxy 13.31 % AA, Simcoe 13.0/11.8 = 1.10, Hallertau 4.2/3.6 = 1.167. Pero los % de fidelidad no tienen fuente ni método. Golden Promise → 78 % Pilsner: la Pilsner trae más precursores de DMS y pide hervor largo, y no se avisa (la Pale Ale 2-Row sería el reemplazo directo más cercano). El ajuste por alfa solo aplica a cargas de amargor, no a whirlpool ni dry hop. Los lúpulos no tienen botón para agregarlos a la receta | Quitar los % o explicarlos como «estimación del autor». Añadir avisos de proceso (hervor de 90 min con Pilsner). Decir que el factor de alfa es «solo amargor». Botón de agregar para lúpulos con gramos ajustados por uso. No afirmar stock |
| **P8** | **bajo** | `lib/brewing/calculos.ts:561-563` | Bogotá, 1.2 vol a 3 °C: «Regulador 4.0 PSI (0 a nivel del mar + 4.0 por altitud)». En Medellín muestra 2.4 PSI | El `max(0, …)` se aplica antes de sumar ΔP. Referencia: 1.6 psi en Bogotá (0.0 en Medellín). Con 4.0 psi la cerveza queda en **1.43 vol**, no en 1.2. Afecta a estilos ingleses y de barril (1.2–1.5 vol) | `psiManometroLocal = max(0, psiBruto + delta)`. Calcular `psiNivelMar` aparte, solo para mostrarlo |
| **P9** | **bajo** | `lib/brewing/calculos.ts:580-585`; `calculos-planta.tsx:107-112` | «Línea 3/16": 3 m. Mínimo teórico 1.93 m» (caso pedido de Bogotá) | La app usa 7.2 psi/m (2.2 psi/ft). La tabla HBA/DBQM da 3.0 psi/ft para vinilo 3/16": 1.41 m a nivel del grifo y 1.25 m con el grifo 1 m por encima. No hay selector de tubo (1/4" a 0.85 psi/ft daría 4.98 m) ni altura del grifo. El «mínimo teórico» no corresponde a esa referencia publicada | Parámetros: tipo y diámetro del tubo (tabla), altura del grifo (0.5 psi/ft ≈ 1.64 psi/m) y caudal objetivo. Citar de dónde sale la resistencia. Mantener la sugerencia práctica de 3 m, pero explicada |
| **P10** | **bajo** | `calculos.ts:553-559`; `calculos-planta.tsx:66-76` | Cuarto frío a 25 °C con 2.8 vol: «40.5 PSI», sin aviso | Por encima de 15 °C el polinomio se separa de deLange: 2.4 vol a 20 °C da 28.5 psi contra 29.7 (2.33 vol reales); 2.8 vol a 25 °C da 40.5 contra 43.9 (2.63 vol). Tampoco hay aviso de presión alta en el barril ni de línea imposible de balancear | Avisar cuando T > 12 °C o P > 30 psi («carbonata en frío»). En el port, elegir un solo modelo y documentar su rango válido |
| **P11** | **bajo** | `calculos-planta.tsx:123-128` | El aviso «>3 vol, botella de alta presión» es igual en todas las zonas | El vidrio soporta la diferencia entre la presión interna y el aire local. Con 3.0 vol a 25 °C: 45.4 psi a nivel del mar y 49.4 psi en Bogotá (+9 %). Sumado a P2, en altura el riesgo es mayor | Calcular la presión diferencial en botella a la temperatura de almacenamiento y avisar por presión, no por volúmenes |
| **P12** | **bajo** | `lib/brewing/calculos.ts:637` | Refractómetro 18 → 7 °Bx: «Alcohol 8.3 %» | (OG−FG)·131.25 da 8.29 %; Hall da 8.67 %. Con 24 → 10 °Bx, la cúbica (FG 1.0055) y la lineal (1.0138) de Terrill difieren 8 puntos, y no hay aviso de que el modelo es incierto con OG alta | Usar la fórmula de Hall o la ASBC para ABV. Avisar «fuera del rango típico» si OG > 1.080 o si cúbica y lineal difieren más de 0.004 |
| **P13** | **bajo** | `components/bitacora/alquimista-ia.tsx:77` | El densímetro siempre se corrige como calibrado a 20 °C | Muchos densímetros vienen calibrados a 15.56 °C (60 °F). Con 1.050 leído a 25 °C, la app da 1.051; calibrado a 60 °F serían 1.052. Además, la corrección del densímetro solo existe dentro del rescate | Campo «calibrado a» (15.56 o 20 °C) y una herramienta independiente de corrección |
| **P14** | **bajo** | `lib/brewing/calculos.ts:574-578` | El priming ofrece azúcar, dextrosa y panela. **No hay miel** (ni DME, ni krausen o mosto reservado) | Por composición (≈17 % agua, 69 % hexosas y 8.5 % disacáridos), la miel pide ≈ ×1.35 lo de la sacarosa. Es un estimado mío, porque la composición varía | Añadir miel (×1.30–1.35, con aviso de que varía por floración y humedad), DME (×1.45 aprox.) y mosto reservado (gyle) |
| **P15** | **bajo** | `lib/brewing/alquimista-datos.ts:72-87, 112-127, 151-166, 190-204, 229-243, 268-282`; `catalogo-insumos.ts:91-99` | Ninguno visible hoy | Las mezclas repiten a mano el ppg, el °L y el `costoKgCop` del catálogo (hoy coinciden). Si se actualiza un precio en el catálogo, la mezcla queda con el viejo. «Caraaroma / Crystal 120L» figura con 130 °L | Que los componentes guarden solo `insumoCatalogoId` y `%`, y lean el resto del catálogo. Corregir el nombre o el °L |
| **P16** | **bajo** | `lib/brewing/catalogo-insumos.ts:8-190, 192-257, 259-326` | Precios de referencia (Pale $9.800/kg, Citra $245.000/kg, US-05 $19.500 el sobre, panela $7.200/kg) | No pude verificarlos contra una fuente colombiana actual. La búsqueda web no devolvió listas de precios confiables. Son verosímiles para detal, pero no tienen fecha, proveedor verificable ni unidad de compra (bulto de 25 kg o detal) | Añadir `vigenteDesde`, `fuente` y `unidadCompra` a cada insumo. Mostrar «precios de referencia de nov-2026, edítalos». Permitir precio por bulto |
| **P17** | **bajo** | `alquimista-datos.ts:472-489` | Infusión correctiva | Ignora la masa térmica del macerador, que sí se usa para el agua de empaste (`CAPACIDAD_TERMICA_EQUIPO`). En una keggle, 63 → 66.5 °C pide 4.79 L contra 4.96 L con el equipo (+3.5 %) | Sumar `CAPACIDAD_TERMICA_EQUIPO[equipo]` a la capacidad calórica |

Entradas extremas comprobadas en la interfaz, sin errores de consola:
- **CO₂:** 0.5 vol se corrige a 1.2 y 9 vol a 4.0.
- **Brix:** un Brix inicial de 1 se corrige a 2. Con 18 → 0 °Bx salen FG 0.990, AA 114 % y el aviso de «lectura no creíble».
- **Costos:** una merma del 99 % se recorta al 40 %. La mano de obra negativa se corrige a 0. Se acepta coma decimal («2,6» → 2.6).
- **Densímetro:** una muestra a 95 °C muestra la advertencia de enfriar.
- **Empaste:** un empaste a 30 °C pide 53.1 L, con aviso de volumen.
- **Búsqueda:** «cascade» muestra el mensaje de «no hay sustitución».

El campo de kilos a sustituir con 0 se corrige a 0.05.

## 2. Funciones que un jefe de producción echaría de menos (por orden de valor)

1. **Precio con impuestos colombianos y margen por canal.** Impuesto al consumo del 48 %, IVA del 19 %, precio neto y precio al público, para taproom, bar y distribuidor. Hoy nadie puede fijar precios con la app sin rehacer las cuentas fuera.
2. **Lote real frente a lote planeado (bitácora de lote).** Número de lote, fechas, densidades diarias, temperatura, fin de fermentación, litros reales en cada etapa y costo real con las correcciones del día de olla. Hoy solo existe la receta; el rescate modifica la receta (lo que causa P1).
3. **Merma por etapa y rendimiento global.** Olla (trub, lúpulo), fermentador (levadura, absorción del dry hop en L/kg de pellet), filtrado o trasiego, envasado y servicio (espuma, purga de línea). Con eso se obtienen el costo por litro vendido y el priming correcto (P2).
4. **Costeo completo.** CO₂ por kg (verificado: un barril de 50 L en Bogotá necesita como mínimo 0.35 kg, 185 g disueltos más 169 g para empujarlo, sin contar purgas), priming, etiqueta, caja, tapa y barril (rotación, depósito, lavado). También frío (kWh), mano de obra por hora, levadura por ladrillo y por generación, y arriendo y depreciación prorrateados.
5. **Priming completo.** Litros reales a embotellar, envases de 330, 355, 500 y 750 ml, miel, DME, krausen y mosto reservado, temperatura de acondicionamiento y tiempo estimado.
6. **Carbonatación de planta.** Tabla de volúmenes por estilo (hoy solo dice «Ale 2.4 · Lager 2.6»), spunding (presión durante la fermentación para un objetivo dado), carbonatación en tanque de gaseo (BBT) por piedra, tiempo de carbonatación forzada y presión diferencial en botella por altitud (P11).
7. **Balance de chopera completo.** Tipo de tubo, altura del grifo, línea larga con glicol, caudal objetivo y varios grifos con un solo regulador.
8. **Fermentación.** Pitch con viabilidad y edad de la levadura líquida, starter, oxigenación, reposo de diacetilo, curva de temperatura por cepa, aviso de fin de fermentación (lecturas estables) y atenuación real frente a aparente.
9. **Rescate más completo.** Balance de extracto (P4), ajuste de lúpulo si se hierve más (IBU), corrección de volumen después del hervor (agua en el fermentador) y rescate de OG en el fermentador.
10. **Inventario y precios con fecha.** Existencias por insumo, costo promedio ponderado, proveedor y fecha (P16), y alerta de insumo faltante para la receta.
11. **Escalado a planta.** Eficiencia y utilización de lúpulo distintas entre equipos, y perfiles de equipo guardados (olla de 50 L contra planta de 10 hL).

## 3. Notas para el port a Rust

### Funciones puras a portar (todas sin efectos secundarios)

| TS | Firma sugerida en Rust |
|---|---|
| `calcularFisicaAltitud` | `fn fisica_altitud(altitud_m: f64, temp_amb_c: f64) -> FisicaAltitud` (el lookup de zona queda fuera) |
| `calcularCarbonatacionAltura` | `fn carbonatacion(vol: f64, t_frio_c: f64, t_ferm_max_c: f64, litros_envasados: f64, f: &FisicaAltitud) -> Carbonatacion` (recibir **litros envasados**, P2) |
| `corregirRefractometro` | `fn refractometro(bx_i: f64, bx_f: f64, wcf: f64) -> Refractometro` |
| `corregirDensimetroPorTemperatura` | `fn densimetro(sg: f64, t_muestra_c: f64, t_cal_c: f64) -> f64` |
| `calcularRescateDensidadPreHervor` | `fn rescate_densidad(sg_corr: f64, sg_obj: f64, v_medido_l: f64, v_plan_l: f64, evap_lh: f64, og_obj: f64) -> RescateDensidad` (añadir `v_plan_l`, P4) |
| `calcularRescateTemperaturaMaceracion` | `fn rescate_temp(t_act, t_obj, kg, litros, t_ebull, t_amb, capacidad_equipo, con_calor) -> RescateTemp` (añadir la capacidad del equipo, P17) |
| `calcularCosteoLote` | `fn costeo(insumos: &[LineaCosto], params: &ParamsCosteo) -> Costeo` (desacoplar del catálogo de levaduras) |

### Recomendaciones de diseño

- Separar el cálculo del redondeo. Hoy el motor redondea dentro (`Number(x.toFixed(n))`) y luego reutiliza los valores redondeados: `psiNivelMar` redondeado se suma a un `delta` también redondeado, y el costo de barril sale del costo por litro ya redondeado. En Rust, calcular en `f64` y redondear solo al presentar.
- Cuidado con la paridad de redondeo. `Math.round(-2.5)` da −2 en JS y `(-2.5f64).round()` da −3 en Rust. `toFixed` de JS redondea los empates exactos hacia arriba (`(0.25).toFixed(1)` = "0.3"), mientras que Rust redondea al par (`format!("{:.1}", 0.25)` = "0.2"). Los vectores de prueba de abajo vienen de la versión TS redondeada: compáralos con una tolerancia, no con igualdad exacta de cadenas.
- Las restricciones de rango hoy están duplicadas en la interfaz (`min`/`max` de `CampoNumero`) y en el motor (`Math.max/min`). En Rust, ponerlas en el motor con tipos nuevos (`Psi`, `Celsius`, `Brix`, `Sg`, `Cop` en entero `i64`) y devolver avisos en vez de recortar en silencio.
- Los costos en COP conviene llevarlos en `i64` (pesos enteros) y las tasas en puntos básicos.

### Constantes a conservar (con su origen)

- **ISA:** 101.325 kPa; 2.25577e-5; 5.25588; 14.696 psi; 0.145038 psi/kPa. Ebullición: 100 − 0.00332·h.
- **Carbonatación (°F, psi manométrico a nivel del mar):** −16.6999, −0.0101059, 0.00116512, 0.173354, 4.24267, −0.0684226. Válido hasta ≈15 °C (P10).
- **CO₂ residual (°F):** 3.0378, −0.050062, 0.00026555, multiplicado por P_local/101.325.
- **Priming:** 4.0 g/L·vol de sacarosa; dextrosa ×1.09; panela ×1.12. Miel ×1.30–1.35, por añadir.
- **Línea:** 7.2 psi/m, 1.0 psi de margen, mínimo 1.2 m y sugerida 3 m. Reemplazar por la tabla de tubos (vinilo 3/16" 3.0 psi/ft, 1/4" 0.85, 5/16" 0.40, 3/8" 0.20) más 0.5 psi/ft de altura.
- **Refractómetro:** WCF entre 0.98 y 1.10 (defecto 1.04). Brix→SG: 258.6, 258.2, 227.1. Terrill cúbica: 1.0, −0.0044993, 0.011774, 0.00027581, −0.0012717, −0.00000728, 0.000063293. SG→°P: −616.868, 1111.14, −630.272, 135.997.
- **Densímetro (°F):** 1.00130346, −0.000134722124, 0.00000204052596, −0.00000000232820948.
- **Rescate:** PPG 44 (DME), 41 (panela), 42 (dextrosa monohidratada); 0.96 de contracción; 0.264172 gal/L; 453.592 g/lb; ±1 punto como «exacta».
- **Infusión:** 0.41 L-eq/kg de grano; denominador mínimo de 4 °C; ±0.3 °C como «exacta»; aviso de volumen al +25 %.
- **Costeo:** merma entre 0 y 40 %; pinta de 0.473 L; ×4.1 (24.4 % de costo); redondeo hacia arriba a múltiplos de 500. Impuestos por añadir: 48 % al consumo y 19 % de IVA, configurables.

### Casos de prueba a conservar

Hoy `pruebas/motor.test.ts` solo cubre de esta área el Terrill 14.8 → 6.8. Todos los vectores siguientes salen de la versión actual y los verifiqué contra la referencia.

**Altitud**

| Zona | kPa | psi abs | Δ psi | Ebullición |
|---|---|---|---|---|
| Medellín | 84.6 | 12.27 | 2.4 | 95.0 °C |
| Bogotá | 73.7 | 10.69 | 4.0 | 91.4 °C |
| Manual 2527 m (Pasto) | 74.4 | 10.79 | 3.9 | 91.6 °C |

**Barril**
- Bogotá, 2.5 vol a 3 °C, 50 L, fermentación a 20 °C. Esperado:
  - presión: psiNivelMar 10.9, psiLocal 14.9 (deLange 14.92), residual 0.63;
  - priming: azúcar 374 g, dextrosa 408 g, panela 419 g, 2.47 g por botella;
  - línea: mínima 1.93 m, sugerida 3 m.
- Rejilla de 2.2–3.0 vol entre −2 y 10 °C en las cuatro zonas: el volumen resultante según deLange debe quedar a ±0.02 vol del objetivo.

**Priming**
- Medellín, 20 L, 2.8 vol, fermentación a 20 °C: residual 0.72; 166, 181 y 186 g.
- Prueba nueva para P2: con 18.4 L envasados el volumen real debe quedar en 2.8 ±0.05 (hoy da 2.98).

**Refractómetro**

| Entrada (WCF 1.04) | OG | FG | ABV | AA | Dudosa |
|---|---|---|---|---|---|
| 18 → 7 °Bx | 1.071 | 1.008 | 8.3 % | 88.7 % | no |
| 14.8 → 6.8 °Bx | 1.058 | 1.011 | 6.2 % | 81 % | no |
| 18 → 0 °Bx | — | 0.990 | — | — | sí |
| 18 → 19 °Bx | — | FG = OG | 0 | — | sí |

**Densímetro (calibrado a 20 °C)**

| Lectura | Temp. muestra | Corregida |
|---|---|---|
| 1.050 | 60 °C | 1.066 |
| 1.050 | 100 °C | 1.093 |
| 1.050 | 5 °C | 1.048 |

**Rescate de densidad (Machete)**
- 1.049 contra 1.055, 59.7 L, 4.5 L/h, OG 1.060. Esperado: DME 936 g, panela 1005 g, dextrosa 981 g, +87 min, 6.5 L, OG sin corregir 1.053.
- Dilución con lectura de 1.060: +5.4 L.
- Prueba nueva para P1: tras aplicar la panela, el objetivo debe seguir en 1.055.
- Prueba nueva para P4: 65.7 L a 1.050 con extracto completo debe recomendar hervir más, sin pérdida frente al plan.

**Infusión en Bogotá (10 kg, 30 L)**
- 63 → 66.5 °C: 4.8 L (+16 %).
- 70 → 66.5 °C: 2.3 L de agua fría.
- 50 → 67 °C: 23.8 L (+79 %, con aviso).

**Carbonatación a bajo volumen**
- Prueba nueva para P8: Bogotá, 1.2 vol a 3 °C debe dar ≈1.6 psi (hoy da 4.0).

**Costeo**

| Caso | Total | Litros | $/L | Botella 330 | Pinta |
|---|---|---|---|---|---|
| Machete por defecto | $331.145 | 46 L | $7.199 | $3.826 | $14.000 |
| 1000 L, merma 12 % | $5.672.900 | 880 L | $6.446 | — | $13.000 |

## Fuentes externas consultadas

- [BYO, «Forced carbing»: ecuación de AJ deLange](https://byo.com/articles/forced-carbing-dont-take-this-ingredient-for-granted/)
- [Homebrewers Association, «A balancing act»: resistencia de líneas](https://homebrewersassociation.org/how-to-brew/a-balancing-act-how-to-balance-your-home-draft-system/)
- [Decreto 127 de 2010 (parágrafo del art. 190, Ley 223): 48 % y 8 puntos para salud](https://www.funcionpublica.gov.co/eva/gestornormativo/norma_pdf.php?i=38667)
- [Gobernación de Antioquia, circular de 2022: base gravable y tarifas de cervezas](https://www.antioquia.gov.co/images/PDF2/Circulares/2022/2022090000003%20-%20Circular%20Base%20Gravable%20y%20Tarifas%20de%20Cervezas%2C%20Sifones%2C%20Refajos%20y%20Mezclas%20-%202022.pdf)
- [Oficio DIAN 6454 de 2019: base del IVA en cerveza sin el impuesto al consumo](https://normograma.dian.gov.co/dian/compilacion/docs/oficio_dian_6454_2019.htm)
