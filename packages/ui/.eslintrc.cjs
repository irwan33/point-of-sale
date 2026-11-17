module.exports = {
  root: true,
  extends: [require.resolve('@pos/config/eslint/react')],
  parserOptions: {
    project: ['./tsconfig.json'],
    tsconfigRootDir: __dirname,
  },
};
