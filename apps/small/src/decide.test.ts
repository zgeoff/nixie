import { expect, onTestFinished, test } from 'bun:test';
import type { PolicyInput, Ruling } from '@heynixie/kernel';
import { decide } from './decide.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';
import { startPickedSmall } from './test-utils/start-picked-small.ts';

function setupTest() {
  const input = {
    check: { kind: 'new' },
    operation: 'garden.water',
    input: {},
    inputDigest: 'digest',
    contentArgs: null,
    effects: [],
    cause: [],
    presence: null,
    atMs: 1_800_000_000_000,
  } as const;

  const reason = { text: 'You said so.', credits: [] };

  return {
    rulings: {
      ask: { kind: 'ask', reason, expiresAtMs: Date.UTC(2031, 2, 4) },
      deny: { kind: 'deny', reason },
    } as const,
    setTrigger:
      "return nixie.triggers.set({ note: 'Water the ferns', when: { on: 'time.at', match: { at: '2031-03-03T09:30:00' } } })",

    // The small distribution, whose assistant sends this script and then says a word.
    runScript: async (code: string, rule: (input: PolicyInput) => Ruling | null = () => null) => {
      const small = await startPickedSmall({
        listSurfaces: listSmallSurfaces,
        hasScripts: true,
        rule,
      });

      onTestFinished(() => small.dispose());

      small.script({ toolUses: [{ name: 'execute', input: { code } }] }, { text: 'I tried.' });

      await small.tell('Come back about the ferns.');

      return small;
    },
    decideFor: (actorID: string, changesData: boolean, operation: string = input.operation) =>
      decide(
        {
          ...input,
          operation,
          actor: { id: actorID, label: actorID },
          impact: {
            changesData,
            undoable: true,
            destinations: [],
            contacts: [],
            widensAccess: false,
          },
        },
        new Set(['you']),
      ),
  };
}

test.each([
  ['a change by an actor that runs freely', 'you', true],
  ['a read by an actor that runs freely', 'you', false],
  ['a read by any other actor', 'the assistant', false],
])('it allows %s', (_, actorID, changesData) => {
  const ctx = setupTest();

  expect(ctx.decideFor(actorID, changesData)).toStrictEqual({
    kind: 'allow',
    reason: { text: 'Reads and your own actions run.', credits: [] },
  });
});

test('it lets work with no action look at a place outside', () => {
  const looking = decide(
    {
      check: { kind: 'reach', work: 'garden.poll' },
      actor: { id: 'system/garden', label: 'garden' },
      operation: 'garden.poll',
      input: {},
      inputDigest: '',
      contentArgs: null,
      effects: ['garden.poll'],
      cause: [],
      presence: null,
      atMs: 1_800_000_000_000,
      impact: {
        changesData: false,
        undoable: true,
        destinations: [{ kind: 'host', id: 'weather.example' }],
        contacts: [{ origin: 'https://weather.example', within: null }],
        widensAccess: false,
      },
    },
    new Set(['you']),
  );

  expect(looking.kind).toBe('allow');
});

test.each([
  { operation: 'scripts.run', kind: 'allow' },
  { operation: 'scripts.stop', kind: 'ask' },
] as const)('it answers $operation by the assistant with $kind', (row) => {
  const ctx = setupTest();

  expect(ctx.decideFor('the assistant', true, row.operation).kind).toBe(row.kind);
});

test('it asks about a change by any other actor, for 72 hours', () => {
  const ctx = setupTest();

  expect(ctx.decideFor('the assistant', true)).toStrictEqual({
    kind: 'ask',
    reason: { text: 'A change asks.', credits: [] },
    expiresAtMs: 1_800_000_000_000 + 72 * 60 * 60 * 1000,
  });
});

test('it starts a script with no card, and asks once for the one change it makes', async () => {
  const ctx = setupTest();

  const small = await ctx.runScript(ctx.setTrigger);
  const cards = await small.listCards();
  const before = await small.listTriggers();

  small.script({ text: 'It is set.' });

  await small.approve('Wait for something to happen');

  const after = await small.listTriggers();

  expect({ cards, before, after }).toMatchObject({
    cards: ['Wait for something to happen'],
    before: [],
    after: [{ note: 'Water the ferns' }],
  });
});

test.each([
  { ruling: 'deny', cards: [], result: /refuse|denied|not allowed/iu },
  { ruling: 'ask', cards: ['Run a script'], result: /^Waiting for your human's approval/u },
] as const)('it runs no script that you $ruling', async (row) => {
  const ctx = setupTest();

  const small = await ctx.runScript(ctx.setTrigger, (input) =>
    input.operation === 'scripts.run' ? ctx.rulings[row.ruling] : null,
  );

  const cards = await small.listCards();
  const triggers = await small.listTriggers();

  const [result] = small.readResults();

  expect({ cards, triggers, result }).toStrictEqual({
    cards: [...row.cards],
    triggers: [],
    result: expect.stringMatching(row.result),
  });
});

test('it refuses a change in a script that you deny, with no card', async () => {
  const ctx = setupTest();

  const small = await ctx.runScript(ctx.setTrigger, (input) =>
    input.operation === 'threads.wait' ? ctx.rulings.deny : null,
  );

  const cards = await small.listCards();
  const triggers = await small.listTriggers();

  expect({ cards, triggers, result: small.readResults() }).toStrictEqual({
    cards: [],
    triggers: [],
    result: [expect.stringContaining('"operation":"threads.wait","became":"denied"')],
  });
});

test('it gives a script no operation that the thread that started it lacks', async () => {
  const ctx = setupTest();

  const small = await ctx.runScript('return nixie.triggers.forget({})');
  const cards = await small.listCards();

  expect({ cards, result: small.readResults() }).toStrictEqual({
    cards: [],
    result: [expect.stringContaining("nixie.triggers.forget on line 1, which nixie doesn't have")],
  });
});
