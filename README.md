<p align="center"><img src="public/logo.svg" width="96" alt="Logo de Lumista"></p>

<h1 align="center">Lumista</h1>

<p align="center">Editor de fotos gratuito que funciona en el navegador: capas, máscaras, selecciones, retoque, ajustes no destructivos, borrar objetos y archivos PSD.</p>

**Usala gratis: [agustinluconi.github.io/Lumista](https://agustinluconi.github.io/Lumista/)**

Lumista es la segunda app de una suite libre pensada para reemplazar herramientas pagas de diseño, después de [Pixelista](https://github.com/AgustinLuconi/Pixelista). Todo se procesa en tu equipo: las fotos no se suben a ningún servidor, no hace falta crear una cuenta y se puede instalar como app.

## Qué podés hacer

| Herramienta       | Para qué sirve                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Capas**         | 17 modos de fusión, opacidad, grupos, máscaras que se pintan, recorte a la capa de abajo, bloqueo y orden arrastrando. |
| **Selección**     | Rectángulo, elipse, lazo, varita y sujeto con IA. Se suman, restan, intersecan, invierten, agrandan y suavizan.        |
| **Ajustes**       | Luz y color, curvas, niveles, tono y saturación por color, blanco y negro y LUT (.cube). Se cambian cuando quieras.    |
| **Estilos**       | 12 estilos listos con vista previa de tu foto.                                                                         |
| **Filtros**       | Desenfocar, enfocar, reducir ruido, grano y pixelar.                                                                   |
| **Retoque**       | Corrector automático o con origen, tampón de clonar, aclarar, oscurecer, saturar y desaturar.                          |
| **Borrar objeto** | Pintás una persona o una cosa y la IA rellena el fondo.                                                                |
| **Pintar**        | Pincel, borrador, balde y degradados, con cuentagotas.                                                                 |
| **Texto**         | 15 fuentes libres, siempre editable.                                                                                   |
| **Mover**         | Escalar, girar y reflejar capas o lo seleccionado, con imanes. Recortar y enderezar la imagen.                         |
| **Archivos**      | Abre JPG, PNG, WebP, AVIF, SVG y PSD con capas. Exporta JPG, PNG, WebP, PSD y proyecto `.lumista`.                     |

Además: historial, guardado automático en el navegador, varios proyectos, gestos táctiles, atajos de teclado y uso sin conexión una vez instalada.

## Stack

| Parte          | Qué usamos                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Compilación    | [Vite 7](https://vite.dev)                                                                                                                             |
| Interfaz       | [React 19](https://react.dev) + [TypeScript](https://www.typescriptlang.org) en modo estricto, [Tailwind CSS 4](https://tailwindcss.com)               |
| Estado         | [Zustand 5](https://zustand.docs.pmnd.rs)                                                                                                              |
| Lienzo         | Compositor propio (`src/core/`), que redibuja solo la zona que cambió: anda fluido con fotos de 24 megapíxeles                                         |
| IA             | [ONNX Runtime Web](https://onnxruntime.ai) en Web Workers: U²-Net pequeño (Apache-2.0) y [MI-GAN](https://github.com/Picsart-AI-Research/MI-GAN) (MIT) |
| PSD            | [ag-psd](https://github.com/Agamnentzar/ag-psd) (MIT)                                                                                                  |
| App instalable | [vite-plugin-pwa](https://vite-pwa-org.netlify.app)                                                                                                    |
| Calidad        | ESLint, Prettier, [Vitest](https://vitest.dev) y [Playwright](https://playwright.dev) en tamaño compu y celular                                        |

[AGENTS.md](AGENTS.md) explica la estructura del código, las reglas del motor y cómo sumar una herramienta. Los proyectos y la IA pasan por las interfaces de `src/services/`, para poder sumar un backend sin tocar las herramientas.

## Cómo correrla

Hace falta Node 20.19 o más nuevo.

```bash
git clone https://github.com/AgustinLuconi/Lumista.git
cd Lumista
npm install
npm run dev
```

`npm run check` revisa tipos, estilo y pruebas unitarias. `npm run test:e2e` prueba la app en un navegador real (la primera vez, `npx playwright install chromium`).

## Créditos

La foto de las pruebas (`e2e/fixtures/retrato.jpg`) es el retrato oficial de la astronauta Eileen Collins, de la NASA, de dominio público. Las licencias de los modelos de IA están en [public/models/LICENSE.txt](public/models/LICENSE.txt).
