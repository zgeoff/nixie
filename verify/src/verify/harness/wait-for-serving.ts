import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';

// the closing brace shows that the whole address has arrived
const servingLine = /^\{"event":"nixie\.serving","url":"(?<url>[^"]+)"\}/mu;

// Reads the child's output until nixie prints where it serves, then keeps draining it, so a full
// pipe never blocks nixie.
export async function waitForServing(
  child: Pick<Bun.Subprocess<'ignore' | undefined, 'pipe', 'inherit'>, 'stdout'>,
): Promise<string> {
  const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
  const seen = { text: '' };

  for (;;) {
    const chunk = await reader.read();

    invariant(!chunk.done, `nixie start ended before it served: ${seen.text}`);

    seen.text += chunk.value;

    const url = servingLine.exec(seen.text)?.groups?.['url'];

    if (url !== undefined) {
      ignoreRejection(
        drain(reader),
        'the exit of nixie, which the harness waits for, ends its output',
      );

      return url;
    }
  }
}

interface DrainedReader {
  readonly read: () => Promise<{ readonly done: boolean }>;
}

async function drain(reader: DrainedReader): Promise<void> {
  for (;;) {
    const chunk = await reader.read();

    if (chunk.done) {
      return;
    }
  }
}
