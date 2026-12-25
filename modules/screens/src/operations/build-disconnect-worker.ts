import { ONLINE_GRACE_MS, SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import { writeOnline } from './write-online.ts';

// Writes down each screen whose last tab closed a while ago. After a start, it gives every screen the
// same while to come back first.
export function buildDisconnectWorker(kit: ScreensKit, parts: ScreensParts) {
  const started: { atMs: number | null } = { atMs: null };

  return kit.worker({
    name: 'disconnect',
    everyMs: 30_000,
    runsWhileHeld: 'only-a-pause',
    work: async (ctx) => {
      started.atMs ??= ctx.atMs;

      if (ctx.atMs - started.atMs >= ONLINE_GRACE_MS) {
        await ctx.write((tx) => writeDisconnected(tx, parts));
      }

      return { nextAtMs: null };
    },
  });
}

async function writeDisconnected(tx: ScreensWrite, parts: ScreensParts): Promise<void> {
  const rows = await tx.db
    .selectFrom('screens_screens')
    .select(['screen_id', 'session_id'])
    .where('is_online', '=', 1)
    .execute();

  for (const row of rows) {
    if (!parts.live.isOnline(row.screen_id, tx.nowMs)) {
      await tx.append({
        kind: SCREEN_KINDS.disconnected,
        subject: { type: SCREEN_TYPE, id: row.screen_id },
      });

      await writeOnline(tx, parts, {
        screenID: row.screen_id,
        sessionID: row.session_id,
        isOnline: false,
      });
    }
  }
}
