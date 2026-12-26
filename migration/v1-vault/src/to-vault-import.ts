import type { StagedStore } from '@heynixie/v1-import/extension';
import type { VaultImport } from '@heynixie/vault/import';
import type { V1Entry, V1EntryRow, V1Group, V1Vault } from './types.ts';

export interface ImportMoment extends Pick<StagedStore, 'actors' | 'eventIDOf'> {
  // the last moment that v1 is known to have run
  readonly headAtMs: number;
  readonly newID: () => string;
}

// v1's vault as the vault takes it. Each entry and each group keeps its v1 ID and its v1 short ID, so
// what an old message names still opens.
export function toVaultImport(vault: V1Vault, moment: ImportMoment): VaultImport {
  return {
    actorID: moment.actors.ownerID,
    atMs: moment.headAtMs,
    newID: moment.newID,
    groups: vault.rows.groups.map((group) => ({
      groupID: group.groupID,
      shortID: group.shortID,
      name: group.name,
      isDefault: group.isDefault,
      added: toAdded(group, moment.actors.ownerID, moment),
    })),
    entries: vault.entries.map((entry) => toImportedEntry(entry, moment)),
    forgotten: vault.rows.entries
      .filter((row) => row.state === 'forgotten')
      .map((row) => toForgotten(row, moment)),
    lock: vault.lock,
    copies: vault.copies,
  };
}

function toAdded(
  row: Pick<V1Group, 'addedAtMs' | 'addedSequence'>,
  actorID: string,
  moment: ImportMoment,
) {
  return {
    atMs: row.addedAtMs ?? moment.headAtMs,
    actorID,
    sourceEventID: row.addedSequence === null ? null : moment.eventIDOf(row.addedSequence),
  };
}

function toImportedEntry(entry: V1Entry, moment: ImportMoment) {
  return {
    ...toKeptFields(entry.row, moment),
    version: entry.row.version,
    label: entry.label,
    username: entry.row.username,
    sites: entry.row.sites,
    pending: pickNotice(entry, moment),
    value: entry.value,
  };
}

function toKeptFields(row: V1EntryRow, moment: ImportMoment) {
  const actorID = row.isSignUp ? moment.actors.assistantID : moment.actors.ownerID;
  const added = toAdded(row, actorID, moment);

  return {
    entryID: row.entryID,
    shortID: row.account,
    groupID: row.groupID,
    isAssistantOwned: row.isAssistantOwned,
    added: { ...added, atMs: row.createdAtMs ?? added.atMs },
  };
}

// v1 said that a sign-up is unfinished a week after it began, unless its settings said otherwise.
const NOTICE_AFTER_MS = 7 * 24 * 60 * 60_000;

function pickNotice(entry: V1Entry, moment: ImportMoment) {
  if (entry.row.state !== 'pending') {
    return null;
  }

  if (entry.row.isNoticed) {
    return { kind: 'given' } as const;
  }

  const startedAtMs = entry.row.createdAtMs ?? entry.row.addedAtMs ?? moment.headAtMs;

  return { kind: 'due', atMs: startedAtMs + NOTICE_AFTER_MS } as const;
}

function toForgotten(row: V1EntryRow, moment: ImportMoment) {
  return { ...toKeptFields(row, moment), kind: row.kind };
}
