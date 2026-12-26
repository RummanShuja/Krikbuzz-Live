/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#0B6B4F',
          dark: '#08513C',
          deep: '#063B2C',
          soft: '#E6F4EF',
          bright: '#12A178',
        },
        canvas: 'rgb(var(--bg-canvas) / <alpha-value>)',
        surface: 'rgb(var(--bg-surface) / <alpha-value>)',
        subtle: 'rgb(var(--bg-subtle) / <alpha-value>)',
        line: 'rgb(var(--border-line) / <alpha-value>)',
        ink: {
          DEFAULT: 'rgb(var(--text-primary) / <alpha-value>)',
          secondary: 'rgb(var(--text-secondary) / <alpha-value>)',
          muted: 'rgb(var(--text-muted) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        score: ['Barlow Condensed', 'Plus Jakarta Sans', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        elevated: 'var(--shadow-elevated)',
      },
      keyframes: {
        popIn: {
          '0%': { opacity: '0', transform: 'scale(0.72)' },
          '65%': { opacity: '1', transform: 'scale(1.06)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        slideDown: {
          '0%': { opacity: '0', transform: 'translateY(-6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        pulseBar: {
          '0%, 100%': { transform: 'scaleY(0.4)' },
          '50%': { transform: 'scaleY(1)' },
        },
      },
      animation: {
        'pop-in': 'popIn 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards',
        'slide-down': 'slideDown 220ms ease-out forwards',
        'eq-1': 'pulseBar 750ms ease-in-out infinite',
        'eq-2': 'pulseBar 750ms ease-in-out 150ms infinite',
        'eq-3': 'pulseBar 750ms ease-in-out 300ms infinite',
      },
    },
  },
  plugins: [],
};
