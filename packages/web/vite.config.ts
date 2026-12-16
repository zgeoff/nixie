import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The build is a folder of static files: index.html and hashed assets, which the distribution
// serves on the same origin as the API.
export default defineConfig({
  plugins: [viteReact()],
});
