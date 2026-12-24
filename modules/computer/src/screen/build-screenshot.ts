import { z } from 'zod';
import { buildActOperation } from '../act/build-act-operation.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { readNewestAddress } from '../state/read-newest-address.ts';
import { runScreenAsk } from './run-screen-ask.ts';
import type { ScreenPlan } from './run-screen-ask.ts';
import { SCREEN_NOTE } from './screen-input.ts';
import { screenView } from './screen-view.ts';
import { writeScreen } from './write-screen.ts';

const DESCRIPTION =
  'Shows you a picture of the whole screen of your computer, 1280 by 800, and names the window in front. Use it for what the browser tools cannot reach, such as a dialog, and before a click or typing on the screen. A point on a picture that is narrower than 1280 needs scaling up before you click.';

export function buildScreenshot(plan: ScreenPlan) {
  return buildActOperation(plan.files, {
    description: `${DESCRIPTION}${SCREEN_NOTE}`,
    input: z.strictObject({}),
    output: screenView,
    opens: 'last',
    whileHeld: 'runs',
    reach: async (_asked, tx) => {
      const address = await readNewestAddress(tx);

      const host = findSiteHost(address ?? '');

      return { hosts: host === null ? [] : [host], changesData: false };
    },
    describe: () => ({ sentence: "Take a picture of the computer's screen", fields: [] }),
    attempt: (context) =>
      runScreenAsk(plan, context, { view: null, buildAsk: () => ({ kind: 'screen' }) }),
    write: (tx, written) => writeScreen(tx, plan, written.value),
  });
}
