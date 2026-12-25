import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('/three/')) return 'three-core';
          if (id.includes('@react-three') || id.includes('three-stdlib')) return 'r3f-vendor';
          if (id.includes('/gsap/') || id.includes('/lenis/')) return 'motion-vendor';
          if (id.includes('/react/') || id.includes('/react-dom/')) return 'react-vendor';
          return undefined;
        },
      },
    },
  },
});
