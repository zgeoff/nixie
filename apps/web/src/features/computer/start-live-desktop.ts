import type { ResultOf } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { pickActionEnding } from '../../system/act/read-done.ts';
import { startConnection } from '../../system/connections/start-connection.ts';
import type { Connection } from '../../system/connections/start-connection.ts';
import type { ConnectionChange, ConnectionEnd } from '../../system/connections/types.ts';
import { describeUnfinished } from '../../system/errors/describe-request-error.ts';
import type { NixieClient } from '../../system/types.ts';
import type { LiveDesktop, ScreenViewer, StartViewer } from './types.ts';

export interface LiveDesktopOptions {
  readonly target: HTMLElement;
  readonly startViewer: StartViewer;
  readonly mode: 'preview' | 'watch' | 'control';
  readonly onChange: (desktop: LiveDesktop) => void;

  // Somebody copied text on the desktop.
  readonly onCopy: (text: string) => void;
}

export interface LiveDesktopRun {
  readonly paste: (text: string) => void;
  readonly stop: () => void;
}

interface RunState {
  connection: Connection | null;
  viewer: ScreenViewer | null;
  shown: LiveDesktop;

  // What the desktop last said of why the connection is about to end.
  farewell: 'moving' | 'failed' | null;

  // True from the close that says the desktop moves until it shows, so one failed try in between does
  // not stop the page from asking again.
  isAwaitingMove: boolean;
  stopTimer: () => void;
}

export const STARTING: LiveDesktop = {
  status: 'connecting',
  refusal: null,
  holder: 'nobody',
  hasLostHold: false,
  connectionID: null,
};

// How long the page waits before it asks again for a desktop that moves.
export const MOVING_RETRY_MS = 2000;

// Shows the desktop live in the element until it ends or the caller stops it.
export function startLiveDesktop(
  nixie: Pick<NixieClient, 'openSocket' | 'sessionSignal' | 'startLastingTimer' | 'startTimer'>,
  options: LiveDesktopOptions,
): LiveDesktopRun {
  const state: RunState = {
    connection: null,
    viewer: null,
    shown: STARTING,
    farewell: null,
    isAwaitingMove: false,
    stopTimer: () => {},
  };

  const show = (change: Partial<LiveDesktop>): void => {
    const next = { ...state.shown, ...change };
    const hasLostHold = state.shown.holder === 'here' && next.holder !== 'here';

    state.shown = {
      ...next,
      hasLostHold: hasLostHold || (next.hasLostHold && next.holder !== 'here'),
    };

    options.onChange(state.shown);
  };

  const leaveScreen = (change: Partial<LiveDesktop>): void => {
    state.viewer?.stop();
    state.viewer = null;

    show({ ...change, holder: 'nobody', connectionID: null });
  };

  const handleBroken = (): void => {
    state.connection?.close();
    leaveScreen({ status: 'failed' });
  };

  const startScreen = (connectionID: string | null): void => {
    state.viewer?.stop();
    state.farewell = null;

    state.viewer = options.startViewer(options.target, {
      send: (bytes) => {
        state.connection?.send(bytes);
      },
      onShown: () => {
        state.isAwaitingMove = false;

        show({ status: 'watching' });
      },
      onCopy: options.mode === 'control' ? options.onCopy : () => {},
      onBroken: handleBroken,
    });

    show({
      status: state.isAwaitingMove ? 'moving' : 'waking',
      holder: 'nobody',
      connectionID,
    });
  };

  const handleEnd = (end: ConnectionEnd<'computer.watch'>): void => {
    if (end.kind === 'refused') {
      state.isAwaitingMove = false;

      // a watch that broke may work on the next try, and a refusal stands until you change something
      leaveScreen({
        status: end.result.kind === 'failed' ? 'failed' : 'refused',
        refusal: describeRefusedWatch(end.result),
      });

      return;
    }

    state.isAwaitingMove ||= state.farewell === 'moving';

    const isOver = end.kind === 'locked' || end.kind === 'signed-out';

    if (state.isAwaitingMove && !isOver) {
      state.stopTimer = nixie.startTimer(open, MOVING_RETRY_MS);

      leaveScreen({ status: 'moving' });

      return;
    }

    const hasFailed = state.farewell === 'failed' || end.kind === 'failed';

    leaveScreen({ status: hasFailed ? 'failed' : 'ended' });
  };

  const handleChange = (change: ConnectionChange<'computer.watch'>): void => {
    match(change)
      .with({ kind: 'open' }, (opened) => {
        if (options.mode !== 'preview') {
          startScreen(opened.value.connectionID);
        }
      })
      .with({ kind: 'waiting' }, () => {
        leaveScreen({ status: state.isAwaitingMove ? 'moving' : 'connecting' });
      })
      .with({ kind: 'ended' }, (ended) => {
        handleEnd(ended.end);
      })
      .exhaustive();
  };

  const handleNews = (text: string): void => {
    const news: unknown = JSON.parse(text);

    if (!isRecord(news)) {
      return;
    }

    if (news['kind'] === 'moving' || news['kind'] === 'failed') {
      state.farewell = news['kind'];
    }

    if (options.mode === 'preview') {
      if (news['kind'] === 'unavailable') {
        state.connection?.close();
        leaveScreen({ status: 'unavailable' });
      } else if (news['kind'] === 'idle') {
        leaveScreen({ status: 'idle' });
      } else if (news['kind'] === 'preview' && Number.isSafeInteger(news['generation'])) {
        startScreen(null);
        state.connection?.send(text);
      }

      return;
    }

    const holder = news['holder'];

    if (holder === 'here' || holder === 'elsewhere' || holder === 'nobody') {
      state.viewer?.setInput(options.mode === 'control' && holder === 'here');
      show({ holder });
    }
  };

  const open = (): void => {
    state.connection = startConnection(nixie, {
      operation: 'computer.watch',
      input: options.mode === 'preview' ? { preview: true } : {},
      onChange: handleChange,
      onMessage: (data) => {
        if (typeof data === 'string') {
          handleNews(data);
        } else {
          state.viewer?.receive(new Uint8Array(data));
        }
      },
    });
  };

  open();

  return {
    paste: (text) => {
      if (options.mode === 'control') {
        state.viewer?.paste(text);
      }
    },
    stop: () => {
      state.stopTimer();
      state.connection?.close();
      state.viewer?.stop();
    },
  };
}

type RefusedWatch = Exclude<ResultOf<'computer.watch'>, { kind: 'done' }>;

function describeRefusedWatch(result: RefusedWatch): string {
  const ending = pickActionEnding<'computer.watch'>(result);

  if (ending.kind !== 'unfinished') {
    return 'The computer can’t be watched right now.';
  }

  const reason = describeUnfinished(ending.result);

  return match(ending.result)
    .with({ kind: 'denied' }, () => `${reason} To watch, change it in Rules.`)
    .with(
      { kind: 'refused', refusal: { kind: 'no-computer' } },
      () => `${reason} Set up a sandbox host to add one.`,
    )
    .otherwise(() => reason);
}
