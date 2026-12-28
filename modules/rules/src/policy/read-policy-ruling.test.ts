import { expect, test } from 'bun:test';
import type { DirectoryEntry } from '@heynixie/kernel';
import type { RulesOptions } from '../create-rules.ts';
import { startDeskHost } from '../test-utils/start-desk-host.ts';
import type { ConsentOptions } from './types.ts';

interface Setup {
  readonly readCallers?: NonNullable<RulesOptions['readCallers']>;
  readonly consent?: Partial<ConsentOptions>;
}

// A desk with the assistant and Scout, an agent added later, which the assistant's rules bind.
async function setupTest(options: Setup = {}) {
  const scout = { id: 'scout', label: 'Scout' };
  const lifetime = { type: 'desk.agent', id: scout.id };
  const added: DirectoryEntry = { state: 'active', actor: scout, lifetime };
  const missing: DirectoryEntry = { state: 'missing' };

  const desk = await startDeskHost({
    ...options,
    findActor: (actorID) => (actorID === scout.id ? added : missing),
    readCeiling: (_wired, actorID) => {
      const isScout = actorID === scout.id;
      const ceilingID = isScout ? 'assistant' : null;

      return Promise.resolve(ceilingID);
    },
  });

  return { desk, scout: desk.testHost.host.capability(scout, ['desk.run']) };
}

test('it asks an added agent for what only the assistant is allowed', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({
    name: 'assistant-runs',
    ruling: 'allow',
    actors: ['assistant'],
    effects: ['desk.run'],
  });

  const own = await ctx.desk.assistant.act('desk.run', { command: 'list fruit' });
  const added = await ctx.scout.act('desk.run', { command: 'list nuts' });

  expect({ own: own.kind, added: added.kind, ran: ctx.desk.ran }).toStrictEqual({
    own: 'done',
    added: 'asked',
    ran: ['list fruit'],
  });
});

test('it holds an added agent to an ask rule that names the assistant', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({ name: 'runs', ruling: 'allow', effects: ['desk.run'] });

  await ctx.desk.writeRule({
    name: 'check-assistant',
    ruling: 'ask',
    actors: ['assistant'],
    effects: ['desk.run'],
  });

  const asked = await ctx.scout.act('desk.run', { command: 'list fruit' });

  expect(asked).toMatchObject({
    kind: 'asked',
    reason: { text: 'the rule check-assistant asks before desk.run' },
  });

  expect(ctx.desk.ran).toStrictEqual([]);
});

test('it refuses an added agent what a deny on the assistant refuses', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({ name: 'runs', ruling: 'allow', effects: ['desk.run'] });

  await ctx.desk.writeRule({
    name: 'no-assistant-runs',
    ruling: 'deny',
    actors: ['assistant'],
    effects: ['desk.run'],
  });

  const refused = await ctx.scout.act('desk.run', { command: 'list fruit' });

  expect({ refused: refused.kind, ran: ctx.desk.ran }).toStrictEqual({
    refused: 'denied',
    ran: [],
  });
});

test('it keeps a held approval from running past a later deny on the assistant', async () => {
  const ctx = await setupTest();
  const asked = await ctx.scout.act('desk.run', { command: 'list fruit' });

  await ctx.desk.you.act('kernel.pause', {});
  await ctx.desk.answer(asked, 'approve');

  await ctx.desk.writeRule({
    name: 'no-assistant-runs',
    ruling: 'deny',
    actors: ['assistant'],
    effects: ['desk.run'],
  });

  await ctx.desk.you.act('kernel.resume', {});
  await ctx.desk.testHost.runWorker('kernel.due');

  expect(ctx.desk.ran).toStrictEqual([]);
});

test('it withdraws the waiting approval of an added agent that retires', async () => {
  const ctx = await setupTest();
  const asked = await ctx.scout.act('desk.run', { command: 'list fruit' });

  await ctx.desk.retireAgent('scout');

  const cards = await ctx.desk.readCards();
  const late = await ctx.scout.act('desk.run', { command: 'list nuts' });

  expect({ asked: asked.kind, cards, late: late.kind, ran: ctx.desk.ran }).toStrictEqual({
    asked: 'asked',
    cards: [],
    late: 'revoked',
    ran: [],
  });
});

test("it holds an approval while the caller can't be resolved, and runs it once it can", async () => {
  const caller = { actor: { id: 'guest', label: 'Guest' }, cause: [] };
  let isMissing = false;

  const ctx = await setupTest({
    readCallers: () => {
      const chain = isMissing ? null : [caller];

      return Promise.resolve(chain);
    },
  });

  const asked = await ctx.desk.assistant.act('desk.run', { command: 'list fruit' });

  isMissing = true;

  const answered = await ctx.desk.answer(asked, 'approve');

  await ctx.desk.testHost.runWorker('kernel.due');

  const whileMissing = [...ctx.desk.ran];

  isMissing = false;

  ctx.desk.clock.advance(60_000);

  await ctx.desk.testHost.runWorker('kernel.due');

  expect({ answered, whileMissing, ran: ctx.desk.ran }).toMatchObject({
    answered: {
      kind: 'done',
      value: {
        kind: 'held',
        by: [
          {
            subject: { type: 'kernel.actor', id: 'assistant' },
            reason: 'kernel.unresolved-caller',
          },
        ],
      },
    },
    whileMissing: [],
    ran: ['list fruit'],
  });
});

test("it asks nothing and runs nothing new while the caller can't be resolved", async () => {
  const ctx = await setupTest({ readCallers: () => Promise.resolve(null) });

  await ctx.desk.writeRule({ name: 'runs', ruling: 'allow', effects: ['desk.run'] });

  const result = await ctx.desk.assistant.act('desk.run', { command: 'list fruit' });
  const cards = await ctx.desk.readCards();

  expect({ result, cards, ran: ctx.desk.ran }).toStrictEqual({
    result: { kind: 'stopped', hasBegun: false },
    cards: [],
    ran: [],
  });
});

test("it keeps a held approval from running past a later deny on the caller's rules", async () => {
  const caller = { actor: { id: 'guest', label: 'Guest' }, cause: [] };

  const ctx = await setupTest({ readCallers: () => Promise.resolve([caller]) });
  const asked = await ctx.desk.assistant.act('desk.run', { command: 'list fruit' });

  await ctx.desk.you.act('kernel.pause', {});
  await ctx.desk.answer(asked, 'approve');

  await ctx.desk.writeRule({
    name: 'no-guest-runs',
    ruling: 'deny',
    actors: ['guest'],
    effects: ['desk.run'],
  });

  await ctx.desk.you.act('kernel.resume', {});
  await ctx.desk.testHost.runWorker('kernel.due');

  expect(ctx.desk.ran).toStrictEqual([]);
});

test("it keeps one actor's permanent permission from authorizing another actor's request", async () => {
  const caller = { actor: { id: 'guest', label: 'Guest' }, cause: [] };

  const ctx = await setupTest({ readCallers: () => Promise.resolve([caller]) });

  await ctx.desk.writeRule({
    name: 'permit sorting',
    ruling: 'allow',
    actors: ['assistant'],
    effects: ['desk.run'],
  });

  const asked = await ctx.desk.assistant.act('desk.run', { command: 'sort apples' });
  const answered = await ctx.desk.answer(asked, 'approve');

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done' } },
  });

  expect(ctx.desk.ran).toStrictEqual(['sort apples']);
});

test('it judges no rule and asks no tap for you as a caller', async () => {
  const you = { actor: { id: 'owner', label: 'you' }, cause: [] };

  const ctx = await setupTest({
    readCallers: () => Promise.resolve([you]),
    consent: { tapLevels: { 'desk.run': 'recent', 'rules.change': 'none' } },
  });

  await ctx.desk.writeRule({ name: 'runs', ruling: 'allow', effects: ['desk.run'] });

  const ran = await ctx.desk.assistant.act('desk.run', { command: 'list fruit' });

  expect(ran.kind).toBe('done');
});

test('it shows the bound ruling when you test a rule for an added agent', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({
    name: 'no-assistant-runs',
    ruling: 'deny',
    actors: ['assistant'],
    effects: ['desk.run'],
  });

  const tested = await ctx.desk.you.act('rules.test', {
    draft: { body: { name: 'runs', ruling: 'allow', effects: ['desk.run'] } },
    action: {
      operation: 'desk.run',
      actorID: 'scout',
      input: { command: 'list fruit' },
      impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: { current: { kind: 'deny' }, draft: { kind: 'deny' } },
  });
});
