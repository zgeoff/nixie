import { field } from '@heynixie/kernel';
import { scheduleSchema } from '@heynixie/timers';
import { z } from 'zod';
import { postInput } from '../chat/schema/post-input.ts';

export const SCHEDULE_SUBJECT = 'conversation.schedule';

export const scheduleIDField = field
  .id(SCHEDULE_SUBJECT)
  .min(1)
  .describe('The ID from threads_list_schedules.');

export const whenField = z
  .union([
    z.strictObject({ at: field.time().describe('When the thread opens once, later than now.') }),
    z.strictObject({ schedule: scheduleSchema }),
  ])
  .describe('When to open a fresh thread, as one time or as a repeat.');

export const openingMessageField = postInput.shape.text
  .refine((text) => text.trim() !== '', 'Write the opening message.')
  .describe('The first message in each new thread.');

const agentIDField = z.string().min(1);

export const scheduleAuthor = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('user') }),
  z.strictObject({ kind: z.literal('agent'), agentID: agentIDField }),
]);

export const scheduleContent = z.strictObject({
  agentID: agentIDField,
  author: scheduleAuthor,
  setBy: scheduleAuthor,
  originThreadID: z.string().min(1).nullable(),
  message: openingMessageField,
  when: whenField,
});

export const scheduledOutput = z.strictObject({
  scheduleID: scheduleIDField,
  timing: z.string(),
  next: z.array(field.time()),
});

export const scheduleState = z.enum(['scheduled', 'held', 'opened', 'cancelled']);

export const listedSchedule = scheduleContent.extend({
  scheduleID: scheduleIDField,
  timing: z.string(),
  nextAtMs: field.time().nullable(),
  state: scheduleState,
  reason: z.string().nullable(),
});

export const scheduleRefusal = z.strictObject({
  kind: z.enum([
    'past',
    'unavailable',
    'unknown-author',
    'unknown-schedule',
    'closed',
    'unreadable',
  ]),
  sentence: z.string(),
});
