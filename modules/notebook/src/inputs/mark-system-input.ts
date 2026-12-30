import { z } from 'zod';
import { MAX_MARKED_NOTES } from '../constants.ts';
import { noteFields } from './note-fields.ts';

const versionField = z.int().min(1).describe('The version you read with notebook_read, such as 3.');
const markedNote = z.strictObject({ noteID: noteFields.noteID, version: versionField });

export const markSystemInput = z.strictObject({
  items: z
    .array(markedNote)
    .min(1)
    .max(MAX_MARKED_NOTES)
    .describe('The notes to mark, each with the version you read.'),
  isSystem: z
    .boolean()
    .describe(
      'true lets every agent see them. false makes them agent level again, which only the agent that made a note, or {{ owner.name }}, can do.',
    ),
});

export type MarkSystemInput = z.infer<typeof markSystemInput>;
