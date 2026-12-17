import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import type { HandoffRecordKind } from './handoff-record-kind';

// The note stays in v1's reminder_versions row, which the hash names, so this record holds no text.
export const reminderTakenCodec = defineRecordCodec(
  'handoff.reminder_taken' satisfies HandoffRecordKind,
  z.object({
    key: z.string(),
    definitionID: z.string(),
    reminderHash: z.string(),
    dueAt: z.iso.datetime(),
  }),
);
