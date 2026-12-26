import type { PolicyInput, Presence, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { readPasskey } from '../state/read-passkey.ts';
import { parseTapEvidence } from '../taps/parse-tap-evidence.ts';
import type { DeviceScope } from '../types.ts';

interface StandingParts {
  readonly transport: string;

  // The lock of the session that acts or answers now, or null when none does.
  readonly lockNumber: number | null;
}

// The input with only a tap that still stands, so the policy asks for a new one where it takes any. A
// tap falls with its passkey and with any change of its browser's lock, and a window also at its end.
// The window of an answer that was held is judged at the time the answer was given.
export function readStandingInput(
  tx: ReadTx<DeviceScope>,
  input: PolicyInput,
  parts: StandingParts,
): Promise<PolicyInput> {
  return (
    match(input.check)
      .returnType<Promise<PolicyInput>>()

      // The action took its tap when it started, so removing a passkey stops no send on its way. Work
      // that goes outside with no action takes none.
      .with({ kind: 'attempt' }, { kind: 'reach' }, () => Promise.resolve(input))
      .with({ kind: 'new' }, async () => ({
        ...input,
        presence: await readStandingPresence(tx, input.presence, { ...parts, atMs: tx.nowMs }),
      }))
      .with({ kind: 'answer' }, async (answer) => {
        const atMs = answer.wasHeld === true ? answer.atMs : tx.nowMs;

        return {
          ...input,
          presence: await readStandingPresence(tx, input.presence, { ...parts, atMs }),
          check: {
            ...answer,
            presence: await readStandingPresence(tx, answer.presence, { ...parts, atMs }),
          },
        };
      })
      .exhaustive()
  );
}

interface Judging extends StandingParts {
  // when a window has to be open
  readonly atMs: number;
}

async function readStandingPresence(
  tx: ReadTx<DeviceScope>,
  presence: Presence | null,
  judging: Judging,
): Promise<Presence | null> {
  const evidence = presence === null ? null : parseTapEvidence(presence, judging.transport);

  if (evidence === null) {
    return null;
  }

  // An answer that was held names no session that acts now.
  if (judging.lockNumber !== null && evidence.lockNumber !== judging.lockNumber) {
    return null;
  }

  if (evidence.kind === 'window' && evidence.untilMs <= judging.atMs) {
    return null;
  }

  const passkey = await readPasskey(tx, 'passkey_id', evidence.passkeyID);

  return passkey?.ended_at_ms === null ? presence : null;
}
