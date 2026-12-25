import { toSettledResult } from '@zgeoff/std';
import type { OriginLog } from '../takeover/make-origin-log.ts';
import { hasTypedValue } from './has-typed-value.ts';
import type { LaunchedBrowser } from './launch-browser.ts';
import { trackHoldPages } from './track-hold-pages.ts';
import type { BrowserState } from './types.ts';

export interface BrowserKeeperOptions {
  // the number of the first tab, past every one that nixie knows
  readonly firstTab: number;

  // starts a browser, and is told how to see whether a tab of it holds a value that nixie typed
  readonly launch: (hasTypedValue: () => boolean) => Promise<LaunchedBrowser>;
  readonly originLog: OriginLog;
}

export interface BrowserKeeper {
  // the browser that runs, or a new one when none does
  readonly open: () => Promise<BrowserState>;
  readonly getCurrent: () => BrowserState | null;

  // closes the browser in order, and starts no other
  readonly stop: () => Promise<void>;
}

// Keeps one browser, which starts at the first ask that needs it and again after it ended.
export function makeBrowserKeeper(options: BrowserKeeperOptions): BrowserKeeper {
  const kept: { current: BrowserState | null; opening: Promise<BrowserState> | null } = {
    current: null,
    opening: null,
  };

  const progress = { lastTab: options.firstTab - 1, isStopped: false };

  const launch = async (): Promise<BrowserState> => {
    const launched = await options.launch(
      () => kept.current !== null && hasTypedValue(kept.current),
    );

    const state: BrowserState = {
      ...launched,
      tabs: new Map(),
      tabOf: new WeakMap(),
      lastTab: progress.lastTab,
      leavingPages: 0,
      isOpening: false,
    };

    state.context.on('close', () => {
      progress.lastTab = state.lastTab;

      if (kept.current === state) {
        kept.current = null;
      }
    });

    kept.current = state;

    trackHoldPages(state, options.originLog);

    return state;
  };

  const open = async (): Promise<BrowserState> => {
    if (progress.isStopped) {
      throw new Error('the guest is ending');
    }

    if (kept.current !== null) {
      return kept.current;
    }

    kept.opening ??= launch();

    try {
      return await kept.opening;
    } finally {
      kept.opening = null;
    }
  };

  return {
    open,
    getCurrent: () => kept.current,
    stop: async () => {
      progress.isStopped = true;

      // a browser that is on its way up has to close too
      if (kept.opening !== null) {
        await toSettledResult(kept.opening);
      }

      await kept.current?.context.close();
    },
  };
}
