import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';
import { adoptOpenPages } from '../browser/adopt-open-pages.ts';
import type { TabReply } from '../browser/build-stop.ts';
import type { BrowserKeeper } from '../browser/make-browser-keeper.ts';
import type { BrowserState } from '../browser/types.ts';
import { readPage } from '../page/read-page.ts';
import type { Screen } from '../screen/read-front.ts';
import { readFront } from '../screen/read-front.ts';
import type { OriginLog } from './make-origin-log.ts';
import { toWebOrigin } from './make-origin-log.ts';

export interface HoldOptions {
  readonly keeper: BrowserKeeper;
  readonly screen: Screen;
  readonly originLog: OriginLog;
  readonly readTerminalText: () => Promise<string>;
}

export interface Hold {
  readonly begin: () => Promise<TabReply>;
  readonly end: () => Promise<TabReply>;
}

// The time that a person holds the desktop. The guest notes the sites that the browser shows
// meanwhile, and tells of them at the end.
export function makeHold(options: HoldOptions): Hold {
  const held: { browser: BrowserState | null } = { browser: null };

  return {
    begin: async () => {
      held.browser = await options.keeper.open();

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

      return {
        kind: 'handed-back',
        origins: [...new Set(origins)],
        tabs: [...browser.tabs.values()].map((tab) => ({
          tab: tab.id,
          origin: toWebOrigin(tab.page.url()),
        })),
        hasRestarted,
        text: await readFrontText(options, browser),
      };
    },
  };
}

const TEXT_LIMIT = 4000;

const CONTROL_MARK = new RegExp(`${CONTROL_OPEN}[^${CONTROL_CLOSE}]*${CONTROL_CLOSE}`, 'gu');

// The words of the page in front, or the terminal's lines. Another window has none.
async function readFrontText(options: HoldOptions, browser: BrowserState): Promise<string> {
  try {
    const front = await readFront(options.screen);

    if (front.kind === 'terminal') {
      return await options.readTerminalText();
    }

    const tab = front.kind === 'browser' ? browser.tabs.get(front.tab) : undefined;
    const page = tab === undefined ? null : await readPage(tab, false);

    return (page?.text ?? '').replaceAll(CONTROL_MARK, '').slice(0, TEXT_LIMIT);
  } catch {
    return '';
  }
}
