import { done, field } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { READ_IMPACT, SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import type { ScreensParts } from '../types.ts';
import { viewOutput } from './constants.ts';
import { readOwnScreen } from './read-own-screen.ts';
import { writeOnline } from './write-online.ts';

const inputSchema = z.strictObject({});

// Opens the connection of the page that asks, and makes the screen of a session that never had one.
export function buildView(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description: 'Follows what the screen of this session shows.',
    input: inputSchema,
    output: viewOutput,
    recordsUse: [SCREEN_KINDS.connected],
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Follow this screen', fields: [] }),
    apply: async (tx) => {
      const sessionID = parts.options.pickSessionID(tx.action.cause);

      invariant(sessionID !== null, 'only a signed-in page follows its screen');

      const row = await readOwnScreen(tx, parts.options, tx.action);

      const screen =
        row === null
          ? tx.newSubject(SCREEN_TYPE)
          : ({ type: SCREEN_TYPE, id: row.screen_id } as const);

      // The row still says online for a page that closed, until a worker writes that it went. A show
      // that waits for the screen starts from this event.
      if (row === null || row.is_online === 0 || parts.live.listTabs(row.screen_id).length === 0) {
        await tx.append({
          kind: SCREEN_KINDS.connected,
          subject: screen,
          clear: { sessionID, isWall: tx.action.actor.id === parts.options.screenActorID },
        });
      }

      if (row === null || row.is_online === 0) {
        await writeOnline(tx, parts, { screenID: screen.id, sessionID, isOnline: true });
      }

      const nowMs = tx.nowMs;

      tx.afterCommit(() => {
        parts.live.expectTab(screen.id, nowMs);
      });

      return done({ screenID: field.id(SCREEN_TYPE).parse(screen.id) });
    },
    sources: () => [],
  });
}
