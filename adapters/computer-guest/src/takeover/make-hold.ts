import { toSettledResult } from '@zgeoff/std';
import { adoptOpenPages } from '../browser/adopt-open-pages.ts';
import type { TabReply } from '../browser/build-stop.ts';
import type { BrowserKeeper } from '../browser/make-browser-keeper.ts';
import type { BrowserState } from '../browser/types.ts';
import { buildPageText } from '../page/build-page-text.ts';
import { joinFrames } from '../page/join-frames.ts';
import { readSnapshot } from '../page/read-snapshot.ts';
import { watchFrameOrigins } from '../page/watch-frame-origins.ts';
import type { Screen } from '../screen/read-front.ts';
import { readFront } from '../screen/read-front.ts';
import type { OriginLog } from './make-origin-log.ts';
import { toWebOrigin } from './make-origin-log.ts';

export interface HoldOptions {
  readonly keeper: BrowserKeeper;
  readonly screen: Screen;
  readonly originLog: OriginLog;

  // the lines that the terminal shows
  readonly readTerminalText: () => Promise<string>;
}

export interface Hold {
  // Starts a new list of sites, unless another page of the person goes on with the same take-over. One
  // that never had its hand-back here leaves its list behind.
  readonly begin: (isGoingOn: boolean) => Promise<TabReply>;
  readonly end: () => Promise<TabReply>;
}

// The time that a person holds the desktop. The guest notes the sites that the browser shows
// meanwhile, and tells of them at the end.
export function makeHold(options: HoldOptions): Hold {
  const held: { browser: BrowserState | null } = { browser: null };

  return {
    begin: async (isGoingOn) => {
      const browser = await options.keeper.open();

      if (isGoingOn && held.browser !== null) {
        return { kind: 'done' };
      }

      held.browser = browser;

      const front = await readFront(options.screen);

      const shown = front.kind === 'browser' ? front.address : null;

      options.originLog.begin(shown);

      return { kind: 'done' };
    },
    end: async () => {
      const browser = await options.keeper.open();

      await adoptOpenPages(browser);

      const origins = options.originLog.end();
      const hasRestarted = held.browser !== null && held.browser !== browser;

      held.browser = null;

      const words = await readFrontWords(options, browser);

      return {
        kind: 'handed-back',
        origins: [...new Set(origins)],
        tabs: [...browser.tabs.values()].map((tab) => ({
          tab: tab.id,
          origin: toWebOrigin(tab.page.url()),
        })),
        hasRestarted,
        ...words,
      };
    },
  };
}

interface FrontWords {
  readonly text: string;

  // the origins of the page and the frames that the words may come from
  readonly frames: string[];
}

const NO_WORDS: FrontWords = { text: '', frames: [] };
const TEXT_LIMIT = 4000;

// The words of the page in front, without those that a person can edit, or the lines that the
// terminal shows. Another window has none.
async function readFrontWords(options: HoldOptions, browser: BrowserState): Promise<FrontWords> {
  try {
    const front = await readFront(options.screen);

    if (front.kind === 'terminal') {
      return { text: await options.readTerminalText(), frames: [] };
    }

    const tab = front.kind === 'browser' ? browser.tabs.get(front.tab) : undefined;

    if (tab === undefined) {
      return NO_WORDS;
    }

    const watch = watchFrameOrigins(tab.page, { countsPage: true });

    const read = await toSettledResult(readSnapshot(tab.page, { firstNew: 1, isWordsOnly: true }));
    const frames = await watch.end();

    return read.status === 'rejected'
      ? NO_WORDS
      : { text: buildPageText(joinFrames(read.value.snapshots).text, TEXT_LIMIT), frames };
  } catch {
    return NO_WORDS;
  }
}
