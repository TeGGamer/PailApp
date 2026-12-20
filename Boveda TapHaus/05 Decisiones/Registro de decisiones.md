---
tags: [decisiones]
actualizado: 2026-12-16
---
# Registro de decisiones

Las más nuevas van arriba. Para agregar una, usa la [[Plantilla decisión]].

## 2026-12-16
- **Decisión:** **TapHaus ya no tendrá `/bodega` (panel administrativo propio).** El sistema administrativo y panel de control de las cervecerías pasa a ser **Hola Negocios** (sistema aparte). El flujo queda en tres piezas:
  1. **[[Bitácora de Olla]] (Paila):** el cervecero crea la receta, registra el rendimiento del lote en barriles de **20 L, 30 L o 60 L** (ej. de 450 L salen 10 de 20 L y 7 de 30 L, y los 40 L restantes quedan como pérdida) y el paso de barriles a envase (ej. usar 2 barriles de 20 L = 40 L para sacar **~110–115 polas de 330 ml** o **~48–50 botellas de 750 ml**), y sube ese inventario resultante a **Hola Negocios**.
  2. **Hola Negocios:** recibe esa producción desde Paila y sirve como **panel de control** administrativo de la cervecería (inventario, sedes, precios, catálogos y ventas).
  3. **TapHaus Web (`cliente`):** queda únicamente como vitrina comercial pública y **se alimenta desde Hola Negocios**.
- **Por qué:** No duplicar en `/bodega` un ERP/POS que ya existe y está maduro en Hola Negocios; conectar la producción cervecera real de Paila directo con el inventario administrativo de Hola y publicar desde ahí hacia TapHaus.
- **Alternativas descartadas:** Construir y mantener `/bodega` y `/pos` como backend/panel administrativo separado dentro de la web de TapHaus.
- **Quién decidió:** Deivis
- **Afecta a:** [[TapHaus]], [[Bitácora de Olla]], [[Pendientes]]

## 2026-11-24 (noche)
- **Centro de datos:** esta bóveda de Obsidian es el centro de datos del proyecto.
- **Altitud (lote 2):** botón «Usar mi ubicación» que toma la altitud del GPS; si no la hay, la ciudad más cercana de la lista sin internet; si tampoco, metros a mano. Sin API externa. Se usa la lista ampliada de ciudades, con las ciudades altas de EE. UU. Ver [[Plan paso 1 global]].
- **Orden de trabajo:** se trabaja primero lo funcional. Se terminan los lotes 2 a 6 del paso global y después el [[Módulo Cervecerías]], que va dentro de Bitácora, empieza por Lotes y sale en español e inglés.
- **Clientes:** apuntar a quienes pagan en dólares (unos 15–19 USD/mes), es decir, nanocervecerías y brewpubs, y dejar Medellín por ahora.

## 2026-11-24 (tarde)
- **Plan de Gemini:** se evaluó y no se sigue como plan de negocio. Se conservan sus tareas técnicas de la fase 1. Ver [[Evaluación del plan de Gemini]].
- **Modelo:** calculadoras gratis para siempre; se cobra lo que vive en el servidor (nube, sincronización, IoT, multiusuario) y el B2B. Ver [[Estrategia de ingresos]].

## 2026-11-24 (mañana)
- **Documentos:** pasaron al proyecto «TapHause Mobil» (se recuperaron del proyecto anterior).
- **Precios en la moneda elegida:** se mantienen `costoKgCop` y todos los campos «…Cop», que ahora significan «en la moneda elegida». Sin migración. Ver [[Lote 1 · Región y moneda]].
- **Impuestos:** apagados por defecto; se prenden con «Vendo mi cerveza».
- **Catálogo:** fuera de Colombia, o con otra moneda, no trae precios.
- **Paso 1 global aprobado:** quitar el «candado de Medellín» y dejar un núcleo neutro más un paquete Colombia.
- **Ajuste del agua:** se hace por fórmulas, no por IA.
- **Envasado:** botellas rápidas.
- **Puente a la caja (POS):** se define el formato `lote.json`, sin botón todavía.

## Antes (23-nov y anteriores)
- **Sencillo y Pro en dos páginas,** con 137 estilos y consejos por estilo.
- **Bitácora gratis** y posicionada para cerveceros hispanohablantes a gran altitud. Recomendación: renombrar «Pro» a «Avanzado» antes de cobrar.
- **La calculadora todavía no se sube al repositorio** del equipo.
