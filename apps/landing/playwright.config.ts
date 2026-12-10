import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    // Host harus cocok dengan BASE_DOMAIN dari .env root (middleware menolak 127.0.0.1).
    baseURL: 'http://localhost:3300',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:3300',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
