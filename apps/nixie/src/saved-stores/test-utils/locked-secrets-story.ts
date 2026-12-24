import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { addStoryPasskey } from './add-story-passkey.ts';
import { answerStoryTap } from './answer-story-tap.ts';
import { enrolStoryDevice } from './enrol-story-device.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeStoryTap } from './write-story-tap.ts';

// The public half of a key pair that was made once for this story. Nobody kept the private half.
const PUBLIC_KEY =
  'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA1P6JPbY5x94WNaxRsv8_lGtawkgq2uQ05wBnSVRfOk6KGRfXAx-n2Lwx7gBkD58OmrSJQmvtXbbIfknDsvJJ7lqUBsmZGQeJyNyPSmg80JrvP5qOGQ4qJdvDw3YUAwklmutsPDuSz2se4EiF6AP711h8ukh6HJ4hx1CguWADELv4WJSFo-GIDXo_0uIl7eQr5Jg8rDMXF4SH7ZIpC4i3a77w4phq2dbx7dHLhAWRzA0bUq32KZcBNVMG8SabXE-vEgBgF7Iz6O8-m5ikYkXmhB-QNJ2AiIOnVIrmqrN1r0dR3YCiwEtmorz_2dFXHYPEcuLdDogIFoLV0CAINGXbSVAHQ2wz_Sf9ayVv60_kMT6zZVnQ8rddoYsrISu6BlDZRpaKyp_1tNR3M9B3KPbyzEgzU9aY-c9co7Lvon6DyX9TtOrmx9phArFIA03R9Sh9m_7eojLiAy7kJxBhYHMfG_uqyV2Oj23HsiF9dgBHQWhOmPPS0L1UAQCm8JeBu8EpAgMBAAE';

const setUp = z.object({ publicKeyDigest: z.string(), recoveryVersion: z.number() });

// A browser that sets up locks, a password and a card part under locks of their own, a second passkey
// with a copy of the key, and a recovery code that was replaced. nixie can't tell what a copy holds, so
// each one here is made up.
export const LOCKED_SECRETS_STORY: StoryPart = {
  feature: 'vault',
  name: 'locked-secrets',
  origin: 'https://nixie.example',
  write: async (nixie) => {
    const issued = await nixie.actAs('host', 'devices.issue-operator-code', { sessionKind: 'app' });

    const laptop = await enrolStoryDevice(
      nixie,
      { clientActionID: 'laptop-1', deviceName: 'Greenhouse laptop' },
      issued,
    );

    const sessionID = laptop.sessionID;

    const first = await addStoryPasskey(nixie, sessionID, {
      clientActionID: 'passkey-1',
      by: { kind: 'sign-in-code' },
    });

    const actWithTap = async (operation: string, input: JsonObject) => {
      const presence = await writeStoryTap(nixie, sessionID, first.authenticator, {
        kind: 'act',
        operation,
        inputDigest: operation,
      });

      return nixie.actOn(sessionID, operation, input, presence);
    };

    const pair = await actWithTap('vault.set-up-lock', {
      publicKey: PUBLIC_KEY,
      passkeyID: first.passkeyID,
      copy: 'A'.repeat(64),
      recoveryCopy: 'B'.repeat(64),
    });

    const gate = await writeEntry(nixie, 'gate');
    const giftCard = await writeEntry(nixie, 'gift-card');

    await nixie.act('shed.lock', { ref: gate });
    await nixie.act('shed.lock', { ref: giftCard });

    const evidence = await answerStoryTap(nixie, sessionID, first.authenticator, {
      kind: 'add-passkey',
    });

    const second = await addStoryPasskey(nixie, sessionID, {
      clientActionID: 'passkey-2',
      by: { kind: 'tap', evidence },
    });

    const made = setUp.parse(pair);
    const publicKeyDigest = made.publicKeyDigest;

    await actWithTap('vault.add-lock-copy', {
      publicKeyDigest,
      passkeyID: second.passkeyID,
      copy: 'C'.repeat(64),
    });

    await actWithTap('vault.replace-recovery-copy', {
      publicKeyDigest,
      replaces: made.recoveryVersion,
      recoveryCopy: 'D'.repeat(64),
    });
  },
  reads: [
    { operation: 'shed.list', input: {} },
    { operation: 'devices.list-passkeys', input: {} },
    { operation: 'vault.read-lock', input: {} },
  ],
};

const kept = z.object({ ref: z.string() });

async function writeEntry(nixie: StoryNixie, name: string): Promise<string> {
  const secret = await nixie.act('shed.keep-entry', { name });

  return kept.parse(secret).ref;
}
