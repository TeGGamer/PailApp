---
tags: [bitacora, lote]
lote: 1
fecha: 2026-11-24
estado: hecho — falta que Deivis lo pruebe en el celular
respaldo: Paila\respaldo-2026-11-24b
---
# Lote 1 · Región y moneda

Parte del [[Plan paso 1 global]].

## Qué cambió
- **«¿Dónde cocinas?»:** la primera vez la app pregunta país (13 opciones), moneda y si vendes tu cerveza. Se cambia después desde el botón del pie.
- **Moneda:** 11 monedas con el formato de cada país (`Intl.NumberFormat`) y decimales según la moneda.
- **Paquete Colombia** (`lib/regiones/colombia.ts`): reúne precios de referencia, tarifas, zonas y aguas. Se activa solo con Colombia **y** pesos.
- **Fuera de Colombia no hay precios:**
  - ejemplos, plantilla y BeerXML llegan en 0;
  - toda malta o lúpulo que entra desde el catálogo queda en 0;
  - lo que escribe el cervecero se respeta.
- **Precio del sobre de levadura:** campo nuevo (`planta.precioSobreLevaduraCop`).
- **Impuestos apagados por defecto,** también en Colombia. «Vendo mi cerveza» los prende:
  - en Colombia, con 48/19/8 %, «Bar propio» y la nota de la ley;
  - en los demás países, con campos genéricos en 0 %.

## Cómo quedó por dentro
- **No se tocó el motor** (ni TypeScript, ni Rust, ni WASM). `costearLoteEnMoneda` hace todo el ajuste:
  - multiplica la plata por un factor según la moneda, porque el motor redondea a unidades enteras (en pesos el factor es 1);
  - simula el sobre como ladrillo para usar el precio escrito;
  - deja los impuestos en 0 si no vendes.
- **Se mantienen `costoKgCop` y todos los campos «…Cop»**, que ahora significan «en la moneda elegida» ([[Registro de decisiones]]).
- **Archivos:**
  - nuevos: `lib/regiones/{monedas,paises,colombia,region,costeo-moneda}.ts`, `components/bitacora/region.tsx` y `pruebas/region.test.ts`;
  - modificados: `bitacora-app.tsx`, `calculos-planta.tsx`, `constructor-receta.tsx`, `types.ts`, `normalizar.ts` y `planta-2.test.ts`.
- **Verificación:** typecheck, lint, 204 pruebas de TypeScript, 17 de Rust y build. Además, recorrido con Playwright a 390×844 (México, sobre en MXN, «Vendo» y cambio a Colombia), sin errores.

## Cómo probarlo
1. Abre `abrir-en-celular.bat`. Te debe salir «¿Dónde cocinas?».
2. Elige México y toca «Listo».
3. Carga un ejemplo y entra a Pro → Planta: los precios deben salir en MXN y en $0.00.
4. Escribe el sobre en 95,50 y toca «Vendo mi cerveza».
5. Desde el pie de página, cambia a Colombia · COP.
