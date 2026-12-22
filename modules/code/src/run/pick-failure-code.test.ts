import { expect, test } from 'bun:test';
import { pickFailureCode } from './pick-failure-code.ts';

test.each([
  { title: 'its code', fields: { code: 'ECONNRESET' }, causeFields: {}, code: 'ECONNRESET' },
  {
    title: 'the code of its cause',
    fields: {},
    causeFields: { code: 'RAM_BUDGET_EXCEEDED' },
    code: 'RAM_BUDGET_EXCEEDED',
  },
  {
    title: 'its own code before that of its cause',
    fields: { code: 'EPIPE' },
    causeFields: { code: 'ECONNRESET' },
    code: 'EPIPE',
  },
  {
    title: 'the code of its cause when its own is a text',
    fields: { code: 'sow the beans' },
    causeFields: { code: 'ECONNRESET' },
    code: 'ECONNRESET',
  },
  {
    title: 'a code of 40 characters',
    fields: { code: 'E'.repeat(40) },
    causeFields: {},
    code: 'E'.repeat(40),
  },
  {
    title: 'its class name when the code has 41 characters',
    fields: { code: 'E'.repeat(41) },
    causeFields: {},
    code: 'Error',
  },
  {
    title: 'its class name when the code ends in a line break',
    fields: { code: 'EPIPE\n' },
    causeFields: {},
    code: 'Error',
  },
  {
    title: 'its class name when it has no code',
    fields: { name: 'QuotaError' },
    causeFields: {},
    code: 'QuotaError',
  },
  {
    title: 'its class name when the code is a number',
    fields: { name: 'TimeoutError', code: 23 },
    causeFields: {},
    code: 'TimeoutError',
  },
  {
    title: 'Error when its name is a text',
    fields: { name: 'sow the beans' },
    causeFields: {},
    code: 'Error',
  },
  {
    title: 'Error when its name has 41 letters',
    fields: { name: 'E'.repeat(41) },
    causeFields: {},
    code: 'Error',
  },
])('it names an error by $title', (row) => {
  const cause = Object.assign(new Error('the beans went away'), row.causeFields);
  const error = Object.assign(new Error('lost "sow the beans"', { cause }), row.fields);

  expect(pickFailureCode(error)).toBe(row.code);
});

test('it ends on an error that causes itself', () => {
  const error = new RangeError('beans');

  error.cause = error;

  expect(pickFailureCode(error)).toBe('RangeError');
});

test.each([
  { title: 'a text', thrown: 'SOW_THE_BEANS' },
  { title: 'an object with a code', thrown: { code: 'ECONNRESET', name: 'beans' } },
  { title: 'nothing', thrown: undefined },
])('it names $title that was thrown UNKNOWN', (row) => {
  expect(pickFailureCode(row.thrown)).toBe('UNKNOWN');
});
