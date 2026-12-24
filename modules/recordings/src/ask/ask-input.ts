import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { MOST_QUESTION_CHARS, MOST_RECORDING_BYTES } from '../constants.ts';
import { CLOCK_TIME } from '../range/parse-clock-time.ts';

const clockTime = z.string().regex(CLOCK_TIME, 'write the time as M:SS or H:MM:SS');

export const ASK_INPUT = z.strictObject({
  fileID: field
    .file({ types: ['audio/*'], maxBytes: MOST_RECORDING_BYTES })
    .describe('The ID of the recording, from its marker.'),
  question: z
    .string()
    .trim()
    .min(1)
    .max(MOST_QUESTION_CHARS)
    .describe(
      'What you want to know about the sound, such as what the vocal does in the chorus. Ask one question in each call, and repeat what a follow-up builds on.',
    ),
  from: clockTime
    .exactOptional()
    .describe(
      'Where the listening starts, as M:SS or H:MM:SS, such as 1:10. Leave it out to start at the beginning.',
    ),
  to: clockTime
    .exactOptional()
    .describe(
      'Where the listening ends, after from and inside the recording, such as 2:05. Leave it out to listen to the end.',
    ),
});

export type AskInput = z.output<typeof ASK_INPUT>;
