import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { pickSourceWithin } from '../widgets/pick-source-within.ts';
import { readRevision } from '../widgets/read-revision.ts';
import type { PageSourceTarget } from './types.ts';

// Every address that a page on any screen declared, for a screen that is away or off too.
export async function readSourceTargets(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'live' | 'versions'>,
): Promise<readonly PageSourceTarget[]> {
  const rows = await tx.db.selectFrom('screens_screens').selectAll().execute();

  const targets: PageSourceTarget[] = [];

  for (const row of rows) {
    const shown = await readShownScreen(tx, row, tx.nowMs);

    const isActive = row.is_on === 1 && parts.live.isOnline(row.screen_id, tx.nowMs);

    for (const page of (shown.layout?.regions ?? []).flatMap((region) => region.page ?? [])) {
      const instance = page.instance;

      const revision = await readRevision(tx, parts.versions, instance.widgetID, instance.revision);

      targets.push(
        ...(revision?.body.manifest.sources ?? []).map((source) => ({
          screenID: row.screen_id,
          shownID: page.shownID,
          revision: instance.revision,
          url: source.url,
          within: pickSourceWithin(new URL(source.url), source.within),
          refreshMinutes: source.refreshMinutes ?? null,
          coveredBy: page.seq > instance.publishSeq ? page.actionID : instance.publishActionID,
          isActive,
        })),
      );
    }
  }

  return targets;
}
