import type { ConnectionHandlers, LiveConnection } from '@heynixie/http-surface';
import { waitFor } from '@zgeoff/testing';

// A page of the user with the live view, as the web server would hold it.
export interface FakeUserPage {
  readonly connectionID: string;

  // the news it heard, oldest first
  readonly news: unknown[];

  // the bytes of the screen it got
  readonly screen: number[];
  readonly receive: ConnectionHandlers['receive'];
  readonly close: () => void;
  readonly readIsClosed: () => boolean;
}

// Opens the connection, and waits until the page heard who holds the desktop or was closed.
export async function openUserPage(
  watch: LiveConnection,
  value: Pick<FakeUserPage, 'connectionID'>,
): Promise<FakeUserPage> {
  const news: unknown[] = [];
  const screen: number[] = [];

  const state: { isClosed: boolean; handlers: ConnectionHandlers | null } = {
    isClosed: false,
    handlers: null,
  };

  const close = (): void => {
    if (!state.isClosed) {
      state.isClosed = true;
      state.handlers?.closed();
    }
  };

  const handlers = watch.open(value, {
    sessionID: 'laptop',
    send: (data) => {
      if (typeof data === 'string') {
        news.push(JSON.parse(data));
      } else {
        screen.push(...data);
      }

      return !state.isClosed;
    },
    readWaitingBytes: () => 0,
    close,
  });

  state.handlers = handlers;

  await waitFor(() => {
    if (news.length === 0) {
      throw new Error('the page heard nothing yet');
    }
  });

  return {
    connectionID: value.connectionID,
    news,
    screen,
    receive: handlers.receive,
    close,
    readIsClosed: () => state.isClosed,
  };
}
