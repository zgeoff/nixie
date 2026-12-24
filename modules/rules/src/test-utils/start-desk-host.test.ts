import { expect, test } from 'bun:test';
import { startDeskHost } from './start-desk-host.ts';

test('it runs a command once you approve its card', async () => {
  const desk = await startDeskHost();
  const asked = await desk.assistant.act('desk.run', { command: 'git status' });
  const answered = await desk.answer(asked, 'approve');
  const cards = await desk.readCards();

  expect({ answered, cards }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'answered', result: { kind: 'done' } } },
    cards: [],
  });
});
