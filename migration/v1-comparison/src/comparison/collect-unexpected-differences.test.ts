import { expect, test } from 'bun:test';
import { collectUnexpectedDifferences, toDigest } from './collect-unexpected-differences.ts';

test('it finds nothing unexpected when the list names each difference in its step', () => {
  const report = collectUnexpectedDifferences({
    differences: [
      { side: 'v1', thread: 'conversation', part: 'a message', step: 2, text: 'Hello.' },
      { side: 'v1', thread: 'conversation', part: 'a message', step: 5, text: 'Hello.' },
    ],
    expected: [
      {
        what: 'v1 greets first',
        why: { kind: 'step', step: '8b' },
        parts: [
          {
            side: 'v1',
            thread: 'conversation',
            part: 'a message',
            digest: toDigest('Hello.'),
            steps: [2],
          },
        ],
      },
      {
        what: 'v1 greets again after a compaction',
        why: { kind: 'step', step: '8b' },
        parts: [
          {
            side: 'v1',
            thread: 'conversation',
            part: 'a message',
            digest: toDigest('Hello.'),
            steps: [5],
          },
        ],
      },
    ],
    doneSteps: ['1a'],
  });

  expect(report).toStrictEqual({ unlisted: [], unmatched: [], removedByDoneSteps: [] });
});

test('it reports a difference no entry lists, with the digest that would list it', () => {
  const report = collectUnexpectedDifferences({
    differences: [
      { side: 'v2', thread: 'task', part: 'the system prompt', step: 6, text: 'You count.' },
    ],
    expected: [],
    doneSteps: [],
  });

  expect(report).toStrictEqual({
    unlisted: [
      {
        side: 'v2',
        thread: 'task',
        part: 'the system prompt',
        digest: toDigest('You count.'),
        step: 6,
        text: 'You count.',
      },
    ],
    unmatched: [],
    removedByDoneSteps: [],
  });
});

test('it reports a listed part that differs once more than the list says', () => {
  const report = collectUnexpectedDifferences({
    differences: [
      { side: 'v2', thread: 'conversation', part: 'a message', step: 7, text: 'Water now.' },
      { side: 'v2', thread: 'conversation', part: 'a message', step: 7, text: 'Water now.' },
    ],
    expected: [
      {
        what: 'v2 delivers a reminder its own way',
        why: { kind: 'step', step: '8b' },
        parts: [
          {
            side: 'v2',
            thread: 'conversation',
            part: 'a message',
            digest: toDigest('Water now.'),
            steps: [7],
          },
        ],
      },
    ],
    doneSteps: [],
  });

  expect(report).toStrictEqual({
    unlisted: [
      {
        side: 'v2',
        thread: 'conversation',
        part: 'a message',
        digest: toDigest('Water now.'),
        step: 7,
        text: 'Water now.',
      },
    ],
    unmatched: [],
    removedByDoneSteps: [],
  });
});

test('it reports a listed part that moved to another step, and the step it left', () => {
  const report = collectUnexpectedDifferences({
    differences: [
      { side: 'v2', thread: 'conversation', part: 'the tool memory_recall', step: 4, text: 'R.' },
    ],
    expected: [
      {
        what: 'v2 describes recall its own way',
        why: { kind: 'feature', feature: 'memory' },
        parts: [
          {
            side: 'v2',
            thread: 'conversation',
            part: 'the tool memory_recall',
            digest: toDigest('R.'),
            steps: [3],
          },
        ],
      },
    ],
    doneSteps: [],
  });

  expect(report).toStrictEqual({
    unlisted: [
      {
        side: 'v2',
        thread: 'conversation',
        part: 'the tool memory_recall',
        digest: toDigest('R.'),
        step: 4,
        text: 'R.',
      },
    ],
    unmatched: [
      {
        side: 'v2',
        thread: 'conversation',
        part: 'the tool memory_recall',
        digest: toDigest('R.'),
        steps: [3],
      },
    ],
    removedByDoneSteps: [],
  });
});

test('it reports a listed part whose text changed, and an entry whose step is done', () => {
  const report = collectUnexpectedDifferences({
    differences: [{ side: 'v2', thread: 'conversation', part: 'a message', step: 3, text: 'Set.' }],
    expected: [
      {
        what: 'v2 words the reminder result its own way',
        why: { kind: 'step', step: '8e' },
        parts: [
          {
            side: 'v2',
            thread: 'conversation',
            part: 'a message',
            digest: toDigest('Set.'),
            steps: [3],
          },
        ],
      },
      {
        what: 'v1 sends the time',
        why: { kind: 'feature', feature: 'time' },
        parts: [
          {
            side: 'v1',
            thread: 'conversation',
            part: 'a message',
            digest: toDigest('18:00'),
            steps: [3],
          },
        ],
      },
    ],
    doneSteps: ['8e'],
  });

  expect(report).toStrictEqual({
    unlisted: [],
    unmatched: [
      {
        side: 'v1',
        thread: 'conversation',
        part: 'a message',
        digest: toDigest('18:00'),
        steps: [3],
      },
    ],
    removedByDoneSteps: ['v2 words the reminder result its own way'],
  });
});

test('#toDigest gives the start of the text’s SHA-256', () => {
  expect(toDigest('abc')).toStrictEqual('ba7816bf8f01');
});
