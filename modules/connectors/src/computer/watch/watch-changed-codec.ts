import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const watchChangedCodec = defineRecordCodec(
  'computer.watch_changed',
  z.object({ shortID: z.string(), isWatched: z.boolean() }),
);
