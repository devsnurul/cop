import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export default defineConfig({
  resolve: { alias: { "@cop/contracts": at("../../packages/contracts/src/index.ts"), zod: at("./node_modules/zod") } },
  test: { include: ["test/**/*.test.ts"] },
});
