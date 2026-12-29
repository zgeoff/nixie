import { expect, test } from 'bun:test';
import { pickFixedMatch } from '../match/pick-fixed-match.ts';
import type { OperationArguments } from '../types.ts';
import { buildSuggestedRule } from './build-suggested-rule.ts';
import type { KeptAnswer } from './types.ts';

function setupTest() {
  const taken: OperationArguments = {
    contentArgs: ['body'],
    pins: {},
    argumentNames: ['to', 'tone', 'copies', 'body'],
    isNamedAlone: false,
  };

  const kept: KeptAnswer = {
    operation: 'desk.mail',
    effects: ['desk.mail'],
    actor: { id: 'assistant', label: 'the assistant' },
    causeTypes: ['threads.thread'],
    change: { changesData: true, undoable: false, widensAccess: false },
    destinations: [{ kind: 'address', id: 'kim@mail.example' }],
    contacts: [{ kind: 'host', id: 'api.post.example' }],
    uses: [{ type: 'desk.account', id: 'acc_1' }],
    args: { to: 'kim@mail.example', tone: 'warm' },
  };

  return {
    taken,
    buildKept: (changed: Partial<KeptAnswer>): KeptAnswer => ({ ...kept, ...changed }),

    // Whether the rule covers the action that the answer kept.
    isCovered: (suggested: ReturnType<typeof buildSuggestedRule>, one: KeptAnswer) =>
      suggested !== null &&
      pickFixedMatch(suggested.body, {
        operation: one.operation,
        actorID: one.actor.id,
        effects: one.effects,
        cause: one.causeTypes.map((type) => ({ type, id: 't-1' })),
        impact: {
          ...one.change,
          destinations: one.destinations,
          contacts: one.contacts,
          uses: one.uses,
          ...(one.price === undefined ? {} : { price: one.price }),
        },
        input: one.args,
        contentArgs: new Set(taken.contentArgs),
        atMs: 0,
        zone: 'UTC',
      }) === 'match',
  };
}

test('it builds a rule that every counted action matches', () => {
  const ctx = setupTest();

  const kept = [
    ctx.buildKept({ price: 2, args: { to: 'kim@mail.example', tone: 'warm' } }),
    ctx.buildKept({ price: 5, args: { to: 'kim@mail.example', tone: 'cold' } }),
    ctx.buildKept({ price: 1, args: { to: 'kim@mail.example' } }),
  ];

  const suggested = buildSuggestedRule(kept, ctx.taken);

  expect(kept).toSatisfyAll((one: KeptAnswer) => ctx.isCovered(suggested, one));

  expect(suggested).toStrictEqual({
    anyArguments: ['tone', 'body'],
    body: {
      name: 'always desk.mail',
      ruling: 'allow',
      effects: ['desk.mail'],
      actors: ['assistant'],
      cause: ['threads.thread'],
      uses: [{ type: 'desk.account', in: ['acc_1'] }],
      impact: {
        destinations: [
          { kind: 'address', in: ['kim@mail.example'] },
          { kind: 'host', in: ['api.post.example'] },
        ],
        price: { atMost: 5 },
      },
      checks: [
        { arg: 'to', op: 'eq', value: 'kim@mail.example' },
        { arg: 'copies', op: 'left-out' },
      ],
    },
  });
});

test.each<[string, Partial<KeptAnswer>]>([
  ['another person', { destinations: [{ kind: 'address', id: 'mo@mail.example' }] }],
  ['another provider', { contacts: [{ kind: 'host', id: 'api.other.example' }] }],
  ['another account', { uses: [{ type: 'desk.account', id: 'acc_2' }] }],
  ['another actor', { actor: { id: 'helper', label: 'a helper' } }],
  ['a higher price', { price: 3 }],
])('it builds a rule that covers no action with %s', (_title, changed) => {
  const ctx = setupTest();
  const kept = ctx.buildKept({ price: 2 });
  const suggested = buildSuggestedRule([kept, kept, kept], ctx.taken);

  expect(ctx.isCovered(suggested, ctx.buildKept({ price: 2, ...changed }))).toBeFalse();
});

test('it builds a rule that names no price from actions with an unknown one', () => {
  const ctx = setupTest();
  const kept = [ctx.buildKept({ price: null }), ctx.buildKept({ price: null })];
  const suggested = buildSuggestedRule(kept, ctx.taken);

  expect(kept).toSatisfyAll((one: KeptAnswer) => ctx.isCovered(suggested, one));
  expect(suggested?.body.impact).not.toHaveProperty('price');
});

test('it builds none for an action whose arguments no longer say which are free text', () => {
  const ctx = setupTest();
  const suggested = buildSuggestedRule([ctx.buildKept({})], { ...ctx.taken, contentArgs: null });

  expect(suggested).toBeNull();
});

test('it builds a rule that names the operation alone for one that declares it', () => {
  const ctx = setupTest();
  const suggested = buildSuggestedRule([ctx.buildKept({})], { ...ctx.taken, isNamedAlone: true });

  expect(suggested?.body).toStrictEqual({
    name: 'always desk.mail',
    ruling: 'allow',
    effects: ['desk.mail'],
    actors: ['assistant'],
    cause: ['threads.thread'],
  });
});

test('it builds none from no answer', () => {
  const ctx = setupTest();

  expect(buildSuggestedRule([], ctx.taken)).toBeNull();
});
