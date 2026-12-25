import { expect, test } from 'bun:test';
import { runTappedPress } from '../../system/act/run-tapped-press.ts';
import type { PromptEnd, TapOptions } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { sealLockKey } from './cipher/test-utils/seal-lock-key.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { lockTapOpener } from './lock-tap-opener.ts';

// A page whose session has the vault, on a browser whose sheets the test answers.
function setupTest() {
  const stub = buildStubNixie({}, {});

  // The credentials that each sheet offered, in order.
  const offered: string[][] = [];

  // What each sheet the browser opens ends with, in order.
  const sheets: PromptEnd[] = [];

  // What nixie answers once a sheet was answered, as it does when it checked the tap.
  const later: { answer: (() => void) | null } = { answer: null };

  const nixie = {
    ...stub.nixie,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: {
        ...stub.nixie.passkeys.prompts,
        tap: (options: TapOptions) => {
          offered.push(options.allowCredentials.map((credential) => credential.id));
          later.answer?.();

          return Promise.resolve(sheets.shift() ?? ({ kind: 'cancelled' } as const));
        },
      },
      tapOpener: lockTapOpener,
    },
  };

  stub.updateResult('reminders.cancel', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  return {
    stub,
    sheets,
    offered,
    later,
    press: () =>
      runTappedPress(
        nixie,
        'reminders.cancel',
        { reminderID: 'reminder-1' },
        {
          clientActionID: 'press-1',
          onRetry: () => {},
          onWait: () => {},
          onSend: () => {},
          waitForPress: () => Promise.resolve(),
        },
      ),
  };
}

test('it offers only passkeys with a copy of the key, and sends no tap when what nixie sealed does not open', async () => {
  const ctx = setupTest();

  const pair = await createLockKeyPair();

  const derived = new Uint8Array(32).fill(7);

  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const copy = await createLockCopy(pair.privateKey, {
    material: derived,
    salt,
    credentialID: 'fern',
    publicKey: pair.publicKey,
  });

  ctx.stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [
        { id: 'moss', type: 'public-key' },
        { id: 'fern', type: 'public-key' },
      ],
      userVerification: 'required',
    },
    passkeys: [
      { passkeyID: 'passkey-1', credentialID: 'moss' },
      { passkeyID: 'passkey-2', credentialID: 'fern' },
    ],
    tapKey: {
      salt,
      copies: [{ passkeyID: 'passkey-2', copy: String(copy) }],
      opens: {
        keyID: 'lock-1',
        sealedKey: 'c2VhbGVk',
      },
    },
  });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived,
  });

  const ended = await ctx.press();

  expect({ ended, offered: ctx.offered, calls: ctx.stub.calls.length }).toStrictEqual({
    ended: {
      kind: 'lock-closed',
      sentence:
        'What nixie holds for this passkey did not open. Use another passkey or the recovery code.',
    },
    offered: [['fern']],
    calls: 1,
  });
});

test('it sends the opened key of the lock beside the tap', async () => {
  const ctx = setupTest();

  const pair = await createLockKeyPair();

  const derived = new Uint8Array(32).fill(7);

  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const copy = await createLockCopy(pair.privateKey, {
    material: derived,
    salt,
    credentialID: 'fern',
    publicKey: pair.publicKey,
  });

  const lockKey = new Uint8Array(32).fill(7);

  const sealedKey = await sealLockKey(lockKey, pair.publicKey);

  ctx.stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [
        { id: 'moss', type: 'public-key' },
        { id: 'fern', type: 'public-key' },
      ],
      userVerification: 'required',
    },
    passkeys: [
      { passkeyID: 'passkey-1', credentialID: 'moss' },
      { passkeyID: 'passkey-2', credentialID: 'fern' },
    ],
    tapKey: {
      salt,
      copies: [{ passkeyID: 'passkey-2', copy: String(copy) }],
      opens: {
        keyID: 'lock-1',
        sealedKey,
      },
    },
  });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived,
  });

  ctx.later.answer = () => {
    ctx.stub.updateValue('reminders.cancel', { reminderID: 'reminder-1' });
  };

  const ended = await ctx.press();

  expect({ ended: ended.kind, sent: ctx.stub.calls.at(-1) }).toStrictEqual({
    ended: 'done',
    sent: {
      operation: 'reminders.cancel',
      input: { reminderID: 'reminder-1' },
      clientActionID: 'press-1',
      tap: {
        evidence: { id: 'fern' },
        key: {
          keyID: 'lock-1',
          key: lockKey.toBase64({ alphabet: 'base64url', omitPadding: true }),
        },
      },
    },
  });
});

test('it opens no sheet when no passkey here holds a copy of the key', async () => {
  const ctx = setupTest();

  ctx.stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [{ id: 'moss', type: 'public-key' }],
      userVerification: 'required',
    },
    passkeys: [{ passkeyID: 'passkey-1', credentialID: 'moss' }],
    tapKey: {
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      copies: [],
      opens: { keyID: 'lock-1', sealedKey: 'c2VhbGVk' },
    },
  });

  const ended = await ctx.press();

  expect({ ended, offered: ctx.offered, calls: ctx.stub.calls.length }).toStrictEqual({
    ended: {
      kind: 'lock-closed',
      sentence:
        'This passkey opens no locked secret yet. Open Locked secrets to give it a copy of the key.',
    },
    offered: [],
    calls: 1,
  });
});
