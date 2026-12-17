import type { Description } from '@heynixie/kernel';
import type { WriteNoteInput } from '../../inputs/note-id-input.ts';
import { listTagFields } from './list-tag-fields.ts';

// A card shows the owner what a held call would do. The owner reads a private note as missing, so
// a private note's title, body and tags stay off the card, as they stay out of every other answer.
export function describeWrite(input: WriteNoteInput): Description {
  if (input.isPrivate === true) {
    return { sentence: 'Write a private note', fields: [], approveLabel: 'Write note' };
  }

  return {
    sentence: 'Write a note',
    fields: [
      { label: 'Title', value: input.title },
      { label: 'Text', value: input.body },
      ...listTagFields(input.tags ?? []),
    ],
    approveLabel: 'Write note',
  };
}
