import { expect, test } from 'bun:test';
import { decide } from './decide.ts';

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

  return {
    decideFor: (actorID: string, changesData: boolean) =>
      decide(
        {
          ...input,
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

test('it asks about a change by any other actor, for 72 hours', () => {
  const ctx = setupTest();

  expect(ctx.decideFor('the assistant', true)).toStrictEqual({
    kind: 'ask',
    reason: { text: 'A change asks.', credits: [] },
    expiresAtMs: 1_800_000_000_000 + 72 * 60 * 60 * 1000,
  });
});
