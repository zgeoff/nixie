import { z } from 'zod';
import { MAX_ID_LENGTH, MAX_READ_VERSIONS } from '../constants.ts';

const wantedVersion = z.strictObject({
  itemID: z.string().min(1).max(MAX_ID_LENGTH),
  version: z.int().min(1),
});

export const readVersionsInput = z.strictObject({
  versions: z
    .array(wantedVersion)
    .min(1)
    .max(MAX_READ_VERSIONS, { error: `set versions to at most ${MAX_READ_VERSIONS} versions` })
    .describe('The versions to read, each by its item.'),
  threadID: z.string().min(1).max(MAX_ID_LENGTH).describe('The thread that was shown them.'),
  untilMs: z.int().min(0).describe('When the turn that was shown them ended.'),
});

export type ReadVersionsInput = z.infer<typeof readVersionsInput>;
