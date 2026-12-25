import type { Clock } from '@zgeoff/std';
import { ignoreRejection } from '@zgeoff/std';
import { probeCardHeld } from '../browser/probe-card-held.ts';
import type { Tab } from '../browser/types.ts';
import type { FillNews } from '../daemon/types.ts';

export interface CardWatch {
  readonly sendNews: (news: FillNews) => void;
  readonly clock: Clock;

  // the document that the card was typed on
  readonly page: number;
}

const POLL_MS = 500;

// Tells nixie once no card field of the page holds a value any more. A tab that left the page tells
// that news in its place.
export function watchCard(tab: Tab, watch: CardWatch): void {
  const isThere = (): boolean => tab.typedOn === watch.page;

  const look = async (): Promise<void> => {
    const isHeld = await probeCardHeld(tab);

    if (isHeld) {
      wait();
    } else if (isThere()) {
      watch.sendNews({ tab: tab.id, page: watch.page, news: 'card-gone' });
    }
  };

  const wait = (): void => {
    watch.clock.schedule(() => {
      if (isThere()) {
        ignoreRejection(look(), 'a tab that can not be read has closed, which tells its own news');
      }
    }, POLL_MS);
  };

  wait();
}
