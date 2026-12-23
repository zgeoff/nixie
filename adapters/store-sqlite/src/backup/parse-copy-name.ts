export interface CopyName {
  // How many migrations the copied store had run.
  readonly ran: number;

  // Which copy of a store with that many it is, from 1.
  readonly taken: number;
}

// Reads the name of an upgrade copy's folder, <store>.schema-<ran> or <store>.schema-<ran>-<taken>.
// null for any other name, such as a copy cut short.
export function parseCopyName(storeName: string, name: string): CopyName | null {
  const prefix = `${storeName}.schema-`;

  const parts = name.startsWith(prefix)
    ? /^(?<ran>\d+)(?:-(?<taken>\d+))?$/u.exec(name.slice(prefix.length))
    : null;

  return parts === null
    ? null
    : { ran: Number(parts.groups?.['ran']), taken: Number(parts.groups?.['taken'] ?? '1') };
}
