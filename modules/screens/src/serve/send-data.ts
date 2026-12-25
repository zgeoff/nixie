import type { ConnectionSocket } from '@heynixie/http-surface';
import type { PageMessage, ScenePage, ScreenMessage } from '@heynixie/screen-page';
import type { ServeParts } from './types.ts';

// A connection is cut off at 1 MiB unread, so each part waits until the page has taken most of those
// before it.
const PART_CHARS = 64 * 1024;

interface DataChannel {
  readonly socket: Pick<ConnectionSocket, 'readWaitingBytes'>;
  readonly send: (message: ScreenMessage) => void;
  readonly signal: AbortSignal;
}

type AskedData = Extract<PageMessage, { readonly kind: 'read-data' }>;

// Answers a page with what nixie last fetched for one of its declared addresses.
export async function sendData(
  parts: Pick<ServeParts, 'clock' | 'screens'>,
  channel: DataChannel,
  asked: AskedData,
  page: ScenePage | null,
): Promise<void> {
  const refuse = (code: 'NOT_DECLARED' | 'NOT_READY' | 'REFUSED' | 'FAILED'): void => {
    channel.send({
      kind: 'data',
      readID: asked.readID,
      part: '',
      end: { kind: 'refused', code },
    });
  };

  if (page === null || !page.sources.includes(asked.url)) {
    refuse('NOT_DECLARED');

    return;
  }

  const reply = parts.screens.data.read(asked.shownID, asked.url);

  if (reply?.kind !== 'whole') {
    const code = reply === null ? 'NOT_READY' : reply.code;

    refuse(code);

    return;
  }

  for (let start = 0; start === 0 || start < reply.body.length; start += PART_CHARS) {
    const isLast = start + PART_CHARS >= reply.body.length;

    await waitForRoom(parts, channel);

    if (channel.signal.aborted) {
      return;
    }

    channel.send({
      kind: 'data',
      readID: asked.readID,
      part: reply.body.slice(start, start + PART_CHARS),
      end: isLast
        ? {
            kind: 'whole',
            status: reply.status,
            type: reply.type,
            fetchedAt: new Date(reply.fetchedAtMs).toISOString(),
          }
        : null,
    });
  }
}

const MAX_WAITING_BYTES = 256 * 1024;
const POLL_MS = 50;

async function waitForRoom(
  parts: Pick<ServeParts, 'clock'>,
  channel: Pick<DataChannel, 'signal' | 'socket'>,
): Promise<void> {
  while (!channel.signal.aborted && channel.socket.readWaitingBytes() > MAX_WAITING_BYTES) {
    try {
      await parts.clock.sleep(POLL_MS, channel.signal);
    } catch {
      return;
    }
  }
}
