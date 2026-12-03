import type { JsonSchema } from '@heynixie/tools/definition';
import { linkTypes } from '../types';

// one line: no line break
export const oneLinePattern = String.raw`^[^\r\n]+$`;

export const titleInput: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 200,
  pattern: oneLinePattern,
  description: 'The title, one line of up to 200 characters, such as "Moving flat: options".',
};

export const tagsInput: JsonSchema = {
  type: 'array',
  maxItems: 10,
  items: { type: 'string', minLength: 1, maxLength: 40, pattern: oneLinePattern },
  description:
    'Up to 10 tags, each one line of up to 40 characters, such as ["research", "flat"]. Tags ' +
    'that differ only in case count as one.',
};

export const noteIDInput: JsonSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 64,
  description:
    'The ID of the note, as notebook.find or notebook.write shows it, such as k3v9q2m7xa.',
};

export const linkTypeInput: JsonSchema = {
  type: 'string',
  enum: [...linkTypes],
  description:
    'How the note relates to the target: supersedes, it replaces a note or a memory item; ' +
    'disputes, it argues with a note or a memory item, and both stand; part-of, it belongs to ' +
    'a longer note; cites, it rests on a note, a memory item, a moment or an event; related, ' +
    'anything else, with a reason.',
};

export const linkTargetInput: JsonSchema = {
  type: 'object',
  properties: {
    note: { ...noteIDInput, description: "Another note's ID, such as k3v9q2m7xa." },
    memory: {
      type: 'string',
      minLength: 1,
      maxLength: 64,
      description: "A memory item's itemID, as memory.recall shows it, such as p8d2w6r4ne.",
    },
    moment: {
      type: 'string',
      minLength: 1,
      maxLength: 64,
      description: "A moment's momentID, as moment.find shows it, such as m5t7c3j9qa.",
    },
    event: {
      type: 'string',
      minLength: 1,
      maxLength: 15,
      description:
        'The eventID of a record in this conversation, as log.read shows it, such as 4182.',
    },
  },
  minProperties: 1,
  maxProperties: 1,
  additionalProperties: false,
  description:
    'What the link points at, with exactly one of note, memory, moment or event, such as ' +
    '{ "memory": "p8d2w6r4ne" }.',
};

export const refusalOutput = {
  refused: { type: 'string', description: 'the code of the refusal' },
  message: { type: 'string' },
};

export const ownerData = 'owner_data';
export const untrusted = 'untrusted';
