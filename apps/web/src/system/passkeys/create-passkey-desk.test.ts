import { expect, test } from 'bun:test';
import { createPasskeyDesk } from './create-passkey-desk.ts';

test('it answers every press that waited once you are through the page', async () => {
  const desk = createPasskeyDesk();
  const seen: boolean[] = [];

  desk.subscribe(() => {
    seen.push(desk.isOpen());
  });

  const first = desk.request();
  const second = desk.request();

  desk.settle('added');

  const answers = await Promise.all([first, second]);

  expect({ answers, seen }).toStrictEqual({
    answers: ['added', 'added'],
    seen: [true, true, false],
  });
});
