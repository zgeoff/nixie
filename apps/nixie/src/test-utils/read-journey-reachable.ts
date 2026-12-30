import { join } from 'node:path';
import { z } from 'zod';

const texts = z.array(z.string());

const messagesSchema = z.strictObject({
  kept: z.string(),
});

const memorySchema = z.strictObject({
  tomatoes: z.string(),
  active: z.string(),
  retired: z.string(),
});

const notesSchema = z.strictObject({
  active: z.string(),
  private: z.string(),
});

const jobSchema = z.strictObject({ name: z.string() });
const tasksSchema = z.strictObject({ open: z.string(), held: z.string(), account: z.string() });

const reachableSchema = z.strictObject({
  messages: messagesSchema,
  memory: memorySchema,
  notes: notesSchema,
  job: jobSchema,
  tasks: tasksSchema,
  sentinels: texts.min(1),
});

type JourneyReachable = z.infer<typeof reachableSchema>;

const REACHABLE_PATH = join(import.meta.dir, 'fixtures', 'imported', 'reachable.json');

// The synthetic history and the texts erased before the move.
export async function readJourneyReachable(): Promise<JourneyReachable> {
  const text = await Bun.file(REACHABLE_PATH).text();

  return reachableSchema.parse(JSON.parse(text));
}
