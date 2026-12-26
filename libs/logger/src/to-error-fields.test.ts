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

test('it names the class of an error that sets no name of its own', () => {
  const error = Object.assign(new Error('the pump ran dry'), {
    constructor: { name: 'PumpError' },
  });

  expect(toErrorFields(error)).toStrictEqual({ error: 'PumpError' });
});

test('it leaves out a code that is a word in lower case, which another machine may have written', () => {
  const error = Object.assign(new Error('x'), { code: 'marmalade' });

  expect(toErrorFields(error)).toStrictEqual({ error: 'Error' });
});

test('it gives Error for an error whose own fields throw', () => {
  const error = Object.defineProperty(new TypeError('x'), 'code', {
    get: () => {
      throw new Error('the code is gone');
    },
  });

  expect(toErrorFields(error)).toStrictEqual({ error: 'Error' });
});

test('it gives only the type of a thrown value that is no error', () => {
  expect(toErrorFields('a thrown sentence')).toStrictEqual({ error: 'string' });
});
