import { parseArgs } from 'node:util';

export type CopyArgs =
  | { readonly kind: 'backup'; readonly to: string }
  | { readonly kind: 'restore'; readonly from: string; readonly isConfirmed: boolean }
  | { readonly kind: 'usage' };

// Reads the flags after backup or restore: backup --to <folder>, restore --from <folder> [--yes].
// Any other flag or word, or a folder left out or empty, is a usage mistake.
export function parseCopyArgs(command: 'backup' | 'restore', args: readonly string[]): CopyArgs {
  let flags: ReturnType<typeof parseFlags>;

  try {
    flags = parseFlags(args);
  } catch {
    return { kind: 'usage' };
  }

  if (command === 'backup') {
    return flags.to === undefined || flags.to === '' || flags.from !== undefined || flags.yes
      ? { kind: 'usage' }
      : { kind: 'backup', to: flags.to };
  }

  return flags.from === undefined || flags.from === '' || flags.to !== undefined
    ? { kind: 'usage' }
    : { kind: 'restore', from: flags.from, isConfirmed: flags.yes };
}

const FLAGS = {
  to: { type: 'string' },
  from: { type: 'string' },
  yes: { type: 'boolean' },
} as const;

function parseFlags(args: readonly string[]) {
  const values = parseArgs({ args: [...args], options: FLAGS, strict: true }).values;

  return { to: values.to, from: values.from, yes: values.yes === true };
}
