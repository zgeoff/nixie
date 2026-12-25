import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { toTerminalLines } from './to-terminal-lines.ts';

// how much of the end of the log is read: more than the visible lines hold, as lines can be long
const TAIL_BYTES = 64 * 1024;
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

// Reads the lines that the terminal shows from the end of its log. The terminal's account can swap
// the file, so a link, a second name of another account's file and a file that is not a regular one
// show nothing, as a missing log does, and the open never waits on a pipe.
export function makeTerminalTextReader(logPath: string, ownerUID: number): () => Promise<string> {
  return async () => {
    const file = await open(logPath, OPEN_FLAGS).catch(() => null);

    if (file === null) {
      return '';
    }

    try {
      const info = await file.stat();

      if (!info.isFile() || info.uid !== ownerUID) {
        return '';
      }

      const start = Math.max(0, info.size - TAIL_BYTES);
      const buffer = Buffer.alloc(info.size - start);

      const tail = await file.read(buffer, 0, buffer.byteLength, start);

      return toTerminalLines(buffer.toString('utf8', 0, tail.bytesRead));
    } finally {
      await file.close();
    }
  };
}
