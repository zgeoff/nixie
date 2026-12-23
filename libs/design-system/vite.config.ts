import pandacss from '@pandacss/dev/postcss';
import { defineConfig } from 'vite';

// Ladle reads this file for the story server and its build. Ladle brings its own React plugin and
// an older Vite, where the React plugin the web client uses fails to serve.
export default defineConfig({
  css: { postcss: { plugins: [pandacss()] } },
});
