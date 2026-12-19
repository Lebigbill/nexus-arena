import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#05060d',
        panel: '#0b0e1c',
        cyan: { neon: '#00f0ff' },
        magenta: { neon: '#ff2bd6' },
        acid: '#b6ff00',
        danger: '#ff3355',
      },
      fontFamily: {
        display: ['var(--font-orbitron)', 'sans-serif'],
        body: ['var(--font-rajdhani)', 'sans-serif'],
      },
      boxShadow: {
        neon: '0 0 12px rgba(0,240,255,.6), inset 0 0 12px rgba(0,240,255,.15)',
        'neon-m': '0 0 12px rgba(255,43,214,.6), inset 0 0 12px rgba(255,43,214,.15)',
      },
      keyframes: {
        flicker: { '0%,19%,21%,23%,25%,54%,56%,100%': { opacity: '1' }, '20%,24%,55%': { opacity: '.4' } },
        scan: { '0%': { transform: 'translateY(-100%)' }, '100%': { transform: 'translateY(100vh)' } },
        rise: { '0%': { opacity: '0', transform: 'translateY(12px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        slam: {
          '0%': { opacity: '0', transform: 'scale(2.2)', filter: 'blur(6px)' },
          '18%': { opacity: '1', transform: 'scale(.94)', filter: 'blur(0)' },
          '28%': { transform: 'scale(1)' },
          '80%': { opacity: '1', transform: 'scale(1)' },
          '100%': { opacity: '0', transform: 'scale(1.06) translateY(-8px)' },
        },
      },
      animation: {
        flicker: 'flicker 4s linear infinite',
        scan: 'scan 6s linear infinite',
        rise: 'rise .5s ease-out both',
        slam: 'slam 2.2s cubic-bezier(.2,.8,.2,1) both',
      },
    },
  },
  plugins: [],
};
export default config;
