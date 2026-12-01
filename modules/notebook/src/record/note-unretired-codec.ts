import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const noteUnretiredCodec = defineRecordCodec(
  'notebook.note_unretired',
  z.object({ note: z.string() }),
);
