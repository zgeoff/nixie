import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { refuse } from '../authoring/refuse.ts';
import { SendRefusedError } from '../authoring/send-refused-error.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { ActionID, Answer, Edit } from '../types.ts';

type Part = 'check' | 'impact' | 'describe' | 'prepare' | 'apply' | 'startBeforeMs' | 'attempt';

// A shop whose order has a private line and passes every step an action can fail in. The helper asks,
// and the rules hold each order for the user once isHeld is set.
async function setupTest() {
  const outside: {
    failing: Part | null;

    // The one text that fails, or null for every text.
    failsOn: string | null;

    // What fails once the apply has run.
    failsNext: Part | null;
    isHeld: boolean;
    isPublic: boolean;

    // Runs as the rules judge an answer.
    onAnswerJudged: () => void;

    // Runs as the rules judge a new order.
    onOrderJudged: () => void;
  } = {
    failing: null,
    failsOn: null,
    failsNext: null,
    onAnswerJudged: () => {},
    onOrderJudged: () => {},
    isHeld: true,
    isPublic: false,
  };

  const failIf = (part: Part, text: string): void => {
    if (outside.failing === part && (outside.failsOn ?? text) === text) {
      throw new Error(`no room for ${text}`);
    }
  };

  const buildShop = () => {
    const kit = defineFeature<object>()({ name: 'shop', subjects: {}, migrations: [] });

    const order = kit.operation({
      description: 'Orders seeds.',
      input: z.object({ text: z.string() }),
      content: ['text'],
      output: z.null(),
      check: (input) => {
        failIf('check', input.text);

        return [];
      },
      impact: (input) => {
        failIf('impact', input.text);

        return {
          changesData: true,
          undoable: false,
          destinations: [{ kind: 'service', id: 'seedhouse' }],
          widensAccess: false,
          uses: [],
          price: 0,
        };
      },
      describe: (input) => {
        failIf('describe', input.text);

        return {
          sentence: 'Order seeds',
          fields: [
            {
              label: 'Seeds',
              value: input.text,
              edit: { path: ['text'], kind: 'text' },
              ...(outside.isPublic ? {} : { isPrivate: true }),
            },
          ],
        };
      },
      prepare: (input) => {
        failIf('prepare', input.text);

        return Promise.resolve();
      },
      apply: (tx, input) => {
        failIf('apply', input.text);

        outside.failing = outside.failsNext ?? outside.failing;

        return tx.send(input);
      },
      send: {
        intent: z.object({ text: z.string() }),
        retry: { kind: 'never' },
        startBeforeMs: (intent) => {
          failIf('startBeforeMs', intent.text);

          return null;
        },
        attempt: (intent) =>
          outside.failing === 'attempt'
            ? Promise.reject(
                new SendRefusedError(`no room for ${intent.text}`, { changed: 'nothing' }),
              )
            : Promise.resolve('sent'),
        record: () => Promise.resolve(),
      },
    });

    const wish = kit.operation({
      description: 'Looks for seeds as a present.',
      input: z.object({ text: z.string() }),
      output: z.null(),
      refusal: z.object({ text: z.string() }),
      isPrivate: () => true,
      impact: () => ({
        changesData: false,
        undoable: true,
        destinations: [],
        widensAccess: false,
      }),
      describe: () => ({ sentence: 'Look for a present', fields: [] }),
      prepare: (input) => {
        failIf('prepare', input.text);

        return Promise.resolve();
      },
      apply: (_tx, input) => refuse({ text: `no room for ${input.text}` }),
    });

    return kit.feature({ operations: { 'shop.order': order, 'shop.wish': wish } });
  };

  const lines: unknown[] = [];

  const running = {
    host: await startTestHost({
      features: [buildShop()],
      workers: 'running',
      startMs: 1_000_000,
      actors: [
        { id: 'owner', label: 'you' },
        { id: 'helper', label: 'the helper' },
      ],
      log: (...line) => {
        lines.push(line);
      },
      onAnswered: () => Promise.resolve(),
      policy: (_wired, input) => {
        if (input.operation === 'kernel.answer') {
          outside.onAnswerJudged();
        }

        if (input.operation === 'shop.order' && input.check.kind === 'new') {
          outside.onOrderJudged();
        }

        return Promise.resolve({
          kind:
            outside.isHeld && input.operation.startsWith('shop.') && input.check.kind === 'new'
              ? 'ask'
              : 'allow',
          reason: { text: 'ruled', credits: [] },
        });
      },
    }),
  };

  const you = () => running.host.capability(undefined, { inspection: true });

  // The card as a page that is open shows it.
  const page: { card: Pick<Answer, 'questionID' | 'seenDescriptionVersion'> | null } = {
    card: null,
  };

  const readCard = async () => {
    const listed = await running.host.capability().act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    const [question] = listed.value;

    invariant(question?.description.kind === 'drawn', 'one card waits, drawn');

    return { questionID: question.id, seenDescriptionVersion: question.description.version };
  };

  const answer = async (choice: string, edits: readonly Edit[] = []) => {
    invariant(page.card !== null, 'an order was held first');

    const answered = await running.host
      .capability()
      .act('kernel.answer', { ...page.card, choice, edits });

    invariant('actionID' in answered, answered.kind);

    return answered;
  };

  const ask = async (operation: 'shop.order' | 'shop.wish') => {
    const asked = await running.host.host
      .capability({ id: 'helper', label: 'the helper' }, ['shop.order', 'shop.wish'])
      .act(operation, { text: 'larkspur' });

    invariant('actionID' in asked, asked.kind);

    page.card = asked.kind === 'asked' ? await readCard() : null;

    return asked.actionID;
  };

  return {
    outside,
    answer,
    order: () => ask('shop.order'),
    wish: () => ask('shop.wish'),
    crash: async () => {
      running.host = await running.host.crash([buildShop()]);
    },

    // Moves the clock, then lets every worker finish what fell due.
    pass: async (waitMs: number) => {
      running.host.clock.advance(waitMs);

      await waitForQuiet();
    },
    settle: () => running.host.runWorker('kernel.due'),
    readFailing: async () => {
      const status = await you().act('kernel.status', {});

      invariant(status.kind === 'done', status.kind);

      return status.value.failing.map((failing) => failing.reason);
    },

    // Every reply and line that anyone may read, but the one that asks for private words.
    readShared: async (actionIDs: readonly ActionID[]) => ({
      activity: await you().act('kernel.activity', {}),
      found: await you().act('kernel.activity', { query: 'room' }),
      status: await you().act('kernel.status', {}),
      questions: await you().act('kernel.questions', {}),
      results: await Promise.all(
        actionIDs.map((actionID) => you().act('kernel.result', { actionID })),
      ),
      lines,
    }),
    readOpened: (actionID: ActionID) => you().act('kernel.result', { actionID, showPrivate: true }),
    forget: (actionID: ActionID) =>
      you().act('kernel.forget', { subject: { type: 'kernel.action', id: actionID } }),
    readTold: () => running.host.notices.map((notice) => notice.result),
  };
}

test.each([
  {
    failing: 'check',
    edits: [{ path: ['text'], value: 'foxglove' }],
    quoted: 'foxglove',
    keptBy: 'answer',
  },
  { failing: 'impact', edits: [], quoted: 'larkspur', keptBy: 'answer' },
  {
    failing: 'impact',
    edits: [{ path: ['text'], value: 'foxglove' }],
    quoted: 'foxglove',
    keptBy: 'answer',
  },
  { failing: 'prepare', edits: [], quoted: 'larkspur', keptBy: 'action' },
  {
    failing: 'prepare',
    edits: [{ path: ['text'], value: 'foxglove' }],
    quoted: 'foxglove',
    keptBy: 'action',
  },
  { failing: 'apply', edits: [], quoted: 'larkspur', keptBy: 'action' },
  {
    failing: 'apply',
    edits: [{ path: ['text'], value: 'foxglove' }],
    quoted: 'foxglove',
    keptBy: 'action',
  },
] as const)(
  'it opens why an approved action failed in its $failing over $quoted, only to the read that asks for private words',
  async (row) => {
    const ctx = await setupTest();
    const actionID = await ctx.order();

    ctx.outside.failing = row.failing;
    ctx.outside.failsOn = row.quoted;

    const answered = await ctx.answer('approve', row.edits);

    const actionIDs = [actionID, answered.actionID];

    const before = await ctx.readShared(actionIDs);

    await ctx.crash();

    const after = await ctx.readShared(actionIDs);

    const kept = { action: actionID, answer: answered.actionID }[row.keptBy];

    const opened = await ctx.readOpened(kept);

    expect(JSON.stringify(answered)).toInclude('The reason is private.');
    expect(JSON.stringify({ answered, before, after })).not.toMatch(/larkspur|foxglove/u);
    expect(before.found).toMatchObject({ value: { records: [] } });
    expect(JSON.stringify(opened)).toInclude(`no room for ${row.quoted}`);
  },
);

test('it keeps private words out of the reply when the impact first fails after the rules judged the answer', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.order();

  ctx.outside.failsOn = 'foxglove';

  // The first look comes before the answer commits, and the second as it does.
  ctx.outside.onAnswerJudged = () => {
    ctx.outside.onAnswerJudged = () => {
      ctx.outside.failing = 'impact';
    };
  };

  const answered = await ctx.answer('approve', [{ path: ['text'], value: 'foxglove' }]);
  const shared = await ctx.readShared([actionID, answered.actionID]);
  const opened = await ctx.readOpened(answered.actionID);

  expect(answered).toMatchObject({
    value: { kind: 'not-run', result: { kind: 'failed', reason: 'The reason is private.' } },
  });

  expect(JSON.stringify(shared)).not.toMatch(/larkspur|foxglove/u);
  expect(JSON.stringify(opened)).toInclude('no room for foxglove');
});

test.each(['check', 'impact', 'prepare', 'apply'] as const)(
  'it keeps private words out of why an action that asked nobody failed in its %s',
  async (failing) => {
    const ctx = await setupTest();

    ctx.outside.isHeld = false;
    ctx.outside.failing = failing;

    const actionID = await ctx.order();
    const shared = await ctx.readShared([actionID]);
    const opened = await ctx.readOpened(actionID);

    expect(JSON.stringify(shared)).not.toInclude('larkspur');
    expect(shared.found).toMatchObject({ value: { records: [] } });
    expect(JSON.stringify(opened)).toInclude('no room for larkspur');
  },
);

test('it keeps private words out of why a send failed, and marks what the assistant hears', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.order();

  ctx.outside.failing = 'attempt';

  const answered = await ctx.answer('approve', [{ path: ['text'], value: 'foxglove' }]);

  await waitForQuiet();

  await ctx.settle();

  const shared = await ctx.readShared([actionID, answered.actionID]);
  const opened = await ctx.readOpened(actionID);

  expect(JSON.stringify({ answered, shared })).not.toMatch(/larkspur|foxglove/u);
  expect(ctx.readTold()).toMatchObject([{ kind: 'sent', isPrivate: true }]);
  expect(JSON.stringify(ctx.readTold())).not.toInclude('foxglove');
  expect(JSON.stringify(opened)).toInclude('no room for foxglove');
});

test('it keeps a line that turned private while its send was out from why the send failed', async () => {
  const ctx = await setupTest();

  ctx.outside.isPublic = true;

  const actionID = await ctx.order();

  ctx.outside.failsNext = 'startBeforeMs';

  await ctx.answer('approve');

  await waitForQuiet();

  ctx.outside.isPublic = false;
  ctx.outside.failing = 'attempt';

  await ctx.crash();

  await waitForQuiet();

  const found = await ctx.readShared([actionID]);

  expect(found.results).toMatchObject([
    { value: { result: { kind: 'failed', isPrivate: true }, input: { kind: 'private' } } },
  ]);

  expect(found.found).toMatchObject({ value: { records: [] } });
});

test.each(['impact', 'startBeforeMs'] as const)(
  'it lists a send that waits because its %s fails without the private words',
  async (failing) => {
    const ctx = await setupTest();

    ctx.outside.isHeld = false;
    ctx.outside.failsNext = failing;

    await ctx.order();

    await waitForQuiet();

    await ctx.pass(60_000);

    const reasons = await ctx.readFailing();

    expect(reasons).toStrictEqual(['The reason is private.']);
  },
);

test('it lists why the hook heard no rejection without the private words', async () => {
  const ctx = await setupTest();

  await ctx.order();

  ctx.outside.failing = 'impact';

  await ctx.answer('reject');

  const reasons = await ctx.readFailing();

  expect(reasons).toStrictEqual(['The reason is private.']);
});

test('it treats why an action failed as private when nothing can draw its card', async () => {
  const ctx = await setupTest();

  ctx.outside.isHeld = false;
  ctx.outside.failing = 'describe';

  const actionID = await ctx.order();
  const shared = await ctx.readShared([actionID]);

  expect(JSON.stringify(shared)).not.toInclude('larkspur');
});

test('it keeps private words out of why the check failed as the card went up', async () => {
  const ctx = await setupTest();

  ctx.outside.onOrderJudged = () => {
    ctx.outside.failing = 'check';
  };

  const actionID = await ctx.order();
  const shared = await ctx.readShared([actionID]);
  const opened = await ctx.readOpened(actionID);

  expect(JSON.stringify(shared)).not.toInclude('larkspur');
  expect(shared.found).toMatchObject({ value: { records: [] } });
  expect(JSON.stringify(opened)).toInclude('no room for larkspur');
});

test('it forgets why an answer failed with the action it answered', async () => {
  const ctx = await setupTest();
  const actionID = await ctx.order();

  ctx.outside.failing = 'impact';

  const answered = await ctx.answer('approve');

  await ctx.forget(actionID);

  const opened = await ctx.readOpened(answered.actionID);

  expect(JSON.stringify(opened)).not.toInclude('larkspur');
});

test('it leaves why an action with no private line failed open to everyone', async () => {
  const ctx = await setupTest();

  ctx.outside.isPublic = true;

  await ctx.order();

  ctx.outside.failing = 'impact';

  const answered = await ctx.answer('approve');

  expect(answered).toMatchObject({
    kind: 'failed',
    reason: 'the impact of kernel.answer failed: no room for larkspur',
  });
});

test.each([null, 'prepare'] as const)(
  'it keeps how a private action with an open card ended out of the reply to its approval, failing in: %s',
  async (failing) => {
    const ctx = await setupTest();
    const actionID = await ctx.wish();

    ctx.outside.failing = failing;

    const answered = await ctx.answer('approve');
    const shared = await ctx.readShared([actionID, answered.actionID]);
    const opened = await ctx.readOpened(actionID);

    expect(JSON.stringify({ answered, shared })).not.toInclude('larkspur');
    expect(JSON.stringify(opened)).toInclude('no room for larkspur');
  },
);
