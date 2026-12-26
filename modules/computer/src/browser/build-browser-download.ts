import { z } from 'zod';
import { MAX_FILE_BYTES } from '../constants.ts';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { SLEEP_NOTE, browserInput } from './browser-input.ts';
import {
  checkPageTarget,
  describeTarget,
  readControlAsk,
  requirePageTarget,
} from './require-page-target.ts';

const input = z.strictObject({ viewID: browserInput.viewID, control: browserInput.control });

const DESCRIPTION =
  "Clicks a control that starts a download, and saves the file in the folder of the computer's files. savedTo is its path there, for computer_read_file, computer_run or computer_export_file. An earlier download of the same name is replaced. A file over 25 MiB is refused.";

export function buildBrowserDownload(plan: ActPlan) {
  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${SLEEP_NOTE}`,
    input,
    effects: ['computer.fetch'],
    pins: { viewID: 'any' },
    opens: 'own',
    whileHeld: 'refused',
    changesFiles: true,
    check: (asked, tx) => checkPageTarget(tx, asked),
    reach: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      return { hosts: target.hosts, changesData: false, effects: ['computer.fetch'] };
    },
    describe: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      return {
        sentence: `Download a file from ${target.hosts[0] ?? 'a site'}.`,
        fields: [describeTarget(target)],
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
