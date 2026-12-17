import { expect, test } from 'bun:test';
import { parseLinkedPayload } from './parse-linked-payload.ts';

test.each([
  { to: { kind: 'note', noteID: 'n-2' }, type: 'related', reason: null },
  { to: { kind: 'event', eventID: 'e-9' }, type: 'cites', reason: 'the order' },
])('it reads a link to a $to.kind', (payload) => {
  expect(parseLinkedPayload(payload)).toStrictEqual(payload);
});

test.each([
  [
    'a target of another kind',
    { to: { kind: 'memory', id: 'm-1' }, type: 'related', reason: null },
  ],
  ['an unknown type', { to: { kind: 'note', noteID: 'n-2' }, type: 'likes', reason: null }],
  ['an empty note ID', { to: { kind: 'note', noteID: '' }, type: 'related', reason: null }],
  ['no reason field', { to: { kind: 'note', noteID: 'n-2' }, type: 'related' }],
  [
    'an extra field',
    { to: { kind: 'note', noteID: 'n-2' }, type: 'related', reason: null, why: 1 },
  ],
])('it reads %s as no link', (_name, payload) => {
  expect(parseLinkedPayload(payload)).toBeNull();
});
