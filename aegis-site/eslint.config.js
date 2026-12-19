import hooks from "eslint-plugin-react-hooks";
import ts from "typescript-eslint";
export default [
  { ignores: ["dist/**", "node_modules/**", "test-results/**"] },
  {
    files: ["**/*.{js,jsx,ts}"],
    languageOptions: {
      parser: ts.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { "react-hooks": hooks },
    rules: {
      "no-unreachable": "error",
      "no-duplicate-case": "error",
      "no-dupe-keys": "error",
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
];
