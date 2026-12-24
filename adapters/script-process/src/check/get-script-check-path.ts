import { fileURLToPath } from 'node:url';

// The program that reads a script's syntax, which each build of nixie writes beside its bundle.
export function getScriptCheckPath(moduleURL: string = import.meta.url): string {
  const file = moduleURL.endsWith('.ts') ? 'script-check.ts' : 'script-check.js';

  return fileURLToPath(new URL(file, moduleURL));
}
