/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#05060C',
        gunmetal: '#0D0E15',
        surface: '#131520',
        'surface-elevated': '#1A1D2E',
        'cyber-yellow': '#FCEE09',
        'cyber-cyan': '#00F0FF',
        'cyber-crimson': '#FF003C',
        'cyber-magenta': '#FF2A85',
        'cyber-green': '#00FF9F',
        neon: {
          magenta: '#FF2A85',
          cyan: '#00F0FF',
          yellow: '#FCEE09',
          green: '#00FF9F',
          crimson: '#FF003C',
        },
      },
      fontFamily: {
        display: ['Orbitron', 'Chakra Petch', 'sans-serif'],
        grotesk: ['Space Grotesk', 'Inter', 'sans-serif'],
        hud: ['Chakra Petch', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
