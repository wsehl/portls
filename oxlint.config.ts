import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [...cloudflare.ignorePatterns, ".agents/**", ".claude/**"],
  // `pnpm type-check` runs the TypeScript 7 compiler separately.
  options: { typeCheck: false },
  rules: {
    // Effect modules are imported as namespaces from their subpaths (see AGENTS.md).
    "import/no-namespace": "off",
    complexity: ["error", { max: 10, variant: "classic" }],
    "max-statements": ["error", { max: 50 }],
  },
});
