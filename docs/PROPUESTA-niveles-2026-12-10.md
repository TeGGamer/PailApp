# Propuesta: tres niveles (Olla · Planta · Laboratorio) y lo que destraba Rust

10-dic-2026. Estado: Deivis aprobó **5a, 1, 2, 3 y 4** y están **hechos** (rama `feat/niveles`). Pendientes sin aprobar: 5b, 5c, 5d, 6 y 7.

## Regla de oro
- **El nivel cambia lo que ves y llenas, nunca cómo se calcula.** El motor calcula todo siempre; lo que no llenas toma un valor por defecto sensato (hoy ya pasa así con Sencillo y Pro).
- **Umbral para ir al Laboratorio:** un dato solo va allí si, entre su valor por defecto y un valor razonable, mueve menos de lo que se nota:
  - OG ±0.002 · IBU ±5 · color ±2 SRM · alcohol ±0,3 % · pH ±0,1 · CO₂ ±0,1 vol
  - Si mueve más, se queda en Olla o Planta.
- Así es verdad lo que dirá la pantalla: «El Laboratorio afina la predicción; tu cerveza es la misma».

## Corrección a lo que se dijo en el chat
- Se dijo que había variantes de fórmula listas para mover (Tinseth con OG o con densidad media, Morey/Daniels/Mosher, alcohol simple o Hall).
- **No existen como opción:** el motor tiene una sola fórmula por cálculo (Tinseth con densidad media del hervor, Morey, Balling/Hall, Terrill cúbica). Lo que sí existe son **ajustes finos** y **resultados extra** (abajo).

## Lotes

### Lote 1 · Tres niveles en la cabecera (sin tocar el motor)
- Sencillo → **Olla**, Pro → **Planta**, nuevo **Laboratorio** = Planta + bloques «Afinar» + pestaña «Curiosidades».
- Se guarda por dispositivo. Las recetas no cambian. `/` y `/pro/` siguen sirviendo (enlaces viejos y Tauri).
- Archivos: `components/bitacora/bitacora-app.tsx` (`ModoBitacora`, `PESTANAS_PRO`), textos de la cabecera.

### Lote 2 · Ajustes finos que ya existen → bloques «Afinar» (sin tocar el motor)
**Resultado (medido con `pruebas/niveles.test.ts`, 50 recetas × 3 zonas):** solo 2 pasaron el umbral y se movieron:
- Temperatura del grano ±5 °C → macerado ±0,8 °C como mucho → **Laboratorio**.
- Lo que retiene el dry hop 5–15 L/kg → la cerveza es idéntica, solo cambian ≤0,8 L envasados → **Laboratorio**.
- Se quedan en Planta: masa del macerador y precalentado (1,8–6 °C de macerado), factor del refractómetro (hasta 0,6 % de alcohol) y temperatura tras fermentar (lager: 0,23 vol de CO₂).

Propuesta original:
Candidatos (campo de la receta → qué afina):
- `tempGranoPersonalizadaC` → temperatura del empaste (por defecto, el clima de la zona)
- `masaMaceradorKg` + `maceradorPrecalentado` → calor que absorbe el macerador
- `planta.factorWcf` → factor del refractómetro (1,04)
- `planta.tempMaxFermentacionC` → CO₂ residual para el azúcar de embotellar
- `absorcionDryHopLkg` → litros que se pierden en el dry hop
- **Prueba automática:** con el banco de 50 recetas (`pruebas/banco-recetas.test.ts`), mover cada campo entre su defecto y un extremo razonable no pasa el umbral. **El que lo pase se queda en Planta.**
- Fuera de candidatos (mueven más de 5 IBU): minutos y temperatura del whirlpool. Se quedan en Planta.

### Lote 3 · «Afina, no cambia» en cada bloque (sin tocar el motor)
- Cada bloque «Afinar» dice el efecto en unidades reales: «Con tu dato: 1.050 → 1.051 (no se nota)».
- Se calcula corriendo el mismo motor con el valor por defecto y con el del usuario.

### Lote 4 · Pestaña «Curiosidades» (sin tocar el motor)
Ya se calculan; solo hay que mostrarlos:
- °Plato, extracto real, atenuación real frente a la aparente, calorías
- BU:GU frente al ideal del estilo
- Refractómetro: Terrill cúbica frente a la lineal
- CO₂ residual tras fermentar, alcalinidad residual del agua

### Lote 5 · Pendientes del QA que ahora se pueden hacer (tocan `motor/`, TS y Rust a la par)
- 5a. Regenerar `motor/datos/*.json` y los vectores (`npm.cmd run motor:vectores`) con el catálogo nuevo, y recompilar el WASM (`npm.cmd run motor:wasm`).
- 5b. Levaduras de Distrines (16) en el catálogo; Rust las lee de su tabla (`levadura_por_id`).
- 5c. FG con lo que no fermenta (maltodextrina, lactosa).
- 5d. Redondeo de sales en lotes chicos (calcio en 49,x → aviso «Calcio bajo»).

### Lote 6 · Margen «±» en Olla (opcional)
- «IBU 38 ± 4» que se achica al llenar Planta (eficiencia medida, etc.). Solo pantalla.

### Lote 7 · Cálculos nuevos para el Laboratorio (después, uno por uno, con Rust)
- Edad del lúpulo (HSI). Ojo: puede mover más de 5 IBU; si pasa el umbral, va a Planta.
- Inoculación detallada: viabilidad, starter.
- Presión barométrica del día para el punto de ebullición.
- Comparar fórmulas (Tinseth vs Rager, Morey vs Daniels) solo como contraste, sin cambiar el resultado principal.

## Orden sugerido
5a (comprobar que Rust y el WASM nuevo dan lo mismo) → 1 → 2 → 3 → 4 → 5b, 5c, 5d → 6 → 7.
