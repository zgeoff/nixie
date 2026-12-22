import { expect, test } from 'bun:test';
import { renderTaskFailure } from './render-task-failure.ts';

test.each([
  ['whole when it is short', 'the list is too long', 'the list is too long'],
  ['whole at 2,000 characters', 'e'.repeat(2000), 'e'.repeat(2000)],
  ['cut past 2,000 characters', 'e'.repeat(2001), `${'e'.repeat(2000)} (cut)`],
])('it gives the last error %s, as outside text', (_title, lastError, shown) => {
  expect(
    renderTaskFailure(
      { text: 'The provider refused the request.', lastError },
      (text) => `<outside>${text}</outside>`,
    ),
  ).toBe(`The provider refused the request. The last error:\n<outside>${shown}</outside>`);
});

test('it gives the reason alone when no error is left to give', () => {
  expect(
    renderTaskFailure(
      { text: 'The provider refused the request.', lastError: null },
      (text) => `<outside>${text}</outside>`,
    ),
  ).toBe('The provider refused the request.');
});
