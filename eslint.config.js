import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["public/service-worker.js"],
    languageOptions: {
      globals: {
        caches: "readonly",
        fetch: "readonly",
        self: "readonly",
      },
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      globals: {
        btoa: "readonly",
        console: "readonly",
        crypto: "readonly",
      },
    },
  },
  {
    ignores: [".git", ".wrangler", "coverage", "dist", "node_modules"],
  },
);
