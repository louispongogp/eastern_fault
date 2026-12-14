import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');
          if (normalizedId.includes('/node_modules/recharts/')) return 'charts';
          if (normalizedId.includes('/node_modules/leaflet/') || normalizedId.includes('/node_modules/react-leaflet/')) return 'maps';
          if (normalizedId.includes('/node_modules/lucide-react/')) return 'icons';
          if (normalizedId.includes('/node_modules/react-dom/') || normalizedId.includes('/node_modules/react/')) return 'react';
        },
      },
    },
  },
});
