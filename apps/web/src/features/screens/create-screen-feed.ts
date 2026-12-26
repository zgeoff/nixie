import { PAGE_ERROR_CHARS, screenMessage } from '@heynixie/screen-page';
import type { PageMessage, ScreenMessage } from '@heynixie/screen-page';
import { match } from 'ts-pattern';
import { startConnection } from '../../system/connections/start-connection.ts';
import type { Connection } from '../../system/connections/start-connection.ts';
import type { NixieClient } from '../../system/types.ts';
import type {
  AreaSize,
  DataAnswer,
  PageNotice,
  PageView,
  ScreenFeed,
  ScreenState,
} from './types.ts';

interface OpenRead {
  readonly shownID: string;
  readonly url: string;
  readonly resolve: (answer: DataAnswer) => void;

  // the parts of the body that came so far
  body: string;
}

export interface StartedScreenFeed extends ScreenFeed {
  // Opens the connection, and closes it once the returned function runs.
  readonly start: () => () => void;
}

export interface ScreenFeedOptions {
  readonly onSignedOut: () => void;
}

// How long the page waits before it connects again to a nixie that closed the connection.
const AGAIN_MS = 5000;

export function createScreenFeed(
  nixie: Pick<NixieClient, 'openSocket' | 'startLastingTimer' | 'sessionSignal'>,
  options: ScreenFeedOptions,
): StartedScreenFeed {
  const listeners = new Set<() => void>();
  const noticeListeners = new Set<(notice: PageNotice) => void>();
  const views = new Map<string, PageView>();
  const reads = new Map<string, OpenRead>();

  const sizes: { drawn: AreaSize | null; window: AreaSize | null } = { drawn: null, window: null };
  const current: { state: ScreenState } = { state: { connection: 'connecting', scene: null } };
  const open: { connection: Connection | null } = { connection: null };

  const updateState = (changes: Partial<ScreenState>): void => {
    current.state = { ...current.state, ...changes };

    for (const listener of listeners) {
      listener();
    }
  };

  // Lost while the connection is away. What nixie must know is sent again once it is back.
  const send = (message: PageMessage): void => {
    open.connection?.send(JSON.stringify(message));
  };

  const sendSize = (): void => {
    const size = sizes.drawn ?? sizes.window;

    if (size !== null) {
      send({ kind: 'size', ...size, isDrawn: sizes.drawn !== null });
    }
  };

  const sendViews = (): void => {
    send({ kind: 'views', views: [...views.values()] });
  };

  const sendRead = (readID: string, read: OpenRead): void => {
    read.body = '';

    send({ kind: 'read-data', readID, shownID: read.shownID, url: read.url });
  };

  const handleOpen = (): void => {
    updateState({ connection: 'open' });
    sendSize();
    sendViews();

    for (const [readID, read] of reads) {
      sendRead(readID, read);
    }
  };

  const receivePart = (sent: Extract<ScreenMessage, { readonly kind: 'data' }>): void => {
    const read = reads.get(sent.readID);

    if (read === undefined) {
      return;
    }

    read.body += sent.part;

    if (sent.end !== null) {
      const answer = sent.end.kind === 'whole' ? { ...sent.end, body: read.body } : sent.end;

      reads.delete(sent.readID);
      read.resolve(answer);
    }
  };

  // Branches by hand, because the pattern matcher's types don't end on JSON inside a message.
  const receive = (message: ScreenMessage): void => {
    if (message.kind === 'scene') {
      updateState({ scene: message.scene });
    } else if (message.kind === 'data') {
      receivePart(message);
    } else {
      for (const listener of noticeListeners) {
        listener(message);
      }
    }
  };

  const connect = (): (() => void) => {
    const state = { stopTimer: () => {} };

    const connectAgain = (): void => {
      updateState({ connection: 'connecting' });

      state.stopTimer = nixie.startLastingTimer(() => {
        state.stopTimer = connect();
      }, AGAIN_MS);
    };

    const connection = startConnection(nixie, {
      operation: 'screens.view',
      input: {},
      onChange: (change) => {
        match(change)
          .with({ kind: 'open' }, handleOpen)
          .with({ kind: 'waiting' }, () => {
            updateState({ connection: 'connecting' });
          })
          .with({ kind: 'ended', end: { kind: 'signed-out' } }, options.onSignedOut)

          // a failure may pass, and nobody may be there to load a wall screen again
          .with(
            { kind: 'ended', end: { kind: 'refused', result: { kind: 'failed' } } },
            connectAgain,
          )
          .with({ kind: 'ended', end: { kind: 'refused' } }, () => {
            updateState({ connection: 'refused', scene: null });
          })

          // the page that locks takes this down
          .with({ kind: 'ended', end: { kind: 'locked' } }, () => {})
          .with({ kind: 'ended' }, connectAgain)
          .exhaustive();
      },
      onMessage: (data) => {
        const message = parseMessage(data);

        if (message !== null) {
          receive(message);
        }
      },
    });

    open.connection = connection;

    return () => {
      state.stopTimer();
      connection.close();
    };
  };

  return {
    start: () => {
      const stop = connect();

      return () => {
        stop();

        open.connection = null;
      };
    },
    subscribe: (onChange) => {
      listeners.add(onChange);

      return () => {
        listeners.delete(onChange);
      };
    },
    readState: () => current.state,
    subscribeToNotices: (onNotice) => {
      noticeListeners.add(onNotice);

      return () => {
        noticeListeners.delete(onNotice);
      };
    },
    setDrawnSize: (size) => {
      sizes.drawn = size;

      sendSize();
    },
    setWindowSize: (size) => {
      sizes.window = size;

      if (sizes.drawn === null) {
        sendSize();
      }
    },
    setView: (viewID, view) => {
      if (view === null) {
        views.delete(viewID);
      } else {
        views.set(viewID, { viewID, ...view });
      }

      sendViews();
    },
    reportError: (page, message) => {
      send({
        kind: 'error',
        shownID: page.shownID,
        revision: page.revision,
        message: message.slice(0, PAGE_ERROR_CHARS),
      });
    },
    readData: (shownID, url) =>
      new Promise((resolve) => {
        const readID = crypto.randomUUID();
        const read: OpenRead = { shownID, url, resolve, body: '' };

        reads.set(readID, read);

        sendRead(readID, read);
      }),
  };
}

// Null for a message that this page doesn't know, such as one of a newer nixie.
function parseMessage(data: string | ArrayBuffer): ScreenMessage | null {
  if (typeof data !== 'string') {
    return null;
  }

  const parsed = screenMessage.safeParse(JSON.parse(data));

  return parsed.success ? parsed.data : null;
}
