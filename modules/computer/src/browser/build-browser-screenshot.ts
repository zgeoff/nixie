import { invalid } from '@heynixie/kernel';
import { z } from 'zod';
import { findHeld } from '../act/find-held.ts';
import { buildRefused } from '../act/refuse-act.ts';
import { toActRefused } from '../act/to-act-refused.ts';
import { toPageName } from '../act/to-page-name.ts';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { readTab } from '../state/read-tab.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import { checkTab, readTabHosts } from './read-tab-ask.ts';
import { toExpected } from './require-page-target.ts';

const input = z.strictObject({
  tabID: browserInput.tabID,
  control: browserInput.control
    .optional()
    .describe(
      "One control of the tab's newest view to picture alone, such as E4. It must be in sight. Leave it out for the whole window.",
    ),
});

const DESCRIPTION =
  'Shows you a picture of an open tab, with a view of its page. Use it when the look matters, such as for a chart. While a card or a locked password is on the page, it gives no picture and says so.';

export function buildBrowserScreenshot(plan: ActPlan) {
  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    opens: 'last',
    whileHeld: 'runs',
    showsPicture: true,
    leavesOut: 'status',
    check: async (asked, tx) => {
      const fault = await checkTab(tx, asked.tabID);
      const tab = await readTab(tx, asked.tabID);

      const isMissing =
        asked.control !== undefined &&
        tab?.view?.controls.some((control) => control.control === asked.control) !== true;

      return (
        fault ??
        (isMissing
          ? invalid('control', 'the newest view of the tab has no such control')
          : undefined)
      );
    },
    reach: async (asked, tx) => ({
      hosts: await readTabHosts(tx, asked.tabID),
      changesData: false,
    }),
    describe: (asked) => ({
      sentence: `Take a picture of tab ${asked.tabID} of the computer's browser`,
      fields: [],
    }),
    readAsk: async (context, asked) => {
      const tab = await context.read((tx) => readTab(tx, asked.tabID));

      if (tab === null) {
        return toActRefused({ reason: 'gone', mayHaveActed: false });
      }

      const view = tab.view;
      const name = view === null ? asked.tabID : toPageName(view);
      const held = findHeld(plan.desktop.pageChecks, name, 'picture');

      if (held !== null) {
        return held;
      }

      const ask = { kind: 'read', tab: asked.tabID, withPicture: true } as const;
      const control = view?.controls.find((candidate) => candidate.control === asked.control);

      if (asked.control !== undefined && control === undefined) {
        return buildRefused(
          'no-control',
          `The newest view of the tab has no control ${asked.control} any more. Read the page again.`,
        );
      }

      return view === null || control === undefined
        ? { ask, view: null }
        : {
            ask,
            view,
            picture: {
              kind: 'picture-control',
              tab: view.tab,
              page: view.page,
              control: control.control,
              expect: toExpected(view, control),
            },
          };
    },
  });
}
