import { expect, test } from 'bun:test';
import { hideBrowserMethod } from '../test-utils/hide-browser-method.ts';
import { createPasskeyDesk } from './create-passkey-desk.ts';
import type { TypedPasskey } from './create-passkey-desk.ts';

test('it answers each waiting press and keeps the first input without Promise.withResolvers', async () => {
  hideBrowserMethod(Promise, 'withResolvers');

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
