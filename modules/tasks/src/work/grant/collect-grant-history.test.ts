import { expect, test } from 'bun:test';
import type { PayloadOpened } from '@heynixie/kernel';
import { collectGrantHistory } from './collect-grant-history.ts';

test.each<{ title: string; second: PayloadOpened; places: string[] }>([
  {
    title: 'keeps each definition with its own sealed places',
    second: { kind: 'present', payload: { places: ['host fern.test'] } },
    places: ['host fern.test'],
  },
  {
    title: 'keeps no places for an erased definition',
    second: { kind: 'erased', why: null },
    places: [],
  },
])('it $title', (row) => {
  const definition = {
    context: { persona: false, memory: false },
    report: 'none',
    model: null,
    skills: [],
    accounts: [],
    ownNotes: false,
    onlyUses: [],
    startsOn: null,
  };

  const sow = { name: 'garden.sow', source: 'nixie' };
  const dig = { name: 'garden.dig', source: 'nixie' };

  const changes = [
    {
      seq: 3,
      definition_event_id: 'first',
      before_definition: JSON.stringify({ ...definition, actions: [sow] }),
    },
    {
      seq: 5,
      definition_event_id: 'second',
      before_definition: JSON.stringify({ ...definition, actions: [dig] }),
    },
    {
      seq: 9,
      definition_event_id: 'third',
      before_definition: JSON.stringify({ ...definition, actions: [sow, dig] }),
    },
  ];

  const payloads = new Map<string, PayloadOpened>([
    ['third', { kind: 'present', payload: { places: ['host oak.test'] } }],
    ['first', { kind: 'present', payload: { places: [] } }],
    ['second', row.second],
  ]);

  const history = collectGrantHistory(
    changes,
    payloads,
    (stored) => stored.actions?.map((action) => action.name) ?? [],
  );

  expect(history).toStrictEqual([
    [3, { operations: ['garden.sow'], places: [] }],
    [5, { operations: ['garden.dig'], places: row.places }],
    [9, { operations: ['garden.sow', 'garden.dig'], places: ['host oak.test'] }],
  ]);
});

test('it rejects a change without its previous definition', () => {
  const changes = [{ seq: 3, definition_event_id: 'first', before_definition: null }];

  expect(() => collectGrantHistory(changes, new Map(), () => [])).toThrow();
});
