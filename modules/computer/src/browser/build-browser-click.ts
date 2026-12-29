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
import type { PageTarget } from './require-page-target.ts';

const input = z.strictObject({ viewID: browserInput.viewID, control: browserInput.control });

const DESCRIPTION =
  'Clicks one control of a page in your browser, such as a link, a button or a checkbox, and returns a view of the page that follows. Use it to move through a site. To save a file that a link leads to, use computer_browser_download. To put a file in a page or answer a file chooser, use computer_browser_upload.';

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
        sentence: buildSentence(target),
        fields: [describeTarget(target)],
        approveLabel: 'Allow once',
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

function buildSentence(target: PageTarget): string {
  const [site, ...others] = target.hosts;

  // where a link leads, or else the site of the frame that holds the control
  const other = others.at(-1);

  if (target.control.isPlainLink) {
    if (site === undefined) {
      return 'Follow a link.';
    }

    return other === undefined
      ? `Follow a link to ${site}.`
      : `Follow a link from ${site} to ${other}.`;
  }

  return other === undefined
    ? `Click a control that may send information to ${site ?? 'the site'}.`
    : `Click a control on ${site ?? 'the site'}. This may send information to ${other}.`;
}
