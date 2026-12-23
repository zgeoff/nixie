import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseLinkedPayload } from './parse-linked-payload.ts';

test.each([
  { to: { kind: 'note', noteID: 'n-2' }, type: 'related', reason: null },
  { to: { kind: 'event', eventID: 'e-9' }, type: 'cites', reason: 'the order' },
])('it reads a link to a $to.kind', (payload) => {
  expect(parseLinkedPayload(payload)).toStrictEqual(payload);
});

test('it drops a field it does not know', () => {
  const linked = parseLinkedPayload({
    to: { kind: 'note', noteID: 'n-2', stale: true },
    type: 'related',
    reason: null,
    stale: true,
  });

  expect(linked).toStrictEqual({
    to: { kind: 'note', noteID: 'n-2' },
    type: 'related',
    reason: null,
  });
});

test.each([
  [
    'a target of another kind',
    { to: { kind: 'memory', id: 'm-1' }, type: 'related', reason: null },
    'to.kind',
  ],
  ['an unknown type', { to: { kind: 'note', noteID: 'n-2' }, type: 'likes', reason: null }, 'type'],
  [
    'an empty note ID',
    { to: { kind: 'note', noteID: '' }, type: 'related', reason: null },
    'to.noteID',
  ],
  ['no reason field', { to: { kind: 'note', noteID: 'n-2' }, type: 'related' }, 'reason'],
])('it refuses %s, and names the field', (_name, payload, field) => {
  expect(() => parseLinkedPayload(payload)).toThrowWithMessage(
    UnreadableEventError,
    `notebook.linked has no usable ${field}`,
  );
});
