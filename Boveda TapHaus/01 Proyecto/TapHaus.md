---
tags: [proyecto, taphaus]
actualizado: 2026-12-16
---
# TapHaus

Startup de Deivis (Medellín) para el mundo de la cerveza artesanal.

## Arquitectura vigente (decidida el 2026-12-16)
TapHaus **ya no lleva `/bodega` propia**. El ecosistema funciona con tres piezas conectadas en cadena:

1. **[[Bitácora de Olla]] (`Paila`) → Producción:** el cervecero crea la receta y cierra el lote indicando cuántos barriles salieron (ej. de 450 L: 10 barriles de 20 L + 7 de 30 L y el resto pérdida) y cuántos barriles se destinaron a envase en **botellas de 330 ml** o **750 ml**. Ese inventario resultante se sube a **Hola Negocios**.
2. **Hola Negocios → Panel de control administrativo (sistema aparte):** recibe el inventario desde Paila; ahí la cervecería administra stock, precios, sedes, catálogos y ventas.
3. **TapHaus Web (`cliente`) → Vitrina pública:** muestra cervecerías, carta en barra, nevera y pedidos, **alimentándose desde Hola Negocios**.

## Piezas
| Pieza | Qué es | Dónde vive |
|---|---|---|
| **cliente (TapHaus Web)** | Vitrina pública para quien compra cerveza artesanal (alimentada desde Hola Negocios; ya sin `/bodega`) | `D:\Claude\Taphaus Proyect\taphause organizado\cliente` |
| **[[Bitácora de Olla]] (Paila)** | Calculadora cervecera y registro de lotes/envasado que sube stock a Hola Negocios | `D:\Claude\Taphaus Proyect\taphause organizado\Paila` |
| **Hola Negocios (`hola_negocios_api`)** | Sistema administrativo aparte y panel de control real del cervecero | `D:\Claude\Taphaus Proyect\hola_negocios_api` (+ repos en `aodesu-org/hola_negocios_*`) |
| **[[Mi cervecería (Flutter)]] / `/bodega`** | Prototipos anteriores de panel propio (reemplazados en administración por Hola Negocios) | Archivados / solo referencia |
| Web antigua | Referencia, solo lectura | `D:\Claude\Taphaus Proyect\taphaus` (no escribir) |

## Identidad visual: «Estampa»
- Fuentes Besley (títulos, cifras, botones principales) y Libre Franklin (el resto), empaquetadas sin descargar de Google.
- Paleta fija de tokens, iconos Lucide y nunca emojis en la interfaz.
- Táctiles de 48 dp o más, y respeta «reducir movimiento».

## Rumbo
- Ingresos: [[Estrategia de ingresos]].
- Lo que viene en producto: [[Plan paso 1 global]] y después [[Módulo Cervecerías]].
