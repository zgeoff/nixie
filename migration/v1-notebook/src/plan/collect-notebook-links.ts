import type {
  Excluded,
  ImportedLink,
  ImportedLinkTarget,
  Refusal,
  V1LinkRow,
  V1NotebookRecord,
  V1NotebookSource,
} from '../types';
import { parseRecordPayload } from './parse-record-payload';

export interface CollectedLinks {
  readonly links: ImportedLink[];
  readonly refusals: Refusal[];
  readonly excluded: Excluded[];

  // the notebook.linked records of left-out, superseded and unlinked links, by the note they start
  // at, which forgetting that note erases
  readonly excludedByNote: ReadonlyMap<string, number[]>;

  // records kept by no event but accounted for: superseded and ended links, and their unlinks
  readonly explained: readonly number[];
}

const LINK_TYPES: ReadonlySet<string> = new Set([
  'related',
  'cites',
  'part-of',
  'supersedes',
  'disputes',
]);

// A kept link comes from a notebook_links row. A notebook.linked record with no row is a link whose
// note was forgotten, and becomes an erased event; any other is unexplained.
export function collectNotebookLinks(
  source: V1NotebookSource,
  records: ReadonlyMap<number, V1NotebookRecord>,
  forgottenIDs: ReadonlySet<string>,
): CollectedLinks {
  const links: ImportedLink[] = [];
  const refusals: Refusal[] = [];

  const noteIDs = new Set(source.notes.map((note) => note.note_id));

  const context = { source, records, noteIDs, forgottenIDs };

  const excludedByNote = new Map<string, number[]>();
  const reasonUses = new Map<number, number>();

  for (const row of source.links) {
    if (row.reason_seq !== null) {
      reasonUses.set(row.reason_seq, (reasonUses.get(row.reason_seq) ?? 0) + 1);
    }
  }

  for (const [sequence, uses] of reasonUses) {
    if (uses > 1) {
      refusals.push({
        code: 'link-record-reused',
        detail: `${uses} v1 links name record ${sequence} as their notebook.linked record, which only one link can have; the v1 notebook tables disagree with its history, so restore the v1 store from a backup made before that, stop v1 and import again`,
      });
    }
  }

  let excludedRows = 0;

  for (const row of source.links) {
    const label = `v1 link from ${row.from_note_id} to ${row.target_kind} ${row.target_id}`;

    if (row.reason_seq !== null && (reasonUses.get(row.reason_seq) ?? 0) > 1) {
      continue;
    }

    if (row.target_kind === 'moment') {
      const left = pickExcludedLink(row, context);

      if (left.kind === 'refused') {
        refusals.push({ code: left.code, detail: `${label} ${left.detail}` });
        continue;
      }

      excludedRows += 1;

      if (row.reason_seq !== null) {
        excludedByNote.set(row.from_note_id, [
          ...(excludedByNote.get(row.from_note_id) ?? []),
          row.reason_seq,
        ]);
      }

      continue;
    }

    const kept = pickKeptLink(row, context);

    if (kept.kind === 'refused') {
      refusals.push({ code: kept.code, detail: `${label} ${kept.detail}` });
    } else {
      links.push(kept.link);
    }
  }

  const keptSequences = new Set(links.map((link) => link.sequence));

  const ended = collectEndedLinks(source, noteIDs, forgottenIDs);

  for (const [noteID, sequences] of ended.byNote) {
    excludedByNote.set(noteID, [...(excludedByNote.get(noteID) ?? []), ...sequences]);
  }

  for (const record of source.records) {
    const payload = parseRecordPayload(record);
    const from = payload?.['from'];
    const to = parseRecordTarget(payload?.['to']);
    const type = payload?.['type'];

    if (
      record.kind !== 'notebook.linked' ||
      keptSequences.has(record.sequence) ||
      typeof from !== 'string' ||
      !forgottenIDs.has(from) ||
      to === undefined ||
      typeof type !== 'string' ||
      !LINK_TYPES.has(type) ||
      record.sealed.kind === 'open'
    ) {
      continue;
    }

    const item = payload?.['item'];

    links.push({
      fromNoteID: from,
      item: typeof item === 'number' ? item : null,
      to,
      type,
      sequence: record.sequence,
      atMs: record.recorded_at,
      isByOwner: record.content_source === 'owner',
      reason: null,
      isForgotten: true,
      isReasonLost: false,
    });
  }

  const excluded =
    excludedRows === 0
      ? []
      : [
          {
            table: 'notebook_links',
            rows: excludedRows,
            reason: 'links to v1 moments, which this release does not import',
          },
        ];

  return {
    links: links.toSorted((left, right) => left.atMs - right.atMs),
    refusals,
    excluded,
    excludedByNote,
    explained: [...ended.explained, ...collectForgottenMomentLinks(source, forgottenIDs)],
  };
}

interface LinkContext {
  readonly source: V1NotebookSource;
  readonly records: ReadonlyMap<number, V1NotebookRecord>;
  readonly noteIDs: ReadonlySet<string>;
  readonly forgottenIDs: ReadonlySet<string>;
}

type LeftOutLink =
  | { readonly kind: 'left-out' }
  | { readonly kind: 'refused'; readonly code: string; readonly detail: string };

// A link to a v1 moment is left out, but its record must be its own, because forgetting
// the note erases it.
function pickExcludedLink(row: V1LinkRow, context: LinkContext): LeftOutLink {
  if (!context.noteIDs.has(row.from_note_id) || context.forgottenIDs.has(row.from_note_id)) {
    return {
      kind: 'refused',
      code: 'link-note-missing',
      detail:
        'starts at a note that is missing or forgotten in v1; restore the v1 store from a backup made before that, stop v1 and import again',
    };
  }

  const record = row.reason_seq === null ? undefined : context.records.get(row.reason_seq);

  if (row.reason_seq !== null && !isLinkRecordOf(record, row)) {
    return {
      kind: 'refused',
      code: 'link-record-mismatch',
      detail: `names record ${row.reason_seq}, which is not its notebook.linked record; restore the v1 store from a backup made before that, stop v1 and import again`,
    };
  }

  return { kind: 'left-out' };
}

// A notebook.linked record holds the link's note, target and type; all three must match the row.
function isLinkRecordOf(record: V1NotebookRecord | undefined, row: V1LinkRow): boolean {
  const payload = parseRecordPayload(record);
  const to: unknown = payload?.['to'];

  return (
    record?.kind === 'notebook.linked' &&
    payload?.['from'] === row.from_note_id &&
    payload['type'] === row.type &&
    (payload['item'] ?? 0) === row.from_item &&
    typeof to === 'object' &&
    to !== null &&
    Object.keys(to).length === 1 &&
    Object.entries(to).at(0)?.[0] === row.target_kind &&
    Object.entries(to).at(0)?.[1] === row.target_id
  );
}

type KeptLink =
  | { readonly kind: 'kept'; readonly link: ImportedLink }
  | { readonly kind: 'refused'; readonly code: string; readonly detail: string };

function pickKeptLink(row: V1LinkRow, context: LinkContext): KeptLink {
  if (!context.noteIDs.has(row.from_note_id) || context.forgottenIDs.has(row.from_note_id)) {
    return {
      kind: 'refused',
      code: 'link-note-missing',
      detail:
        'starts at a note that is missing or forgotten in v1; restore the v1 store from a backup made before that, stop v1 and import again',
    };
  }

  const to = pickLinkTarget(row, context);

  if (to === undefined) {
    return {
      kind: 'refused',
      code: 'link-target-missing',
      detail:
        'points at a note or record that is missing in v1; restore the v1 store from a backup made before that, stop v1 and import again',
    };
  }

  if (!LINK_TYPES.has(row.type)) {
    return {
      kind: 'refused',
      code: 'link-type-unsupported',
      detail: `has the type ${row.type}, which this release does not know; restore the v1 store from a backup made before that, stop v1 and import again`,
    };
  }

  const record = row.reason_seq === null ? undefined : context.records.get(row.reason_seq);

  if (row.reason_seq !== null && !isLinkRecordOf(record, row)) {
    return {
      kind: 'refused',
      code: 'link-record-mismatch',
      detail: `names record ${row.reason_seq}, which is not its notebook.linked record; restore the v1 store from a backup made before that, stop v1 and import again`,
    };
  }

  const isReasonLost = record?.sealed.kind === 'lost';
  const reason = isReasonLost ? null : pickReason(record);

  if (reason === undefined) {
    return {
      kind: 'refused',
      code: 'link-reason-lost',
      detail:
        'has a reason v1 can no longer read although the link is kept; remove the link in v1, stop it and import again',
    };
  }

  return {
    kind: 'kept',
    link: {
      fromNoteID: row.from_note_id,
      item: row.from_item === 0 ? null : row.from_item,
      to,
      type: row.type,
      sequence: record?.sequence ?? null,
      atMs: row.created_at,
      isByOwner: record?.content_source === 'owner',
      reason,
      isForgotten: false,
      isReasonLost,
    },
  };
}

function pickLinkTarget(row: V1LinkRow, context: LinkContext): ImportedLinkTarget | undefined {
  if (row.target_kind === 'note') {
    return context.noteIDs.has(row.target_id) ? { kind: 'note', noteID: row.target_id } : undefined;
  }

  if (row.target_kind === 'memory') {
    return { kind: 'memory', itemID: row.target_id };
  }

  const sequence = Number(row.target_id);

  if (
    row.target_kind !== 'event' ||
    !/^[1-9][0-9]*$/u.test(row.target_id) ||
    sequence > context.source.headSequence
  ) {
    return undefined;
  }

  return { kind: 'record', sequence };
}

// undefined when the record sealed a reason that can no longer be read.
function pickReason(record: V1NotebookRecord | undefined): string | null | undefined {
  if (
    record === undefined ||
    record.sealed.kind === 'unsealed' ||
    record.sealed.kind === 'unchecked'
  ) {
    return null;
  }

  if (record.sealed.kind !== 'open') {
    return undefined;
  }

  const fields: unknown = record.sealed.fields;

  const reason =
    typeof fields === 'object' && fields !== null && 'reason' in fields ? fields.reason : null;

  return typeof reason === 'string' && reason.trim() !== '' ? reason : null;
}

interface EndedLinks {
  readonly byNote: ReadonlyMap<string, number[]>;
  readonly explained: readonly number[];
}

// notebook.linked records that no links row names: one a later link of the same note, target and
// type replaced, or one a later notebook.unlinked record of exactly { from, to, type } ended. Both
// stay as copies of their note. Any other stays unexplained and refuses the import.
function collectEndedLinks(
  source: V1NotebookSource,
  noteIDs: ReadonlySet<string>,
  forgottenIDs: ReadonlySet<string>,
): EndedLinks {
  const named = new Set(source.links.map((row) => row.reason_seq));

  const unlinks = source.records.filter(
    (record) => record.kind === 'notebook.unlinked' && parseLinkKey(record) !== undefined,
  );

  const byNote = new Map<string, number[]>();

  const explained: number[] = [];

  for (const record of source.records) {
    const key = parseLinkKey(record);

    if (
      record.kind !== 'notebook.linked' ||
      named.has(record.sequence) ||
      key === undefined ||
      !noteIDs.has(key.from) ||
      forgottenIDs.has(key.from)
    ) {
      continue;
    }

    // A later link of the same key replaced it: the kept row names a newer record.
    const isReplaced = source.links.some(
      (row) =>
        isLinkRecordOf(record, row) &&
        (row.reason_seq === null || record.sequence < row.reason_seq),
    );

    const unlink = unlinks.find(
      (candidate) =>
        candidate.sequence > record.sequence && parseLinkKey(candidate)?.text === key.text,
    );

    if (isReplaced || unlink !== undefined) {
      byNote.set(key.from, [...(byNote.get(key.from) ?? []), record.sequence]);
      explained.push(record.sequence);
    }
  }

  for (const record of unlinks) {
    const key = parseLinkKey(record);

    if (key !== undefined && noteIDs.has(key.from)) {
      explained.push(record.sequence);
    }
  }

  return { byNote, explained };
}

// The note, item, target and type a link record names, when its payload is v1's { from, item?, to,
// type } with a one-key target. v1 leaves item out for a link from the whole note.
const LINK_RECORD_KEYS: ReadonlySet<string> = new Set(['from', 'item', 'to', 'type']);

function parseLinkKey(
  record: V1NotebookRecord,
): { readonly from: string; readonly targetKind: string; readonly text: string } | undefined {
  const payload = parseRecordPayload(record);
  const from = payload?.['from'];
  const to: unknown = payload?.['to'];
  const type = payload?.['type'];
  const item: unknown = payload?.['item'];

  if (
    payload === undefined ||
    !Object.keys(payload).every((key) => LINK_RECORD_KEYS.has(key)) ||
    (item !== undefined && !(typeof item === 'number' && Number.isInteger(item) && item > 0)) ||
    typeof from !== 'string' ||
    typeof type !== 'string' ||
    typeof to !== 'object' ||
    to === null
  ) {
    return undefined;
  }

  const [targetKind, ...others] = Object.keys(to);

  if (targetKind === undefined || others.length > 0) {
    return undefined;
  }

  return { from, targetKind, text: JSON.stringify([from, item ?? 0, to, type]) };
}

// The target that a record without a row names, for a link of a forgotten note.
function parseRecordTarget(value: unknown): ImportedLinkTarget | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  if ('note' in value && typeof value.note === 'string') {
    return { kind: 'note', noteID: value.note };
  }

  if ('memory' in value && typeof value.memory === 'string') {
    return { kind: 'memory', itemID: value.memory };
  }

  if ('event' in value && typeof value.event === 'string' && /^[1-9][0-9]*$/u.test(value.event)) {
    return { kind: 'record', sequence: Number(value.event) };
  }

  return undefined;
}

// The records of a forgotten note's links to v1 moments. They hold no reason any more, and nothing
// of them is imported.
function collectForgottenMomentLinks(
  source: V1NotebookSource,
  forgottenIDs: ReadonlySet<string>,
): number[] {
  return source.records.flatMap((record) => {
    const key = record.kind === 'notebook.linked' ? parseLinkKey(record) : undefined;

    return key !== undefined &&
      key.targetKind === 'moment' &&
      forgottenIDs.has(key.from) &&
      record.sealed.kind !== 'open'
      ? [record.sequence]
      : [];
  });
}
