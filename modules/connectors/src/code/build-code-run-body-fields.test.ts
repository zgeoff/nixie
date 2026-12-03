import { expect, test } from 'bun:test';
import { buildCodeRunBodyFields } from './build-code-run-body-fields';

test('it gives a card with no fields for the input of another tool', () => {
  expect(
    buildCodeRunBodyFields({ tool: 'notes.post', thread: null, input: {}, callSequence: 1 }),
  ).toStrictEqual({ status: 'none' });
});

test('it gives no fields for a code.run input that does not parse', () => {
  expect(
    buildCodeRunBodyFields({
      tool: 'code.run',
      thread: null,
      input: { language: 'cobol', program: 'x' },
      callSequence: 1,
    }),
  ).toStrictEqual({ status: 'none' });
});
