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
    await line.fetch(`${line.url}/${name}`, {
      method: 'DELETE',
      secret: line.secret,
      signal: AbortSignal.any([line.signal, limit.signal]),
    });
  } catch {
    // The file is already on its way out.
  } finally {
    settled.abort();
  }
}
