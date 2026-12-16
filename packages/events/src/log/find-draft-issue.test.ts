import { expect, test } from 'bun:test';
import { findDraftIssue, isJsonObject } from './find-draft-issue.ts';

test.each([
  ['a nested object', { text: 'x', nested: { list: [1, true, null, 'y'] } }, true],
  ['an empty object', {}, true],
  ['an array', ['x'], false],
  ['null', null, false],
  ['a string', 'x', false],
  ['a function value', { run: () => 1 }, false],
  ['a non-finite number', { count: Number.NaN }, false],
  ['an undefined value', { missing: undefined }, false],
  ['a date', { at: new Date(0) }, false],
  ['bytes', { bytes: new Uint8Array([1]) }, false],
])('#isJsonObject answers %s with %p', (_name, value, expected) => {
  expect(isJsonObject(value)).toBe(expected);
});

test.each([
  ['an empty event ID', { eventID: '' }, /set eventID/u],
  ['a fractional time', { atMs: 1.5 }, /set atMs/u],
  ['an empty actor', { actorID: '' }, /set actorID/u],
  ['a kind with no owner segment', { kind: 'written' }, /set kind/u],
  ['a kind with capitals', { kind: 'Notes.written' }, /set kind/u],
  ['a subject with an empty type', { subject: { type: '', id: 'n-1' } }, /set subject/u],
  [
    'a reference with no role',
    { references: [{ role: '', target: { type: 'note', id: 'n-2' } }] },
    /each reference/u,
  ],
  [
    'an attachment with no ID',
    { attachments: [{ attachmentID: '', bytes: new Uint8Array() }] },
    /each attachment/u,
  ],
])('#findDraftIssue names %s', (_name, change, issue) => {
  const draft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind: 'notes.written',
    subject: { type: 'note', id: 'n-1' },
    payload: {},
    ...change,
  };

  expect(findDraftIssue(draft)).toMatch(issue);
});

test.each(['notes.written', 'history.owner_message', 'history.model.reply', 'core.hold-requested'])(
  '#findDraftIssue accepts the kind %s',
  (kind) => {
    const draft = {
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind,
      subject: { type: 'note', id: 'n-1' },
      payload: {},
    };

    expect(findDraftIssue(draft)).toBeUndefined();
  },
);
