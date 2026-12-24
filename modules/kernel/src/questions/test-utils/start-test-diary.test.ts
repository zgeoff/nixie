import { expect, test } from 'bun:test';
import { startTestDiary } from './start-test-diary.ts';

test('it asks before the helper writes a page, and writes it once approved', async () => {
  const diary = await startTestDiary();

  await diary.write('a wet day');

  const card = await diary.readCard();
  const answered = await diary.answer({ choice: 'approve' });

  expect({ card, answered }).toMatchObject({
    card: { operation: 'diary.write' },
    answered: { value: { kind: 'answered', result: { kind: 'done' } } },
  });
});
