import { join, resolve } from 'node:path';
import { build } from 'vite';

export const buildGuard = async (
  name: string,
): Promise<{ executable: string; script: string; directory: string }> => {
  const directory = resolve('out', `test-guard-${name}`);
  await build({
    configFile: false,
    logLevel: 'error',
    resolve: { alias: { '@lib': resolve('src/lib'), '@shared': resolve('src/shared') } },
    build: {
      ssr: true,
      outDir: directory,
      rollupOptions: {
        input: {
          guard: resolve('src/guard/index.ts'),
          manager: resolve('tests/helpers/manager.ts'),
          restorer: resolve('tests/helpers/restorer.ts'),
        },
        output: { entryFileNames: '[name].js' },
      },
    },
  });
  return { executable: process.execPath, script: join(directory, 'guard.js'), directory };
};
