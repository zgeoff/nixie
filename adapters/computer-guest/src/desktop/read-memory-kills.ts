import { parseMemoryEvents } from '@heynixie/sandbox';
import { readOptionalText } from '@zgeoff/std';

// How many processes the kernel has stopped for memory, by the first of the files that counts them.
// Nothing counts as none, so no act is refused for a kernel that keeps no count.
export async function readMemoryKills(paths: readonly string[]): Promise<number> {
  for (const path of paths) {
    const text = await readOptionalText(path);

    const read = parseMemoryEvents(text ?? '');

    if (read.kind === 'count') {
      return read.kills;
    }
  }

  return 0;
}
