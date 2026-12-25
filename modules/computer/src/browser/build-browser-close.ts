import { z } from 'zod';
import { buildActOperation } from '../act/build-act-operation.ts';
import { runDeskAsk } from '../act/run-desk-ask.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { SLEEP_NOTE, browserInput } from './browser-input.ts';
import { checkTab } from './read-tab-ask.ts';

const DESCRIPTION =
  'Closes a tab of your browser. Use it when you are done with a page, because 5 tabs can be open. The sign-ins of its site stay.';

export function buildBrowserClose(plan: ActPlan) {
  return buildActOperation({
    description: `${DESCRIPTION}${SLEEP_NOTE}`,
    input: z.strictObject({ tabID: browserInput.tabID }),
    output: z.object({ tabID: z.string() }),
    effects: ['computer.browser-close'],
    opens: 'last',
    whileHeld: 'refused',
    check: (asked, tx) => checkTab(tx, asked.tabID),
    reach: () =>
      Promise.resolve({ hosts: [], changesData: true, effects: ['computer.browser-close'] }),
    describe: (asked) => ({
      sentence: `Close tab ${asked.tabID} of the computer's browser`,
      fields: [],
    }),
    attempt: async (context, asked) => {
      const closed = await runDeskAsk(plan.desktop, context, {
        ask: { kind: 'close', tab: asked.tabID },
        opens: 'last',
        answers: 'done',
      });

      return closed.kind === 'refused' ? closed : { kind: 'acted', value: null };
    },
    write: (_tx, written) => Promise.resolve({ tabID: written.input.tabID }),
  });
}
