import type { NoteContent } from '@heynixie/notebook/import';
import { z } from 'zod';

const sealedItem = z.object({
  text: z.string(),
  section: z.string().optional(),
  note: z.string().optional(),
  checked: z.boolean(),
});

// v1 seals a text as a string and a checklist as its items.
const sealedNote = z.object({
  title: z.string().refine((title) => title.trim() !== ''),
  body: z.union([z.string(), z.array(sealedItem)]),
  tags: z.array(z.string().min(1)),
});

const retireAt = z.int().optional();

export interface VersionFacts {
  readonly isPrivate: boolean;
  readonly retireAtMs: unknown;
  readonly atMs: number;
}

export type ContentParse =
  | { readonly kind: 'picked'; readonly content: NoteContent }
  | { readonly kind: 'refused'; readonly code: string; readonly detail: string };

// The content of one v1 version, from what v1 sealed and what its record keeps in clear.
export function parseNoteContent(fields: unknown, facts: VersionFacts): ContentParse {
  const sealed = sealedNote.safeParse(fields);
  const retire = retireAt.safeParse(facts.retireAtMs);

  if (!sealed.success || !retire.success) {
    return {
      kind: 'refused',
      code: 'note-version-unreadable',
      detail: 'holds something that is not a title, a text or a checklist, and a list of tags',
    };
  }

  const body = sealed.data.body;

  return {
    kind: 'picked',
    content: {
      title: sealed.data.title,
      body: typeof body === 'string' ? body : null,
      checklist: typeof body === 'string' ? null : body.map((item) => toChecklistItem(item)),
      tags: sealed.data.tags,
      isPrivate: facts.isPrivate,
      retire: retire.data === undefined ? null : { atMs: retire.data, setAtMs: facts.atMs },
    },
  };
}

type ChecklistItem = NonNullable<NoteContent['checklist']>[number];

function toChecklistItem(item: z.infer<typeof sealedItem>): ChecklistItem {
  return {
    text: item.text,
    detail: item.note ?? null,
    section: item.section ?? null,
    isChecked: item.checked,
  };
}
