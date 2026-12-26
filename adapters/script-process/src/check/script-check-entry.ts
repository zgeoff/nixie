import { fileURLToPath } from 'node:url';

export const scriptCheckEntry = fileURLToPath(new URL('script-check.ts', import.meta.url));
