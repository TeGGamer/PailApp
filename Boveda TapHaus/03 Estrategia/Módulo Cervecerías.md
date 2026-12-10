---
tags: [estrategia, producto, cervecerias]
actualizado: 2026-11-24
estado: decidido; arranca después de los lotes 2–6 del paso global
---
# Módulo Cervecerías

Para nanocervecerías, brewpubs y taprooms que pueden pagar en dólares. Va **dentro de [[Bitácora de Olla]]**, en español e inglés desde el día uno, con galones, barriles, °F y lb/oz.

## Por qué
- El cervecero casero paga 20–30 USD al año; la cervecería pequeña paga 30–40 USD al mes.
- El dolor que hace pagar es el informe trimestral al TTB ([[TTB (EE. UU.)]]).
- Precios de referencia (24-nov-2026):
  - Beer30 Lite: 30 USD/mes
  - BrewERP: 29 USD/mes
  - Breww: 34,99 USD/mes
  - Kegshoe: 40 USD/mes
  - BrewTraq: 79 USD/mes
  - BrewMan: 90 USD/mes por usuario

## Orden de construcción
1. **Lotes de producción:** receta congelada, mediciones (OG, FG, pH, temperatura), litros envasados y costo real. Parte del día de olla que ya existe.
2. **Inventario de insumos:** stock, descuento por lote y costo por barril.
3. **Barriles:** lleno, vacío o en qué cliente. Reutiliza [[Mi cervecería (Flutter)]] y `/bodega`.
4. **Borrador del informe TTB:** barriles producidos y retirados, e impuesto estimado. Es una hoja de apoyo, no una presentación oficial.
5. **Nube multiusuario** (2–3 personas, varios dispositivos). Lo que vive en el servidor es lo único que no se puede piratear.

Queda fuera de la primera versión: integraciones con POS y QuickBooks, distribución e IoT.

## Precio propuesto
- 19 USD/mes o 190 USD/año.
- Precio de fundador: 15 USD/mes de por vida para las primeras 30 cervecerías.
- 50 cervecerías × 15 USD ≈ 750 USD/mes; 100 × 19 USD ≈ 1.900 USD/mes. En EE. UU. hay unas 9.300 entre microcervecerías, brewpubs y taprooms (BA 2025).

## Validación recomendada (pendiente)
- Usar la demo de Lotes para hablar con 15 cervecerías de EE. UU. (r/TheBrewery, ProBrewer, grupos de nanocervecerías) y construir la nube y el cobro cuando 10 digan «pago».
- **Idea:** Ecuador como primer mercado de prueba (dólares, español, Quito a unos 2.850 m, sin TTB).
