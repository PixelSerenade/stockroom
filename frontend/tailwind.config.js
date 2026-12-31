/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#18252d',
        paper: '#f5f7f8',
        blue: { 700: '#1859d1', 800: '#1548a8' },
        lime: '#d3f36b',
      },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      boxShadow: { lift: '0 16px 40px rgba(24, 37, 45, .08)' },
    },
  },
  plugins: [],
};
