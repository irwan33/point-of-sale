module.exports = {
  root: true,
  extends: [require.resolve('@pos/config/eslint')],
  parserOptions: {
    project: ['./tsconfig.json'],
    tsconfigRootDir: __dirname,
  },
};
