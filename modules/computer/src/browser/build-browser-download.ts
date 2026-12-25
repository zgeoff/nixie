import { z } from 'zod';
import { MAX_FILE_BYTES } from '../constants.ts';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { browserInput } from './browser-input.ts';
import {
  checkPageTarget,
  describeTarget,
  readControlAsk,
  requirePageTarget,
} from './require-page-target.ts';

const input = z.strictObject({ viewID: browserInput.viewID, control: browserInput.control });

const DESCRIPTION =
  "Clicks a control that starts a download, and saves the file in the folder of the computer's files. savedTo is its path there, for computer_read_file, computer_run or computer_export_file. A file over 25 MiB is refused.";

export function buildBrowserDownload(plan: ActPlan) {
  return buildPageOperation(plan, {
    description: DESCRIPTION,
    input,
    effects: ['computer.fetch', 'computer.send'],
    pins: { viewID: 'any' },
    opens: 'own',
    whileHeld: 'refused',
    changesFiles: true,
    check: (asked, tx) => checkPageTarget(tx, asked),
    reach: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      // Any other control is pressed as a click would press it, so it counts as one.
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
        sentence: `Download ${JSON.stringify(target.control.name)} from ${target.hosts[0] ?? 'a page'}`,
        fields: describeTarget(target),
        approveLabel: 'Download',
      };
    },
    readAsk: (context, asked) =>
      readControlAsk(plan, context, asked, (on) => ({
        kind: 'download',
        ...on,
        maxBytes: MAX_FILE_BYTES,
      })),
  });
}
