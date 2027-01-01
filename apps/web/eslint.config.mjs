import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  {
    files: ["site/**", "src/**/*.web.ts", "src/**/*.web.tsx"],
    rules: {
      // Stand-ins keep the shape of what they replace, unused parts included.
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@next/next/no-img-element": "off",
      "react/no-children-prop": "off",
    },
  },
  { ignores: [".next/**", "dist/**", "node_modules/**", "next-env.d.ts", "public/python/**"] },
];

export default config;
