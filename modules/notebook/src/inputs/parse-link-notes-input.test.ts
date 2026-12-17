import { expect, test } from 'bun:test';
import { parseLinkNotesInput } from './parse-link-notes-input.ts';

test('it accepts a link to an event with a reason', () => {
  expect(
    parseLinkNotesInput({
      fromNoteID: 'n-1',
      to: { kind: 'event', eventID: 'e-1' },
      type: 'cites',
      reason: 'the quote came by message',
    }),
  ).toStrictEqual({
    kind: 'valid',
    input: {
      fromNoteID: 'n-1',
      to: { kind: 'event', eventID: 'e-1' },
      type: 'cites',
      reason: 'the quote came by message',
    },
  });
});

test.each([
  [
    'a missing fromNoteID',
    { to: { kind: 'note', noteID: 'n-2' }, type: 'related' },
    /^set fromNoteID/u,
  ],
  [
    'a target of another kind',
    { fromNoteID: 'n-1', to: { kind: 'memory', noteID: 'm' }, type: 'related' },
    /^set to/u,
  ],
  [
    'a note target with an extra field',
    { fromNoteID: 'n-1', to: { kind: 'note', noteID: 'n-2', why: 1 }, type: 'related' },
    /^set to/u,
  ],
  [
    'an unknown type',
    { fromNoteID: 'n-1', to: { kind: 'note', noteID: 'n-2' }, type: 'likes' },
    /^set type to one of related, cites/u,
  ],
  [
    'a blank reason',
    { fromNoteID: 'n-1', to: { kind: 'note', noteID: 'n-2' }, type: 'related', reason: ' ' },
    /^set reason/u,
  ],
])('it refuses %s', (_name, input, issue) => {
  expect(parseLinkNotesInput(input)).toStrictEqual({
    kind: 'invalid',
    issue: expect.stringMatching(issue),
  });
});
