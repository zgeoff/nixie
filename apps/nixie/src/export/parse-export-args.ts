import { parseArgs } from 'node:util';

export type ExportArgs =
  | { readonly kind: 'export'; readonly to: string }
  | { readonly kind: 'usage' };

// Reads the flag after export: export --to <file>. Any other flag or word, or a file left out or
// empty, is a usage mistake.
export function parseExportArgs(args: readonly string[]): ExportArgs {
  try {
    const to = parseArgs({ args: [...args], options: { to: { type: 'string' } } }).values.to;

    return to === undefined || to === '' ? { kind: 'usage' } : { kind: 'export', to };
  } catch {
    return { kind: 'usage' };
  }
}
