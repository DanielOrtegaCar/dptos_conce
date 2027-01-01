import { defineConfig } from "vitest/config";

// Rutas relativas: la misma compilación sirve en GitHub Pages o en otra carpeta.
export default defineConfig({
  base: "./",
  test: { include: ["src/**/*.test.ts"] },
});
