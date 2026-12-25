import { expect, test } from 'bun:test';
import { collectRulePlaces } from './collect-rule-places.ts';

test('it gives each place that a rule names, and a kind alone for any place of it', () => {
  const places = collectRulePlaces({
    name: 'seed mail',
    ruling: 'allow',
    impact: {
      destinations: [
        { kind: 'address', in: ['sam@shop.example', 'ines@shop.example'] },
        { kind: 'host' },
      ],
    },
  });

  expect(places).toStrictEqual([
    { text: 'address sam@shop.example', kind: 'address', id: 'sam@shop.example' },
    { text: 'address ines@shop.example', kind: 'address', id: 'ines@shop.example' },
    { text: 'host', kind: 'host', id: null },
  ]);
});

test('it gives none for a rule that reaches nowhere', () => {
  expect(
    collectRulePlaces({ name: 'inside', ruling: 'allow', impact: { destinations: 'none' } }),
  ).toStrictEqual([]);
});
