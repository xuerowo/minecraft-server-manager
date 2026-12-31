import { defineConfig } from '@playwright/test';
import type { LaunchOptions } from './tests/e2e/launch';

export default defineConfig<LaunchOptions>({
  testDir: 'tests/e2e',
  timeout: 180_000,
  workers: 3,
  fullyParallel: true,
  use: { actionTimeout: 15_000 },
  projects: [
    { name: 'source', use: { executable: null } },
    { name: 'packaged', use: { executable: 'release/win-unpacked/Worldstead.exe' } },
  ],
  reporter: [['list']],
});
