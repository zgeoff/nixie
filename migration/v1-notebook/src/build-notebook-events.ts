import type { JsonObject, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { COPIED_FROM_ROLE, NOTE_SUBJECT_TYPE, parseNotebookEvent } from '@heynixie/notebook';
import type { ImportedLink, ImportedNote, NotebookPlan } from './types';

export interface EventIdentity {
  readonly actors: { readonly ownerID: string; readonly assistantID: string };

  // the imported history event that holds a v1 record
  readonly eventIDOf: (sequence: number) => string;

  // when the history event of a forgotten v1 record was erased; null when the source kept no time
  readonly erasedAtOf: (sequence: number) => number | null;
  readonly newID: () => string;
}

// The notebook events a live install would have written, dated and ordered as v1 recorded them.
// Each names the history records it was copied from, a first version also its left-out links'
// records, and a link to a note's record names that note, so forgetting the note erases them all. A forgotten note's events arrive already erased.
export function buildNotebookEvents(plan: NotebookPlan, identity: EventIdentity): ImportRecord[] {
  const built = [
    ...plan.notes.flatMap((note) => buildNoteRecords(note, identity)),
    ...plan.links.map((link) => buildLinkRecord(link, identity)),
  ].toSorted((left, right) => left.order - right.order || left.atMs - right.atMs);

  for (const entry of built) {
    if (entry.record.content.kind === 'present') {
      const parsed = parseNotebookEvent(entry.record.kind, entry.record.content.payload);

      if (parsed.kind === 'invalid') {
        throw new Error(
          `the notebook importer built an event the notebook refuses: ${parsed.issue}`,
        );
      }
    }
  }

  return built.map((entry) => entry.record);
}

interface OrderedRecord {
  readonly order: number;
  readonly atMs: number;
  readonly record: ImportRecord;
}

function buildNoteRecords(note: ImportedNote, identity: EventIdentity): OrderedRecord[] {
  const subject = { type: NOTE_SUBJECT_TYPE, id: note.noteID };

  const versions = note.versions.map((version): OrderedRecord => {
    const content = version.content;
    const isFirst = version.version === 1;

    const payload: JsonObject | null =
      content === null
        ? null
        : {
            ...(isFirst
              ? { noteID: note.noteID, shortID: note.shortID }
              : { version: version.version }),
            title: content.title,
            body: content.body,
            tags: [...content.tags],
            isPrivate: content.isPrivate,
          };

    return {
      order: version.sequence,
      atMs: version.atMs,
      record: {
        eventID: identity.newID(),
        atMs: version.atMs,
        actorID: pickActorID(version.isByOwner, identity),
        kind: isFirst ? 'notebook.written' : 'notebook.edited',
        subject,
        references: [
          buildCopiedFrom(version.sequence, identity),
          ...(isFirst
            ? note.excludedLinkSequences.map((sequence) => buildCopiedFrom(sequence, identity))
            : []),
        ],
        open: isFirst ? { version: 1, shortID: note.shortID } : { version: version.version },
        content:
          payload === null
            ? { kind: 'erased', erasedAtMs: identity.erasedAtOf(version.sequence) }
            : { kind: 'present', payload },
      },
    };
  });

  const retirement = note.retirement;

  if (retirement === null) {
    return versions;
  }

  const erasedAtMs = note.versions.map((version) => identity.erasedAtOf(version.sequence)).at(-1);

  return [
    ...versions,
    {
      order: retirement.sequence,
      atMs: retirement.atMs,
      record: {
        eventID: identity.newID(),
        atMs: retirement.atMs,
        actorID: pickActorID(retirement.isByOwner, identity),
        kind: 'notebook.retired',
        subject,
        references: [
          { role: 'cause', target: { type: 'event', id: identity.eventIDOf(retirement.sequence) } },
        ],
        content: note.isForgotten
          ? { kind: 'erased', erasedAtMs: erasedAtMs ?? null }
          : { kind: 'present', payload: {} },
      },
    },
  ];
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

  const sequence = link.sequence;

  return {
    order: sequence ?? Number.MAX_SAFE_INTEGER,
    atMs: link.atMs,
    record: {
      eventID: identity.newID(),
      atMs: link.atMs,
      actorID: pickActorID(link.isByOwner, identity),
      kind: 'notebook.linked',
      subject: { type: NOTE_SUBJECT_TYPE, id: link.fromNoteID },
      references: sequence === null ? targets : [...targets, buildCopiedFrom(sequence, identity)],
      content: link.isForgotten
        ? { kind: 'erased', erasedAtMs: sequence === null ? null : identity.erasedAtOf(sequence) }
        : { kind: 'present', payload: { to, type: link.type, reason: link.reason } },
    },
  };
}
