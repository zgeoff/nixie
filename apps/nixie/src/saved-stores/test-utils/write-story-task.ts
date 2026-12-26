import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import type { StoryNixie } from './types.ts';

const createdTask = z.object({ taskID: z.string() });

// Creates a task, and returns its ID.
export async function writeStoryTask(
  nixie: Pick<StoryNixie, 'act'>,
  input: JsonValue,
): Promise<string> {
  const created = await nixie.act('tasks.create', input);

  return createdTask.parse(created).taskID;
}
