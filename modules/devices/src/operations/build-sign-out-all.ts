import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CODE_SUBJECT_TYPE, SESSION_IMPACT } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { writeSessionEnds } from '../life/write-session-ends.ts';
import type { EndParts } from '../life/write-session-ends.ts';
import type { DeviceKit } from '../types.ts';

// Ends every session and every code in one write. A copy of the store can hold a session that was
// signed out since, or a code that was used since, so no row is trusted to say which still works.
export function buildSignOutAll(kit: DeviceKit, endParts: EndParts) {
  return kit.operation({
    description:
      'Signs every device out and ends every sign-in code, for the operator on the host.',
    input: deviceInputs.none,
    output: z.object({ ended: z.int() }),
    impact: () => SESSION_IMPACT,
    describe: () => ({ sentence: 'Sign every device out', fields: [] }),
    apply: async (tx) => {
      const sessions = await tx.db
        .selectFrom('devices_sessions')
        .select('session_id')
        .where('revoked_at_ms', 'is', null)
        .orderBy('session_id')
        .execute();

      const ended =
        sessions.length === 0
          ? []
          : await writeSessionEnds(tx, endParts, {
              sessionIDs: sessions.map((session) => session.session_id),
              how: 'restored',
              endsDescendants: false,
              by: tx.action.actor.id,
            });

      const codes = await tx.db
        .selectFrom('devices_codes')
        .select('code_id')
        .where('ended_at_ms', 'is', null)
        .orderBy('code_id')
        .execute();

      for (const code of codes) {
        await tx.append({
          kind: 'devices.code-ended',
          subject: { type: CODE_SUBJECT_TYPE, id: code.code_id },
          payload: {},
        });
      }

      return done({ ended: ended.length });
    },
  });
}
