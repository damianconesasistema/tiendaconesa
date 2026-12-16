# Rutinas por puesto — borrador en PDF — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un PDF borrador, una hoja A4 por puesto, con la rutina diaria, semanal y mensual de cada puesto de Conesa en Punto.

**Architecture:** El manual se escribe en un HTML con su CSS de impresión y se pasa a PDF con Chrome sin ventana (`--headless --print-to-pdf`). Un chequeo con node confirma que cada botón nombrado existe en `punto.ts`, que cada tema de la Ayuda citado existe en `punto-ayuda.ts` y que no hay datos reales. El HTML y el PDF quedan **fuera del repo** (es público): `C:/Users/damic/CLAUDE/conesa-manual-puestos/`.

**Tech Stack:** HTML + CSS de impresión, Chrome headless, node (chequeo).

**Spec:** `docs/superpowers/specs/2026-12-16-rutinas-por-puesto-design.md`

## Global Constraints

- Una hoja por puesto: Vendedor, Cajero / encargado de sucursal, Depósito, Compras, Gerencia; antes, una hoja con el circuito de una venta.
- Secciones de cada hoja: Al abrir / Durante el día / Al cerrar / Cada semana / Cada mes / Lo que no hace / A quién le pasa cada cosa / Fuera de Punto (renglones en blanco).
- Botones de Punto en negrita, con el nombre exacto de `punto.ts`; cada tarea remite al título del tema de la Ayuda.
- Descuentos en la hoja del cajero: Traslasierra 12/8, Buenos Aires 20/15. Envíos: los arma Buenos Aires, los recibe Córdoba.
- Nada de nombres de empleados o clientes, montos, CUIT. Castellano rioplatense, frases cortas.
- No se toca Punto ni se publica nada (el paso 2, «Mi día» en la Ayuda, va después de las correcciones).

## Review Focus

- Un botón nombrado que no existe o cambió de nombre en Punto → lo frena el chequeo.
- Una hoja que se pasa a dos páginas → el PDF tiene exactamente 6 páginas.
- Tildes y ñ mal en el PDF → se mira cada página.
- Una tarea puesta en el puesto equivocado (el vendedor cobrando) → se revisa contra los permisos de `src/lib/punto-permisos.ts`.
- Datos reales colados → lo frena el chequeo (números tipo CUIT, `$` con montos).

---

### Task 1: Chequeo del manual

**Files:**
- Create: `C:/Users/damic/CLAUDE/conesa-manual-puestos/chequear.mjs`

**Interfaces:**
- Produces: `node chequear.mjs <manual.html>` → sale 0 si todo está bien; si no, lista cada problema y sale 1.

- [ ] **Step 1:** Escribir `chequear.mjs`: toma cada `<b>` del HTML (botones) y lo busca literal en `punto.ts`; toma cada `<cite>` (tema de la Ayuda) y lo busca como `titulo: "…"` en `punto-ayuda.ts`; rechaza `\d{2}-\d{8}-\d`, `\$\s?\d` y la palabra "TODO".
- [ ] **Step 2:** Correrlo sobre un HTML de prueba con `<b>Botón que no existe</b>` y `<cite>Tema inventado</cite>`. Expected: sale 1 y nombra los dos.

### Task 2: Redactar las hojas

**Files:**
- Create: `C:/Users/damic/CLAUDE/conesa-manual-puestos/manual-puestos.html`

**Interfaces:**
- Consumes: el chequeo de la Task 1.

- [ ] **Step 1:** Leer los pasos de todos los temas de `src/lib/punto-ayuda.ts` y repartir cada tarea en el puesto que tiene su permiso.
- [ ] **Step 2:** Escribir el HTML: portada con el circuito vendedor → caja → depósito, y las cinco hojas con las secciones de Global Constraints. `@page { size: A4; margin: 12mm }`, cada hoja con `break-before: page`.
- [ ] **Step 3:** `node chequear.mjs manual-puestos.html`. Expected: sale 0.

### Task 3: PDF y revisión

**Files:**
- Create: `C:/Users/damic/CLAUDE/Manual-de-puestos-Conesa-borrador-2026-12-16.pdf`

- [ ] **Step 1:** `chrome --headless --no-pdf-header-footer --print-to-pdf=<pdf> <html>`.
- [ ] **Step 2:** Contar páginas. Expected: 6.
- [ ] **Step 3:** Mirar cada página (tildes, que nada se corte, que los renglones en blanco tengan lugar para escribir).
- [ ] **Step 4:** Mandar el PDF a Damián.
