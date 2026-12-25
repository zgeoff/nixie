import { expect, test } from 'bun:test';
import { createPasskeyDesk } from './create-passkey-desk.ts';
import type { TypedPasskey } from './create-passkey-desk.ts';

test('it answers every press that waited once you are through the page, which keeps what the first one typed', async () => {
  const desk = createPasskeyDesk();
  const seen: (TypedPasskey | null)[] = [];

  desk.subscribe(() => {
    seen.push(desk.getAsked());
  });

  const first = desk.request({ code: 'FERNS-2345', label: 'Phone' });
  const second = desk.request();

  desk.settle('added');

  const answers = await Promise.all([first, second]);

  expect({ answers, seen }).toStrictEqual({
    answers: ['added', 'added'],
    seen: [{ code: 'FERNS-2345', label: 'Phone' }, { code: 'FERNS-2345', label: 'Phone' }, null],
  });
});
