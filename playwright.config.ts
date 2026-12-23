import { defineConfig, devices } from '@playwright/test';

// Pruebas de punta a punta contra el servidor de desarrollo de Vite (las pruebas usan el editor por import dinámico).
// CHROME_PATH permite usar un Chrome ya instalado en vez del que descarga Playwright.
// PW_PORT permite correr varias copias a la vez.
const port = process.env.PW_PORT ?? '5173';
const executablePath = process.env.CHROME_PATH;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}/`,
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 820 } } },
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npx vite --port ${port} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
