import { expect, test } from 'bun:test';
import { omitArgument } from './omit-argument.ts';

test('it takes the argument out of the form and of each branch, and keeps the rest', () => {
  const form = {
    type: 'object',
    properties: { bed: { type: 'string' }, requestID: { type: 'string' } },
    required: ['bed', 'requestID'],
    anyOf: [{ properties: { requestID: { type: 'string' } }, required: ['requestID'] }, true],
  };

  expect(omitArgument(form, 'requestID')).toStrictEqual({
    type: 'object',
    properties: { bed: { type: 'string' } },
    required: ['bed'],
    anyOf: [{ properties: {}, required: [] }, true],
  });
});

test('it leaves an argument inside another one, which only has the same name', () => {
  const form = {
    type: 'object',
    properties: { order: { type: 'object', properties: { requestID: { type: 'string' } } } },
  };

  expect(omitArgument(form, 'requestID')).toStrictEqual(form);
});
