import type { Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { buildTimerReferences, buildTimerSetDraft } from '@heynixie/timers';
import {
  ENTRY_KINDS,
  ENTRY_SUBJECT_TYPE,
  GROUP_KINDS,
  GROUP_SUBJECT_TYPE,
  VAULT_FEATURE_NAME,
} from '../constants.ts';
import type { ImportedEntry, ImportedForgotten, ImportedGroup, VaultImport } from './types.ts';

// The events that a running vault writes for its groups and its entries. The refs name the one secret
// of each entry, in the order of the entries.
export function buildVaultRecords(
  given: Omit<VaultImport, 'copies' | 'lock'>,
  refs: readonly string[],
): readonly ImportRecord[] {
  return [
    ...given.groups.map((group) => buildGroupAdded(group, given.newID())),
    ...given.groups
      .filter((group) => group.isDefault)
      .map((group) => ({
        eventID: given.newID(),
        atMs: given.atMs,
        actorID: given.actorID,
        kind: GROUP_KINDS.defaultSet,
        subject: { type: GROUP_SUBJECT_TYPE, id: group.groupID },
        content: { kind: 'present', payload: { name: group.name } } as const,
      })),
    ...given.forgotten.map((entry) => buildForgotten(entry, given.newID())),
    ...given.entries.flatMap((entry, index) => buildEntryRecords(entry, refs[index], given)),
  ];
}

function buildGroupAdded(group: ImportedGroup, eventID: string): ImportRecord {
  return {
    eventID,
    atMs: group.added.atMs,
    actorID: group.added.actorID,
    kind: GROUP_KINDS.added,
    subject: { type: GROUP_SUBJECT_TYPE, id: group.groupID },
    shortID: group.shortID,
    references: buildCause(group.added.sourceEventID),
    content: { kind: 'present', payload: { name: group.name } },
  };
}

function buildCause(eventID: string | null): readonly Reference[] {
  return eventID === null ? [] : [{ role: 'cause', target: { type: 'event', id: eventID } }];
}

function buildForgotten(entry: ImportedForgotten, eventID: string): ImportRecord {
  return {
    eventID,
    atMs: entry.added.atMs,
    actorID: entry.added.actorID,
    kind: ENTRY_KINDS.added,
    subject: { type: ENTRY_SUBJECT_TYPE, id: entry.entryID },
    shortID: entry.shortID,
    references: buildCause(entry.added.sourceEventID),
    clear: {
      kind: entry.kind,
      groupID: entry.groupID,
      isAssistantOwned: entry.isAssistantOwned,
      isPending: false,
    },
    content: { kind: 'erased', erasedAtMs: null },
  };
}

function buildEntryRecords(
  entry: ImportedEntry,
  ref: string | undefined,
  given: Pick<VaultImport, 'actorID' | 'atMs' | 'newID'>,
): readonly ImportRecord[] {
  const subject = { type: ENTRY_SUBJECT_TYPE, id: entry.entryID };
  const isPending = entry.pending !== null;

  return [
    {
      eventID: given.newID(),
      atMs: entry.added.atMs,
      actorID: entry.added.actorID,
      kind: ENTRY_KINDS.added,
      subject,
      shortID: entry.shortID,
      references: buildCause(entry.added.sourceEventID),
      clear: {
        kind: entry.value.kind === 'locked' ? entry.value.holds : entry.value.kind,
        groupID: entry.groupID,
        isAssistantOwned: entry.isAssistantOwned,
        isPending,
      },
      content: {
        kind: 'present',
        payload: { label: entry.label, username: entry.username, sites: [...entry.sites] },
      },
    },
    {
      eventID: given.newID(),
      atMs: given.atMs,
      actorID: given.actorID,
      kind: ENTRY_KINDS.changed,
      subject,
      clear: {
        groupID: entry.groupID,
        isPending,
        version: entry.version,
        refs: ref === undefined ? [] : [ref],
        nextRef: null,
      },
      content: { kind: 'present', payload: {} },
    },
    ...buildNotice(entry, given),
  ];
}

// The note that a sign-up is unfinished, or the timer that leaves one.
function buildNotice(
  entry: ImportedEntry,
  given: Pick<VaultImport, 'actorID' | 'atMs' | 'newID'>,
): readonly ImportRecord[] {
  if (entry.pending === null) {
    return [];
  }

  const subject = { type: ENTRY_SUBJECT_TYPE, id: entry.entryID };
  const act = { eventID: given.newID(), atMs: given.atMs, actorID: given.actorID };

  if (entry.pending.kind === 'given') {
    return [
      { ...act, kind: ENTRY_KINDS.overdue, subject, content: { kind: 'present', payload: {} } },
    ];
  }

  // The stored key starts with the feature's name, as the timers service writes it.
  const draft = buildTimerSetDraft({
    key: `${VAULT_FEATURE_NAME}/${entry.entryID}`,
    topic: VAULT_FEATURE_NAME,
    dueAtMs: entry.pending.atMs,
    payload: {},
    copies: [subject],
  });

  return [
    {
      ...act,
      kind: draft.kind,
      subject: draft.subject,
      references: [...buildTimerReferences(draft.copies)],
      content: { kind: 'present', payload: draft.payload },
    },
  ];
}
