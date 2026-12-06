import { boundedText, propertyCount } from '@heynixie/tools/definition';
import { z } from 'zod';
import { linkTypes } from '../types';

// one line: no line break
export const oneLinePattern = String.raw`^[^\r\n]+$`;

export const titleInput = boundedText({ minLength: 1, maxLength: 200 })
  .regex(new RegExp(oneLinePattern, 'u'))
  .describe('The title, one line of up to 200 characters, such as "Moving flat: options".');

export const tagsInput = z
  .array(boundedText({ minLength: 1, maxLength: 40 }).regex(new RegExp(oneLinePattern, 'u')))
  .max(10)
  .describe(
    'Up to 10 tags, each one line of up to 40 characters, such as ["research", ' +
      '"flat"]. Tags that differ only in case count as one.',
  );

export const noteIDInput = boundedText({ minLength: 1, maxLength: 64 }).describe(
  'The ID of the note, as notebook.find or notebook.write shows it, such as k3v9q2m7xa.',
);

export const linkTypeInput = z
  .enum([...linkTypes])
  .describe(
    'How the note relates to the target: supersedes, it replaces a note or a memory ' +
      'item; disputes, it argues with a note or a memory item, and both stand; part-of, ' +
      'it belongs to a longer note; cites, it rests on a note, a memory item, a moment ' +
      'or an event; related, anything else, with a reason.',
  );

export const linkTargetInput = propertyCount(
  z.strictObject({
    note: noteIDInput.exactOptional().describe("Another note's ID, such as k3v9q2m7xa."),
    memory: boundedText({ minLength: 1, maxLength: 64 })
      .exactOptional()
      .describe("A memory item's itemID, as memory.recall shows it, such as p8d2w6r4ne."),
    moment: boundedText({ minLength: 1, maxLength: 64 })
      .exactOptional()
      .describe("A moment's momentID, as moment.find shows it, such as m5t7c3j9qa."),
    event: boundedText({ minLength: 1, maxLength: 15 })
      .exactOptional()
      .describe(
        'The eventID of a record in this conversation, as log.read shows it, such as 4182.',
      ),
  }),
  { min: 1, max: 1 },
).describe(
  'What the link points at, with exactly one of note, memory, moment or event, such ' +
    'as { "memory": "p8d2w6r4ne" }.',
);

export const refusalOutput = {
  refused: z.string().exactOptional().describe('the code of the refusal'),
  message: z.string().exactOptional(),
};

export const ownerData = 'owner_data';
export const untrusted = 'untrusted';
