import type { ConversionSession } from '@heynixie/v1-import/extension';
import type { TaskStory } from '../types';
import { formatStory } from './format-story';

// Opens the transcript of a task with what it heard in v1, without waking it. Returns why a text didn't
// arrive, or null when each did.
export async function writeStory(
  session: ConversionSession,
  taskID: string,
  story: TaskStory,
): Promise<string | null> {
  for (const text of formatStory(story)) {
    const posted = await session.act('owner', 'tasks.post', { to: taskID, text, wake: false });

    if (posted.kind !== 'done') {
      return JSON.stringify(posted);
    }
  }

  return null;
}
