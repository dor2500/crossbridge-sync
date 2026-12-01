/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        slatebg: '#0F172A',
        panel: '#1E293B',
        accent: '#38BDF8'
      }
    }
  },
  plugins: []
};
