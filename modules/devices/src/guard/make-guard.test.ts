import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Policy, Presence, Ruling } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { createDevices } from '../create-devices.ts';
import { createTestAuthenticator } from '../test-utils/create-test-authenticator.ts';
import type { TestAuthenticator } from '../test-utils/create-test-authenticator.ts';

async function setupTest() {
  const owner = { id: 'owner', label: 'Owner' };
  const helper = { id: 'helper', label: 'Helper' };

  const signedIn = createDevices({
    onPasskeyAdded: [],
    onPasskeyEnd: [],
    readPasskeyNeeds: null,
    sessionKinds: [{ name: 'app', actor: owner }],
    origin: 'https://nixie.example',
    transport: 'http',
    whileLocked: [{ operation: 'garden.sow', by: 'idle' }],
  });

  const sown: string[] = [];

  // What a test runs while an action prepares, and how the distribution's policy rules a new one.
  const garden: {
    whilePreparing: () => Promise<void>;
    ruling: Ruling['kind'];
    signOutRuling: Ruling['kind'];
    takesTap: boolean;
  } = {
    whilePreparing: () => Promise.resolve(),
    ruling: 'allow',
    signOutRuling: 'allow',
    takesTap: false,
  };

  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const sowInput = z.object({ bed: z.string() });
  const net = createTestPassNetwork();

  const feature = kit.feature({
    workers: [
      kit.worker({
        name: 'look',
        everyMs: 60_000,
        reaches: () => [{ origin: 'https://weather.example' }],
        work: async (context) => {
          await context.network.fetch('https://weather.example/today');
        },
      }),
    ],
    operations: {
      'garden.sow': kit.operation({
        description: 'Sows a bed.',
        input: sowInput,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: (input) => ({ sentence: `Sow ${input.bed}.`, fields: [] }),
        prepare: () => garden.whilePreparing(),
        apply: (_tx, input) => {
          sown.push(input.bed);

          return Promise.resolve(done(null));
        },
      }),
    },
  });

  // Resolves once nixie has checked an answer, before the write that holds it.
  const answerChecked = Promise.withResolvers<void>();

  const policy: Policy = (_wired, input) => {
    if (input.operation === 'kernel.answer') {
      answerChecked.resolve();
    }

    const given = input.check.kind === 'answer' ? input.check.presence : input.presence;
    const isJudged = input.operation === 'garden.sow' && input.actor.id === owner.id;
    const isAnswered = input.operation === 'garden.sow' && input.check.kind === 'answer';

    const isRefused =
      garden.takesTap &&
      (isJudged || isAnswered) &&
      (given === null || !signedIn.isPresent(given, 'recent'));

    if (isRefused) {
      return Promise.resolve({
        kind: 'deny',
        reason: { text: 'it needs a tap', credits: [] },
        canRetry: true,
      });
    }

    return Promise.resolve({
      kind: match(input)
        .with({ operation: 'garden.sow', check: { kind: 'new' } }, () => garden.ruling)
        .with({ operation: 'devices.sign-out-all' }, () => garden.signOutRuling)
        .otherwise(() => 'allow' as const),
      reason: { text: 'as set', credits: [] },
    });
  };

  const testHost = await startTestHost({
    features: [feature],
    services: [signedIn],
    actors: [owner, helper],
    workers: 'running',
    network: net.network,
    policy: signedIn.guard(policy),
  });

  const host = testHost.host;

  const actFor = (actor: typeof owner, sessionID: string) =>
    host.capability(
      actor,
      ['garden.sow', 'kernel.answer', 'kernel.questions', 'kernel.pause', 'kernel.resume'],
      { cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }], transport: 'http' },
    );

  // Taps for any act, as the web server does before it.
  const tap = async (sessionID: string, authenticator: TestAuthenticator) => {
    const purpose = { kind: 'act', operation: 'garden.sow', inputDigest: 'digest' } as const;

    const asked = await signedIn.taps.ask({ sessionID, purpose });

    invariant(asked.kind === 'asked', 'a passkey can answer');

    const evidence = await authenticator.assert(asked.options);
    const tapped = await signedIn.taps.verify({ sessionID, purpose, evidence });

    invariant(tapped.kind === 'tapped', 'the passkey answers');

    return tapped;
  };

  return {
    garden,
    net,

    // Queues the end of the session behind the check of an answer, and so ahead of the write that
    // holds it.
    signOutOnceChecked: async (sessionID: string): Promise<void> => {
      await answerChecked.promise;

      await testHost.write(signedIn.owner, async (tx) => {
        await tx.append({
          kind: 'devices.revoked',
          subject: { type: SESSION_SUBJECT_TYPE, id: sessionID },
          payload: { revokedBy: 'owner', actionDigest: null, how: 'signed-out' },
        });
      });
    },
    sown,
    signOutAll: () =>
      host.capability(helper, ['devices.sign-out-all']).act('devices.sign-out-all', {}),
    signOutAllFrom: (sessionID: string) =>
      host
        .capability(owner, ['devices.sign-out-all'], {
          cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }],
        })
        .act('devices.sign-out-all', {}),
    advance: (durationMs: number) => {
      testHost.clock.advance(durationMs);
    },
    addPasskey: async (sessionID: string) => {
      const begun = await signedIn.passkeys.begin({
        sessionID,
        by: { kind: 'sign-in-code' },
        endsOthers: false,
      });

      invariant(begun.kind === 'begun', 'the sign-in code allows a passkey');

      const authenticator = await createTestAuthenticator();

      const added = await signedIn.passkeys.finish({
        sessionID,
        clientActionID: 'add-1',
        response: await authenticator.register(begun.options),
        label: null,
      });

      invariant(added.kind === 'added', 'the passkey is stored');

      return { authenticator, passkeyID: added.passkeyID };
    },
    tap: async (sessionID: string, authenticator: TestAuthenticator): Promise<Presence> => {
      const tapped = await tap(sessionID, authenticator);

      return tapped.presence;
    },
    openWindow: async (sessionID: string, authenticator: TestAuthenticator): Promise<Presence> => {
      const tapped = await tap(sessionID, authenticator);

      await tapped.settle(true);

      const window = await signedIn.taps.readWindow(sessionID);

      invariant(window !== null, 'the tap opened a window');

      return window;
    },
    removePasskey: async (passkeyID: string): Promise<void> => {
      await testHost.capability().act('devices.revoke-passkey', { passkeyID });
    },
    asOwner: (sessionID: string) => actFor(owner, sessionID),
    asHelper: (sessionID: string) => actFor(helper, sessionID),
    enrol: async (deviceName: string): Promise<string> => {
      const operator = testHost.capability();

      const issued = await operator.act('devices.issue-operator-code', {});

      invariant(issued.kind === 'done', 'the host makes a code');

      const enrolled = await operator.act('devices.enrol', {
        clientActionID: `enrol-${deviceName}`,
        code: issued.value.code,
        deviceName,
      });

      invariant(
        enrolled.kind === 'done' && enrolled.value.kind === 'enrolled',
        'the code signs the device in',
      );

      return enrolled.value.sessionID;
    },
    lock: async (sessionID: string): Promise<void> => {
      const locked = await testHost
        .capability(undefined, { cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }] })
        .act('devices.lock', {});

      invariant(locked.kind === 'done', 'the browser locks');
    },
    setAutoLock: async (sessionID: string, afterMinutes: number): Promise<void> => {
      await testHost
        .capability(undefined, { cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }] })
        .act('devices.set-auto-lock', { afterMinutes });
    },
    unlock: async (
      sessionID: string,
      authenticator: TestAuthenticator,
      lockNumber: number,
    ): Promise<void> => {
      const asked = await signedIn.taps.ask({ sessionID, purpose: { kind: 'unlock', lockNumber } });

      invariant(asked.kind === 'asked', 'a passkey can answer');

      const evidence = await authenticator.assert(asked.options);
      const opened = await signedIn.unlock({ sessionID, lockNumber, evidence });

      invariant(opened.kind === 'open', 'the passkey opens the browser');
    },
    revoke: async (sessionID: string): Promise<void> => {
      await testHost.capability().act('devices.revoke', { sessionID });
    },

    // The answer that approves the one open card, as the user saw it.
    readApproval: async (sessionID: string) => {
      const listed = await actFor(owner, sessionID).act('kernel.questions', { state: 'open' });

      const question = listed.kind === 'done' ? listed.value[0] : undefined;

      invariant(question?.description.kind === 'drawn', 'one card is open');

      return {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      };
    },
  };
}

test.each(['ask', 'deny'] as const)(
  'it signs every device out under a policy that would %s',
  async (ruling) => {
    const ctx = await setupTest();

    await ctx.enrol('Laptop');

    ctx.garden.signOutRuling = ruling;

    const ended = await ctx.signOutAll();

    expect(ended).toMatchObject({ kind: 'done', value: { ended: 1 } });
  },
);

test('it leaves a full sign-out that a device asks for to the policy', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');

  ctx.garden.signOutRuling = 'deny';

  const ended = await ctx.signOutAllFrom(laptop);

  expect(ended.kind).toBe('denied');
});

test('it writes nothing for an action whose session was signed out while it prepared', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');

  ctx.garden.whilePreparing = () => ctx.revoke(laptop);

  const result = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' });

  expect({ result, sown: ctx.sown }).toMatchObject({
    result: {
      kind: 'denied',
      reason: { text: 'The device that asked for this was signed out.' },
    },
    sown: [],
  });
});

test('it leaves an action of a live session to the policy it guards', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const allowed = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' });

  ctx.garden.ruling = 'deny';

  const denied = await ctx.asOwner(laptop).act('garden.sow', { bed: 'roses' });

  expect({ allowed: allowed.kind, denied, sown: ctx.sown }).toMatchObject({
    allowed: 'done',
    denied: { kind: 'denied', reason: { text: 'as set' } },
    sown: ['herbs'],
  });
});

test('it approves nothing for a browser signed out between its check and its answer', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const desk = await ctx.enrol('Desk');

  ctx.garden.ruling = 'ask';

  await ctx.asOwner(desk).act('garden.sow', { bed: 'herbs' });

  const approval = await ctx.readApproval(desk);

  const checked = ctx.asOwner(laptop);

  await ctx.revoke(laptop);

  const answered = await checked.act('kernel.answer', approval);
  const stillOpen = await ctx.readApproval(desk);

  expect({ answered: answered.kind, sown: ctx.sown, stillOpen }).toStrictEqual({
    answered: 'denied',
    sown: [],
    stillOpen: approval,
  });
});

test('it approves nothing for a browser signed out while the approved action prepared', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const desk = await ctx.enrol('Desk');

  ctx.garden.ruling = 'ask';

  await ctx.asOwner(desk).act('garden.sow', { bed: 'herbs' });

  const approval = await ctx.readApproval(desk);

  ctx.garden.whilePreparing = () => ctx.revoke(laptop);

  await ctx.asOwner(laptop).act('kernel.answer', approval);

  expect(ctx.sown).toStrictEqual([]);
});

test('it lets work go on that a session started and another actor does', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');

  await ctx.revoke(laptop);

  const result = await ctx.asHelper(laptop).act('garden.sow', { bed: 'herbs' });

  expect({ result: result.kind, sown: ctx.sown }).toStrictEqual({
    result: 'done',
    sown: ['herbs'],
  });
});

test('it runs an answer held during a pause after its browser signed out', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const desk = await ctx.enrol('Desk');

  ctx.garden.ruling = 'ask';

  await ctx.asHelper(desk).act('garden.sow', { bed: 'herbs' });
  await ctx.asOwner(desk).act('kernel.pause', {});

  const approval = await ctx.readApproval(desk);

  await ctx.asOwner(laptop).act('kernel.answer', approval);
  await ctx.revoke(laptop);
  await ctx.asOwner(desk).act('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.sown).toStrictEqual(['herbs']);
  });
});

test('it lets background work reach a place that the policy allows', async () => {
  const ctx = await setupTest();

  await waitFor(() => {
    expect(ctx.net.requests).toContain('https://weather.example/today');
  });
});

test('it writes nothing for a tap whose passkey was removed while the action prepared', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);
  const presence = await ctx.tap(laptop, passkey.authenticator);

  ctx.garden.takesTap = true;
  ctx.garden.whilePreparing = () => ctx.removePasskey(passkey.passkeyID);

  const refused = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' }, { presence });

  expect({ refused, sown: ctx.sown }).toStrictEqual({
    refused: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'it needs a tap', credits: [] },
    },
    sown: [],
  });
});

test('it writes nothing for a tap whose window ended while the action prepared', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);
  const presence = await ctx.openWindow(laptop, passkey.authenticator);

  ctx.garden.takesTap = true;

  const sown = await ctx.asOwner(laptop).act('garden.sow', { bed: 'peas' }, { presence });

  ctx.garden.whilePreparing = () => {
    ctx.advance(10 * 60 * 1000);

    return Promise.resolve();
  };

  const refused = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' }, { presence });

  expect({ first: sown.kind, refused, sown: ctx.sown }).toStrictEqual({
    first: 'done',
    refused: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'it needs a tap', credits: [] },
    },
    sown: ['peas'],
  });
});

test('it lets an action that takes no tap through with one that no longer stands', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);
  const presence = await ctx.tap(laptop, passkey.authenticator);

  await ctx.removePasskey(passkey.passkeyID);

  const result = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' }, { presence });

  expect(result.kind).toBe('done');
});

test('it runs an answer held during a pause after its window ended', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);
  const presence = await ctx.openWindow(laptop, passkey.authenticator);

  ctx.garden.ruling = 'ask';

  await ctx.asHelper(laptop).act('garden.sow', { bed: 'herbs' });
  await ctx.asOwner(laptop).act('kernel.pause', {});

  ctx.garden.takesTap = true;

  const approval = await ctx.readApproval(laptop);

  await ctx.asOwner(laptop).act('kernel.answer', approval, { presence });

  ctx.advance(10 * 60 * 1000);

  await ctx.asOwner(laptop).act('kernel.resume', {});

  await waitFor(() => {
    expect(ctx.sown).toStrictEqual(['herbs']);
  });
});

test('it opens the card again when the window had ended before the answer was held', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);
  const presence = await ctx.openWindow(laptop, passkey.authenticator);

  ctx.garden.ruling = 'ask';

  await ctx.asHelper(laptop).act('garden.sow', { bed: 'herbs' });
  await ctx.asOwner(laptop).act('kernel.pause', {});

  const approval = await ctx.readApproval(laptop);

  ctx.advance(10 * 60 * 1000);

  const held = await ctx.asOwner(laptop).act('kernel.answer', approval, { presence });

  ctx.garden.takesTap = true;

  await ctx.asOwner(laptop).act('kernel.resume', {});

  await waitFor(async () => {
    const result = await ctx.readApproval(laptop);

    expect(result).toStrictEqual(approval);
  });

  expect({ held, sown: ctx.sown }).toStrictEqual({
    held: expect.objectContaining({
      kind: 'done',
      value: expect.objectContaining({ kind: 'held' }),
    }),
    sown: [],
  });
});

test('it opens the card again when the passkey that approved it in a pause was removed', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);
  const presence = await ctx.tap(laptop, passkey.authenticator);

  ctx.garden.ruling = 'ask';

  await ctx.asHelper(laptop).act('garden.sow', { bed: 'herbs' });
  await ctx.asOwner(laptop).act('kernel.pause', {});

  ctx.garden.takesTap = true;

  const approval = await ctx.readApproval(laptop);

  await ctx.asOwner(laptop).act('kernel.answer', approval, { presence });
  await ctx.removePasskey(passkey.passkeyID);
  await ctx.asOwner(laptop).act('kernel.resume', {});

  await waitFor(async () => {
    const result = await ctx.readApproval(laptop);

    expect(result).toStrictEqual(approval);
  });

  expect(ctx.sown).toStrictEqual([]);
});

test('it holds no answer of a browser that was signed out before the hold', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const desk = await ctx.enrol('Desk');

  ctx.garden.ruling = 'ask';

  await ctx.asHelper(desk).act('garden.sow', { bed: 'herbs' });

  const approval = await ctx.readApproval(desk);

  await ctx.asOwner(desk).act('kernel.pause', {});

  const signedOut = ctx.signOutOnceChecked(laptop);

  const answered = await ctx.asOwner(laptop).act('kernel.answer', approval);

  await signedOut;

  await ctx.asOwner(desk).act('kernel.resume', {});

  const stillOpen = await ctx.readApproval(desk);

  expect({ answered: answered.kind, sown: ctx.sown, stillOpen }).toStrictEqual({
    answered: 'denied',
    sown: [],
    stillOpen: approval,
  });
});

test('it writes nothing for an action whose browser was locked while it prepared', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');

  await ctx.addPasskey(laptop);

  ctx.garden.whilePreparing = () => ctx.lock(laptop);

  const result = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' });

  expect({ result, sown: ctx.sown }).toStrictEqual({
    result: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: { text: 'The browser that asked for this is locked.', credits: [] },
    },
    sown: [],
  });
});

test('it uses up no key for an action of a locked browser, so the same press goes through once it is open', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);

  await ctx.lock(laptop);

  const locked = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' }, { once: 'press-1' });

  await ctx.unlock(laptop, passkey.authenticator, 1);

  const opened = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' }, { once: 'press-1' });

  expect({ locked: locked.kind, opened: opened.kind, sown: ctx.sown }).toStrictEqual({
    locked: 'denied',
    opened: 'done',
    sown: ['herbs'],
  });
});

test('it runs what a browser may still do after an idle lock, and not after a lock you press', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');

  await ctx.addPasskey(laptop);
  await ctx.setAutoLock(laptop, 1);

  ctx.advance(60_000);

  const idle = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' });
  const other = await ctx.asOwner(laptop).act('kernel.questions', { state: 'open' });

  await ctx.lock(laptop);

  const pressed = await ctx.asOwner(laptop).act('garden.sow', { bed: 'roses' });

  expect({ idle: idle.kind, other: other.kind, pressed: pressed.kind }).toStrictEqual({
    idle: 'done',
    other: 'denied',
    pressed: 'denied',
  });
});

test('it takes no answer to a card from a locked browser, whatever the card is about', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const desk = await ctx.enrol('Desk');

  await ctx.addPasskey(laptop);
  await ctx.setAutoLock(laptop, 1);

  ctx.garden.ruling = 'ask';

  await ctx.asOwner(desk).act('garden.sow', { bed: 'herbs' });

  const approval = await ctx.readApproval(desk);

  ctx.advance(60_000);

  const answered = await ctx.asOwner(laptop).act('kernel.answer', approval);

  expect({ answered: answered.kind, sown: ctx.sown }).toStrictEqual({
    answered: 'denied',
    sown: [],
  });
});

test('it commits nothing after an unlock for a window that was read before the lock', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.enrol('Laptop');
  const passkey = await ctx.addPasskey(laptop);
  const presence = await ctx.openWindow(laptop, passkey.authenticator);

  ctx.garden.takesTap = true;

  await ctx.lock(laptop);
  await ctx.unlock(laptop, passkey.authenticator, 1);

  const refused = await ctx.asOwner(laptop).act('garden.sow', { bed: 'herbs' }, { presence });

  expect({ refused, sown: ctx.sown }).toMatchObject({
    refused: { kind: 'denied', reason: { text: 'it needs a tap' } },
    sown: [],
  });
});
