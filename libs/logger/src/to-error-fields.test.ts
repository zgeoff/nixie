import { expect, test } from 'bun:test';
import { toErrorFields } from './to-error-fields.ts';

test('it gives the class and the code of an error, and never its message', () => {
  const error = Object.assign(new TypeError('no answer from shed.example'), { code: 'ECONNRESET' });

  expect(toErrorFields(error)).toStrictEqual({ error: 'TypeError', code: 'ECONNRESET' });
});

test('it leaves the code out of an error that has none', () => {
  expect(toErrorFields(new RangeError('the lease expired'))).toStrictEqual({ error: 'RangeError' });
});

test('it leaves out a class and a code that read as a sentence', () => {
  const error = Object.assign(new Error('x'), {
    name: 'the page said no',
    code: 'try again later',
  });

  expect(toErrorFields(error)).toStrictEqual({ error: 'Error' });
});

test('it gives only the type of a thrown value that is no error', () => {
  expect(toErrorFields('a thrown sentence')).toStrictEqual({ error: 'string' });
});
