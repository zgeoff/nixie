import { refuse } from '@heynixie/kernel';
import { applyTextEdit } from '@heynixie/text-edit';
import type { EditInput } from '../inputs/edit-input.ts';
import { collectMergedTags } from '../notes/collect-merged-tags.ts';
import type { EditRefusal } from '../refusals/note-refusals.ts';
import type { NoteContent, NoteRow } from '../types.ts';

export interface EditFacts {
  readonly row: Pick<NoteRow, 'version' | 'isRetired' | 'retireAtMs'>;
  readonly content: NoteContent;
  readonly input: Omit<EditInput, 'noteID'>;

  // undefined keeps the date, and null clears it
  readonly retireAtMs: number | null | undefined;
  readonly maxChars: number;
  readonly nowMs: number;
}

export type EditedContent =
  | { readonly kind: 'edited'; readonly content: NoteContent }
  | { readonly kind: 'refused'; readonly refusal: EditRefusal };

// The content that an edit leaves, or the first reason it can't.
export function pickEditedContent(facts: EditFacts): EditedContent {
  const input = facts.input;
  const row = facts.row;

  const current: NoteContent = {
    ...facts.content,

    // The row holds the date that still counts, because a note that retired has none.
    retire: row.retireAtMs === null ? null : facts.content.retire,
  };

  const hasAppend = input.append !== undefined;
  const hasTextEdit = input.body !== undefined || input.changes !== undefined || hasAppend;

  const hasFieldEdit =
    input.title !== undefined ||
    input.tags !== undefined ||
    input.isPrivate !== undefined ||
    facts.retireAtMs !== undefined;

  if (!hasTextEdit && !hasFieldEdit) {
    return refuse({ kind: 'unchanged' });
  }

  if (input.body !== undefined && (input.changes !== undefined || hasAppend)) {
    return refuse({ kind: 'body-and-changes' });
  }

  const isAppendAlone = hasAppend && input.changes === undefined && !hasFieldEdit;

  if (input.version === undefined && !isAppendAlone) {
    return refuse({ kind: 'version-required' });
  }

  if (input.version !== undefined && input.version !== row.version) {
    return refuse({ kind: 'stale', version: row.version });
  }

  if (hasTextEdit && current.body === null) {
    return refuse({ kind: 'is-checklist' });
  }

  const text = hasTextEdit ? pickEditedText(current.body ?? '', facts) : null;

  if (text?.kind === 'refused') {
    return text;
  }

  if (row.isRetired && typeof facts.retireAtMs === 'number') {
    return refuse({ kind: 'retired' });
  }

  // The fields keep the order of the current content, so the two compare as text.
  const next: NoteContent = {
    ...current,
    title: input.title ?? current.title,
    body: text === null ? current.body : text.text,
    tags: input.tags === undefined ? current.tags : collectMergedTags(input.tags),
    isPrivate: input.isPrivate ?? current.isPrivate,
    retire: pickRetire(current, facts),
  };

  return JSON.stringify(next) === JSON.stringify(current)
    ? refuse({ kind: 'unchanged' })
    : { kind: 'edited', content: next };
}

function pickEditedText(text: string, facts: EditFacts) {
  const input = facts.input;
  const edit = { body: input.body, changes: input.changes, append: input.append };
  const edited = applyTextEdit(text, edit, facts.maxChars);

  if (edited.kind === 'edited') {
    return edited;
  }

  return edited.refusal.kind === 'too-long'
    ? refuse({ kind: 'too-long', maxChars: facts.maxChars })
    : refuse(edited.refusal);
}

function pickRetire(current: NoteContent, facts: EditFacts): NoteContent['retire'] {
  const atMs = facts.retireAtMs;

  if (atMs === undefined || atMs === current.retire?.atMs) {
    return current.retire;
  }

  return atMs === null ? null : { atMs, setAtMs: facts.nowMs };
}
