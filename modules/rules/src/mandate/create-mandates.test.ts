import { expect, test } from 'bun:test';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import { buildBench } from '@heynixie/threads/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';
import { buildMockCallerSource } from '../test-utils/build-mock-caller-source.ts';
import { mandateNews } from './mandate-news.ts';

async function setupTest() {
  const storedNews = z.object({ value: z.unknown() });

  const zone: { read: () => Promise<string> } = {
    read: () => Promise.resolve('Australia/Sydney'),
  };

  // Stands in for the distribution's read of an action's thread, and notes each action it is asked of.
  const proposer: { threadID: string | null; asked: string[] } = { threadID: 'home', asked: [] };

  // Everything a process builds as it starts, so a crash can start the next one on new parts.
  let kernelPorts: ReturnType<typeof createKernelPorts>;

  const createParts = () => {
    kernelPorts = createKernelPorts();

    const bench = buildBench({});

    const service = threads.create({
      capability: kernelPorts.capability,
      worker: 'assistant',
      isUserMessage: (id) => id === 'owner',
      operationsFor: () => [],
      isKindNamed: () => true,
      wakeLimit: { times: 4 },
    });

    const rules = createRules({
      callers: buildMockCallerSource(),
      readZone: () => zone.read(),
      readActionThread: (_wired, actionID) => {
        proposer.asked.push(actionID);

        return Promise.resolve(proposer.threadID);
      },
      consent: {
        you: 'owner',
        widenByRule: [],
        alwaysAsk: [],
        neverAsk: [],
        neverStanding: [],
        tapLevels: 'none',
        isPresent: () => false,
        questionLimitMs: 7 * 24 * 60 * 60 * 1000,
      },
    });

    return { bench, service, rules };
  };

  const first = createParts();
  const parts = { ...first };

  const testHost = await startTestHost({
    get ports() {
      return kernelPorts;
    },
    features: [first.rules.feature, first.bench.feature],
    services: [first.service],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: (wired, input) => parts.rules.policy(wired, input),

    // 11:00 in Sydney, so the next midnight there is 13:00 UTC
    startMs: Date.UTC(2031, 2, 3),
  });

  const openHost = (host: typeof testHost) => ({
    host,
    owner: host.host.capability({ id: 'owner', label: 'you' }, [
      'kernel.answer',
      'kernel.forget',
      'kernel.pause',
      'kernel.questions',
      'rules.change',
      'rules.end-mandate',
      'rules.list',
    ]),
    assistant: host.host.capability({ id: 'assistant', label: 'the assistant' }, [
      'rules.propose-mandate',
      'rules.list-standing',
    ]),
  });

  const running = openHost(testHost);

  await testHost.host.writePorts((wired) =>
    first.bench.work.open(wired, { id: 'home', cause: [] }),
  );

  // The assistant lists without asking, as the starter rules let it.
  await running.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'reads', ruling: 'allow', effects: ['rules.list-standing'] },
  });

  const readRule = async (effect: string) => {
    const listed = await running.owner.act('rules.list', {});

    invariant(listed.kind === 'done', 'you can list the rules');

    const rule = listed.value.find((one) => one.body?.effects?.includes(effect) === true);

    invariant(rule?.body, `no rule is for ${effect}`);

    return { rule: rule.rule, base: rule.version, body: rule.body };
  };

  // Approves the one card that waits.
  const approve = async () => {
    const open = await running.owner.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done' && open.value[0]?.description.kind === 'drawn', 'it asked');

    const answered = await running.owner.act('kernel.answer', {
      questionID: open.value[0].id,
      choice: 'approve',
      seenDescriptionVersion: open.value[0].description.version,
    });

    invariant(answered.kind === 'done' && answered.value.kind === 'answered', 'you said yes');
  };

  return {
    clock: testHost.clock,
    zone,
    proposer,
    approve,
    get owner() {
      return running.owner;
    },

    // Opens a mandate for each of the operations, and gives its ID and its rules'.
    openMandate: async (effects: readonly string[], expires?: string) => {
      const asked = await running.assistant.act('rules.propose-mandate', {
        title: 'Evening notes',
        rules: effects.map((effect) => ({ ruling: 'allow' as const, effects: [effect] })),
        ...(expires === undefined ? {} : { until: Date.parse(expires) }),
      });

      await approve();

      invariant(asked.kind === 'asked', 'the proposal asked');

      const listed = await running.assistant.act('rules.list-standing', {});

      invariant(listed.kind === 'done', 'the list was read');

      const mandate = listed.value.mandates[0]?.mandate ?? null;

      invariant(mandate !== null, 'it is listed');

      return { mandate, actionID: asked.actionID };
    },
    propose: (expires?: string) =>
      running.assistant.act('rules.propose-mandate', {
        title: 'Evening notes',
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        ...(expires === undefined ? {} : { until: Date.parse(expires) }),
      }),
    readRule,
    editRule: async (effect: string) => {
      const rule = await readRule(effect);

      await running.owner.act('rules.change', {
        kind: 'edit',
        rule: rule.rule,
        base: rule.base,
        body: { ...rule.body, impact: { undoable: true } },
      });
    },
    retireRule: async (effect: string) => {
      const rule = await readRule(effect);

      await running.owner.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.base });
    },
    listStanding: async () => {
      const listed = await running.assistant.act('rules.list-standing', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return {
        mandates: listed.value.mandates.map((one) => ({
          state: one.state,
          rules: one.rules.map((rule) => rule.words),
        })),
        rules: listed.value.rules.map((rule) => rule.words),
      };
    },

    // The news on its way to the assistant, oldest first.
    readNews: async () => {
      const said = await running.host.readKindPayloads('threads.delivered');

      return said.flatMap((payload) =>
        payload.kind === 'present'
          ? [mandateNews.value.parse(storedNews.parse(payload.payload).value)]
          : [],
      );
    },
    readWakes: () =>
      running.host.read(parts.bench.feature, (tx) =>
        parts.bench.work.readWaiting(tx.wired, 'home'),
      ),
    runEnds: () => running.host.runWorker('rules.mandate-ends'),
    crash: async () => {
      const next = createParts();

      const host = await running.host.crash(
        [next.rules.feature, next.bench.feature],
        [next.service],
      );

      Object.assign(parts, next);
      Object.assign(running, openHost(host));
    },
  };
}

test('it tells the assistant that a mandate started, with its title and its end, and wakes nobody', async () => {
  const ctx = await setupTest();

  await ctx.openMandate(['notebook.write']);

  const news = await ctx.readNews();
  const wakes = await ctx.readWakes();

  expect({ news, wakes }).toStrictEqual({
    news: [
      {
        mandate: expect.any(String),
        event: 'started',
        title: 'Evening notes',
        expiresAtMs: Date.parse('2031-03-03T13:00:00Z'),
      },
    ],
    wakes: 0,
  });
});

test('it asks for the thread of the proposing action at the start of a mandate and at its end', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write']);

  await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });

  expect(ctx.proposer.asked).toStrictEqual([opened.actionID, opened.actionID]);
});

test('it tells nobody of a mandate that no thread proposed', async () => {
  const ctx = await setupTest();

  ctx.proposer.threadID = null;

  const opened = await ctx.openMandate(['notebook.write']);
  const ended = await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });
  const news = await ctx.readNews();

  expect([ended.kind, news]).toStrictEqual(['done', []]);
});

test('it retires every rule of a mandate that you end, and tells the assistant', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write', 'notebook.tag']);
  const write = await ctx.readRule('notebook.write');
  const tag = await ctx.readRule('notebook.tag');
  const ended = await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });
  const listed = await ctx.listStanding();
  const news = await ctx.readNews();

  expect(ended).toMatchObject({
    kind: 'done',
    value: { retired: [write.rule, tag.rule], kept: [] },
  });

  expect(listed).toStrictEqual({
    mandates: [{ state: 'ended', rules: expect.any(Array) }],
    rules: ['**Allow** `rules.list-standing`.'],
  });

  expect(news.map((one) => one.event)).toStrictEqual(['started', 'ended']);
});

test('it keeps a mandate active for its other rules once you edit one, which lists as a standing rule', async () => {
  const ctx = await setupTest();

  await ctx.openMandate(['notebook.write', 'notebook.tag']);
  await ctx.editRule('notebook.write');

  const listed = await ctx.listStanding();

  expect(listed).toStrictEqual({
    mandates: [
      {
        state: 'active',
        rules: ['**Allow** `notebook.tag`.'],
      },
    ],
    rules: [
      '**Allow** `notebook.write` when it can be undone, until 2031-03-04T00:00:00+11:00.',
      '**Allow** `rules.list-standing`.',
    ],
  });
});

test('it lists each rule with the mandate that holds it, and one you edited with none', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write', 'notebook.tag']);

  await ctx.editRule('notebook.write');

  const listed = await ctx.owner.act('rules.list', {});

  invariant(listed.kind === 'done', 'you can list the rules');

  expect(listed.value.map((rule) => [rule.body?.effects, rule.mandateID])).toIncludeSameMembers([
    [['rules.list-standing'], null],
    [['notebook.write'], null],
    [['notebook.tag'], opened.mandate],
  ]);
});

test('it leaves the rule you edited in force when you end its mandate, and leaves out the one you retired', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write', 'notebook.tag', 'notebook.read']);
  const tag = await ctx.readRule('notebook.tag');

  await ctx.editRule('notebook.write');
  await ctx.retireRule('notebook.read');

  const edited = await ctx.readRule('notebook.write');
  const ended = await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });
  const kept = await ctx.readRule('notebook.write');

  expect({ ended, kept }).toMatchObject({
    ended: { kind: 'done', value: { retired: [tag.rule], kept: [edited.rule] } },
    kept: edited,
  });
});

test('it ends a mandate with the last rule that it holds, once you retire or edit it', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write', 'notebook.tag']);

  await ctx.retireRule('notebook.write');

  const before = await ctx.readNews();

  await ctx.editRule('notebook.tag');

  const after = await ctx.readNews();
  const listed = await ctx.listStanding();
  const again = await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });

  expect({
    before: before.map((one) => one.event),
    after: after.map((one) => one.event),
    states: listed.mandates.map((one) => one.state),
    again,
  }).toStrictEqual({
    before: ['started'],
    after: ['started', 'ended'],
    states: ['ended'],
    again: { kind: 'refused', actionID: expect.any(String), refusal: { code: 'ended' } },
  });
});

test('it refuses to end a mandate that is over, or that nobody opened', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write'], '2031-03-03T01:00:00+00:00');

  ctx.clock.advance(60 * 60 * 1000);

  const over = await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });
  const missing = await ctx.owner.act('rules.end-mandate', { mandate: 'man_none' });

  expect([over, missing]).toMatchObject([
    { kind: 'refused', refusal: { code: 'ended' } },
    { kind: 'refused', refusal: { code: 'missing' } },
  ]);
});

test('it tells once that a mandate ran out while nixie was down', async () => {
  const ctx = await setupTest();

  await ctx.openMandate(['notebook.write'], '2031-03-03T01:00:00+00:00');
  await ctx.crash();

  ctx.clock.advance(2 * 60 * 60 * 1000);

  await ctx.runEnds();
  await ctx.crash();
  await ctx.runEnds();

  const news = await ctx.readNews();
  const listed = await ctx.listStanding();

  expect({
    news: news.map((one) => one.event),
    states: listed.mandates.map((one) => one.state),
  }).toStrictEqual({ news: ['started', 'expired'], states: ['expired'] });
});

test('it tells of no second end when the time runs out after you ended the mandate', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write'], '2031-03-03T01:00:00+00:00');

  await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });

  ctx.clock.advance(60 * 60 * 1000);

  await ctx.runEnds();

  const news = await ctx.readNews();

  expect(news.map((one) => one.event)).toStrictEqual(['started', 'ended']);
});

test('it looks again when the next mandate runs out, also in a pause', async () => {
  const ctx = await setupTest();

  await ctx.openMandate(['notebook.write'], '2031-03-03T03:00:00+00:00');
  await ctx.openMandate(['notebook.tag'], '2031-03-03T01:00:00+00:00');
  await ctx.owner.act('kernel.pause', {});

  const first = await ctx.runEnds();

  ctx.clock.advance(60 * 60 * 1000);

  const second = await ctx.runEnds();
  const news = await ctx.readNews();

  expect({ first, second, news: news.map((one) => one.event) }).toStrictEqual({
    first: Date.parse('2031-03-03T01:00:00Z'),
    second: Date.parse('2031-03-03T03:00:00Z'),
    news: ['started', 'started', 'expired'],
  });
});

test('it tells the end of a mandate with no title once you forget its proposal', async () => {
  const ctx = await setupTest();
  const opened = await ctx.openMandate(['notebook.write']);

  await ctx.owner.act('kernel.forget', {
    subject: { type: 'kernel.action', id: opened.actionID },
  });

  await ctx.owner.act('rules.end-mandate', { mandate: opened.mandate });

  const news = await ctx.readNews();

  expect(news.map((one) => [one.event, one.title])).toStrictEqual([
    ['started', 'Evening notes'],
    ['ended', null],
  ]);
});

test('it refuses a mandate that names no end while the zone can not be read, and takes one that does', async () => {
  const ctx = await setupTest();

  ctx.zone.read = () => Promise.reject(new Error('the settings are damaged'));

  const open = await ctx.propose();
  const ends = await ctx.propose('2031-03-03T01:00:00+00:00');

  expect([open, ends]).toMatchObject([
    { kind: 'refused', refusal: { code: 'zone_unknown' } },
    { kind: 'asked' },
  ]);
});

test('it ends a mandate at the end its card showed, whatever your zone is once you approve it', async () => {
  const ctx = await setupTest();

  await ctx.propose();

  ctx.zone.read = () => Promise.resolve('UTC');

  await ctx.approve();

  const rule = await ctx.readRule('notebook.write');
  const [started] = await ctx.readNews();

  expect([rule.body.expiresAtMs, started?.expiresAtMs]).toStrictEqual([
    Date.parse('2031-03-03T13:00:00Z'),
    Date.parse('2031-03-03T13:00:00Z'),
  ]);
});
