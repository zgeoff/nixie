import { expect, test } from 'bun:test';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { startDeskHost } from '../test-utils/start-desk-host.ts';
import type { OperationArguments, RuleBody } from '../types.ts';
import { readIsDecided } from './read-is-decided.ts';

async function setupTest() {
  const desk = await startDeskHost();

  return {
    // Whether an ask rule with the check decides an approval of a shelf move that kept no argument.
    readIsAsked: (check: NonNullable<RuleBody['checks']>[number], taken: OperationArguments) =>
      desk.testHost.read(desk.rules.feature, (tx) =>
        readIsDecided(
          { placeLists: {}, readZone: () => Promise.resolve('UTC') },
          tx,
          [buildMockStoredRule({ name: 'shelves', ruling: 'ask', checks: [check] })],
          {
            kept: {
              operation: 'shelf.move',
              effects: ['shelf.move'],
              actor: { id: 'assistant', label: 'the assistant' },
              causeTypes: [],
              change: { changesData: true, undoable: false, widensAccess: false },
              destinations: [],
              contacts: [],
              uses: [],
              args: {},
            },
            taken,
          },
        ),
      ),

    // Whether the rule decides an approval of a shelf move whose price nobody knew.
    readIsUnpricedDecided: (rule: Pick<RuleBody, 'ruling' | 'impact' | 'actors'>) =>
      desk.testHost.read(desk.rules.feature, (tx) =>
        readIsDecided(
          { placeLists: {}, readZone: () => Promise.resolve('UTC') },
          tx,
          [buildMockStoredRule({ name: 'shelves', ...rule })],
          {
            kept: {
              operation: 'shelf.move',
              effects: ['shelf.move'],
              actor: { id: 'assistant', label: 'the assistant' },
              causeTypes: [],
              change: { changesData: true, undoable: false, widensAccess: false },
              destinations: [],
              contacts: [],
              uses: [],
              price: null,
              args: {},
            },
            taken: { contentArgs: [], pins: {}, argumentNames: [], isNamedAlone: false },
          },
        ),
      ),
  };
}

test('it counts no rule on a part of an argument that a kept answer leaves out', async () => {
  const ctx = await setupTest();

  const isAsked = await ctx.readIsAsked(
    { arg: 'label.colour', op: 'left-out' },
    { contentArgs: ['label'], pins: {}, argumentNames: ['label'], isNamedAlone: false },
  );

  expect(isAsked).toBe(false);
});

test('it counts no rule on an argument of a connected tool that marks no free text', async () => {
  const ctx = await setupTest();

  const isAsked = await ctx.readIsAsked(
    { arg: 'colour', op: 'left-out' },
    { contentArgs: null, pins: {}, argumentNames: ['label'], isNamedAlone: true },
  );

  expect(isAsked).toBe(false);
});

test.each<[string, Pick<RuleBody, 'ruling' | 'impact'>, boolean]>([
  ['an allow rule with no price', { ruling: 'allow' }, true],
  ['an allow rule with a price', { ruling: 'allow', impact: { price: { atMost: 5 } } }, false],
  ['an ask rule with a price', { ruling: 'ask', impact: { price: { over: 50 } } }, true],
  ['a deny rule with a price', { ruling: 'deny', impact: { price: { over: 50 } } }, true],
])('it reads whether %s decides an action with an unknown price', async (_title, rule, result) => {
  const ctx = await setupTest();
  const isDecided = await ctx.readIsUnpricedDecided(rule);

  expect(isDecided).toBe(result);
});

test.each([
  ['the actor that acted', 'assistant', true],
  ['another actor alone', 'tern', false],
])(
  'it reads whether a deny rule that names %s decides an action',
  async (_title, actorID, result) => {
    const ctx = await setupTest();
    const isDecided = await ctx.readIsUnpricedDecided({ ruling: 'deny', actors: [actorID] });

    expect(isDecided).toBe(result);
  },
);

test('it counts a rule on an argument that the action left out', async () => {
  const ctx = await setupTest();

  const isAsked = await ctx.readIsAsked(
    { arg: 'label', op: 'left-out' },
    { contentArgs: [], pins: {}, argumentNames: ['label'], isNamedAlone: false },
  );

  expect(isAsked).toBe(true);
});
