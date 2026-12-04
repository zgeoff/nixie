import type { Log, WriteTransaction } from '@heynixie/log/records';

// The name of each vault group, by the short ID that a rule stores
export type VaultGroupNames = ReadonlyMap<string, string>;

export type VaultGroupNameReader = (
  db: Log['writer']['db'] | WriteTransaction,
) => Promise<VaultGroupNames>;

const noNames: VaultGroupNames = new Map();

let reader: VaultGroupNameReader | null = null;

// The server sets the reader at the start of each server, before any part starts. With the vault
// off it sets none, and every rule shows a group by its short ID.
export const vaultGroupNames = {
  set: (next: VaultGroupNameReader | null): void => {
    reader = next;
  },
  read: (db: Log['writer']['db'] | WriteTransaction): Promise<VaultGroupNames> =>
    reader === null ? Promise.resolve(noNames) : reader(db),
};
