import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 5174,
    // Polling avoids ENOSPC when many watchers already open
    watch: { usePolling: true, interval: 1000 },
  },
  test: {
    environment: 'node',
  },
});
