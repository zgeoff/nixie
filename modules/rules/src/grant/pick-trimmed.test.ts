import { expect, test } from 'bun:test';
import type { MatchFields, RuleBody } from '../types.ts';
import { pickTrimmed } from './pick-trimmed.ts';

function setupTest() {
  const sites: MatchFields = {
    effects: ['garden.sow', 'page.click'],
    subjects: [{ type: 'tasks.task', id: 'tidy' }],
    impact: {
      destinations: [{ kind: 'host', in: ['seeds.test', '*.slate.test'] }],
      widensAccess: false,
    },
  };

  const added: RuleBody = { name: 'tools', ruling: 'allow', ...sites };

  return { sites, added };
}

test.each([
  {
    title: 'keeps an approved site under a wider pattern and narrows another pattern',
    effects: ['garden.sow'],
    places: ['host seed*.test', 'host fern.slate.test'],
    left: { effects: ['garden.sow'], in: ['seeds.test', 'fern.slate.test'] },
  },
  {
    title: 'takes out a tool and a place that the task lost',
    effects: ['garden.sow'],
    places: ['host seeds.test'],
    left: { effects: ['garden.sow'], in: ['seeds.test'] },
  },
  {
    title: 'narrows a pattern to the one site that is left of it',
    effects: ['garden.sow', 'page.click'],
    places: ['host beds.slate.test'],
    left: { effects: ['garden.sow', 'page.click'], in: ['beds.slate.test'] },
  },
  {
    title: 'adds no tool or place that the card did not name',
    effects: ['garden.sow', 'garden.dig'],
    places: ['host seeds.test', 'host other.test', 'address'],
    left: { effects: ['garden.sow'], in: ['seeds.test'] },
  },
])('it $title', (row) => {
  const ctx = setupTest();
  const body = ctx.added;

  const picked = pickTrimmed(
    {
      change: 'added',
      blocks: 0,
      granted: body,
      current: body,
      isUnchanged: true,
      effects: new Set(row.effects),
      places: row.places,
    },
    [],
  );

  const left: RuleBody = {
    ...body,
    effects: [...row.left.effects],
    impact: { destinations: [{ kind: 'host', in: [...row.left.in] }], widensAccess: false },
  };

  expect(picked).toStrictEqual({ kind: 'edit', blocks: 0, leavesSome: false, body: left });
});

test.each([
  {
    title: 'keeps the original sites when the task gains every host',
    places: ['host'],
    isUnchanged: true,
    kind: 'leave',
  },
  { title: 'retires a rule with no place left', places: [], isUnchanged: true, kind: 'retire' },
  { title: 'leaves a rule that you changed since', places: [], isUnchanged: false, kind: 'leave' },
  {
    title: 'leaves a rule that lost nothing',
    places: ['host *.slate.test', 'host seeds.test'],
    isUnchanged: true,
    kind: 'leave',
  },
])('it $title', (row) => {
  const ctx = setupTest();
  const body = ctx.added;

  const picked = pickTrimmed(
    {
      change: 'added',
      blocks: 0,
      granted: body,
      current: body,
      isUnchanged: row.isUnchanged,
      effects: new Set(['garden.sow', 'page.click']),
      places: row.places,
    },
    [],
  );

  expect(picked.kind).toBe(row.kind);
});

test("it narrows the card's exception in a rule of yours, and leaves the one you wrote", () => {
  const ctx = setupTest();
  const own = { actors: ['guest'] };
  const inside = { effects: ['garden.sow'], impact: { destinations: 'none' as const } };
  const body: RuleBody = { name: 'ask', ruling: 'ask', except: [own, inside, ctx.sites] };

  const picked = pickTrimmed(
    {
      change: 'excepted',
      blocks: 2,
      granted: body,
      current: body,
      isUnchanged: true,
      effects: new Set(['garden.sow']),
      places: [],
    },
    [],
  );

  expect(picked).toStrictEqual({
    kind: 'edit',
    body: { name: 'ask', ruling: 'ask', except: [own, inside] },
    blocks: 1,
    leavesSome: false,
  });
});

test('it leaves the exception in an ask rule that you made an allow', () => {
  const ctx = setupTest();

  const picked = pickTrimmed(
    {
      change: 'excepted',
      blocks: 1,
      granted: { name: 'ask', ruling: 'ask', except: [ctx.sites] },
      current: { name: 'ask', ruling: 'allow', except: [ctx.sites] },
      isUnchanged: false,
      effects: new Set(),
      places: [],
    },
    [],
  );

  expect(picked).toStrictEqual({ kind: 'leave' });
});

test('it leaves your rule as it is when the task lost nothing, wherever the exceptions stand', () => {
  const ctx = setupTest();
  const later = { effects: ['garden.dig'], impact: { destinations: 'none' as const } };

  const picked = pickTrimmed(
    {
      change: 'excepted',
      blocks: 1,
      granted: { name: 'ask', ruling: 'ask', except: [ctx.sites] },
      current: { name: 'ask', ruling: 'ask', except: [ctx.sites, later] },
      isUnchanged: false,
      effects: new Set(['garden.sow', 'page.click']),
      places: ['host seeds.test', 'host *.slate.test'],
    },
    [],
  );

  expect(picked).toStrictEqual({ kind: 'leave' });
});

test('it says that an exception of the card which you changed is still there', () => {
  const ctx = setupTest();
  const subjects = [{ type: 'tasks.task', id: 'tidy' }];
  const inside = { effects: ['garden.sow'], subjects, impact: { destinations: 'none' as const } };
  const changed = { ...inside, effects: ['garden.*'] };

  const picked = pickTrimmed(
    {
      change: 'excepted',
      blocks: 2,
      granted: { name: 'ask', ruling: 'ask', except: [inside, ctx.sites] },
      current: { name: 'ask', ruling: 'ask', except: [changed, ctx.sites] },
      isUnchanged: false,
      effects: new Set(['garden.sow']),
      places: [],
    },
    [],
  );

  expect(picked).toStrictEqual({
    kind: 'edit',
    body: { name: 'ask', ruling: 'ask', except: [changed] },
    blocks: 0,
    leavesSome: true,
  });
});
