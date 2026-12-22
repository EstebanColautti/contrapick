import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: process.env.BASE_PATH ?? '/contrapick/',
  plugins: [react()],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['**/*.test.ts'],
          exclude: ['node_modules/**', 'src/ui/**'],
          testTimeout: 20_000, // las de cálculo tardan 1-2 s, y varias veces más con la máquina ocupada
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: ['src/ui/**/*.test.{ts,tsx}'],
          execArgv: ['--no-experimental-webstorage'], // el localStorage de Node tapa el de jsdom
        },
      },
    ],
  },
});
