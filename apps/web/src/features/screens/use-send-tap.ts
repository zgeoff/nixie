import { buildEventProblems } from '@heynixie/screen-page';
import type { ScenePage } from '@heynixie/screen-page';
import { ignoreRejection } from '@zgeoff/std';
import { useRef } from 'react';
import { runPress } from '../../system/act/run-press.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { canSendTap } from './can-send-tap.ts';
import type { ScreenFeed } from './types.ts';

export interface PageTap {
  readonly region: string;
  readonly page: ScenePage;
  readonly name: string;
  readonly data: unknown;
  readonly wantsWake: boolean;
}

const MINUTE_MS = 60_000;

// Passes on what a page sent, as the session of this browser, unless its region sent too much or the
// widget doesn't declare it. nixie checks both again.
export function useSendTap(feed: ScreenFeed): (tap: PageTap) => void {
  const nixie = useNixieClient();
  const sentAtMs = useRef(new Map<string, readonly number[]>());

  return (tap) => {
    const nowMs = nixie.now();
    const earlier = sentAtMs.current.get(tap.region) ?? [];
    const problems = buildEventProblems(tap.page.events ?? undefined, tap.name, tap.data);

    if (problems.length > 0) {
      feed.reportError(tap.page.shownID, problems.join(' '));

      return;
    }

    if (!canSendTap(earlier, nowMs)) {
      return;
    }

    sentAtMs.current.set(tap.region, [
      ...earlier.filter((atMs) => nowMs - atMs < MINUTE_MS),
      nowMs,
    ]);

    // A repeat after a lost answer goes out under the same ID, so nixie hears one tap.
    ignoreRejection(
      runPress(
        nixie,
        'screens.tap',
        {
          shownID: tap.page.shownID,
          region: tap.region,
          name: tap.name,
          wantsWake: tap.wantsWake,
          ...(tap.data === undefined ? {} : { data: tap.data }),
        },
        { clientActionID: crypto.randomUUID(), onRetry: () => {} },
      ),
      'the page goes on without a tap that did not reach nixie',
    );
  };
}
