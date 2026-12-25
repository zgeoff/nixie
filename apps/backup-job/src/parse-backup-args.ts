export type BackupArgs =
  | { readonly command: 'run' }
  | { readonly command: 'loop' }
  | { readonly command: 'snapshots' }
  | { readonly command: 'fetch'; readonly to: string; readonly dataSnapshotID: string | null };

// The command line of nixie-backup, or null for one that it doesn't know.
export function parseBackupArgs(argv: readonly string[]): BackupArgs | null {
  const [command, ...rest] = argv;

  if (command === 'run' || command === 'loop' || command === 'snapshots') {
    return rest.length === 0 ? { command } : null;
  }

  if (command !== 'fetch') {
    return null;
  }

  const flags = new Map<string, string>();

  for (let index = 0; index < rest.length; index += 2) {
    const name = rest[index];
    const value = rest[index + 1];

    if (
      (name !== '--to' && name !== '--data-snapshot') ||
      value === undefined ||
      value === '' ||
      value.startsWith('--') ||
      flags.has(name)
    ) {
      return null;
    }

    flags.set(name, value);
  }

  const to = flags.get('--to');

  return to === undefined
    ? null
    : { command, to, dataSnapshotID: flags.get('--data-snapshot') ?? null };
}
