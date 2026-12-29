import type { GuestAsk } from '@heynixie/computer-wire';
import { actOnControl } from './act-on-control.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { ACTION_LIMIT_MS } from './constants.ts';
import { setChooserFiles } from './set-chooser-files.ts';
import type { RunAct } from './settle-by-abort.ts';
import type { Tab } from './types.ts';

export function uploadToControl(
  tab: Tab,
  ask: Extract<GuestAsk, { kind: 'upload' }>,
  runAct: RunAct,
): Promise<TabReply> {
  const role = ask.expect.role;

  if (role !== 'file' && role !== 'button') {
    return Promise.resolve(buildStop('failed'));
  }

  const options = { timeout: ACTION_LIMIT_MS };

  return actOnControl(tab, ask, {
    runAct,
    run: async (element) => {
      const files = ask.files.map((file) => ({
        name: file.name,
        mimeType: file.mediaType,
        buffer: Buffer.from(file.base64, 'base64'),
      }));

      if (role === 'file') {
        await element.setInputFiles(files, options);

        return;
      }

      const [chooser] = await Promise.all([
        tab.page.waitForEvent('filechooser', options),
        element.click(options),
      ]);

      await setChooserFiles(chooser, ask.expect.frame, files);
    },
  });
}
