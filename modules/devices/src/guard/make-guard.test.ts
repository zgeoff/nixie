import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import type { Policy, Ruling } from '@heynixie/kernel';
import { createTestPassNetwork, startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import { createDevices } from '../create-devices.ts';

async function setupTest() {
  const owner = { id: 'owner', label: 'Owner' };
  const helper = { id: 'helper', label: 'Helper' };
  const signedIn = createDevices({ sessionKinds: [{ name: 'app', actor: owner }] });
  const sown: string[] = [];

  // What a test runs while an action prepares, and how the distribution's policy rules a new one.
  const garden: {
    whilePreparing: () => Promise<void>;
    ruling: Ruling['kind'];
    signOutRuling: Ruling['kind'];
  } = {
    whilePreparing: () => Promise.resolve(),
    ruling: 'allow',
    signOutRuling: 'allow',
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

  const policy: Policy = (_wired, input) =>
    Promise.resolve({
      kind: match(input)
        .with({ operation: 'garden.sow', check: { kind: 'new' } }, () => garden.ruling)
        .with({ operation: 'devices.sign-out-all' }, () => garden.signOutRuling)
        .otherwise(() => 'allow' as const),
      reason: { text: 'as set', credits: [] },
    });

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
      { cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }] },
    );

  return {
    garden,
    net,
    sown,
    signOutAll: () =>
      host.capability(helper, ['devices.sign-out-all']).act('devices.sign-out-all', {}),
    signOutAllFrom: (sessionID: string) =>
      host
        .capability(owner, ['devices.sign-out-all'], {
          cause: [{ type: SESSION_SUBJECT_TYPE, id: sessionID }],
        })
        .act('devices.sign-out-all', {}),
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
