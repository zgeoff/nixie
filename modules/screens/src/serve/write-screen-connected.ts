import { SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import { writeOnline } from '../operations/write-online.ts';
import { listRegionContents } from '../state/list-region-contents.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';

export async function writeScreenConnected(
  tx: ScreensWrite,
  parts: ScreensParts,
  screenID: string,
): Promise<void> {
  const screen = await readScreenRow(tx, { screenID });

  if (screen === null) {
    return;
  }

  const hasWaitingPlacement = await readHasWaitingPlacement(tx, screenID);

  const shouldRecord =
    screen.is_online === 0 || screen.show_waits_ms !== null || hasWaitingPlacement;

  if (!shouldRecord || parts.live.listTabs(screenID).length === 0) {
    return;
  }

  await tx.append({
    kind: SCREEN_KINDS.connected,
    subject: { type: SCREEN_TYPE, id: screenID },
    clear: { sessionID: screen.session_id, isWall: screen.is_wall === 1 },
  });

  if (screen.is_online === 0) {
    await writeOnline(tx, parts, { screenID, sessionID: screen.session_id, isOnline: true });
  }
}

async function readHasWaitingPlacement(tx: ScreensWrite, screenID: string): Promise<boolean> {
  const rows = await tx.db
    .selectFrom('screens_regions')
    .select('contents')
    .where('screen_id', '=', screenID)
    .execute();

  return rows.some((row) =>
    listRegionContents(row, tx.nowMs).some((content) => content.waitsMs !== undefined),
  );
}
