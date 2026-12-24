# Lumista: guía para programar

Editor de fotos (tipo Photoshop) que corre 100 % en el navegador. Interfaz y textos en **español rioplatense** (vos: "Tocá", "Elegí"), claros para alguien que no es técnico.

## Stack

Vite 7, React 19, TypeScript estricto (`noUncheckedIndexedAccess`), Zustand, Tailwind 4 (tema en `src/styles/index.css`), ONNX Runtime Web en workers, ag-psd, Vitest, Playwright, PWA. Sin dependencias nuevas salvo que sean indispensables y con licencia MIT/Apache/BSD.

**No usa Fabric**: los píxeles, máscaras y ajustes necesitan un compositor propio (`src/core/compose.ts`), que dibuja solo la zona que cambió y a la resolución de la pantalla.

## Estructura

```
src/core/     motor, sin React: types.ts (modelo), bitmap.ts, compose.ts, editor.ts, pixel-edit.ts, stroke.ts,
              selection.ts, flood.ts, tree.ts, history.ts, view.ts, text.ts, adjust/ (ajustes)
src/tools/    una carpeta por herramienta (ToolDef: controller + Options). registry.ts es la lista
src/panels/   Capas, propiedades (texto y ajustes), historial
src/files/    abrir, guardar, autoguardado, formato de proyecto
src/layout/   barra superior, herramientas, opciones, lienzo, diálogos, inicio
src/services/ capa de datos e IA detrás de interfaces (hoy local; mañana un backend)
src/lib/ai/, src/workers/   IA y cálculo pesado
e2e/          Playwright (helpers.ts: openApp, tool, drag, pixel, info)
```

## Reglas del motor

- `Doc` y `Layer` son **inmutables**: `editor.commit(etiqueta, { doc, sel, activeId })` guarda un paso. `editor.updateLayer(id, patch, etiqueta, key)`; con `key`, los cambios seguidos de un deslizador quedan en un paso, y `editor.endMerge()` lo cierra al soltar.
- Los píxeles de un `Bitmap` existente se cambian **solo** con `PixelEdit` (`touch(r)` antes de dibujar, `changed(r)` después, `commit(etiqueta)` o `cancel()`), o con `edit.put(r, canvas)`, que respeta la selección. Si no, creá un `Bitmap` nuevo y reemplazá la capa con `commit`.
- `paintTarget()` dice dónde se pinta (capa o máscara) y avisa si no se puede. Coordenadas siempre del documento.
- Pinceles: `createBrushTool` (`src/tools/brush-tool.ts`) + `Stroke` con modo `color`, `erase` o `fill` (contenido propio: clonar, aclarar). `stroke.alpha(r)` da lo pintado como máscara.
- Leer lo que se ve: `renderRegion(layers, r)`; el documento entero: `docPixels(doc, null)`.
- Lo que queda a medio hacer se cierra con `onSettle` (otra acción empieza) y se descarta con `onUndoPending` (deshacer).
- Al cambiar algo provisorio en pantalla: `damage(r | null)`; guías y cursores: `redrawOverlay()`.
- Coordenadas y tamaños de bitmaps: enteros.

## Reglas de interfaz

- Todo tiene que poder hacerse **con el dedo** en un celular de 360 px: blancos de 40 px o más, nada que dependa de teclado o de pasar el mouse. Las opciones van en una tira que se desliza (`src/tools/options.tsx`: OptButton, OptSlider, Chip, Sep, BrushSliders, ColorPick); los hijos llevan `flex-none`.
- Colores: solo los del tema (`src/styles/index.css`). Los grises no llevan tinte, para no engañar al ojo al corregir una foto. El amarillo (`accent`) marca lo activo y la acción principal, con texto `on-accent` encima.
- Deslizadores: clase `range` y `rangeFill(0 a 1)` de `src/ui/range.ts` para la parte llena.
- Retoque tiene tres secciones (Estilos, Ajustes, Filtros): qué se muestra lo decide `useRetouch()` en `src/panels/adjust/sections.ts`, y se cambia con `showSection()`. En la compu son pestañas del panel; en el celular parado, botones de la barra de abajo, donde un panel abierto ocupa el lugar de las herramientas.
- Avisos `uiActions.toast`, esperas `uiActions.busy`, diálogos `uiActions.dialog`. Nada de `alert/confirm/prompt`.
- Errores en español con `UserFacingError` y `userMessage(e)`.
- Descargas solo con `saveFile` (`src/files/save.ts`): también anda dentro de Claude.
- Sin pedidos a otros dominios, salvo Google Fonts. Sin nada de `any` sin justificar.
- Los efectos de React limpian todo lo que agregan (en desarrollo se montan dos veces).
- Lo que tarda más de ~100 ms va en un worker o muestra una espera.

## Comandos

`npm run check` (tipos, lint, formato, unitarios) · `npm run test:e2e` · `npm run build` · `npm run build:claude` (versión para ver dentro de Claude). Con un Chrome propio: `CHROME_PATH=/ruta/chrome npm run test:e2e`.

La interfaz de celular (`phone:`) se usa en pantallas angostas o muy bajas y la de compu (`wide:`) en el resto; `e2e/tamanos.spec.ts` revisa 13 tamaños.

Pruebas opcionales: `TOUR=1` (capturas de cada pantalla), `PERF=1` (fotos grandes) y `MONKEY=1` (uso al azar; `MONKEY_SEED` cambia la corrida).
