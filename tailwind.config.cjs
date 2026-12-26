/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        "off-white": "#FFFBF2",
        "ink-black": "#3C3129",
        "soft-yellow": "#9E968E",
      },
      zIndex: {
        99: "99",
      },
      fontFamily: {
        karena: ["var(--font-karena)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};