import next from "eslint-config-next/core-web-vitals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/.next/**", "**/.open-next/**", "**/.wrangler/**", "**/worker-configuration.d.ts", "**/cloudflare-env.d.ts", "**/next-env.d.ts",
      // Imports build output, so its types differ before and after a build.
      "apps/web/worker.ts"],
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    extends: [next],
    settings: { next: { rootDir: "apps/web" } },
  },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    // `{ secret, ...rest }` is how a field is left out of a reply.
    rules: { "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }] },
  },
  {
    // SQL belongs in repositories and platform code, never in routes or services.
    files: ["apps/api/src/modules/**/{routes,service}.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: ["drizzle-orm", "drizzle-orm/*"] }] },
  },
);
