import { nextJsConfig } from "@repo/eslint-config/next-js";

export default [
  ...nextJsConfig,
  {
    files: ["app/**/*.{ts,tsx}"],
    languageOptions: {
      parserOptions: {
        babelOptions: { parserOpts: { plugins: ["jsx", "typescript"] } },
      },
    },
    // TypeScript checks globals, types and unused JSX imports with the full project context.
    rules: { "no-undef": "off", "no-unused-vars": "off" },
  },
];
