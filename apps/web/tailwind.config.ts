import type { Config } from 'tailwindcss';

const fontScale = require('../../packages/config/tailwind/font-scale.cjs');

const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
    '../../packages/ui/src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        canvas: 'var(--canvas)',
        surface: 'var(--surface)',
        soft: 'var(--soft)',
        ink: 'var(--text)',
        muted: 'var(--muted)',
        faint: 'var(--faint)',
        line: 'var(--line)',
        action: 'var(--action)',
        hover: 'var(--hover)',
        low: 'var(--low)',
        out: 'var(--out)',
        ok: 'var(--ok)',
      },
      fontFamily: {
        sans: ['Inter', 'Arial', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [fontScale],
};

export default config;
