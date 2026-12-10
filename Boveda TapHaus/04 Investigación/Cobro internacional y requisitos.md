---
tags: [investigacion, pagos, legal, tecnico]
fecha: 2026-11-24
autor: agente de cobro (Claude)
---
# Cobro internacional y requisitos técnicos

> [!warning] Esto no es asesoría legal ni tributaria
> Antes de facturar, valida todo con un contador.

## Lo que no sirve
- **Stripe:** no acepta cuentas en Colombia (en LatAm solo opera en Brasil y México), y Stripe Managed Payments tampoco.
- **Lemon Squeezy:** cerró las altas nuevas el 16-nov-2026 y deja de cobrar el 31-mar-2027.
- **Stripe Atlas (LLC en EE. UU.):** 500 USD de entrada, más 500 USD al año y el Form 5472 (multa de 25.000 USD si no se presenta). No compensa.

## Opciones
| Opción | Comisión | ¿Liquida impuestos por ti (MoR)? | Colombia |
|---|---|---|---|
| **Paddle** (recomendada) | 5 % + 0,50 USD | Sí | Acepta personas naturales; paga desde 100 USD por transferencia o Payoneer |
| Creem (plan B) | 3,9 % + 0,40 USD | Sí | Con «posibles restricciones» |
| Polar | 5 % + 0,50 USD (+1,5 % si la tarjeta no es de EE. UU.) | Sí | Sí, vía Stripe Connect |
| Gumroad | 10 % + 0,50 USD, más procesamiento | Sí | Paga en pesos |
| PayPal | 5,4 % + 0,30 USD | No | Sí |
| Google Play | 15 % | Sí | Sí |
| Wompi o Mercado Pago | 2,65–3,29 % + fijo + IVA | No | Para clientes colombianos |

- RevenueCat es gratis hasta 2.500 USD al mes. Para Android con Tauri existe el complemento `tauri-plugin-iap`.
- **Empujar el plan anual:** con 4 USD/mes, Paddle se queda con el 17,5 %; con 36 USD/año, con el 6,4 %.

## Persona natural en Colombia
1. RUT con la actividad de software.
2. No responsable de IVA por debajo de 3.500 UVT (≈ COP 183 M en 2026).
3. La exportación de servicios está exenta de IVA (art. 481-c del Estatuto Tributario). Para usar la exención hay que inscribirse como exportador en el RUT.
4. Quien no es responsable de IVA no está obligado a facturar.
5. Declaración de renta desde 1.400 UVT (≈ COP 73 M).
6. Régimen simple: evaluarlo cuando ya haya ventas.

## Requisitos técnicos (días) [E]
| Tarea | Días |
|---|---|
| Inglés (i18n) | 3–5 |
| Unidades imperiales | 3–5 |
| IndexedDB | 1–2 |
| Cuentas con Supabase Auth (enlaces de retorno en Tauri, SMTP propio, borrado de cuenta) | 4–6 |
| Sincronización (RLS, cola sin conexión) | 7–12 |
| Control de acceso pago (webhook de Paddle) | 3–5 |
| Google Play Billing | 4–7 |
| Landing en inglés con términos, privacidad y reembolsos | 2–4 |
| **Total** | **≈ 27–46** |

- Google Play exige que las cuentas personales nuevas hagan una prueba cerrada con 12 testers durante 14 días.
- El correo por defecto de Supabase permite 2 mensajes por hora: hace falta SMTP propio.

## Costos de infraestructura [E]
- 1.000 usuarios: unos 26 USD/mes.
- 10.000 usuarios: unos 51 USD/mes.
- 50.000 usuarios: unos 96–120 USD/mes.
- Supabase Pro cuesta 25 USD; el plan gratis pausa el proyecto si no hay actividad. Cloudflare Pages es gratis.

## Qué cobrar
Las calculadoras van gratis porque no se pueden proteger. Se cobra lo que depende del servidor: sincronización y respaldo, IoT, compartir y colaborar, inventario en la nube y multiusuario.
