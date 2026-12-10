---
tags: [estrategia, gemini, evaluacion]
fecha: 2026-11-24
fuente: "[[Plan de Gemini (benchmark)]]"
---
# Evaluación del plan de Gemini

**Veredicto:** como lista de tareas técnicas para un producto gratis, sirve. Como plan de negocio, no cuadra con la meta de cobrar en dólares. Ver [[Estrategia de ingresos]].

## Lo que se conserva
- La regla de costo: lo que corre en el dispositivo va gratis; lo que gasta servidor lleva límite o se cobra. Nada de IA abierta gratis.
- La exportación estática es innegociable, y la paridad TypeScript/Rust se exige solo en las fórmulas.
- De la fase 1: exportar BeerXML y BeerJSON, PDF real, insumos y perfiles de equipo propios, y el cierre del QA.
- El puente por archivo hacia `/bodega`, que es el mismo `lote.json` del lote 6 del [[Plan paso 1 global]].

## Lo que no cuadra
1. **No deja nada que vender al consumidor.** Regala la nube, el IoT y la API, que es lo único que se puede cobrar de verdad, y promete «gratis para siempre».
2. **Regalar los paywalls de la competencia no diferencia: iguala a Grainfather,** que ya es 100 % gratis y lo financia vendiendo equipos ([[Competencia y precios]]).
3. **No trae inglés ni unidades imperiales**, así que no se puede vender en EE. UU.
4. **Todo está pensado en Colombia** (COP, 48 % de impuesto) e ignora el paso global.
5. **Sin analítica, cuentas ni correo hasta la fase 3**, y cero ingresos en las fases 1 y 2.
6. **El esfuerzo está subestimado:** IndexedDB, lotes completos e inventario son meses de trabajo.

## Errores de dato
- Brewfather Free no es una prueba de 30 días: es gratis para siempre (25 recetas y 25 lotes). Los 30 días son la prueba de Premium.
- «Ningún competidor resuelve la altitud» es falso: Brewer's Friend, Brewfather, BeerSmith y Brewtist ajustan por altitud.
- Que el agua avanzada de Brewer's Friend sea «solo Premium» no se sostiene: su calculadora es pública.
