import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const noteRetiredCodec = defineRecordCodec(
  'notebook.note_retired',
  z.object({ note: z.string() }),
);
