import { field } from '@heynixie/kernel';
import { MAX_TEXT_CHANGES } from '@heynixie/text-edit';
import { z } from 'zod';
import {
  LINK_TYPES,
  MAX_REASON_CHARS,
  MAX_TAGS,
  MAX_TAG_CHARS,
  MAX_TARGET_ID_CHARS,
  MAX_TITLE_CHARS,
} from '../constants.ts';
import { noteIDSchema } from '../notes/to-note-id.ts';

// A text of one line, with no line break in it.
export function buildLineField(maxChars: number) {
  return z
    .string()
    .min(1)
    .max(maxChars)
    .regex(/^[^\r\n]+$/u, { error: 'write it on one line' });
}

// Each field's description is the one the model reads in the tool, word for word.
export const noteFields = {
  noteID: noteIDSchema.describe(
    'The ID of the note, as notebook_find or notebook_write shows it, such as nte_4k2p.',
  ),
  title: buildLineField(MAX_TITLE_CHARS).describe(
    'The title, one line of up to 200 characters, such as "Moving flat: options".',
  ),
  tags: z
    .array(buildLineField(MAX_TAG_CHARS))
    .max(MAX_TAGS)
    .describe(
      'Up to 10 tags, each one line of up to 40 characters, such as ["research", "flat"]. Tags that differ only in case count as one.',
    ),
  retireAt: field
    .time()
    .describe(
      'When to retire the note by itself, as a time, such as 2027-04-03T18:00:00+01:00. Pass retireAt or retireOn, not both. notebook_restore brings the note back.',
    ),
  retireOn: z.iso
    .date()
    .describe(
      'The date to retire the note by itself, such as 2027-04-03. It retires as that day begins where {{ owner.name }} is. Pass retireAt or retireOn, not both.',
    ),
  linkType: z
    .enum(LINK_TYPES)
    .describe(
      'How the note relates to what it links to: supersedes, it replaces a note or a memory; disputes, it argues with a note or a memory, and both stand; part-of, it belongs to a longer note; cites, it rests on it; related, anything else, with a reason.',
    ),
  item: z
    .int()
    .min(1)
    .describe(
      'The number of the checklist item that the link starts from, such as 3. Leave it out for a link from the whole note.',
    ),
  linkTarget: field
    .subject()
    .describe(
      'What the link points at, by its ID: a note, a memory, a moment, a message or a tool use, such as mem_7k2p. A retired note takes no new link.',
    ),
  unlinkTarget: z
    .string()
    .min(1)
    .max(MAX_TARGET_ID_CHARS)
    .describe(
      'What the link points at, by its ID as notebook_read or notebook_list_broken_links shows it, such as mem_7k2p. What it points at may be forgotten.',
    ),
  reason: buildLineField(MAX_REASON_CHARS).describe(
    'Why the note relates, one line of up to 200 characters, such as "same landlord". A related link needs one. Leave it out for no reason.',
  ),
  changes: z
    .array(
      z.strictObject({
        find: z.string().min(1).describe('The exact text to replace, as the note holds it.'),
        replace: z.string().describe('The new text, or an empty one to remove what find holds.'),
        all: z
          .boolean()
          .optional()
          .describe(
            'true replaces every match. Leave it out when find matches once, because more than one match is refused.',
          ),
      }),
    )
    .min(1)
    .max(MAX_TEXT_CHANGES)
    .describe(
      'Up to 50 texts to replace, in order, each in the result of the one before, such as [{"find":"Tuesday","replace":"Friday"}].',
    ),
  include: z
    .enum(['current', 'all'])
    .optional()
    .describe('all gives retired notes too. Leave it out for current, which leaves them out.'),
  showPrivate: z
    .boolean()
    .optional()
    .describe("For {{ owner.name }}'s own page. It changes nothing for you."),
} as const;
