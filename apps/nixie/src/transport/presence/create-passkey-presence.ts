import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { z } from 'zod';
import type { PresenceAsk, PresenceCheck, PresencePort } from '../types.ts';

export const PASSKEY_TRANSPORT = 'passkey';
const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;

// One passkey the user registered. Who keeps them, and how a new one is allowed, is the port's side.
export interface LivePasskey {
  readonly passkeyID: string;
  readonly credentialID: string;
  readonly publicKey: Uint8Array<ArrayBuffer>;
  readonly origin: string;
  readonly rpID: string;
  readonly counter: number;
}

export interface PasskeyPort {
  // every passkey that isn't revoked
  readonly readLive: () => Promise<readonly LivePasskey[]>;

  // Keeps the authenticator's new count, so a copied passkey shows. false when a newer count is
  // kept already, or the passkey is revoked.
  readonly writeUse: (passkeyID: string, counter: number) => Promise<boolean>;
}

export interface PasskeyPresenceOptions {
  readonly passkeys: PasskeyPort;
  readonly clock: { readonly now: () => number };
  readonly bytes: (count: number) => Uint8Array;
}

interface PendingChallenge extends PresenceAsk {
  readonly issuedAtMs: number;
}

const ASSERTION = z.object({
  id: z.string(),
  rawId: z.string(),
  type: z.literal('public-key'),
  response: z.object({
    clientDataJSON: z.string(),
    authenticatorData: z.string(),
    signature: z.string(),
  }),
});

// Proves the user is there by a passkey. Challenges stay in memory, so a restart asks for a new tap.
export function createPasskeyPresence(options: PasskeyPresenceOptions): PresencePort {
  const pending = new Map<string, PendingChallenge>();

  return {
    issue: async (asked) => {
      const [first] = await options.passkeys.readLive();

      if (first === undefined) {
        return null;
      }

      const nowMs = options.clock.now();

      for (const [value, challenge] of pending) {
        if (nowMs - challenge.issuedAtMs >= CHALLENGE_LIFETIME_MS) {
          pending.delete(value);
        }
      }

      const value = Buffer.from(options.bytes(32)).toString('base64url');

      pending.set(value, {
        sessionID: asked.sessionID,
        operation: asked.operation,
        inputDigest: asked.inputDigest,
        issuedAtMs: nowMs,
      });

      return { challenge: value, rpID: first.rpID, timeoutMs: CHALLENGE_LIFETIME_MS };
    },

    verify: async (check) => {
      const assertion = ASSERTION.safeParse(check.evidence);

      if (!assertion.success) {
        return null;
      }

      const value = parseChallenge(assertion.data.response.clientDataJSON);
      const challenge = value === null ? undefined : pending.get(value);

      // Another session's challenge stays for the session that asked.
      if (value === null || challenge === undefined || challenge.sessionID !== check.sessionID) {
        return null;
      }

      // One try, passed or failed, uses a challenge up.
      pending.delete(value);

      if (!isChallengeFor(challenge, check, options.clock.now())) {
        return null;
      }

      const live = await options.passkeys.readLive();

      const passkey = live.find((one) => one.credentialID === assertion.data.id);

      if (passkey === undefined) {
        return null;
      }

      const counter = await readVerifiedCounter(passkey, value, {
        ...assertion.data,
        clientExtensionResults: {},
      });

      if (counter === null || !(await options.passkeys.writeUse(passkey.passkeyID, counter))) {
        return null;
      }

      return { transport: PASSKEY_TRANSPORT, evidence: { passkeyID: passkey.passkeyID } };
    },
  };
}

const CLIENT_DATA = z.object({ challenge: z.string() });

function parseChallenge(clientDataJSON: string): string | null {
  try {
    const text = Buffer.from(clientDataJSON, 'base64url').toString('utf8');
    const parsed = CLIENT_DATA.safeParse(JSON.parse(text));

    return parsed.success ? parsed.data.challenge : null;
  } catch {
    return null;
  }
}

function isChallengeFor(challenge: PendingChallenge, check: PresenceCheck, nowMs: number): boolean {
  return (
    nowMs - challenge.issuedAtMs < CHALLENGE_LIFETIME_MS &&
    challenge.operation === check.operation &&
    challenge.inputDigest === check.inputDigest
  );
}

// The library throws on a wrong origin, a missing user verification, a stuck counter or broken
// data, and reports a bad signature as unverified. Each means no proof.
async function readVerifiedCounter(
  passkey: LivePasskey,
  expectedChallenge: string,
  response: AuthenticationResponseJSON,
): Promise<number | null> {
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: passkey.origin,
      expectedRPID: passkey.rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialID,
        publicKey: passkey.publicKey,
        counter: passkey.counter,
      },
    });

    return result.verified ? result.authenticationInfo.newCounter : null;
  } catch {
    return null;
  }
}
