import { expect, test } from 'bun:test';
import type { RuleBody } from '../types.ts';
import type { Trimmed } from './pick-trimmed.ts';
import { pickVersionTrim } from './pick-version-trim.ts';

function setupTest() {
  const effects = ['garden.sow', 'garden.dig'];

  const body: RuleBody = {
    name: 'tools',
    ruling: 'allow',
    effects,
    impact: { destinations: 'none' },
  };

  const rule = {
    change: 'added' as const,
    blocks: 0,
    granted: body,
    current: body,
    isUnchanged: true,
    effects: new Set(effects),
    places: [],
  };

  return { rule };
}

test.each<{ title: string; seq: number; expected: Trimmed }>([
  {
    title: 'retires a grant that lost both tools across successive changes',
    seq: 1,
    expected: { kind: 'retire' },
  },
  {
    title: 'narrows a renewed grant only for the later loss',
    seq: 4,
    expected: {
      kind: 'edit',
      body: {
        name: 'tools',
        ruling: 'allow',
        effects: ['garden.sow'],
        impact: { destinations: 'none' },
      },
      blocks: 0,
      leavesSome: false,
    },
  },
  { title: 'keeps a renewal after both losses', seq: 8, expected: { kind: 'leave' } },
])('it $title', (row) => {
  const ctx = setupTest();

  const history = [
    { seq: 2, effects: new Set(['garden.dig']), places: [] },
    { seq: 3, effects: ctx.rule.effects, places: [] },
    { seq: 6, effects: new Set(['garden.sow']), places: [] },
  ];

  const picked = pickVersionTrim(ctx.rule, history, { seq: row.seq });

  expect(picked).toStrictEqual(row.expected);
});

test('it trims a previously narrowed exception only for places lost since that edit', () => {
  const own = { actors: ['guest'] };
  const effects = ['garden.sow'];

  const block = {
    effects,
    impact: { destinations: [{ kind: 'host', in: ['fern.test', 'oak.test'] }] },
  };

  const body: RuleBody = { name: 'ask', ruling: 'ask', except: [own, block] };

  const rule = {
    change: 'excepted' as const,
    blocks: 1,
    granted: body,
    current: body,
    isUnchanged: true,
    effects: new Set(effects),
    places: ['host'],
  };

  const history = [
    { seq: 2, effects: new Set(effects), places: [] },
    { seq: 6, effects: new Set(effects), places: ['host oak.test'] },
  ];

  const picked = pickVersionTrim(rule, history, { seq: 4 });

  expect(picked).toStrictEqual({
    kind: 'edit',
    body: {
      ...body,
      except: [own, { effects, impact: { destinations: [{ kind: 'host', in: ['oak.test'] }] } }],
    },
    blocks: 1,
    leavesSome: false,
  });
});

test('it rejects a missing write or edit when a grant has history', () => {
  const ctx = setupTest();
  const history = [{ seq: 2, effects: new Set<string>(), places: [] }];

  expect(() => pickVersionTrim(ctx.rule, history, undefined)).toThrow();
});

test('it needs no write sequence when there is no history', () => {
  const ctx = setupTest();

  expect(pickVersionTrim(ctx.rule, [], undefined)).toStrictEqual({ kind: 'leave' });
});
