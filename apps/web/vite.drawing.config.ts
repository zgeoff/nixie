import babel from '@rolldown/plugin-babel';
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The page that draws a preview of a screen: one script and one stylesheet, which nixie sends to the
// sandbox that draws. It has the live screen's own components, and no server.
export default defineConfig({
  plugins: [viteReact(), babel({ presets: [reactCompilerPreset()] })],
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    lib: {
      entry: 'src/drawing.tsx',
      name: 'Drawing',
      formats: ['iife'],
      fileName: () => 'drawing.js',
      cssFileName: 'drawing',
    },
  },
});
