import type { ReadTx, ServiceContext } from '@heynixie/kernel';
import { UNLOCKED_NUMBER } from '../constants.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readLivePasskeys } from '../state/read-live-passkeys.ts';
import { readPasskey } from '../state/read-passkey.ts';
import { readSession } from '../state/read-session.ts';
import type { DeviceKit, DeviceScope, TapPort, TapPurpose } from '../types.ts';
import { assertionSchema } from '../webauthn/assertion-schema.ts';
import { createPendingChallenges } from '../webauthn/create-pending-challenges.ts';
import { issueTapOptions } from '../webauthn/issue-tap-options.ts';
import { parseChallenge } from '../webauthn/parse-challenge.ts';
import type { PasskeyAddress } from '../webauthn/parse-passkey-address.ts';
import { verifyAssertion } from '../webauthn/verify-assertion.ts';
import { createTapWindows } from './create-tap-windows.ts';
import { isSamePurpose } from './is-same-purpose.ts';
import type { TapEvidence } from './tap-evidence.ts';
import { writePasskeyUse } from './write-passkey-use.ts';

export interface TapsOptions {
  readonly kit: DeviceKit;

  // Null when the address nixie is served on takes no passkey.
  readonly address: PasskeyAddress | null;
  readonly transport: string;

  // Throws while the service is not running.
  readonly readContext: () => ServiceContext;
}

interface Taps {
  readonly port: TapPort;
  readonly endSession: (sessionID: string) => void;
  readonly endPasskey: (passkeyID: string) => void;
  readonly stop: () => void;
}

// Asks for a passkey tap, checks the one that comes back, and keeps the window that a tap opens.
export function createTaps(options: TapsOptions): Taps {
  const readContext = options.readContext;
  const now = (): number => readContext().clock.now();
  const pending = createPendingChallenges<TapPurpose>(now);
  const windows = createTapWindows(now);
  const recordUse = options.kit.port(writePasskeyUse);

  // Only a passkey of the address nixie is served on can answer in this browser.
  const readUsable = options.kit.readPort(async (tx) => {
    const live = await readLivePasskeys(tx);

    return live.filter((passkey) => passkey.origin === options.address?.origin);
  });

  const readByCredential = options.kit.readPort((tx, credentialID: string) =>
    readPasskey(tx, 'credential_id', credentialID),
  );

  const readIsWindowOpenable = options.kit.readPort(readAreBothLive);
  const toPresence = (evidence: TapEvidence) => ({ transport: options.transport, evidence });

  return {
    port: {
      readHasPasskey: async () => {
        const usable = await readContext().read((tx) => readUsable(tx.wired));

        return usable.length > 0;
      },
      ask: async (request) => {
        const usable = await readContext().read((tx) => readUsable(tx.wired));

        if (options.address === null || usable.length === 0) {
          return { kind: 'no-passkey' };
        }

        const asked = await issueTapOptions(
          options.address.rpID,
          usable.map((passkey) => passkey.credential_id),
        );

        pending.add(asked.challenge, request.sessionID, request.purpose);

        return { kind: 'asked', options: asked };
      },
      verify: async (request) => {
        const sessionID = request.sessionID;
        const challenge = parseChallenge(request.evidence);

        if (challenge === null) {
          return { kind: 'refused', why: 'malformed' };
        }

        const taken = pending.take(challenge, sessionID);

        if (taken.kind !== 'taken') {
          return {
            kind: 'refused',
            why: taken.kind === 'lapsed' ? 'lapsed' : 'unknown-challenge',
          };
        }

        if (!isSamePurpose(taken.asked, request.purpose)) {
          return { kind: 'refused', why: 'other-purpose' };
        }

        const assertion = assertionSchema.safeParse(request.evidence);

        if (!assertion.success) {
          return { kind: 'refused', why: 'malformed' };
        }

        const context = readContext();

        const passkey = await context.read((tx) => readByCredential(tx.wired, assertion.data.id));

        const counter =
          passkey === undefined ? null : await verifyAssertion(passkey, challenge, assertion.data);

        if (passkey === undefined || counter === null) {
          return { kind: 'refused', why: 'no-proof' };
        }

        const passkeyID = passkey.passkey_id;

        // The count is kept before the action starts, so a copy of the passkey shows even when the
        // action fails.
        const isRecorded = await context.write((tx) =>
          recordUse(tx.wired, { sessionID, passkeyID, counter }),
        );

        if (!isRecorded) {
          return { kind: 'refused', why: 'no-proof' };
        }

        return {
          kind: 'tapped',
          passkeyID,
          presence: toPresence({ kind: 'tap', passkeyID, lockNumber: UNLOCKED_NUMBER }),
          settle: async (isNewAndDone) => {
            if (!isNewAndDone) {
              return;
            }

            const isOpenable = await context.read((tx) =>
              readIsWindowOpenable(tx.wired, sessionID, passkeyID),
            );

            if (isOpenable) {
              windows.open(sessionID, passkeyID);
            }
          },
        };
      },
      readWindow: async (sessionID) => {
        const window = windows.read(sessionID);

        if (window === null) {
          return null;
        }

        const isOpen = await readContext().read((tx) =>
          readIsWindowOpenable(tx.wired, sessionID, window.passkeyID),
        );

        return isOpen ? toPresence(window) : null;
      },
    },
    endSession: (sessionID) => {
      pending.endSession(sessionID);
      windows.endSession(sessionID);
    },
    endPasskey: windows.endPasskey,
    stop: () => {
      pending.clear();
      windows.clear();
    },
  };
}

async function readAreBothLive(
  tx: ReadTx<DeviceScope>,
  sessionID: string,
  passkeyID: string,
): Promise<boolean> {
  const session = await readSession(tx, 'session_id', sessionID);
  const passkey = await readPasskey(tx, 'passkey_id', passkeyID);

  return session !== undefined && isSessionLive(session, tx.nowMs) && passkey?.ended_at_ms === null;
}
