import type { Reference, SubjectRef } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import {
  COPIED_FROM_ROLE,
  LINKED_KIND,
  LINKS_TO_ROLE,
  NOTEBOOK_NOTES,
  NOTE_READ_KIND,
  NOTE_SUBJECT_TYPE,
  PRIVATE_OPENED_KIND,
  countNoteCharacters,
  linkClearSchema,
  linkPayloadSchema,
} from '@heynixie/notebook/import';
import type { NoteContent } from '@heynixie/notebook/import';
import { buildImportRecords } from '@heynixie/versions/import';
import type { ImportedVersion as ImportedItemVersion } from '@heynixie/versions/import';
import type { ImportedLink, ImportedNote, NotebookPlan } from './types';

export interface EventIdentity {
  readonly actors: { readonly ownerID: string; readonly assistantID: string };

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;

  // when the history event of a forgotten v1 record was erased; null when the source kept no time
  readonly erasedAtOf: (sequence: number) => number | null;

  // what a link points at in v2: the note or memory of the same ID, or for a v1 record the message
  // it became, or else its history record
  readonly subjectOf: (target: ImportedLink['to']) => SubjectRef;
  readonly newID: () => string;
}

// The notebook events a live install would have written, in v1's order. Each names the history
// records it was copied from, a first version also the records of its left-out links and skipped
// versions, so forgetting the note erases them all. A forgotten note's versions arrive already erased.
export function buildNotebookEvents(plan: NotebookPlan, identity: EventIdentity): ImportRecord[] {
  const built = [
    ...plan.notes.flatMap((note) => buildNoteRecords(note, identity)),
    ...plan.notes.flatMap((note) => buildUseRecords(note, identity)),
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

      // v1 names a thread by no ID that v2 knows.
      clear: {
        characters: version.content === null ? null : countNoteCharacters(version.content),
        model: version.model,
        threadID: null,
      },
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

// The last time the assistant read a note, and the last time its owner opened it as a private one.
function buildUseRecords(note: ImportedNote, identity: EventIdentity): OrderedRecord[] {
  const uses = [
    { kind: NOTE_READ_KIND, atMs: note.readAtMs, isByOwner: false },
    { kind: PRIVATE_OPENED_KIND, atMs: note.openedAtMs, isByOwner: true },
  ];

  return uses.flatMap((use) =>
    use.atMs === null
      ? []
      : [
          {
            order: Number.MAX_SAFE_INTEGER,
            record: {
              eventID: identity.newID(),
              atMs: use.atMs,
              actorID: pickActorID(use.isByOwner, identity),
              kind: use.kind,
              subject: { type: NOTE_SUBJECT_TYPE, id: note.noteID },
              references: [],
              clear: { version: note.versions.at(-1)?.version ?? 1 },
              content: { kind: 'present', payload: {} },
            },
          },
        ],
  );
}

function buildLinkRecord(link: ImportedLink, identity: EventIdentity): OrderedRecord {
  const sequence = link.sequence;
  const to = identity.subjectOf(link.to);
  const target: Reference = { role: LINKS_TO_ROLE, target: to };

  // Each parse throws for a link that the notebook's own reader would refuse.
  const clear = linkClearSchema.parse({ item: link.item, to, type: link.type });
  const payload = linkPayloadSchema.parse({ reason: link.reason });

  return {
    order: sequence ?? Number.MAX_SAFE_INTEGER,
    record: {
      eventID: identity.newID(),
      atMs: link.atMs,
      actorID: pickActorID(link.isByOwner, identity),
      kind: LINKED_KIND,
      subject: { type: NOTE_SUBJECT_TYPE, id: link.fromNoteID },
      references: sequence === null ? [target] : [target, buildCopiedFrom(sequence, identity)],
      clear: { ...clear },
      content: link.isForgotten
        ? { kind: 'erased', erasedAtMs: sequence === null ? null : identity.erasedAtOf(sequence) }
        : { kind: 'present', payload },
    },
  };
}
