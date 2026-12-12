# Cambios masivos: Lista 2 a todos (también en dólares) y markup de Lista Mayorista

Fecha: 12/12/2026. Cambio chico. Aprobado por Damián ("Sí, armalas").

## Para qué

Damián, 12/12/2026:

- "la lista mayorista no se le puede setear un markup debreria tener para ponerlo"
- "tambien necesito que se pueda cambiar lista 2 de forma masiva, un porcentaje
  y que tome todos los articulos del sismtea."
- "lo de la lista 2 sube un procentaje x por la lista 1 eso si se tendria que
  hacer masivo, digamos tiene que tener la oportunidad de poder hacerlo"

## Cómo está hoy

- Artículos → Cambios masivos ya tiene "Markup Lista 2: % sobre la Lista 1"
  (Lista 2 = Lista 1 × (1 + %), la Lista 1 no se toca). Sin tildar ni filtrar
  toma todos. Pero **saltea los artículos con costo en dólares**: la página
  ("tiene el costo en dólares: cambialo en la ficha") y el servidor
  (`aplicarCambiosExcel` en `src/lib/punto-articulos.ts`) los frenan.
- El % mayorista se pone de a uno en la ficha ("Se ofrece por mayor"). El que
  no tiene uno propio usa 12 % (`MAYOR_BASE` en `punto.ts`). En Cambios
  masivos no está.

## Qué se hace

1. **Markup Lista 2 también en dólares.** Un artículo en dólares guarda la
   Lista 1 y la 2 en pesos con el dólar del import (`dolarRef`); la página
   las sube o baja en la misma proporción con el dólar de hoy. El markup de la
   Lista 2 se calcula sobre la Lista 1 guardada (misma base), así que queda
   bien. El freno sigue para todo lo demás (un Excel trae las listas con el
   dólar de hoy y no se pueden poner tal cual).
   - Página: el modo `l2` deja de saltear los de dólares.
   - Servidor: regla nueva sin base en `src/lib/punto-cambios-excel.ts`: un
     artículo en dólares se frena si el cambio toca algo de precio, salvo que
     venga de Cambios masivos (`origen: "masivo"`) y lo único de precio sea la
     Lista 2.
   - Los combos siguen afuera (su precio sale de las piezas).
2. **"Markup Lista Mayorista: % sobre el costo"** en Cambios masivos, grupo
   Precio. Le pone a cada artículo su % mayorista (`mayor.pct`); el "desde"
   que ya tenga queda, y si no tenía, 1. La cuenta no cambia:
   costo × (1 + % mayorista) × (1 + % de Lista 2 del artículo).
   - Va de 0 a 400 % (lo mismo que la ficha).
   - La revisión muestra "Hoy" y "Queda": el % (o "12 % general" si no tenía
     uno propio) y el precio de la Lista Mayorista.
   - Saltea combos y artículos sin costo.
   - Funciona con los de dólares (el % es sobre el costo de hoy).
   - En Actividad y se puede deshacer, como los demás. La foto del deshacer
     pasa a `x: 3` con el `mayor`; las fotos de antes (`x` 1 o 2) no lo
     tocan al deshacer.

## No objetivos

- Cambiar el 12 % general (los artículos nuevos siguen con 12 % hasta que les
  pongan el suyo).
- Subir solo la Lista 2 un % sobre lo que está hoy.
- Que el Excel de cambios toque el mayorista.

## Restricciones

- V.0.12.96 (si al publicar ya está tomada por el envío a Córdoba, la
  siguiente libre).
- No se aplica ningún precio: los cambios los aplica Damián.
- Ayuda de Punto actualizada si nombra los modos.
