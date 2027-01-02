import type { Policy, PolicyInput, Ruling } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { findCauseSession } from '../life/find-cause-session.ts';
import type { InputTimes } from '../lock/create-input-times.ts';
import type { SessionKinds } from '../session-kinds/resolve-session-kinds.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceKit, DevicesService } from '../types.ts';
import { readStandingInput } from './read-standing-input.ts';

const SIGNED_OUT: Ruling = {
  kind: 'deny',
  reason: { text: 'The device that asked for this was signed out.', credits: [] },
};

// For an actor that signs in with no device, such as the host. After a restore the start needs it
// before anyone can answer a card, and a stored rule may be missing, or deny it.
const SIGN_OUT_ALL: Ruling = {
  kind: 'allow',
  reason: { text: 'The host may always sign every device out.', credits: [] },
};

// It uses up no key, so the same press goes through once the browser is open again.
const LOCKED: Ruling = {
  kind: 'deny',
  reason: { text: 'The browser that asked for this is locked.', credits: [] },
  canRetry: true,
};

export interface GuardParts {
  readonly kinds: SessionKinds;
  readonly transport: string;
  readonly inputs: InputTimes;
  readonly canRunLocked: DevicesService['canRunLocked'];
}

// Puts the check of a session and its lock, and of the passkey behind a tap, in front of the
// distribution's policy. The kernel asks the policy again in the write that commits, so an action
// whose session ended or was locked while it prepared writes nothing.
export function makeGuard(kit: DeviceKit, parts: GuardParts): (policy: Policy) => Policy {
  return (policy) =>
    kit.policy(async (input, tx) => {
      const sessionID = findActingSession(input, parts.kinds.actorIDs);
      let lockNumber: number | null = null;

      if (sessionID !== null) {
        const session = await readSession(tx, 'session_id', sessionID);

        if (session === undefined || !isSessionLive(session, tx.nowMs)) {
          return SIGNED_OUT;
        }

        const lock = parts.inputs.getLock(session, tx.nowMs);
        const running = input.check.kind === 'answer' ? 'kernel.answer' : input.operation;

        if (lock.by !== 'open' && !parts.canRunLocked(running, lock.by)) {
          return LOCKED;
        }

        lockNumber = lock.lockNumber;
      }

      if (input.operation === 'devices.sign-out-all' && !parts.kinds.actorIDs.has(input.actor.id)) {
        return SIGN_OUT_ALL;
      }

      const standing = await readStandingInput(tx, input, {
        transport: parts.transport,
        lockNumber,
      });

      return policy(tx.wired, standing);
    });
}

// The session that acts or answers now, or null when none does. Work that a session started, such as
// a thread, names it in its cause and acts as another actor, so it goes on once the session ends. So do
// an approved send, and an answer that was held while the session was still signed in.
function findActingSession(
  input: Pick<PolicyInput, 'actor' | 'cause' | 'check'>,
  actorIDs: ReadonlySet<string>,
): string | null {
  const acting = match(input.check)
    .with({ kind: 'new' }, () => ({ actor: input.actor, cause: input.cause }))
    .with({ kind: 'answer' }, (answer) =>
      answer.wasHeld === true ? null : { actor: answer.answeredBy, cause: answer.cause },
    )
    .with({ kind: 'attempt' }, { kind: 'reach' }, () => null)
    .exhaustive();

  if (acting === null || !actorIDs.has(acting.actor.id)) {
    return null;
  }

  return findCauseSession(acting.cause);
}
