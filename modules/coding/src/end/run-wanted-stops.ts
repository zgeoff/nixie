import type { WorkerContext } from '@heynixie/kernel';
import { readFollowed } from '../state/read-followed.ts';
import type { CodingScope } from '../types.ts';

// Stops each started session whose stop is still wanted: one that was asked for while its start was
// out, and one that the service didn't answer.
export async function runWantedStops(context: WorkerContext<CodingScope>): Promise<void> {
  const followed = await context.read(readFollowed);

  for (const session of followed) {
    if (session.is_stop_wanted === 1 && session.how === 'started') {
      await context.act(
        'coding.stop',
        { codingID: session.session_id },
        { once: `stop/${session.session_id}/${String(context.atMs)}` },
      );
    }
  }
}
