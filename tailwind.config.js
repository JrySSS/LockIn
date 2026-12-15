/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: 'rgb(var(--bg-canvas-rgb) / <alpha-value>)',
        card: 'rgb(var(--bg-surface-rgb) / <alpha-value>)',
        elevated: 'rgb(var(--bg-elevated-rgb) / <alpha-value>)',
        focus: 'rgb(var(--cta-bg-rgb) / <alpha-value>)',
        buffering: '#D9A441',
        alarm: '#EF4444',
      },
    },
  },
  plugins: [],
}
