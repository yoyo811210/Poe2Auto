import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Strict CSP for the packaged app (loaded from file://). Dev needs inline scripts for HMR, so build only.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: poe2art:; connect-src 'self'";
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: html =>
    html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
};

export default defineConfig({
  // Relative asset URLs so index.html works when Electron loads it from disk.
  base: './',
  plugins: [react(), csp],
  server: { port: 5173, strictPort: false },
});
