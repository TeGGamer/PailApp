# QA de Bitácora de Olla — 10-dic-2026

Revisión como programador y como cervecero: 50 recetas de 50 estilos contra fórmulas de referencia y el
BJCP 2021, pruebas unitarias nuevas y recorrido en el navegador (Edge, 360/390/768/1280 px).
Rama `qa/claude-2026-12-10`. No se cambió ningún cálculo.

## Calificación

| Área | Nota | En una línea |
|---|---|---|
| Física y química (ebullición, CO₂, sales, pH, ABV, refractómetro) | **9/10** | Coincide con las referencias; solo un redondeo de sales pasa su propio tope. |
| OG e IBU | **9/10** | OG exacta; Tinseth bien aplicado y la altitud bien modelada. |
| FG y atenuación | **6/10** | Solo mira la levadura y la temperatura del macerado: lagers checas salen secas, la lactosa fermenta. |
| Color (SRM) | **8/10** | Morey bien en claras y ámbar; en negras pasa de 40 y el consejo pide aclarar una imperial stout. |
| Consejos de estilo | **8/10** | Los de OG e IBU siempre aciertan; fallan FG de lager checa y SRM de negras. |
| Agua | **9/10** | 50/50 recetas con pH 5.2–5.6 y calcio ≥ 50 en Medellín. |
| Catálogo para un cervecero de cualquier país | **4/10** | 19 maltas, 8 lúpulos y 6 levaduras: la mitad de los estilos no se arma fiel. |
| Código, pruebas y paridad TS/Rust | **9/10** | 266 pruebas; la app (WASM de Rust) da lo mismo que TS en las 50 recetas. |
| Interfaz y robustez en el navegador | **9/10** | 63/63 revisiones: sin scroll lateral, sin errores de consola. |

**Global: 8/10.** El motor es de nivel profesional. Lo que más limita hoy es el catálogo y el modelo de FG.

## Qué se probó y cómo

- `scripts/qa/banco-recetas.ts`: 50 recetas diseñadas como lo haría un cervecero (molienda en %, OG al
  centro del estilo, lúpulos por IBU buscado). Se miden contra fórmulas escritas aparte del motor y contra
  los rangos BJCP. Detalle por receta en `banco-recetas.json`.
- `scripts/qa/fisica.ts`: ebullición contra Antoine + atmósfera estándar, CO₂ residual y priming contra la
  fórmula clásica, presión de barril, refractómetro y ABV.
- `scripts/qa/navegador.mjs`: Edge sin ventana por CDP, sin instalar nada. Resultado en `navegador.json`;
  capturas en `capturas/` (no van a git: se regeneran con el script).
- `scripts/qa/esperados.ts`: las 50 recetas cargadas en la app; la cabecera de cada una se compara con TS.

## Resultados del banco (50 recetas)

| Revisión | Resultado |
|---|---|
| A · OG del motor = la buscada (±0.001) | **50/50** |
| B · IBU de hervor = Tinseth clásico | Igual o +0.2 a +2 IBU (usa la densidad media del hervor). Con 15 % de azúcar, +14 %. Ver nota 1. |
| C · SRM dentro del estilo | 35/50. Las 15 fuera son de diseño o de Morey en negras (nota 4). |
| D · FG dentro del estilo | 40/50. Las 10 fuera son lagers y ámbar demasiado secas (nota 3). |
| E · ABV dentro del estilo | 47/50 (consecuencia de la FG baja). |
| F · Acciones de los consejos que dejan la cifra en el estilo | 21/26. Todas las de OG e IBU aciertan. |
| G · Compensación por altitud en Medellín devuelve el IBU del nivel del mar | 49/50 (nota 5). |
| H · Agua EPM con sales sugeridas: pH 5.2–5.6, Ca ≥ 50, iones bajo los topes | **50/50** |
| I · Escalar 20 → 200 → 20 L | **50/50** vuelve igual. A 200 L el IBU baja 1–3 % por la evaporación: es física. |
| J · Guardar y leer | **50/50** |
| La app en el navegador (WASM de Rust) contra TS | **50/50** idénticas en OG, IBU, SRM, ABV y empaste |

## Física contra referencias

- **Ebullición:** a ±0.1 °C de Antoine de 0 a 4.500 m (Medellín 95.0, Bogotá 91.2, La Paz 87.9).
- **CO₂ residual (deLange):** a ±0.05 vol de la fórmula clásica; priming a ±1–4 g en 19 L.
- **Barril a 4 °C y 2.5 vol:** 11.8 psi a nivel del mar (tablas: 11–12). En Medellín +2.4 psi, bien.
- **ABV de Balling/Hall:** igual a 131.25·ΔSG hasta 1.070 y corrige las fuertes (+0.2 % a 1.110).
- **Refractómetro:** coeficientes de Terrill (cúbica y lineal) correctos.
- **Sales:** aportes por gramo exactos por estequiometría (yeso 23.28/55.79 ppm por g en 10 L, etc.).
- **Estilos:** 137, coherentes. Ocho comparados uno a uno con el BJCP 2021: exactos.

## Hallazgos, de mayor a menor impacto

1. **Catálogo corto para cocinar «en cualquier país».** Faltan lactosa, azúcar/dextrosa, maíz y arroz en
   hojuelas, centeno, malta ahumada, Special B, Hallertau, Tettnang, Fuggle, y levaduras de trigo, Kölsch,
   saison, lager checa y belga de alta atenuación. En la interfaz no se puede agregar un insumo propio (solo
   editar PPG y °L de uno del catálogo). Al importar BeerXML, una levadura que no está se cambia por US-05
   (lo avisa bien). **Decisión de Deivis:** ampliar catálogo y/o permitir «insumo propio» con atenuación.
2. **FG: el modelo de atenuación es solo levadura + temperatura del macerado.**
   - Lagers checas y ámbar: FG 1.009–1.010 contra 1.013–1.017 del estilo. El consejo «macerar a 70 °C» no
     alcanza; falta una lager poco atenuante (ya estaba en pendientes).
   - La lactosa (si se agrega como azúcar) fermenta en el cálculo: una milk stout daría la FG baja y el ABV alto.
   - Las maltas caramelo y carapils no bajan la atenuación; el azúcar no la sube.
   - Brewfather y Brewer's Friend hacen lo mismo: es paridad, no error. Mejorarlo sería un diferencial.
   - Cambiarlo es un cálculo: TS + Rust + vectores + recompilar el WASM (este PC no tiene Rust).
3. **Sales sugeridas que disparan su propio aviso.** Con Burton y agua EPM, las sales sugeridas dejan el
   sulfato en 351 ppm y la app avisa «Sulfato alto (351 ppm) por encima de ~350». Es el redondeo de los
   gramos. Arreglo: redondear hacia abajo la sal que toca un tope (en el calculador: TS y Rust).
4. **Consejo de color en cervezas negras.** Morey sube a 45–60 SRM en stouts fuertes; el BJCP topa en 40
   porque más allá todo se ve negro. La app pide «sin Carafa Special III» en una imperial stout: mal consejo.
   Arreglo sugerido: no aconsejar aclarar cuando el máximo del estilo es ≥ 35 SRM.
5. **Altitud sin carga de amargor.** Una receta con solo lúpulos tardíos (Berliner, 15 min) pierde 29 % en
   Medellín y la compensación no tiene dónde cargar el extra. Conviene decirlo en pantalla.
6. **Whirlpool conservador.** A 80 °C la cinética de Malowicki da poco IBU (Hazy diseñada para 40 marca 26).
   Es defendible; otras apps dan más. Sugerencia: una nota «el amargor percibido de una hazy es mayor».
7. **Receta en blanco.** Con 0 kg de grano muestra SRM 2.0 y pide acidificar 24.4 L de lavado. Menor.

## Navegador (63/63)

- Sin scroll lateral en Sencillo, las 6 pestañas de Pro y el diálogo de región, a 360, 390, 768 y 1280 px.
- Consola sin errores en todos los recorridos.
- Lote 1: «¿Dónde cocinas?» sale la primera vez; México muestra pesos mexicanos y el pie «México · MXN».
- Lote 2: GPS en Ciudad de México → «≈ 2,240 m (cerca de Ciudad de México)»; en mitad del océano pide los metros.
- Lote 4: Burton con aviso y punto dulce, la tabla cabe en 360 px.
- Día de olla: «Empasté» arranca y guarda; a los 16 min la franja pide medir el pH; «Arrancó el hervor» arranca.
  Si el navegador bloquea el sonido, lo dice y pide tocar la pantalla. Bien resuelto.
- Exportar, importar BeerXML (con avisos claros de lo que cambió) y «Respaldo de todas» funcionan.

## Pruebas unitarias nuevas (+30, total 266)

- `pruebas/estilos-bjcp.test.ts`: datos de los 137 estilos y 8 contra el BJCP 2021.
- `pruebas/banco-recetas.test.ts`: lo que hoy funciona del banco queda fijado (OG, Tinseth, Hall, Morey,
  altitud, agua, escalado, guardado, ebullición y consejos de OG/IBU).
- `pruebas/historial-cocciones.test.ts`: lectura con datos dañados, anotar, borrar, deshacer y almacenamiento lleno.
- `pruebas/modulos-sueltos.test.ts`: paquete Colombia, vasos por estilo, `cn` y plataforma fuera de Tauri.

## Para la próxima vez

- `npm run build && node scripts/qa/navegador.mjs` repite el QA del navegador (Edge o Chrome).
- `npx tsx scripts/qa/banco-recetas.ts` repite el banco.
- Las pruebas de Rust no se corrieron: este PC no tiene `cargo`.
