const BASE_SIZES = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 21, 22];

/** @type {import('tailwindcss').PluginCreator} */
module.exports = function fontScale({ addUtilities }) {
  const utilities = {};
  for (const size of BASE_SIZES) {
    utilities[`.text-\\[${size}px\\]`] = {
      fontSize: `${size + 2}px`,
      lineHeight: '1.4',
    };
  }
  addUtilities(utilities);
};
