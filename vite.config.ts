import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
 plugins: [react()], base: '/', envDir: 'local',
 server: { host: '127.0.0.1', port: 4175, strictPort: true },
 preview: { host: '127.0.0.1', port: 4175, strictPort: true, headers: {
 'Content-Security-Policy': "connect-src 'self' http://127.0.0.1:55421 ws://127.0.0.1:55421; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'
 } }
});
