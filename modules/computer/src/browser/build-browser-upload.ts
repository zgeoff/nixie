import { field } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildRefused, refuseAct } from '../act/refuse-act.ts';
import { MAX_FILE_BYTES } from '../constants.ts';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import {
  checkPageTarget,
  describeTarget,
  readControlAsk,
  requirePageTarget,
} from './require-page-target.ts';

const input = z.strictObject({
  viewID: browserInput.viewID,
  control: browserInput.control.describe(
    'The file input or the button that opens a file chooser, such as E4.',
  ),
  fileIDs: z
    .array(field.file())
    .min(1)
    .describe('The IDs of the files to upload, such as ["fil_7k2d"].'),
});

const DESCRIPTION =
  'Gives a page one or more files and returns the view that follows. Use it on a file input or its chooser button when a site asks for a file. If the page has a separate button to send the files, use computer_browser_click after this. The files can total up to 25 MiB.';

const EFFECTS = ['computer.fetch', 'computer.send'] as const;
const MISSING = 'One of those files is no longer available in this conversation.';
const TOO_LARGE = 'The files total more than 25 MiB. Upload fewer or smaller files.';

export function buildBrowserUpload(plan: ActPlan) {
  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    effects: EFFECTS,
    pins: { viewID: 'any' },
    opens: 'last',
    whileHeld: 'refused',
    check: async (asked, tx) => {
      const fault = await checkPageTarget(tx, asked);

      if (fault !== undefined) {
        return fault;
      }

      let bytes = 0;

      for (const fileID of asked.fileIDs) {
        const file = await plan.files.readInfo(tx, fileID);

        if (file === null || 'kind' in file) {
          return refuseAct('missing', MISSING);
        }

        bytes += file.bytes;
      }

      return bytes > MAX_FILE_BYTES ? refuseAct('too-large', TOO_LARGE) : undefined;
    },
    reach: async (asked, tx) => {
      const target = await requirePageTarget(tx, asked);

      return { hosts: target.hosts, changesData: true, effects: EFFECTS };
    },
    describe: async (asked, tx, action) => {
      const target = await requirePageTarget(tx, asked);

      invariant(action !== undefined, 'the upload card needs the action that opened it');

      const files = await Promise.all(
        asked.fileIDs.map((fileID) => plan.files.readInfo({ wired: tx.wired, action }, fileID)),
      );

      const names = files.flatMap((file) => (file === null || 'kind' in file ? [] : [file.name]));

      return {
        sentence: `Upload ${names.join(', ') || 'files'} to ${findSiteHost(target.control.frame) ?? 'a site'}`,
        fields: [
          ...asked.fileIDs.map((id) => ({ label: 'File', file: { type: 'files.file', id } })),
          describeTarget(target),
        ],
        approveLabel: 'Upload',
      };
    },
    readAsk: async (context, asked) => {
      const files: { name: string; mediaType: string; base64: string }[] = [];
      let bytes = 0;

      for (const fileID of asked.fileIDs) {
        const read = await plan.files.readBytes(context, fileID);

        if (read.kind !== 'read') {
          return buildRefused('missing', MISSING);
        }

        bytes += read.bytes.length;

        if (bytes > MAX_FILE_BYTES) {
          return buildRefused('too-large', TOO_LARGE);
        }

        files.push({
          name: read.file.name,
          mediaType: read.file.mediaType,
          base64: read.bytes.toBase64(),
        });
      }

      return readControlAsk(plan, context, asked, (on, withPicture) => ({
        kind: 'upload',
        ...on,
        withPicture,
        files,
      }));
    },
  });
}
