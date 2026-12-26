import { expect, test } from 'bun:test';
import { collectTurns } from './collect-turns.ts';

test('it gives the newest turns that fit together, oldest first', () => {
  const turns = [
    { user: 'Sand it.', assistant: 'Sanded.', tools: ['sand'] },
    { user: 'Prime it.', assistant: 'Primed.', tools: [] },
    { user: 'Paint it.', assistant: 'Painted.', tools: ['paint'] },
  ];

  expect({
    asked: collectTurns(turns, 2, 1000),
    fitting: collectTurns(turns, 3, 40),
  }).toStrictEqual({
    asked: { turns: turns.slice(1), isCut: false },
    fitting: { turns: turns.slice(1), isCut: true },
  });
});

test('it keeps the end of the newest reply when not even that turn fits', () => {
  const turns = [{ user: 'Paint it.', assistant: 'It is painted.', tools: ['paint', 'dry'] }];

  expect({
    reply: collectTurns(turns, 1, 8),
    whole: collectTurns(turns, 1, 20),
  }).toStrictEqual({
    reply: { turns: [{ user: '', assistant: 'painted.', tools: [] }], isCut: true },
    whole: { turns: [{ user: 'it.', assistant: 'It is painted.', tools: ['dry'] }], isCut: true },
  });
});
