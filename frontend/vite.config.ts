import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5001',
        changeOrigin: true,
      },
      '/storage': {
        target: 'http://127.0.0.1:5001',
        changeOrigin: true,
      },
    },
  },
  resolve: {
    dedupe: ['remotion', '@remotion/player', '@remotion/lottie', 'lottie-web', 'react', 'react-dom'],
    alias: {
      remotion: path.resolve(__dirname, 'node_modules/remotion'),
      '@remotion/lottie': path.resolve(__dirname, 'node_modules/@remotion/lottie'),
      'lottie-web': path.resolve(__dirname, 'node_modules/lottie-web'),
      '@remotion/player': path.resolve(__dirname, 'node_modules/@remotion/player'),
      react: path.resolve(__dirname, 'node_modules/react'),
      'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
    },
  },
});
