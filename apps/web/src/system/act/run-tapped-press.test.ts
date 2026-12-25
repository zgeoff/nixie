import { expect, test } from 'bun:test';
import type { PasskeyAnswer } from '../passkeys/create-passkey-desk.ts';
import type { PromptEnd, TapOpener, TapOptions } from '../passkeys/types.ts';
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

  // What a module adds to the tap; nothing by default.
  const opener: { current: TapOpener } = {
    current: {
      pickOptions: (asked) => ({ kind: 'offered', options: asked.options }),
      openKey: () => Promise.resolve({ kind: 'none' }),
    },
  };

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
      get tapOpener() {
        return opener.current;
      },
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
    opener,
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
    ctx.stub.updateValue('reminders.cancel', { reminderID: 'reminder-1' });
  };

  const ended = await ctx.press();

  expect({ ended, calls: ctx.stub.calls, asked: ctx.stub.askedTaps }).toStrictEqual({
    ended: { kind: 'done', actionID: 'action-stub', value: { reminderID: 'reminder-1' } },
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
    ctx.stub.updateValue('reminders.cancel', { reminderID: 'reminder-1' });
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

test('it offers what the module that opens locks picked, and sends the key it opened beside the tap', async () => {
  const ctx = setupTest();
  const seen: string[] = [];

  ctx.opener.current = {
    pickOptions: (asked) => ({
      kind: 'offered',
      options: { ...asked.options, allowCredentials: [{ id: 'fern', type: 'public-key' }] },
    }),
    openKey: (_asked, answered) => {
      seen.push(answered.credentialID);

      return Promise.resolve({ kind: 'opened', key: { keyID: 'gate-1', key: 'a2V5' } });
    },
  };

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  ctx.later.answer = () => {
    ctx.stub.updateValue('reminders.cancel', { reminderID: 'reminder-1' });
  };

  await ctx.press();

  expect({ seen, offered: ctx.offered, sent: ctx.stub.calls.at(-1) }).toStrictEqual({
    seen: ['fern'],
    offered: [['fern']],
    sent: {
      operation: 'reminders.cancel',
      input: { reminderID: 'reminder-1' },
      clientActionID: 'press-1',
      tap: { evidence: { id: 'fern' }, key: { keyID: 'gate-1', key: 'a2V5' } },
    },
  });
});

test('it opens no sheet and sends no tap when that module says why nothing here opens it', async () => {
  const ctx = setupTest();
  const closed = { kind: 'lock-closed', sentence: 'The gate is rusted shut.' } as const;

  ctx.opener.current = {
    pickOptions: () => closed,
    openKey: () => Promise.resolve(closed),
  };

  const ended = await ctx.press();

  expect({ ended, shown: ctx.shown, calls: ctx.stub.calls.length }).toStrictEqual({
    ended: closed,
    shown: [],
    calls: 1,
  });
});
