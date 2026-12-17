import type { Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { NoteContent } from '@heynixie/notebook';
import {
  COPIED_FROM_ROLE,
  LINKED_KIND,
  NOTEBOOK_NOTES,
  NOTE_SUBJECT_TYPE,
  parseLinkedPayload,
} from '@heynixie/notebook/import';
import { buildImportRecords } from '@heynixie/versions/import';
import type { ImportedVersion as ImportedItemVersion } from '@heynixie/versions/import';
import type { ImportedLink, ImportedNote, NotebookPlan } from './types';

export interface EventIdentity {
  readonly actors: { readonly ownerID: string; readonly assistantID: string };

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;

  // when the history event of a forgotten v1 record was erased; null when the source kept no time
  readonly erasedAtOf: (sequence: number) => number | null;
  readonly newID: () => string;
}

// The notebook events a live install would have written, in v1's order. Each names the history
// records it was copied from, a first version also the records of its left-out links and skipped
// versions, so forgetting the note erases them all. A forgotten note's versions arrive already erased.
export function buildNotebookEvents(plan: NotebookPlan, identity: EventIdentity): ImportRecord[] {
  const built = [
    ...plan.notes.flatMap((note) => buildNoteRecords(note, identity)),
    ...plan.links.map((link) => buildLinkRecord(link, identity)),
  ].toSorted((left, right) => left.order - right.order || left.record.atMs - right.record.atMs);

  return built.map((entry) => entry.record);
}

interface OrderedRecord {
  readonly order: number;
  readonly record: ImportRecord;
}

function buildNoteRecords(note: ImportedNote, identity: EventIdentity): OrderedRecord[] {
  const orders = new Map<string, number>();

  const versions = note.versions.map((version): ImportedItemVersion<NoteContent> => {
    const eventID = identity.newID();

    orders.set(eventID, version.sequence);

    return {
      eventID,
      atMs: version.atMs,
      actorID: pickActorID(version.isByOwner, identity),
      content:
        version.content === null
          ? { kind: 'erased', erasedAtMs: identity.erasedAtOf(version.sequence) }
          : { kind: 'present', body: version.content },
      references: [
        buildCopiedFrom(version.sequence, identity),
        ...(version === note.versions[0]
          ? [...note.excludedLinkSequences, ...note.skippedVersionSequences].map((sequence) =>
              buildCopiedFrom(sequence, identity),
            )
          : []),
      ],
    };
  });

  const [first, ...rest] = versions;

  if (first === undefined) {
    throw new Error(`the notebook importer planned note ${note.noteID} with no version`);
  }

  const retirement = note.retirement;
  const retiredEventID = identity.newID();

  if (retirement !== null) {
    orders.set(retiredEventID, retirement.sequence);
  }

  const built = buildImportRecords(NOTEBOOK_NOTES, {
    itemID: note.noteID,
    shortID: note.shortID,
    firstVersion: note.versions[0]?.version ?? 1,
    versions: [first, ...rest],
    flags: [],
    retired:
      retirement === null
        ? null
        : {
            eventID: retiredEventID,
            atMs: retirement.atMs,
            actorID: pickActorID(retirement.isByOwner, identity),
          },
  });

  if (built.kind === 'invalid') {
    throw new Error(
      `the notebook importer built a note version the notebook refuses: ${built.detail}`,
    );
  }

  return built.records.map((record) => ({
    order: orders.get(record.eventID) ?? Number.MAX_SAFE_INTEGER,
    record,
  }));
}

function pickActorID(isByOwner: boolean, identity: EventIdentity): string {
  return isByOwner ? identity.actors.ownerID : identity.actors.assistantID;
}

function buildCopiedFrom(sequence: number, identity: EventIdentity): Reference {
  return { role: COPIED_FROM_ROLE, target: { type: 'event', id: identity.eventIDOf(sequence) } };
}

function buildLinkRecord(link: ImportedLink, identity: EventIdentity): OrderedRecord {
  const targets: Reference[] =
    link.to.kind === 'note'
      ? [{ role: 'copies', target: { type: NOTE_SUBJECT_TYPE, id: link.to.noteID } }]
      : [
          { role: 'cites', target: { type: 'event', id: identity.eventIDOf(link.to.sequence) } },
          ...(link.to.noteID === null
            ? []
            : [{ role: 'copies', target: { type: NOTE_SUBJECT_TYPE, id: link.to.noteID } }]),
        ];

  const to =
    link.to.kind === 'note'
      ? { kind: 'note', noteID: link.to.noteID }
      : { kind: 'event', eventID: identity.eventIDOf(link.to.sequence) };

  const payload = { to, type: link.type, reason: link.reason };

  if (!link.isForgotten && parseLinkedPayload(payload) === null) {
    throw new Error(
      `the notebook importer built a link the notebook refuses, from note ${link.fromNoteID}`,
    );
  }

  const sequence = link.sequence;

  return {
    order: sequence ?? Number.MAX_SAFE_INTEGER,
    record: {
      eventID: identity.newID(),
      atMs: link.atMs,
      actorID: pickActorID(link.isByOwner, identity),
      kind: LINKED_KIND,
      subject: { type: NOTE_SUBJECT_TYPE, id: link.fromNoteID },
      references: sequence === null ? targets : [...targets, buildCopiedFrom(sequence, identity)],
      content: link.isForgotten
        ? { kind: 'erased', erasedAtMs: sequence === null ? null : identity.erasedAtOf(sequence) }
        : { kind: 'present', payload },
    },
  };
}
