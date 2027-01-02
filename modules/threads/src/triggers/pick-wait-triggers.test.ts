import { expect, test } from 'bun:test';
import { pickWaitTriggers } from './pick-wait-triggers.ts';
import type { WaitGrant } from './pick-wait-triggers.ts';

test.each([
  [
    'the triggers of its kind column',
    { kind: 'chores', ceilingKind: null },
    ['post.arrived', 'clock.ticked'],
  ],
  ['only what its ceiling column holds', { kind: 'chores', ceilingKind: 'home' }, ['clock.ticked']],
  ['nothing for a kind no row names', { kind: 'pond', ceilingKind: null }, []],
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
