module.exports = {
  root: true,
  extends: ['next/core-web-vitals', require.resolve('@pos/config/eslint/react')],
  parserOptions: {
    project: ['./tsconfig.json'],
    tsconfigRootDir: __dirname,
  },
  rules: {
    '@next/next/no-img-element': 'off',
  },
};
