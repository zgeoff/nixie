import { join } from 'node:path';
import { z } from 'zod';

const texts = z.array(z.string());

const messagesSchema = z.strictObject({
  ownerMessagesKept: z.number(),
  ownerMessagesErased: z.number(),
  kept: z.string(),
});

const memorySchema = z.strictObject({
  pinned: z.string(),
  active: z.string(),
  retired: z.string(),
  forgotten: z.number(),
});

const notesSchema = z.strictObject({
  active: z.string(),
  private: z.string(),
  retired: z.string(),
  forgotten: z.number(),
  links: z.number(),
});

const remindersSchema = z.strictObject({
  pending: texts,
  fired: texts,
  skipped: texts,
  cancelled: texts,
});

const jobSchema = z.strictObject({ name: z.string(), schedule: z.string() });

// The task that v1 kept open, and the one that it held to its only account.
const tasksSchema = z.strictObject({ open: z.string(), held: z.string(), account: z.string() });

const reachableSchema = z.strictObject({
  variant: z.literal('with-schedule-declined'),
  messages: messagesSchema,
  summaries: z.number(),
  memory: memorySchema,
  notes: notesSchema,
  reminders: remindersSchema,
  job: jobSchema,
  tasks: tasksSchema,
  sentinels: texts.min(1),
});

export type V1JourneyReachable = z.infer<typeof reachableSchema>;

const REACHABLE_PATH = join(import.meta.dir, 'fixtures', 'v1-journey', 'reachable.json');

// What the committed v1 source holds that an imported journey must reach, and the texts v1 erased
// before it stopped, which no file of the imported store may hold.
export async function readV1JourneyReachable(): Promise<V1JourneyReachable> {
  const text = await Bun.file(REACHABLE_PATH).text();

  return reachableSchema.parse(JSON.parse(text));
}
