import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { denyHost } from '../test-utils/deny-host.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';
import type { Challenge, Solution } from './types.ts';

// The page asks for proof of a person until a test makes up another at its address. The solver
// answers with whatever the test last put in its place.
async function setupTest(options: ComputerHostOptions = {}) {
  const url = 'https://tide.example/shop?basket=7';
  const asked: Challenge[] = [];

  const solving: { answer: () => Promise<Solution> } = {
    answer: () => Promise.resolve({ kind: 'solved', token: 'an answer' }),
  };

  const host = await startComputerHost({
    ...options,
    computer: {
      solver: {
        host: 'solver.example',
        solve: (challenge) => {
          asked.push(challenge);

          return solving.answer();
        },
      },
      ...options.computer,
    },
  });

  host.desktop.web.set(url, {
    title: 'One moment',
    challenge: { kind: 'widget', family: 'turnstile', siteKey: 'site-key' },
  });

  return {
    ...host,
    asked,
    solving,
    url,
    open: () => host.assistant.act('computer.browser-open', { url }),
    listAsked: () => host.desktop.asked.map((ask) => ask.kind),
  };
}

test('it shows the page behind a solved challenge, and mentions no challenge', async () => {
  const ctx = await setupTest();

  ctx.desktop.reply = (ask) => {
    if (ask.kind === 'solve') {
      ctx.desktop.web.set(ctx.url, { title: 'Shop' });
    }

    return null;
  };

  const opened = await ctx.open();

  invariant(opened.kind === 'done', 'the page opens');

  expect(opened.value).toMatchObject({ title: 'Shop' });
  expect(opened.value).not.toHaveProperty('challenge');

  expect(ctx.asked).toStrictEqual([
    { family: 'turnstile', siteKey: 'site-key', origin: 'https://tide.example' },
  ]);

  expect(ctx.desktop.asked.at(-1)).toMatchObject({ kind: 'solve', tab: 't1', answer: 'an answer' });
});

test('it closes the new tab again when the page behind a solved challenge is on a denied site', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  ctx.desktop.reply = (ask) => {
    if (ask.kind === 'solve') {
      ctx.desktop.web.set(ctx.url, { address: 'https://reef.example/' });
    }

    return null;
  };

  const opened = await ctx.open();

  expect(opened).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
  expect(ctx.listAsked()).toStrictEqual(['open', 'solve', 'close']);
});

test('it leaves a tab open that was open before the act ended on a denied site', async () => {
  const ctx = await setupTest({ policy: denyHost('reef.example') });

  ctx.solving.answer = () => Promise.resolve({ kind: 'failed' });

  await ctx.open();

  ctx.desktop.web.set(ctx.url, { address: 'https://reef.example/' });

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
  expect(ctx.listAsked()).toStrictEqual(['open', 'read']);
});

test.each([
  ['unsupported', 'This check is one the solver does not answer.'],
  ['failed', 'The solver failed to answer it.'],
  ['timeout', 'The solver did not answer in time.'],
  ['balance', 'The solver answered nothing because its balance is out; top it up.'],
] as const)('it asks for a person when a solve ends as %s, and says why', async (kind, reason) => {
  const ctx = await setupTest();

  ctx.solving.answer = () => Promise.resolve({ kind });

  const opened = await ctx.open();

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      title: 'One moment',
      challenge: `The tab shows a CAPTCHA or human check. A person must solve it: call computer_hand_over with a reason, and a person can take over the computer to solve it. ${reason}`,
    },
  });

  expect(ctx.listAsked()).toStrictEqual(['open']);
});

test('it says that no solver is configured', async () => {
  const ctx = await setupTest({ computer: { solver: null } });
  const opened = await ctx.open();

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      challenge: expect.stringMatching(
        /solve it\. No captcha solver is configured, so nixie could not answer it\.$/u,
      ),
    },
  });
});

test('it says that a check with no widget is unsupported, also with no solver', async () => {
  const ctx = await setupTest({ computer: { solver: null } });

  ctx.desktop.web.set(ctx.url, { challenge: { kind: 'other' } });

  const opened = await ctx.open();

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      challenge: expect.stringMatching(
        /solve it\. This check is one the solver does not answer\.$/u,
      ),
    },
  });
});

test('it knows no price for an act on a page while a solver is set', async () => {
  const prices = new Set<unknown>();

  const ctx = await setupTest({
    policy: (_wired, input) => {
      prices.add(input.impact.price);

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  await ctx.open();

  expect([...prices]).toStrictEqual([null]);
});

test('it charges nothing for an act on a page with no solver', async () => {
  const prices = new Set<unknown>();

  const ctx = await setupTest({
    computer: { solver: null },
    policy: (_wired, input) => {
      prices.add(input.impact.price);

      return Promise.resolve({ kind: 'allow', reason: { text: 'allowed', credits: [] } });
    },
  });

  await ctx.open();

  expect([...prices]).toStrictEqual([0]);
});

test('it sends nothing to a solver that a rule denies', async () => {
  const ctx = await setupTest({ policy: denyHost('solver.example') });
  const opened = await ctx.open();

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      challenge: expect.stringMatching(
        /solve it\. A rule keeps nixie from asking its solver, so nixie could not answer it\.$/u,
      ),
    },
  });

  expect(ctx.asked).toBeEmpty();
});

test('it sends no challenge while a person holds the computer', async () => {
  const ctx = await setupTest();

  ctx.solving.answer = () => Promise.resolve({ kind: 'failed' });

  await ctx.open();

  const page = await ctx.openPage();

  await ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  expect(read).toMatchObject({
    kind: 'done',
    value: { challenge: expect.stringMatching(/take over the computer to solve it\.$/u) },
  });

  // The one from before the take-over.
  expect(ctx.asked).toHaveLength(1);
});

test('it drops the answer when a person asks for the computer during the solve', async () => {
  const ctx = await setupTest();
  const page = await ctx.openPage();

  const solved = Promise.withResolvers<Solution>();

  ctx.solving.answer = () => solved.promise;

  const opening = ctx.open();

  await waitFor(() => {
    expect(ctx.asked).toHaveLength(1);
  });

  const taking = ctx.user.act('computer.take-over', { connectionID: page.connectionID });

  await waitForQuiet();

  solved.resolve({ kind: 'solved', token: 'an answer' });

  const opened = await opening;
  const taken = await taking;

  expect(opened).toMatchObject({
    kind: 'done',
    value: { challenge: expect.stringMatching(/take over the computer to solve it\.$/u) },
  });

  expect(taken.kind).toBe('done');
  expect(ctx.listAsked()).toStrictEqual(['open', 'take-over']);
});

test('it says that the solve failed when the tab left the page meanwhile', async () => {
  const ctx = await setupTest();

  ctx.desktop.reply = (ask) =>
    ask.kind === 'solve'
      ? { kind: 'stopped', reason: 'changed', mayHaveActed: false, front: null }
      : null;

  const opened = await ctx.open();

  expect(opened).toMatchObject({
    kind: 'done',
    value: { challenge: expect.stringMatching(/The solver failed to answer it\.$/u) },
  });
});

test('it still answers with the page when the desktop ends before the answer is in', async () => {
  const ctx = await setupTest();

  const never = Promise.withResolvers<null>();

  ctx.desktop.reply = (ask) => {
    if (ask.kind !== 'solve') {
      return null;
    }

    ctx.desktop.end();

    return never.promise;
  };

  const opened = await ctx.open();

  expect(opened).toMatchObject({
    kind: 'done',
    value: { challenge: expect.stringMatching(/The solver failed to answer it\.$/u) },
  });
});

test('it buys no second answer for a page that still wants a person', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open();

  expect(opened).toMatchObject({
    kind: 'done',
    value: { challenge: expect.stringMatching(/The solver failed to answer it\.$/u) },
  });

  expect(ctx.asked).toHaveLength(1);
  expect(ctx.listAsked()).toStrictEqual(['open', 'solve']);
});
