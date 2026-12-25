import { expect, test } from 'bun:test';
import { countActions } from './count-actions.ts';

test('it counts the actions by what they were and how they ended', () => {
  const counted = countActions([
    { operation: 'garden.plant', state: 'done' },
    { operation: 'garden.water', state: 'failed' },
    { operation: 'garden.plant', state: 'done' },
  ]);

  expect(counted).toStrictEqual(['2 garden.plant ended as done', '1 garden.water ended as failed']);
});
