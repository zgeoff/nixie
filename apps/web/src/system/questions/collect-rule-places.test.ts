import { expect, test } from 'bun:test';
import { collectRulePlaces } from './collect-rule-places.ts';

test('it gives each place that a rule names, and a kind alone for any place of it', () => {
  const places = collectRulePlaces({
    name: 'seed mail',
    ruling: 'allow',
    impact: {
      destinations: [
        { kind: 'email', in: ['sam@shop.example', 'ines@shop.example'] },
        { kind: 'host' },
      ],
    },
  });

  expect(places).toStrictEqual([
    { text: 'email sam@shop.example', kind: 'email', id: 'sam@shop.example' },
    { text: 'email ines@shop.example', kind: 'email', id: 'ines@shop.example' },
    { text: 'host', kind: 'host', id: null },
  ]);
});

test('it gives none for a rule that reaches nowhere', () => {
  expect(
    collectRulePlaces({ name: 'inside', ruling: 'allow', impact: { destinations: 'none' } }),
  ).toStrictEqual([]);
});
