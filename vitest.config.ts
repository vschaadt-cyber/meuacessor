import { defineConfig } from "vitest/config";
import tsConfigPaths from "vite-tsconfig-paths";

// Config separada para testes: sem o servidor do TanStack/Nitro.
export default defineConfig({
  plugins: [tsConfigPaths({ projects: ["./tsconfig.json"] })],
  // Os testes com banco apagam usuários: um arquivo por vez.
  test: { include: ["src/**/*.test.ts"], fileParallelism: false },
});
