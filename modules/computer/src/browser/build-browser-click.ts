import { z } from 'zod';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import {
  checkPageTarget,
  describeTarget,
  readControlAsk,
  requirePageTarget,
} from './require-page-target.ts';

const input = z.strictObject({ viewID: browserInput.viewID, control: browserInput.control });

const DESCRIPTION =
  'Clicks one control of a page in your browser, such as a link, a button or a checkbox, and returns a view of the page that follows. Use it to move through a site. To save a file that a link leads to, use computer_browser_download. A button whose form goes to another site is refused.';

export function buildBrowserClick(plan: ActPlan) {
  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    effects: ['computer.fetch', 'computer.send'],
    pins: { viewID: 'any' },
    opens: 'last',
    whileHeld: 'waits',
    check: (asked, tx) => checkPageTarget(tx, asked),
    reach: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      // A plain link only loads the page that it names.
      return target.control.isPlainLink
        ? { hosts: target.hosts, changesData: false, effects: ['computer.fetch'] }
        : {
            hosts: target.hosts,
            changesData: true,
            effects: ['computer.fetch', 'computer.send'],
          };
    },
    describe: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      return {
        sentence: `Click ${JSON.stringify(target.control.name)} on ${target.hosts[0] ?? 'a page'}`,
        fields: describeTarget(target),
        approveLabel: 'Click',
      };
    },
    readAsk: (context, asked) =>
      readControlAsk(plan, context, asked, (on, withPicture) => ({
        kind: 'click',
        ...on,
        withPicture,
      })),
  });
}
