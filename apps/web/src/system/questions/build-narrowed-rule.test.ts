import { expect, test } from 'bun:test';
import { buildNarrowedRule } from './build-narrowed-rule.ts';

test('it takes the unticked places out and keeps the rest of the rule', () => {
  const narrowed = buildNarrowedRule(
    {
      name: 'seed mail',
      ruling: 'allow',
      impact: {
        undoable: false,
        destinations: [
          { kind: 'email', in: ['sam@shop.example', 'ines@shop.example'] },
          { kind: 'host', in: ['seeds.example'] },
          { kind: 'origin', in: ['https://nas.example'], within: '192.168.1.0/24' },
        ],
      },
    },
    new Set(['email sam@shop.example', 'host seeds.example']),
  );

  expect(narrowed).toStrictEqual({
    name: 'seed mail',
    ruling: 'allow',
    impact: {
      undoable: false,
      destinations: [
        { kind: 'email', in: ['ines@shop.example'] },
        { kind: 'origin', in: ['https://nas.example'], within: '192.168.1.0/24' },
      ],
    },
  });
});

test('it gives no rule once every place is unticked, because that rule would cover every place', () => {
  const narrowed = buildNarrowedRule(
    {
      name: 'seed mail',
      ruling: 'allow',
      impact: { destinations: [{ kind: 'email', in: ['sam@shop.example'] }, { kind: 'host' }] },
    },
    new Set(['email sam@shop.example', 'host']),
  );

  expect(narrowed).toBeNull();
});
