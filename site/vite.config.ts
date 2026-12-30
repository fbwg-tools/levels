import { defineConfig } from 'vitest/config';

// Vite only reads its config from a default export
export default defineConfig({
    root: import.meta.dirname,
    // Relative, because GitHub Pages serves the site from /levels/
    base: './',
    build: {
        outDir: '../dist',
        emptyOutDir: true,
    },
});
