import { expect, test } from 'bun:test';
import type { JsonObject } from '../types.ts';
import { findDraftIssue, isJsonObject } from './find-draft-issue.ts';

// Builds an object that nests the given number of objects, the outermost included.
function setupTest(depth: number) {
  const nested = Array.from({ length: depth - 1 }).reduce<JsonObject>((inner) => ({ inner }), {});

  return { nested };
}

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
    { references: [{ role: '', target: { type: 'notes.note', id: 'n-2' } }] },
    /each reference/u,
  ],
  [
    "another owner's subject",
    { subject: { type: 'reminders.reminder', id: 'r-1' } },
    /a kind may name only its own owner's subjects/u,
  ],
  ['a subject type with no owner', { subject: { type: 'note', id: 'n-1' } }, /set subject.type/u],
  ['an empty short ID', { shortID: '' }, /set shortID/u],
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
    subject: { type: 'notes.note', id: 'n-1' },
    payload: {},
    ...change,
  };

  expect(findDraftIssue(draft)).toMatch(issue);
});

test.each([
  ['notes.written', 'notes.note'],
  ['history.owner_message', 'history.thread'],
  ['history.model.reply', 'history.thread'],
  ['core.hold-requested', 'core.hold'],
  ['kernel.call-held', 'kernel.call'],
  ['agent.turn-ended', 'agent.turn'],
  ['search.reindexed', 'search.index'],
])('#findDraftIssue accepts the kind %s on a %s subject', (kind, subjectType) => {
  const draft = {
    eventID: 'e-1',
    atMs: 1,
    actorID: 'actor-a',
    kind,
    subject: { type: subjectType, id: 's-1' },
    payload: {},
  };

  expect(findDraftIssue(draft)).toBeUndefined();
});

test.each([
  ['at the 100-level limit', 100, true],
  ['one level past the limit', 101, false],
  ['50,000 levels deep', 50_000, false],
])(
  '#isJsonObject answers an object nested %s without overflowing the stack',
  (_name, depth, expected) => {
    const ctx = setupTest(depth);

    expect(isJsonObject(ctx.nested)).toBe(expected);
  },
);

test('#findDraftIssue refuses a payload nested 50,000 levels deep', () => {
  const ctx = setupTest(50_000);

  expect(
    findDraftIssue({
      eventID: 'e-1',
      atMs: 1,
      actorID: 'actor-a',
      kind: 'notes.written',
      subject: { type: 'notes.note', id: 'n-1' },
      payload: { deep: ctx.nested },
    }),
  ).toBe('set payload to a plain JSON object');
});
