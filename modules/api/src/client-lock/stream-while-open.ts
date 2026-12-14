import type { APIContext } from '../types';
import { watchClientLock } from './watch-client-lock';

interface PrivateStream<Event> {
  readonly identityID: string;
  readonly signal: AbortSignal | undefined;
  readonly open: (signal: AbortSignal) => AsyncGenerator<Event, void, undefined>;
}

export async function* streamWhileOpen<Event>(
  context: APIContext,
  stream: PrivateStream<Event>,
): AsyncGenerator<Event, void, undefined> {
  const locked = new AbortController();

  const signal =
    stream.signal === undefined ? locked.signal : AbortSignal.any([locked.signal, stream.signal]);

  const stop = await watchClientLock(context, stream.identityID, () => {
    locked.abort();
  });

  signal.addEventListener('abort', stop, { once: true });

  try {
    if (signal.aborted) {
      return;
    }

    for await (const event of stream.open(signal)) {
      if (signal.aborted) {
        return;
      }

      yield event;
    }
  } finally {
    signal.removeEventListener('abort', stop);

    stop();
  }
}
