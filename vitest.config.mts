import { defineConfig } from 'vitest/config';

// Unit tests only cover modules that do not import `vscode` (matching, ranking, history logic).
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    environment: 'node',
  },
});
