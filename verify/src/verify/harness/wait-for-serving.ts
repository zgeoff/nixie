import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { readLines } from './read-lines.ts';

const servingLine = /"event":"nixie\.serving","url":"(?<url>[^"]+)"/u;

// Hands on each line that nixie prints until it exits, so a full pipe never blocks nixie. Returns
// where nixie serves once it says so.
export async function waitForServing(
  stdout: ReadableStream<Uint8Array<ArrayBuffer>>,
  onLine: (line: string) => void,
): Promise<string> {
  const lines = readLines(stdout);
  const seen: string[] = [];

  for (;;) {
    const read = await lines.next();

    invariant(read.done !== true, `nixie start ended before it served: ${seen.join('\n')}`);
    onLine(read.value);

    seen.push(read.value);

    const url = servingLine.exec(read.value)?.groups?.['url'];

    if (url !== undefined) {
      ignoreRejection(
        writeLinesOn(lines, onLine),
        'the exit of nixie, which the program waits for, ends its output',
      );

      return url;
    }
  }
}

async function writeLinesOn(
  lines: AsyncIterable<string>,
  onLine: (line: string) => void,
): Promise<void> {
  for await (const line of lines) {
    onLine(line);
  }
}
