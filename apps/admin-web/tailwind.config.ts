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
        accent: 'var(--accent)',
        low: 'var(--low)',
        out: 'var(--out)',
        ok: 'var(--ok)',
      },
      boxShadow: {
        soft: '0 10px 30px -14px rgba(76, 62, 160, 0.22)',
        lift: '0 8px 18px -8px rgba(116, 100, 216, 0.55)',
      },
      fontFamily: {
        sans: ['Inter', 'Arial', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [fontScale],
};

export default config;
