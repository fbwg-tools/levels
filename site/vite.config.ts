import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

import { createLevelsPlugins } from './src/publishing/levels-plugin.ts';

// Vite only reads its config from a default export
export default defineConfig({
    root: import.meta.dirname,
    // Relative, because GitHub Pages serves the site from /levels/
    base: './',
    plugins: createLevelsPlugins(join(import.meta.dirname, '..')),
    build: {
        outDir: '../dist',
        emptyOutDir: true,
    },
});
