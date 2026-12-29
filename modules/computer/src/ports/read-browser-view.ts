import type { ReadTx } from '@heynixie/kernel';
import { toPageName } from '../act/to-page-name.ts';
import { DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import type { DesktopRun } from '../session/types.ts';
import { readControl } from '../state/read-control.ts';
import { readOpenings } from '../state/read-openings.ts';
import { readSitesToClear } from '../state/read-sites-to-clear.ts';
import { readView } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';
import type { BrowserView } from './types.ts';

// The view of a web page, or null for any other view and for one that is gone.
export async function readBrowserView(
  tx: ReadTx<ComputerScope>,
  viewID: string,
  run: Readonly<DesktopRun>,
): Promise<BrowserView | null> {
  const view = await readView(tx, viewID);
  const control = await readControl(tx);

  const url = view?.kind === 'page' ? URL.parse(view.address) : null;

  if (
    view?.kind !== 'page' ||
    control === null ||
    url === null ||
    !url.protocol.startsWith('http')
  ) {
    return null;
  }

  const noted = await readSitesToClear(tx);

  return {
    tab: toPageName(view),
    guest: view.guest,
    opening:
      run.id === null
        ? null
        : {
            actionIDs: await readOpenings(tx),
            facts: { nixie: run.id, ...noted },
          },
    origin: url.origin,
    host: url.hostname,
    desktop: { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id },
    picture: view.pictureID === null ? null : { type: 'files.file', id: view.pictureID },
    controls: view.controls.map((one) => ({
      control: one.control,
      depth: one.depth,
      form: one.form,
      ...(one.frameIndex === undefined ? {} : { frameIndex: one.frameIndex }),
      ...(one.postsTo === undefined ? {} : { postsTo: one.postsTo }),
      point: one.point,
    })),
    fields: view.fields,
    total: view.total,
  };
}
