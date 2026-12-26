import type {
  V1LinkRow,
  V1NoteRow,
  V1NotebookRecord,
  V1NotebookSource,
  V1VersionRow,
} from '../types';

interface MockItem {
  readonly text: string;
  readonly section?: string;
  readonly note?: string;
  readonly checked: boolean;
}

interface MockVersion {
  readonly atMs: number;
  readonly isByOwner: boolean;
  readonly isPrivate: boolean;
  readonly title: string;

  // a text, or the items of a checklist
  readonly body: string | readonly MockItem[];
  readonly tags: readonly string[];
  readonly retireAtMs?: number;
}

export interface MockNote {
  readonly noteID: string;
  readonly shortID: string;
  readonly versions: readonly MockVersion[];
  readonly retiredAtMs?: number;

  // The version after which v1 retired the note; after the last version when left out.
  readonly retiredAfterVersion?: number;
  readonly isForgotten?: boolean;
  readonly readAtMs?: number;
  readonly openedAtMs?: number;
}

export interface MockLink {
  readonly fromNoteID: string;
  readonly item?: number;
  readonly to:
    | { readonly note: string }
    | { readonly event: number }
    | { readonly memory: string }
    | { readonly moment: string };
  readonly type: string;
  readonly reason: string | null;
  readonly atMs: number;
}

// Plain v1 notebook data as v1 writes it: a sealed record per version, a retire record and a
// notebook.linked record per link, numbered from firstSequence. A forgotten note keeps its records
// with their keys removed, and loses its links rows.
export function buildV1NotebookSource(
  notes: readonly MockNote[],
  links: readonly MockLink[],
  firstSequence = 1,
): V1NotebookSource {
  const records: V1NotebookRecord[] = [];
  const noteRows: V1NoteRow[] = [];
  const versionRows: V1VersionRow[] = [];
  const linkRows: V1LinkRow[] = [];
  let sequence = firstSequence - 1;

  for (const note of notes) {
    const isForgotten = note.isForgotten === true;

    for (const [index, version] of note.versions.entries()) {
      sequence += 1;

      versionRows.push({
        note_id: note.noteID,
        version: index + 1,
        seq: sequence,
        model: 'claude-orchard',
      });

      records.push({
        sequence,
        recorded_at: version.atMs,
        kind: index === 0 ? 'notebook.note_written' : 'notebook.note_edited',
        content_source: version.isByOwner ? 'owner' : null,
        payload: JSON.stringify({
          note: note.noteID,
          ...(index === 0 ? { shortID: note.shortID } : {}),
          version: index + 1,
          writer: 'assistant',
          chars: version.body.length,
          isPrivate: version.isPrivate,
          ...(version.retireAtMs === undefined ? {} : { retireAt: version.retireAtMs }),
        }),
        sealed: isForgotten
          ? { kind: 'forgotten' }
          : {
              kind: 'open',
              fields: {
                title: version.title,
                body:
                  typeof version.body === 'string'
                    ? version.body
                    : version.body.map((item) => ({ ...item })),
                tags: [...version.tags],
              },
            },
      });

      if (
        note.retiredAtMs !== undefined &&
        index + 1 === (note.retiredAfterVersion ?? note.versions.length)
      ) {
        sequence += 1;

        records.push({
          sequence,
          recorded_at: note.retiredAtMs,
          kind: 'notebook.note_retired',
          content_source: null,
          payload: JSON.stringify({ note: note.noteID }),
          sealed: { kind: 'unsealed' },
        });
      }
    }

    noteRows.push({
      note_id: note.noteID,
      short_id: note.shortID,
      state: isForgotten ? 'forgotten' : 'active',
      version: note.versions.length,
      text_seq: versionRows.findLast((row) => row.note_id === note.noteID)?.seq ?? 0,
      is_private: note.versions.at(-1)?.isPrivate === true && !isForgotten ? 1 : 0,
      read_at: note.readAtMs ?? null,
      owner_opened_at: note.openedAtMs ?? null,
      retired_at: note.retiredAtMs ?? null,
      retire_at: note.versions.at(-1)?.retireAtMs ?? null,
    });
  }

  const forgottenIDs = new Set(
    notes.filter((note) => note.isForgotten === true).map((note) => note.noteID),
  );

  for (const link of links) {
    sequence += 1;

    const isForgotten = forgottenIDs.has(link.fromNoteID);
    const [targetKind, targetID] = pickLinkTarget(link.to);
    const to = { [targetKind]: targetID };

    records.push({
      sequence,
      recorded_at: link.atMs,
      kind: 'notebook.linked',
      content_source: null,
      payload: JSON.stringify({
        from: link.fromNoteID,
        ...(link.item === undefined ? {} : { item: link.item }),
        to,
        type: link.type,
      }),
      sealed: pickLinkSealed(link.reason, isForgotten),
    });

    if (!isForgotten) {
      linkRows.push({
        from_note_id: link.fromNoteID,
        from_item: link.item ?? 0,
        target_kind: targetKind,
        target_id: targetID,
        type: link.type,
        reason_seq: sequence,
        created_at: link.atMs,
      });
    }
  }

  return {
    notes: noteRows,
    versions: versionRows,
    links: linkRows,
    records,
    headSequence: sequence,
  };
}

function pickLinkTarget(to: MockLink['to']): [string, string] {
  if ('note' in to) {
    return ['note', to.note];
  }

  if ('event' in to) {
    return ['event', String(to.event)];
  }

  return 'memory' in to ? ['memory', to.memory] : ['moment', to.moment];
}

function pickLinkSealed(reason: string | null, isForgotten: boolean): V1NotebookRecord['sealed'] {
  if (reason === null) {
    return { kind: 'unsealed' };
  }

  return isForgotten ? { kind: 'forgotten' } : { kind: 'open', fields: { reason } };
}
