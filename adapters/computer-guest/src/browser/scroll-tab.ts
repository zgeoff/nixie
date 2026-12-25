import type { GuestAsk } from '@heynixie/computer-wire';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { stopChanged } from './act-on-control.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { ACTION_LIMIT_MS } from './constants.ts';
import { readTabReply } from './go-tab.ts';
import { readControl } from './read-control.ts';
import { runInput } from './run-input.ts';
import type { RunAct } from './settle-by-abort.ts';
import type { Tab } from './types.ts';

const edgeSchema = z.object({ isAtTop: z.boolean(), isAtBottom: z.boolean() });

// Moves a tab's window up or down by most of a screen, or brings one control into view, and reads
// the page. The end is the bottom of the page, and for up the top.
export async function scrollTab(
  tab: Tab,
  ask: Extract<GuestAsk, { kind: 'scroll' }>,
  runAct: RunAct,
): Promise<TabReply> {
  if (ask.to === 'up' || ask.to === 'down') {
    const sign = ask.to === 'up' ? '-' : '';

    const scrolled = await runAct(() =>
      tab.page.evaluate(`window.scrollBy(0, ${sign}Math.round(window.innerHeight * 0.85))`),
    );

    if (scrolled === 'given-up') {
      return buildStop('failed');
    }
  } else {
    const found = await readControl(tab, ask.to);

    if (found === null) {
      return stopChanged(tab);
    }

    const scrolled = await toSettledResult(
      runAct(() =>
        runInput(found.frame, () =>
          found.element.scrollIntoViewIfNeeded({ timeout: ACTION_LIMIT_MS }),
        ),
      ),
    );

    if (scrolled.status === 'fulfilled' && scrolled.value === 'given-up') {
      return buildStop('failed');
    }

    if (scrolled.status === 'rejected') {
      return buildStop('failed', { mayHaveActed: true });
    }
  }

  const measured: unknown = await tab.page.evaluate(`(() => {
  const root = document.scrollingElement || document.documentElement;
  return {
    isAtTop: root.scrollTop <= 0,
    isAtBottom: root.scrollTop + window.innerHeight >= root.scrollHeight - 1,
  };
})()`);

  const edge = edgeSchema.parse(measured);

  return readTabReply(tab, {
    withPicture: ask.withPicture,
    hasActed: true,
    isAtEnd: ask.to === 'up' ? edge.isAtTop : edge.isAtBottom,
  });
}
