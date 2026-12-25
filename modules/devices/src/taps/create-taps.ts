import type { ReadTx, ServiceContext } from '@heynixie/kernel';
import type { InputTimes } from '../lock/create-input-times.ts';
import type { Lock } from '../lock/get-lock.ts';
import { isSessionLive } from '../state/is-session-live.ts';
import { readPasskey } from '../state/read-passkey.ts';
import { readSession } from '../state/read-session.ts';
import { readUsablePasskeys } from '../state/read-usable-passkeys.ts';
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
  readonly inputs: InputTimes;

  // How long the window that a tap opens lasts.
  readonly windowMs: number;

  // Throws while the service is not running.
  readonly readContext: () => ServiceContext;
}

interface Taps {
  readonly port: TapPort;
  readonly endSession: (sessionID: string) => void;
  readonly endPasskey: (passkeyID: string) => void;
  readonly stop: () => void;
}

interface AskedTap {
  readonly purpose: TapPurpose;

  // the lock as it stood when the tap was asked for, or null when the session had ended
  readonly lock: Lock | null;
}

interface TapStanding {
  readonly passkeyID: string;
  readonly lockNumber: number;
}

// Asks for a passkey tap, checks the one that comes back, and keeps the window that a tap opens.
export function createTaps(options: TapsOptions): Taps {
  const readContext = options.readContext;
  const now = (): number => readContext().clock.now();
  const pending = createPendingChallenges<AskedTap>(now);
  const windows = createTapWindows(now, options.windowMs);
  const recordUse = options.kit.port(writePasskeyUse);

  // Only a passkey of the address nixie is served on can answer in this browser.
  const readUsable = options.kit.readPort((tx) =>
    readUsablePasskeys(tx, options.address?.origin ?? null),
  );

  const readLock = options.kit.readPort(async (tx, sessionID: string) => {
    const session = await readSession(tx, 'session_id', sessionID);

    return session === undefined ? null : options.inputs.getLock(session, tx.nowMs);
  });

  const readByCredential = options.kit.readPort((tx, credentialID: string) =>
    readPasskey(tx, 'credential_id', credentialID),
  );

  const readIsWindowOpenable = options.kit.readPort((tx, sessionID: string, tap: TapStanding) =>
    readDoesTapStand(tx, options.inputs, sessionID, tap),
  );

  const toPresence = (evidence: TapEvidence) => ({ transport: options.transport, evidence });

  return {
    port: {
      readHasPasskey: async () => {
        const usable = await readContext().read((tx) => readUsable(tx.wired));

        return usable.length > 0;
      },
      ask: async (request) => {
        const read = await readContext().read(async (tx) => ({
          usable: await readUsable(tx.wired),
          lock: await readLock(tx.wired, request.sessionID),
        }));

        if (options.address === null || read.usable.length === 0) {
          return { kind: 'no-passkey' };
        }

        const asked = await issueTapOptions(
          options.address.rpID,
          read.usable.map((passkey) => passkey.credential_id),
          request.salt,
        );

        pending.add(asked.challenge, request.sessionID, {
          purpose: request.purpose,
          lock: read.lock,
        });

        return {
          kind: 'asked',
          options: asked,
          passkeys: read.usable.map((passkey) => ({
            credentialID: passkey.credential_id,
            passkeyID: passkey.passkey_id,
          })),
        };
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

        const askedFor = taken.asked.purpose;
        const askedUnder = taken.asked.lock;

        if (!isSamePurpose(askedFor, request.purpose)) {
          return { kind: 'refused', why: 'other-purpose' };
        }

        // A tap given before a lock fell opens nothing after it.
        if (
          askedUnder === null ||
          (askedFor.kind === 'unlock' &&
            (askedUnder.by === 'open' || askedUnder.lockNumber !== askedFor.lockNumber))
        ) {
          return { kind: 'refused', why: 'unknown-challenge' };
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

        const lockNumber = askedUnder.lockNumber;

        return {
          kind: 'tapped',
          passkeyID,
          presence: toPresence({ kind: 'tap', passkeyID, lockNumber }),
          settle: async (isNewAndDone) => {
            if (!isNewAndDone) {
              return;
            }

            const isOpenable = await context.read((tx) =>
              readIsWindowOpenable(tx.wired, sessionID, { passkeyID, lockNumber }),
            );

            if (isOpenable) {
              windows.open(sessionID, { passkeyID, lockNumber });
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
          readIsWindowOpenable(tx.wired, sessionID, window),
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

// Whether the session and the passkey are still live, and the lock is open and as it stood at the tap.
async function readDoesTapStand(
  tx: ReadTx<DeviceScope>,
  inputs: InputTimes,
  sessionID: string,
  tap: TapStanding,
): Promise<boolean> {
  const session = await readSession(tx, 'session_id', sessionID);
  const passkey = await readPasskey(tx, 'passkey_id', tap.passkeyID);

  return (
    session !== undefined &&
    isSessionLive(session, tx.nowMs) &&
    session.lock_number === tap.lockNumber &&
    inputs.getLock(session, tx.nowMs).by === 'open' &&
    passkey?.ended_at_ms === null
  );
}
