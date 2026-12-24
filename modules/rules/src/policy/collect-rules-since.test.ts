import { expect, test } from 'bun:test';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import type { RuledPlace } from '../types.ts';
import { collectRulesSince } from './collect-rules-since.ts';

test('it counts a rule restored after the time though its version is older', () => {
  const restored = buildMockStoredRule(
    { name: 'no notes', ruling: 'deny' },
    { atMs: Date.UTC(2031, 2, 1), changedAtMs: Date.UTC(2031, 2, 3) },
  );

  const counted = collectRulesSince([restored], buildMockRuledAction(), Date.UTC(2031, 2, 2));

  expect(counted).toStrictEqual([restored]);
});

test('it leaves out a rule that last changed before the time', () => {
  const older = buildMockStoredRule(
    { name: 'no notes', ruling: 'deny' },
    { atMs: Date.UTC(2031, 2, 1), changedAtMs: Date.UTC(2031, 2, 1) },
  );

  const counted = collectRulesSince([older], buildMockRuledAction(), Date.UTC(2031, 2, 2));

  expect(counted).toStrictEqual([]);
});

test('it keeps every rule when no time is given', () => {
  const older = buildMockStoredRule({ name: 'no notes', ruling: 'deny' });

  expect(collectRulesSince([older], buildMockRuledAction(), null)).toStrictEqual([older]);
});

test.each([
  ["counts a deny whose exception names a list that couldn't be read", null, 1],
  ['leaves out a deny whose exception names a list that the place joined since', 30, 0],
])('it %s', (_title, sinceMs, count) => {
  const rule = buildMockStoredRule(
    {
      name: 'only known places',
      ruling: 'deny',
      except: [{ impact: { destinations: [{ kind: 'host', in: ['@known'] }] } }],
    },
    { changedAtMs: 5 },
  );

  const base = buildMockRuledAction();
  const place = { kind: 'host', id: 'shop.example', lists: [{ name: '@known', sinceMs }] };
  const action = { ...base, impact: { ...base.impact, contacts: [place] } };

  expect(collectRulesSince([rule], action, 20)).toHaveLength(count);
});

interface JoinedRow {
  readonly title: string;
  readonly place: RuledPlace;
  readonly count: number;
}

test.each<JoinedRow>([
  {
    title: 'counts a rule whose list the place joined since',
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@blocked', sinceMs: 30 }] },
    count: 1,
  },
  {
    title: 'leaves out a rule whose list held the place before',
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@blocked', sinceMs: 10 }] },
    count: 0,
  },
  {
    title: "counts a rule whose list couldn't be read",
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@blocked', sinceMs: null }] },
    count: 1,
  },
  {
    title: 'leaves out a rule when the place joined another list',
    place: { kind: 'host', id: 'shop.example', lists: [{ name: '@known', sinceMs: 30 }] },
    count: 0,
  },
  {
    title: 'leaves out a rule that names the place itself, on a list it joined since',
    place: { kind: 'host', id: 'ads.example', lists: [{ name: '@known', sinceMs: 30 }] },
    count: 0,
  },
  {
    title: 'counts a rule whose list the host of a contact on another port joined since',
    place: {
      kind: 'origin',
      id: 'https://shop.example:8443',
      lists: [],
      hostLists: [{ name: '@blocked', sinceMs: 30 }],
    },
    count: 1,
  },
])('it $title', (row) => {
  const rule = buildMockStoredRule(
    {
      name: 'never blocked',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'host', in: ['@blocked', 'ads.example'] }] },
    },
    { changedAtMs: 5 },
  );

  const base = buildMockRuledAction();
  const action = { ...base, impact: { ...base.impact, contacts: [row.place] } };

  expect(collectRulesSince([rule], action, 20)).toHaveLength(row.count);
});
