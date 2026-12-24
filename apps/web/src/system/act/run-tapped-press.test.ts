import { expect, test } from 'bun:test';
import { createLockKeyPair } from '../locked-secrets/cipher/create-lock-key-pair.ts';
import { sealLockKey } from '../locked-secrets/cipher/test-utils/seal-lock-key.ts';
import { createLockCopy } from '../locked-secrets/create-lock-copy.ts';
import type { PasskeyAnswer } from '../passkeys/create-passkey-desk.ts';
import type { PromptEnd, TapOptions } from '../passkeys/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { runTappedPress } from './run-tapped-press.ts';

function setupTest() {
  const stub = buildStubNixie({}, {});
  const clock = { nowMs: 0 };
  const shown: string[] = [];

  // The credentials that each sheet offered, in order.
  const offered: string[][] = [];

  // What each sheet the browser opens ends with, in order.
  const sheets: PromptEnd[] = [];
  const pages: PasskeyAnswer[] = [];

  // What nixie answers once a sheet was answered, as it does when it checked the tap.
  const later: { answer: (() => void) | null } = { answer: null };

  const nixie = {
    ...stub.nixie,
    now: () => clock.nowMs,
    passkeys: {
      prompts: {
        tap: (options: TapOptions) => {
          shown.push(options.challenge);
          offered.push(options.allowCredentials.map((credential) => credential.id));
          later.answer?.();

          return Promise.resolve(sheets.shift() ?? ({ kind: 'cancelled' } as const));
        },
        makePasskey: () => Promise.resolve({ kind: 'cancelled' } as const),
      },
      request: () => Promise.resolve(pages.shift() ?? ('left' as const)),
    },
  };

  stub.updateResult('reminders.cancel', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  return {
    stub,
    clock,
    sheets,
    pages,
    shown,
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
          waitForPress: () => {
            clock.nowMs += 60_000;

            return Promise.resolve();
          },
        },
      ),
  };
}

test('it sends a press that takes a tap again under its first ID, with the tap', async () => {
  const ctx = setupTest();

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  ctx.later.answer = () => {
    ctx.stub.updateValue('reminders.cancel', { kind: 'cancelled' });
  };

  const ended = await ctx.press();

  expect({ ended, calls: ctx.stub.calls, asked: ctx.stub.askedTaps }).toStrictEqual({
    ended: { kind: 'done', actionID: 'action-stub', value: { kind: 'cancelled' } },
    calls: [
      {
        operation: 'reminders.cancel',
        input: { reminderID: 'reminder-1' },
        clientActionID: 'press-1',
      },
      {
        operation: 'reminders.cancel',
        input: { reminderID: 'reminder-1' },
        clientActionID: 'press-1',
        tap: { evidence: { id: 'fern' } },
      },
    ],
    asked: [{ kind: 'act', operation: 'reminders.cancel', input: { reminderID: 'reminder-1' } }],
  });
});

test('it ends as cancelled when you close the sheet, and sends nothing more', async () => {
  const ctx = setupTest();

  ctx.sheets.push({ kind: 'cancelled' });

  const ended = await ctx.press();

  expect({ ended, calls: ctx.stub.calls.length }).toStrictEqual({
    ended: { kind: 'tap-cancelled' },
    calls: 1,
  });
});

test('it opens the sheet on the same options at the next press, when the browser wanted one', async () => {
  const ctx = setupTest();

  ctx.sheets.push({ kind: 'needs-press' }, { kind: 'cancelled' });

  await ctx.press();

  expect(ctx.shown).toStrictEqual(['challenge-1', 'challenge-1']);
});

test('it asks for new options at the next press once the first ones lapsed', async () => {
  const ctx = setupTest();

  ctx.sheets.push(
    { kind: 'needs-press' },
    { kind: 'needs-press' },
    { kind: 'needs-press' },
    { kind: 'needs-press' },
    { kind: 'needs-press' },
    { kind: 'cancelled' },
  );

  await ctx.press();

  expect(ctx.shown).toStrictEqual([
    'challenge-1',
    'challenge-1',
    'challenge-1',
    'challenge-1',
    'challenge-1',
    'challenge-2',
  ]);
});

test('it takes you through adding a passkey first when nixie holds none, then finishes the press', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('reminders.cancel', {
    kind: 'needs-tap',
    level: 'recent',
    hasPasskey: false,
  });

  ctx.pages.push('added');

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  ctx.later.answer = () => {
    ctx.stub.updateValue('reminders.cancel', { kind: 'cancelled' });
  };

  const ended = await ctx.press();

  expect(ended).toMatchObject({ kind: 'done' });
});

test('it ends with no passkey when you leave the page that adds one', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('reminders.cancel', {
    kind: 'needs-tap',
    level: 'recent',
    hasPasskey: false,
  });

  ctx.pages.push('left');

  const ended = await ctx.press();

  expect({ ended, shown: ctx.shown }).toStrictEqual({ ended: { kind: 'no-passkey' }, shown: [] });
});

test('it says what nixie refused about the input when it asks for no tap', async () => {
  const ctx = setupTest();

  const refused = {
    kind: 'invalid' as const,
    issues: [{ path: ['reminderID'], message: 'too long' }],
  };

  ctx.stub.updateAskedTap(refused);

  const ended = await ctx.press();

  expect({ ended, shown: ctx.shown }).toStrictEqual({ ended: refused, shown: [] });
});

test('it asks for one more tap when nixie no longer knew the first, as after a restart', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('reminders.cancel', { kind: 'tap-refused', why: 'unknown-challenge' });

  ctx.sheets.push(
    { kind: 'answered', response: { id: 'fern' }, credentialID: 'fern', derived: null },
    { kind: 'answered', response: { id: 'fern' }, credentialID: 'fern', derived: null },
    { kind: 'answered', response: { id: 'fern' }, credentialID: 'fern', derived: null },
  );

  const ended = await ctx.press();

  expect({ ended, shown: ctx.shown.length }).toStrictEqual({
    ended: { kind: 'tap-refused', why: 'unknown-challenge' },
    shown: 2,
  });
});

test('it ends at once with a tap that failed the check', async () => {
  const ctx = setupTest();

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  ctx.later.answer = () => {
    ctx.stub.updateResult('reminders.cancel', { kind: 'tap-refused', why: 'no-proof' });
  };

  const ended = await ctx.press();

  expect({ ended, shown: ctx.shown.length }).toStrictEqual({
    ended: { kind: 'tap-refused', why: 'no-proof' },
    shown: 1,
  });
});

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
    lock: {
      salt,
      copies: [{ passkeyID: 'passkey-2', copy: String(copy) }],
      opens: {
        lockID: 'lock-1',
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
    ended: { kind: 'lock-closed', why: 'bad-copy' },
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
    lock: {
      salt,
      copies: [{ passkeyID: 'passkey-2', copy: String(copy) }],
      opens: {
        lockID: 'lock-1',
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
    ctx.stub.updateValue('reminders.cancel', { kind: 'cancelled' });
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
          lockID: 'lock-1',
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
    lock: {
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      copies: [],
      opens: { lockID: 'lock-1', sealedKey: 'c2VhbGVk' },
    },
  });

  const ended = await ctx.press();

  expect({ ended, shown: ctx.shown, calls: ctx.stub.calls.length }).toStrictEqual({
    ended: { kind: 'lock-closed', why: 'no-copy' },
    shown: [],
    calls: 1,
  });
});
