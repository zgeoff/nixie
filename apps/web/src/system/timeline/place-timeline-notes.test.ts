import { expect, test } from 'bun:test';
import { placeTimelineNotes } from './place-timeline-notes.ts';

test('it places a note after the replies of the turn it happened in', () => {
  const note = { key: 'n1', atMs: 2000 };

  expect(
    placeTimelineNotes(
      [
        {
          messageID: 'm1',
          atMs: 1000,
          place: 'opens-turn',
        },
        {
          messageID: 'm2',
          atMs: 3000,
          place: 'in-turn',
        },
        {
          messageID: 'm3',
          atMs: 5000,
          place: 'opens-turn',
        },
      ],
      [note],
    ),
  ).toStrictEqual(new Map([['m2', [note]]]));
});

test('it places a note made after the last message under that message', () => {
  const note = { key: 'n1', atMs: 9000 };

  expect(
    placeTimelineNotes(
      [
        {
          messageID: 'm1',
          atMs: 1000,
          place: 'opens-turn',
        },
      ],
      [note],
    ),
  ).toStrictEqual(new Map([['m1', [note]]]));
});

test('it leaves out a note older than every message shown', () => {
  expect(
    placeTimelineNotes(
      [
        {
          messageID: 'm1',
          atMs: 5000,
          place: 'opens-turn',
        },
      ],
      [{ key: 'n1', atMs: 1000 }],
    ),
  ).toStrictEqual(new Map());
});

test('it groups the notes of one turn oldest first', () => {
  const newer = { key: 'n2', atMs: 3000 };
  const older = { key: 'n1', atMs: 2000 };

  expect(
    placeTimelineNotes(
      [
        {
          messageID: 'm1',
          atMs: 1000,
          place: 'opens-turn',
        },
      ],
      [newer, older],
    ),
  ).toStrictEqual(new Map([['m1', [older, newer]]]));
});

test('it ends a turn at a fresh start, with a note from before it above the line', () => {
  const before = { key: 'n1', atMs: 2000 };
  const after = { key: 'n2', atMs: 6000 };

  expect(
    placeTimelineNotes(
      [
        {
          messageID: 'm1',
          atMs: 1000,
          place: 'opens-turn',
        },
        {
          messageID: 'm2',
          atMs: 3000,
          place: 'in-turn',
        },
        {
          messageID: 'line',
          atMs: 5000,
          place: 'fresh-start',
        },
      ],
      [before, after],
    ),
  ).toStrictEqual(
    new Map([
      ['m2', [before]],
      ['line', [after]],
    ]),
  );
});

test('it places a note above a fresh start of the same millisecond', () => {
  const note = { key: 'n1', atMs: 2000 };

  expect(
    placeTimelineNotes(
      [
        {
          messageID: 'm1',
          atMs: 1000,
          place: 'opens-turn',
        },
        {
          messageID: 'line',
          atMs: 2000,
          place: 'fresh-start',
        },
      ],
      [note],
    ),
  ).toStrictEqual(new Map([['m1', [note]]]));
});
