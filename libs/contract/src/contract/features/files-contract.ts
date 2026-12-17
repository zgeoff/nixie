import { z } from 'zod';
import { called } from '../signed-in.ts';

const unavailable = { UNAVAILABLE: { message: 'This nixie runs no feature that sends files' } };

// Ported from v1's files.read. A forgotten file reads as not found, so v1's FILE_FORGOTTEN is gone.
// Both answer UNAVAILABLE when nixie runs no code feature, so a client can hide file actions.
export const filesContract = {
  // The bytes of a file a message refers to. Only image/png, image/jpeg, image/gif and image/webp
  // keep their type; any other file comes as application/octet-stream with its stored name, so a
  // client downloads it and never opens it in nixie's origin.
  read: called
    .errors({
      ...unavailable,
      FILE_NOT_FOUND: { message: 'No file you can read has this ID' },
      FILE_DAMAGED: {
        message: 'The file would not open',
        data: z.object({ reason: z.string() }),
      },
    })
    .input(z.object({ file: z.string().min(1).max(200) }))
    .output(z.file()),

  // Forgets a code run's output, its files and every message that sent one.
  forgetRun: called
    .errors({ ...unavailable, NOT_FOUND: { message: 'No code run has this ID' } })
    .input(z.object({ run: z.string().min(1).max(200) }))
    .output(z.object({ state: z.literal('forgotten') })),
};
