import { defineConfig } from "vitest/config";
import tsConfigPaths from "vite-tsconfig-paths";

// Config separada para testes: sem o servidor do TanStack/Nitro.
export default defineConfig({
  plugins: [tsConfigPaths({ projects: ["./tsconfig.json"] })],
  test: { include: ["src/**/*.test.ts"] },
});
