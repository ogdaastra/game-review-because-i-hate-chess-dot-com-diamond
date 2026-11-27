import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Uses subpath base when building for GitHub Pages; root '/' for Vercel, Cloudflare, Netlify, and Firebase.
const base =
  process.env.GITHUB_PAGES === 'true'
    ? '/game-review-because-i-hate-chess-dot-com-diamond/'
    : '/';

export default defineConfig({
  base,
  plugins: [react()],
});
