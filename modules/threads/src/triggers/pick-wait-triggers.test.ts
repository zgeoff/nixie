import { expect, test } from 'bun:test';
import { pickWaitTriggers } from './pick-wait-triggers.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';

test.each([
  [
    'the triggers of its kind column',
    { kind: 'chores', operations: null, ceiling: null },
    ['post.arrived', 'clock.ticked'],
  ],
  [
    'only the triggers of its narrowing',
    { kind: 'chores', operations: ['clock.ticked', 'yard.dig'], ceiling: null },
    ['clock.ticked'],
  ],
  [
    'only what its ceiling column holds',
    { kind: 'chores', operations: null, ceiling: { kind: 'home', withheld: [] } },
    ['clock.ticked'],
  ],
  [
    'nothing its ceiling was not given',
    { kind: 'chores', operations: null, ceiling: { kind: 'chores', withheld: ['post.arrived'] } },
    ['clock.ticked'],
  ],
  ['nothing for a kind no row names', { kind: 'pond', operations: null, ceiling: null }, []],
] satisfies [string, Omit<WaitGrant, 'onlyUses'>, string[]][])(
  '#pickWaitTriggers allows %s',
  (_case, grant, triggers) => {
    const columns = new Map([
      ['chores', ['post.arrived', 'clock.ticked', 'yard.dig']],
      ['home', ['clock.ticked', 'yard.dig']],
    ]);

    const picked = pickWaitTriggers(
      grant,
      (kind) => columns.get(kind) ?? [],
      (name) => name !== 'yard.dig',
    );

    expect(picked).toStrictEqual(triggers);
  },
);
