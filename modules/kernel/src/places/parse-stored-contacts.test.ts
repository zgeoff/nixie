import { expect, test } from 'bun:test';
import { parseStoredContacts } from './parse-stored-contacts.ts';

test.each([
  ['any place', 'any'],
  ['a list of places', [{ origin: 'https://north.example', within: null }]],
  ['an empty list', []],
])('it reads %s', (_name, contacts) => {
  const read = parseStoredContacts({ kind: 'present', payload: { contacts } });

  expect<unknown>(read).toStrictEqual(contacts);
});

test('it gives null for an event that kept no list', () => {
  const read = parseStoredContacts({ kind: 'present', payload: { text: 'as the test says' } });

  expect(read).toBeNull();
});

test.each([
  ['is no list', 'north'],
  ['holds a place with no origin', [{ within: null }]],
  ['is null', null],
])('it names no place when the list %s', (_name, contacts) => {
  const read = parseStoredContacts({ kind: 'present', payload: { contacts } });

  expect(read).toStrictEqual([]);
});
