import { DELETE_LIMIT_MS } from '../constants.ts';
import type { GeminiLine } from '../types.ts';

// Deletes the uploaded file. One that stays goes by itself after 48 hours, so a failure changes nothing
// for whoever asked. It has a time of its own, because the question's may be over.
export async function removeRecording(line: GeminiLine, name: string): Promise<void> {
  const settled = new AbortController();
  const limit = new AbortController();

  const waitForLimit = async () => {
    await line.clock.sleep(DELETE_LIMIT_MS, settled.signal);

    limit.abort();
  };

  void waitForLimit();

  try {
    const url = `${line.url}/${name}`;

    const reply = await line.fetch(url, {
      method: 'DELETE',
      secret: line.sealRemoval(url),
      signal: AbortSignal.any([line.signal, limit.signal]),
    });

    await reply.body?.cancel();

    if (!reply.ok && reply.status !== 404) {
      line.noteRemovalFailed();
    }
  } catch {
    line.noteRemovalFailed();
  } finally {
    settled.abort();
  }
}
