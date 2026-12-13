import { $ } from 'bun';
import { build } from 'vite';

const outDir = process.argv.at(2);

if (outDir === undefined) {
  throw new Error('usage: run-device-preview-build.ts <outdir>');
}

// A release checkout installs without lifecycle scripts, so it may lack Panda's generated helpers.
if (!(await Bun.file('src/styled-system/css/index.js').exists())) {
  await $`bun run codegen`;
}

// Vite chooses the JSX transform from the build process, while React reads the compiled define.
// Both must use production even when a test worker starts this build.
process.env['NODE_ENV'] = 'production';

// Use the web app's PostCSS config and stylesheet, without its routes, public assets or server.
await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir,
    emptyOutDir: false,
    lib: {
      entry: 'src/device/preview.tsx',
      name: 'NixieDevice',
      formats: ['iife'],
      fileName: () => 'screen.js',
      cssFileName: 'screen',
    },
  },
});
