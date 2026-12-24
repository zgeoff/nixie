import { expect, test } from 'bun:test';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import type { RuleBody } from '../types.ts';
import { collectRefusedPlaces } from './collect-refused-places.ts';

test.each<[string, Omit<RuleBody, 'name' | 'ruling'>, { kinds: string[]; lines: string[] }]>([
  [
    'a listed address that a deny writes in capitals',
    { impact: { destinations: [{ kind: 'address', in: ['SAM@Shop.example'] }] } },
    { kinds: [], lines: ['address sam@shop.example'] },
  ],
  [
    'a listed address on a list that a deny names',
    { impact: { destinations: [{ kind: 'address', in: ['@blocked'] }] } },
    { kinds: [], lines: ['address kim@shop.example'] },
  ],
  [
    'a listed site under a site that a deny names',
    { impact: { destinations: [{ kind: 'host', in: ['seeds.test'] }] } },
    { kinds: [], lines: ['host www.seeds.test'] },
  ],
  [
    'every site once, and no listed site beside it',
    { impact: { destinations: [{ kind: 'host' }, { kind: 'origin' }] } },
    { kinds: ['site'], lines: [] },
  ],
  [
    'every address for a deny of *',
    { impact: { destinations: [{ kind: 'address', in: ['*'] }] } },
    { kinds: ['address'], lines: [] },
  ],
  [
    'a kind that the task lists no place of',
    { impact: { destinations: [{ kind: 'room' }] } },
    { kinds: ['room'], lines: [] },
  ],
  [
    'only the listed places outside the exception of a deny',
    {
      impact: { destinations: [{ kind: 'address' }] },
      except: [{ impact: { destinations: [{ kind: 'address', in: ['kim@shop.example'] }] } }],
    },
    { kinds: [], lines: ['address sam@shop.example'] },
  ],
  [
    'nothing for a deny of places that the task does not list',
    { impact: { destinations: [{ kind: 'address', in: ['ines@shop.example'] }] } },
    { kinds: [], lines: [] },
  ],
  [
    'nothing for a deny of tools that the task lacks',
    { effects: ['wallet.pay'], impact: { destinations: [{ kind: 'address' }] } },
    { kinds: [], lines: [] },
  ],
  [
    'nothing for a deny that also reads the price',
    { impact: { destinations: [{ kind: 'address' }], price: { over: 5 } } },
    { kinds: [], lines: [] },
  ],
])('it names %s', (_title, fields, refused) => {
  const collected = collectRefusedPlaces({
    rules: [{ name: 'no', ruling: 'deny', ...fields }],
    actions: [buildMockRuledAction()],
    places: [
      { line: 'address sam@shop.example', place: { kind: 'address', id: 'sam@shop.example' } },
      {
        line: 'address kim@shop.example',
        place: {
          kind: 'address',
          id: 'kim@shop.example',
          lists: [{ name: '@blocked', sinceSeq: 4 }],
        },
      },
      { line: 'host www.seeds.test', place: { kind: 'host', id: 'www.seeds.test' } },
    ],
  });

  expect(collected).toStrictEqual(refused);
});

test('it names no place for an ask', () => {
  const collected = collectRefusedPlaces({
    rules: [{ name: 'ask', ruling: 'ask', impact: { destinations: [{ kind: 'address' }] } }],
    actions: [buildMockRuledAction()],
    places: [
      { line: 'address sam@shop.example', place: { kind: 'address', id: 'sam@shop.example' } },
    ],
  });

  expect(collected).toStrictEqual({ kinds: [], lines: [] });
});
