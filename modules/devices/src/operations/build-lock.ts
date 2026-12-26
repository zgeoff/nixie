import { done, refuse } from '@heynixie/kernel';
import type { WiredPort } from '@heynixie/kernel';
import { z } from 'zod';
import { SESSION_IMPACT, SESSION_SUBJECT_TYPE } from '../constants.ts';
import { deviceInputs } from '../inputs/device-inputs.ts';
import { findCauseSession } from '../life/find-cause-session.ts';
import type { SessionKinds } from '../session-kinds/resolve-session-kinds.ts';
import { readSession } from '../state/read-session.ts';
import { readUsablePasskeys } from '../state/read-usable-passkeys.ts';
import type { DeviceKit } from '../types.ts';
import { ownBrowserRefusal } from './own-browser-refusal.ts';

export interface LockParts {
  readonly kinds: SessionKinds;

  // Where browsers reach nixie, or null for an address that takes no passkey.
  readonly origin: string | null;
  readonly onLockByHand: readonly WiredPort<[sessionID: string], void>[];

  // Hears of each session once its lock has committed.
  readonly onLocked: (sessionID: string) => void;
}

const noPasskeyRefusal = z.object({ kind: z.literal('no-passkey') });

// Locks the browser that asks, in all its tabs. A browser that is locked already takes a new lock,
// so an unlock on its way for the older one opens nothing.
export function buildLock(kit: DeviceKit, parts: LockParts) {
  return kit.operation({
    description:
      'Locks the browser that asks, in all its tabs. Opening it again takes a passkey, so it refuses while nixie has none.',
    input: deviceInputs.none,
    output: z.null(),
    refusal: z.discriminatedUnion('kind', [noPasskeyRefusal, ownBrowserRefusal]),
    describeRefusal: (refusal) =>
      refusal.kind === 'no-passkey'
        ? 'Only a passkey opens a locked browser, and nixie has none yet. Add one first.'
        : `Only a signed-in ${parts.kinds.first.name} can be locked.`,
    impact: () => SESSION_IMPACT,
    describe: () => ({ sentence: 'Lock this browser', fields: [] }),
    apply: async (tx) => {
      const sessionID = findCauseSession(tx.action.cause);

      const session =
        sessionID === null ? undefined : await readSession(tx, 'session_id', sessionID);

      if (
        session === undefined ||
        parts.kinds.findKind(session.session_kind) !== parts.kinds.first
      ) {
        return refuse({ kind: 'wrong-session' });
      }

      const usable = await readUsablePasskeys(tx, parts.origin);

      if (usable.length === 0) {
        return refuse({ kind: 'no-passkey' });
      }

      await tx.append({
        kind: 'devices.locked',
        subject: { type: SESSION_SUBJECT_TYPE, id: session.session_id },
        copies: [],
        payload: {},
      });

      for (const onLockByHand of parts.onLockByHand) {
        await onLockByHand(tx.wired, session.session_id);
      }

      tx.afterCommit(() => {
        parts.onLocked(session.session_id);
      });

      return done(null);
    },
  });
}
