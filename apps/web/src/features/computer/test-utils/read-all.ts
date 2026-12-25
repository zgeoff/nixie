import { makeScreenReader } from '../make-screen-reader.ts';

interface AllRead {
  readonly events: readonly unknown[];
  readonly replies: readonly number[][];
}

// Gives a new reader the bytes, a piece of the size at a time.
export function readAll(size: number, bytes: readonly number[]): AllRead {
  const reader = makeScreenReader();
  const events: unknown[] = [];
  const replies: number[][] = [];

  for (let from = 0; from < bytes.length; from += size) {
    const read = reader.push(new Uint8Array(bytes.slice(from, from + size)));

    events.push(...read.events);

    for (const reply of read.replies) {
      replies.push([...reply]);
    }
  }

  return { events, replies };
}
