# Auditoría de uso móvil: Bitácora de Olla (flujos, móvil y robustez)

Fecha: 2026-11-21 · Build auditado: `/home/claude/paila/out` servido en `localhost:3103`
Herramientas: Playwright (Chrome 360×740, 390×844, 412×915 y 768×1024, táctil, `es-CO`), reloj falso de Playwright para acelerar el hervor y pruebas en tiempo real **sin** el flag de autoplay, para ver la política de audio real de Chrome.
Scripts de prueba: `/home/claude/qa-scripts/` (p1 a p11). Capturas: `/home/claude/auditoria/capturas/`.

Todo lo que aparece en la tabla está reproducido. Lo que no pude comprobar en este entorno va aparte, al final de la sección 1.

---

## 1. Hallazgos

Severidad: **crítico** = pérdida de datos o lote arruinado sin aviso · **alto** = error de cálculo o alarma fallida en un caso común · **medio** = estorba o confunde · **bajo** = detalle.

| ID | Sev. | Pantalla / archivo:línea | Pasos para reproducir | Qué pasa vs. qué debería pasar | Arreglo propuesto |
|---|---|---|---|---|---|
| U1 | **crítico** | Importar / carga inicial · `bitacora-app.tsx:73-82` (no normaliza), `:85-97` (`esRecetaValida` solo mira el primer nivel), `:248-251`; `estampa/vaso.tsx:44` | a) Acciones → Importar un JSON cuya receta tenga `fermentables:[{"nombre":"Pale","kg":"5"}]`, `lupulos:[{"nombre":"Citra"}]`. b) O dejar en `localStorage` una receta de una versión anterior sin `formaVasoOverride`. Recargar. | La app se cae al momento (`undefined is not iterable` / `reading 'hueco'`) y se queda en una pantalla genérica **en inglés** («This page couldn't load»). Como la receta mala ya quedó guardada, **recargar no sirve**: no queda acceso a ninguna receta ni forma de exportarlas. Solo se arregla borrando los datos del sitio, y eso borra todo. Capturas `11-…`, `11b-recarga-sigue-rota-360.png`, `11c-storage-version-vieja-360.png`. Lo que debería pasar: rechazar o reparar la receta y no romper nunca las demás. | Hacer una función `normalizarReceta()` que valide cada fermentable y cada lúpulo (números finitos, `uso` válido, ids) y rellene los campos que falten con valores por defecto. Aplicarla al importar **y** al leer `localStorage`. Guardar un número de versión del esquema y migrar. Poner un error boundary propio, en español, con botones «Exportar todo» y «Quitar la receta dañada». |
| U2 | **crítico** | Modo Pro, pestañas · `bitacora-app.tsx:474-479` | Pro → «Día de olla» → «Arrancó el hervor» → pasar a la pestaña «Receta» (por ejemplo, para mirar los gramos) → esperar 46 min y después 61 min → volver a «Día de olla». | Mientras estás en otra pestaña el cronómetro **no está montado**: no suena, no vibra, no notifica y se suelta el wake lock de la pantalla. Al volver solo aparece la última alarma («Fin del hervor») y la adición de 15 min no se avisó nunca. Captura `06-pro-alarmas-perdidas-360.png`. Lo que debería pasar: el hervor sigue y avisa sin importar la pestaña. | Sacar el reloj del componente visual: un hook o store global montado en `BitacoraApp` (o un proveedor) que corra siempre, más una **barra fija del hervor** (tiempo restante + próxima adición) visible en todas las pestañas y en ambos modos. |
| U3 | **crítico** | Selector de receta · `bitacora-app.tsx:336-351`, `:477` (`key={recetaActiva.id}`) | Sencillo → arrancar el hervor → cambiar de receta en el selector → esperar 50 min → volver a la receta original. | Con la otra receta abierta el cronómetro muestra «Hervor de 60 min · 60:00», sin ninguna señal de que hay un hervor corriendo, y no suena nada. Al volver solo aparece una alarma. Lo que debería pasar: un hervor activo se ve y avisa en todas partes. | Lo mismo que en U2. Además, avisar en el selector («Machete Tropical · hirviendo 09:56») y preguntar antes de cambiar de receta con un hervor en marcha. |
| U4 | **alto** | Cronómetro · `cronometro-hervor.tsx:173-179` | Receta con adiciones a 30 y 15 min → arrancar → cerrar la pestaña → reabrir en el minuto 50. | Solo sale la alarma de la **última** adición vencida (15 min). La de 30 min se marca con ✓ como «hecha» aunque nadie la echó. Captura `07-alarmas-colapsadas-360.png`. Lo que debería pasar: mostrar todas las adiciones atrasadas y que el cervecero confirme cada una. | Mostrar una lista de «Atrasadas: 50 g Citra (hace 20 min) · 80 g Citra (hace 5 min)», cada una con su botón «Echada». Marcar como hecho solo lo que el usuario confirme. |
| U5 | **alto** | Cronómetro · `cronometro-hervor.tsx:165-184` (el intervalo guarda `eventos` viejos; el `eslint-disable` lo oculta) | Arrancar el hervor → «Agregar lúpulo» → ponerle 10 min → esperar. | La lista y «Próximo» muestran la adición de 10 min, pero **nunca suena**: en el minuto 50 «Próximo» se queda en «(en 00:00)» y la adición no queda avisada ni al terminar el hervor. Lo que debería pasar: los cambios en la receta se reflejan en las alarmas. | Leer los eventos desde un `ref` actualizado en cada render (igual que `relojRef`), o recalcular los vencidos fuera del closure. |
| U6 | **alto** | Cronómetro «+1 min» · `cronometro-hervor.tsx:232-243` | Hervor corriendo → suena «Faltan 15 min · 80 g Citra» → lo echas → tocas «+1 min» porque el hervor se cortó un momento. | El reloj sube a 15:57, la adición de 15 min **se desmarca** y 57 s después vuelve a sonar «echa 80 g Citra». Riesgo real de **doble adición**. Capturas `08-…` y `08b-mas1min-alarma-repetida-360.png` (en tiempo real). Lo que debería pasar: lo ya echado queda echado. | En `ajustarMinuto` no tocar `avisados`. Solo desmarcar cuando el usuario lo pida expresamente. |
| U7 | **alto** | Cronómetro tras recargar · `cronometro-hervor.tsx:85-114`, texto en `:370-374` | Hervor corriendo → recargar la página (o que el navegador la descarte) → no tocar nada → llega una adición. (Prueba en tiempo real, sin el flag de autoplay.) | El `AudioContext` nace en `suspended` («was not allowed to start») y `navigator.vibrate` queda bloqueado («user hasn't tapped»). La alarma es **muda y sin vibración**. Aun así, la ayuda promete «El reloj sigue aunque cierres la página». | Tras recargar con un hervor activo, mostrar un aviso a pantalla completa: «Toca para reactivar el sonido del hervor». Crear o reanudar el `AudioContext` en ese toque y reutilizarlo. Corregir el texto de ayuda. A fondo, esto solo se resuelve en la app nativa (sección 3). |
| U8 | **alto** | Alarma visual · `cronometro-hervor.tsx:278-288` | Sencillo → arrancar → subir al inicio (receta o sales) → llega una adición. | El aviso aparece dentro de la tarjeta del cronómetro, a **6056 px** de la parte de arriba con una ventana de 740 px. No se ve nada, solo se oye (y tras U7, ni eso). Captura `15-alarma-fuera-de-vista-360.png`. | Hacer la alarma una capa fija (banner o modal a pantalla completa con botón grande «Echado») sobre cualquier sección, más la barra del hervor de U2. |
| U9 | **alto** | Corregir pH · `corrector-ph.tsx:160-184` (rejilla de 2 columnas con botones −/+ de 48 px) | Abrir en 360 px o en 390 px y escribir 5.65. | En 360 el campo mide 38 px y deja 12 px para el texto: se ve «5.» en vez de «5.50». En 390 se corta con dos decimales (5.65). En 412 se ve bien. No se puede comprobar lo que se escribió con la mano mojada. Capturas `03-ph-medido-recortado-360.png`, `03c-ph-565-390.png`. | En móvil, 1 columna para pH medido / pH buscado, o quitar los −/+ y poner los pasos debajo, o achicar el padding. Probar con el valor más largo posible («9.50»). |
| U10 | **alto** | Campos numéricos · `campo-numero.tsx:23-28`, `:78-84` | Pro → detalle de una malta → Precio ($/kg) → escribir `12.500` (como se escribe en Colombia). También kg: `1.234,5`. | El precio queda en **13** (se lee 12.5 y se redondea a 0 decimales): el costo del lote sale mil veces más bajo. `1.234,5` kg queda en 1.23. No sale ningún aviso. Lo que debería pasar: entender el separador de miles o avisar. | En campos de pesos (decimales = 0) quitar los puntos de miles antes de parsear. En general: si el texto tiene `.` y `,`, el último es el decimal. Mostrar los montos con formato `es-CO`. Si el valor no se puede leer, marcar el campo en rojo en lugar de aplicar un prefijo silenciosamente. |
| U11 | **alto** | Reponer ejemplos · `bitacora-app.tsx:180-190`, texto en `:419-421` | Editar «Machete Tropical» (nombre «Machete de Deivis», Magnum 70 g) → Acciones → Reponer ejemplos → «Toca otra vez: repone las 4 de ejemplo (las tuyas no se tocan)». | Tus cambios **desaparecen**: vuelve a «Machete Tropical» con 55 g y no queda copia. El mensaje promete lo contrario. Captura `12-reponer-confirmacion-360.png`. | Reponer solo los ejemplos que falten. Si un ejemplo fue editado, guardarlo antes como copia («Machete de Deivis (tuya)») o darle un id nuevo en cuanto se edite. |
| U12 | **alto** | Sin conexión · `out/` no tiene manifest ni service worker | Cargar la página → quitar la conexión → recargar. | `ERR_INTERNET_DISCONNECTED`: no hay app en una planta o garaje sin señal, justo donde se usa. Con la página ya abierta, las pestañas funcionan sin red (todo va en el bundle). | Agregar un manifest PWA y un service worker que guarde en caché el HTML, JS, CSS, fuentes y SVG (el sitio es estático: ~1.1 MB). |
| U13 | medio | Corregir pH · `corrector-ph.tsx:27`, `:60-75` (estado global, no por receta) | Corregir pH con receta A → escribir kilos de grano = 4 → cambiar a receta B. | B hereda «4 kg» en lugar de sus propios kilos, y la dosis de ácido sale para 4 kg. | Guardar el estado del corrector por receta (`…corrector_ph_${receta.id}`) o limpiar los valores fijados al cambiar de receta. |
| U14 | medio | Quitar malta/lúpulo · `constructor-receta.tsx:449-461`, `:570-580` | Tocar la papelera de una malta. | Se borra al instante, sin confirmación ni deshacer. La papelera (44×44) queda a **8 px** del campo de kg: con guantes es fácil tocarla sin querer. | Toast «Quitaste Munich I · Deshacer» durante 6 s. Más separación, o la papelera dentro del detalle de la fila. |
| U15 | medio | Acciones · `bitacora-app.tsx:367-368`; `estampa.css:591-599` | Mirar la tarjeta de receta en móvil. | «Acciones: nueva, duplicar, exportar…» parece texto plano: `summary{display:flex}` quita el triángulo y no hay chevron. Exportar e importar (los respaldos) quedan escondidos. Captura `01-inicio-360.png`. | Poner un chevron visible y aspecto de botón. «Nueva» y «Exportar» deberían verse sin desplegar nada. |
| U16 | medio | Modo Sencillo, longitud | Abrir en 360 px. | La página mide **6.8 mil px (~9 pantallas)**. El cronómetro empieza cerca del px 5980 y no hay atajo para llegar. La cabecera fija ocupa unos 150 px (20 %) y muestra OG/IBU/SRM/ABV, pero no el hervor. Capturas `01-sencillo-360-parte-1…5.png`. | Barra inferior con 4 destinos (Receta · Macerado · pH · Hervor), o al menos anclas. Mientras haya hervor, la cabecera muestra el tiempo restante. |
| U17 | medio | Pestañas Pro en 360 · `bitacora-app.tsx:447-459` | Pasar a Pro en 360 px. | Las 6 pestañas se apilan en 5 filas y ocupan casi toda la primera pantalla: no se ve contenido sin desplazar. Captura `02-pro-360.png`. | Hacer las pestañas desplazables en una fila con etiquetas cortas («Receta», «Agua», «Olla», «Zona», «Planta», «Rescate»), o una barra inferior. |
| U18 | medio | Imprimir hoja · `bitacora-app.tsx:382`; `estampa.css:607+` | Pro → pestaña «Día de olla» → Imprimir hoja. | Solo se imprimen «Corregir un pH medido» y «Cronómetro»: falta la receta (maltas, lúpulos, agua). En Sencillo sí sale todo, pero sin costos ni carbonatación. Captura `14b-impresion-pro-olla-360-recorte.png`. | Usar una vista de impresión propia (hoja de cocción) que no dependa de la pestaña activa. |
| U19 | medio | Importar · `bitacora-app.tsx:215-238` | Importar un JSON con `"formato": "TapHaus-Bitacora-de-Olla-v7"`. | Lo acepta sin aviso («Se importó…»). Tampoco revisa que el formato sea de esta app. Junto con U1, cualquier versión futura puede romper la app. | Revisar `formato` y la versión. Si es de otra versión, migrar o avisar («Archivo de una versión más nueva: puede faltar información»). |
| U20 | medio | Carga y rendimiento · `bitacora-app.tsx:254-263` | Medido: Slow 4G (400 ms RTT, 1.6 Mbps) + CPU ×4. | **5.7 s** hasta poder usarla. El HTML estático solo trae «Bitácora de Olla» (todo se pinta en el cliente). Son 7 chunks JS que suman ~718 KB (~218 KB gzip); `python -m http.server` no comprime. En red buena: FCP de unos 140 ms. Captura `17-antes-de-hidratar-360.png`. | Prerenderizar la receta de ejemplo en HTML y servir con gzip/brotli. Junto con U12, la segunda visita sería instantánea. |
| U21 | bajo | Maltas en Sencillo · `constructor-receta.tsx:423` | 360 px, receta de ejemplo. | Los nombres se cortan («Pale Ale (2-…», «Munich I (Li…», «Caramunic…»), y el detalle que los mostraría solo existe en Pro. Dos maltas del mismo tipo de distinta malteria no se distinguen. Captura `01-sencillo-360-parte-1.png`. | Permitir 2 líneas (`line-clamp-2`) o poner el kg debajo del nombre en móvil. |
| U22 | bajo | Casilla «Escalar insumos» · `constructor-receta.tsx:251-259` | Medir. | El checkbox mide 20×20 px. La etiqueta amplía el área a 304×32, pero sigue por debajo de 44 px de alto. | Usar `min-h-[44px]` en el label o un interruptor grande. |
| U23 | bajo | Detalle de lúpulo (Pro) · `constructor-receta.tsx:634-641` | Lector de pantalla en el campo «Nombre en la receta». | El `<input>` no tiene nombre accesible: `CampoConEtiqueta` usa un `div`, no un `label`. Los `CampoNumero` sí lo tienen por `aria-label`. | Agregar `aria-label` o asociar un `<label htmlFor>`. |
| U24 | bajo | Nueva receta · `bitacora-app.tsx:150-167` | Con «Machete Tropical» activa → Nueva. | «Receta nueva» hereda estilo (American IPA), levadura, zona, temperaturas y tiempo de hervor de la receta activa. Es razonable, pero no es «desde cero», y si el usuario no lo nota se lleva la levadura equivocada. | Explicitarlo («Nueva (basada en Machete Tropical)») u ofrecer «en blanco». |
| U25 | bajo | Costos y tarjetas en 360 · `calculos-planta.tsx` | Pro → CO₂/costos. Sencillo → Sales. | Los campos de pesos se muestran sin separador («32000 $») mientras los resultados sí lo llevan («$274.485»), y el «$» va como sufijo. Hay palabras partidas: «Atenuació n», «Bicarbona to». «Factor del mosto» desalinea la fila. Capturas `13c-costos-360-recorte.png`, `01-sencillo-360-parte-4.png`. | Formatear los campos de dinero con `es-CO` y «$» como prefijo. `hyphens:auto` o etiquetas más cortas en esas tarjetas. |

### Lo que se comprobó y funciona bien
- Ninguna vista desborda en horizontal a 360, 390 ni 768 (Sencillo y las 6 pestañas Pro).
- Los botones −/+ y los botones principales miden 48 px. El contraste del texto secundario es 7.7:1 y el de las notas 6.8:1. El foco del teclado se ve (2 px). La página declara `lang="es"`.
- Coma decimal: `5,8` y `0,35` funcionan. Al tocar un campo se selecciona todo. Si se vacía y se sale, recupera el valor anterior. Los rangos se ajustan al salir.
- El cronómetro sobrevive a la recarga (estado en `localStorage`). La pausa congela el reloj. «Reiniciar», «Borrar» y «Reponer» piden un segundo toque. Exportar genera `lote-…-1495msnm.json` con el formato v1. Un JSON corrupto da un mensaje claro.
- Sin errores de consola en el recorrido normal. Los únicos errores aparecen en U1 y U7.

### Riesgos conocidos que **no** pude reproducir aquí (no están en la tabla)
- Chrome Android no permite `new Notification()` fuera de un service worker (lanza TypeError). `notificar()` lo captura, así que en Android lo más probable es que no haya notificación. Hay que probarlo en un teléfono real.
- Safari iOS borra el `localStorage` de sitios no instalados tras 7 días sin visitarlos. Para recetas guardadas «solo en este navegador», es pérdida de datos.
- `URL.revokeObjectURL` justo después de `click()` (`bitacora-app.tsx:211-212`) a veces rompe la descarga en Safari iOS.
- Con la pantalla bloqueada o la pestaña en segundo plano, Chrome espacia los `setInterval` hasta 1 vez por minuto y puede congelar la página.

---

## 2. Un día de olla real: lo que más estorba y lo que más se valoraría

**Lo que más estorba, por orden:**
1. **No poder confiar en las alarmas del hervor** (U2–U8). Es la función que se usa con las manos ocupadas y hoy falla en los casos más normales: mirar la receta en otra pestaña, cambiar de receta, recargar, añadir un lúpulo a última hora, darle +1 min. Además marca como hechas adiciones que nadie echó. Un cervecero que se quema una vez con esto vuelve al temporizador de cocina.
2. **El pH no se lee en el teléfono** (U9). Medir y corregir pH es el momento más tenso del macerado, y el campo muestra «5.».
3. **Una receta mala lo bloquea todo** (U1) y **«Reponer ejemplos» borra tu versión** (U11). Las dos acaban con la confianza en guardar recetas aquí.
4. **Mucho desplazamiento** (U16, U17): en Sencillo hay 9 pantallas hasta el cronómetro; en Pro, una pantalla entera de pestañas.
5. **Sin señal no abre** (U12). Las plantas y garajes suelen tener mala cobertura.
6. **Los precios en formato colombiano se leen mal** (U10). Los costos pierden sentido sin que nada lo advierta.
7. **El corrector de pH arrastra los kilos de otra receta** (U13), y **la papelera está pegada al campo de kilos** (U14).
8. Jerga sin ayuda en Sencillo: «Empaste» (en la cabecera de tablet), «First Wort», «Whirlpool», «Factor del mosto», «BU:GU», «PPG», «MCU». Un cervecero casero con experiencia los entiende; uno que empieza no. «Arrancó el hervor» y «Mediste y no te dio» están muy bien resueltos.

**Lo que más se valoraría, por orden:**
1. Una **barra del hervor siempre visible** (tiempo restante, próxima adición y un botón grande «Echado») y una alarma a pantalla completa que pide confirmación de cada adición.
2. **Modo «Día de olla»**: una sola pantalla con lo que se necesita en orden (agua de empaste y su temperatura → sales → pH medido/corrección → hervor con adiciones), letra grande y sin edición de receta.
3. Funcionar **sin conexión** y tener **respaldo automático** (exportar todo, o sincronizar).
4. **Deshacer** en vez de pedir confirmaciones, en todo lo destructivo.
5. Campos que entiendan cómo escribe un colombiano («12.500», «5,2») y que se lean a 360 px.

---

## 3. Recomendaciones para la app móvil nativa (Rust)

**Arquitectura**
- Motor de cálculo en Rust (`lib/brewing` portado), con pruebas cruzadas contra los casos de `pruebas/*.test.ts` para garantizar los mismos números que la web.
- Datos en SQLite local con **esquema versionado y migraciones**. Validar y normalizar cada receta al leerla y al importarla (U1, U19): una receta mala se pone en cuarentena, nunca tumba la app.
- Formato de intercambio JSON versionado (`formato`, `version`) e importación de BeerXML/BeerJSON más adelante.

**Navegación (barra inferior de 4 o 5 destinos)**
1. **Recetas**: lista con búsqueda, duplicar, nueva en blanco o desde una plantilla, deshacer al borrar.
2. **Receta**: edición en secciones plegables (maltas, lúpulos, levadura, agua). En Pro, detalles por fila.
3. **Cocción** (el corazón): un asistente paso a paso del día de olla. Calentar el agua (temperatura de empaste) → empastar → medir pH y corregir → lavado → hervor (cronómetro) → whirlpool → enfriar y medir OG/Brix. Cada paso registra lo medido en una **bitácora del lote** (qué se midió, cuándo, qué se corrigió).
4. **Planta**: CO₂, refractómetro, costos, zona y altitud.
5. **Rescate y sustituciones**.
- Una **barra persistente del hervor** sobre todas las pantallas mientras haya un lote en curso, y que no dependa de qué receta está abierta (U2, U3).

**Qué debe funcionar sin conexión:** todo. Cálculos, catálogos de insumos, zonas y perfiles de agua, recetas, bitácora y cronómetro. La red solo hace falta para sincronizar o respaldar (opcional) y para la IA de sustituciones, si llega a necesitar servidor. En ese caso, hacer que degrade a las tablas locales.

**Alarmas en segundo plano (lo que la web no puede dar)**
- Al arrancar el hervor, **programar de antemano todas las adiciones como notificaciones locales con hora exacta** (Android: `AlarmManager.setExactAndAllowWhileIdle` / `USE_EXACT_ALARM` o un servicio en primer plano con notificación de cronómetro; iOS: `UNUserNotificationCenter` con sonido crítico si se justifica, o Live Activity / Dynamic Island con la cuenta regresiva). Así suenan con la pantalla bloqueada, con la app cerrada y tras reiniciar (U7, U8).
- Notificaciones **con acciones**: «Echado» y «+1 min» desde la pantalla de bloqueo. «+1 min» desplaza solo las alarmas **futuras** (U6).
- Al reprogramar (receta editada en marcha, pausa, ±1 min) se cancelan y se recrean todas las alarmas pendientes (U5).
- Si la app se abre tarde, mostrar **todas** las adiciones atrasadas con su hora; nada se marca como hecho sin confirmación (U4).
- Pantalla siempre encendida opcional mientras se está en «Cocción», vibración fuerte, volumen de alarma independiente del modo silencio (canal de alarma en Android).
- Varios temporizadores a la vez: hervor, reposo del macerado, whirlpool, enfriado. Útil cuando se hacen dos lotes seguidos.

**Interacción en planta**
- Objetivos de 48 dp o más. Teclado numérico con coma, y un parser que acepte «12.500», «5,2» y «5.2» (U10). Los campos de pH siempre a ancho completo (U9).
- Modo «manos sucias»: botones enormes, deslizar para confirmar en lo destructivo, comandos de voz opcionales («echado», «¿cuánto falta?»).
- Tema de alto contraste para exteriores y letra de 20 px o más en la pantalla de cocción.
- Hoja imprimible o PDF de cocción generada aparte de la pantalla actual (U18), para compartirla por WhatsApp.
