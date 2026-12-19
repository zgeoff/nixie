import { expect, test } from 'bun:test';
import { collectUnexpectedDifferences, toDigest } from './collect-unexpected-differences.ts';

test('it finds nothing unexpected when the list names each difference', () => {
  const report = collectUnexpectedDifferences({
    differences: [
      { side: 'v1', thread: 'conversation', part: 'a message', step: 'a search', text: 'Hello.' },
    ],
    expected: [
      {
        what: 'v1 greets first',
        why: { kind: 'step', step: '8b' },
        parts: [
          { side: 'v1', thread: 'conversation', part: 'a message', digest: toDigest('Hello.') },
        ],
      },
    ],
    doneSteps: ['1a'],
  });

  expect(report).toStrictEqual({ unlisted: [], unmatched: [], removedByDoneSteps: [] });
});

test('it reports a difference no entry lists, with the part that would list it', () => {
  const report = collectUnexpectedDifferences({
    differences: [
      { side: 'v2', thread: 'task', part: 'the system prompt', step: null, text: 'You count.' },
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
        step: null,
        text: 'You count.',
      },
    ],
    unmatched: [],
    removedByDoneSteps: [],
  });
});

test('it reports a listed part whose text changed, and an entry whose step is done', () => {
  const report = collectUnexpectedDifferences({
    differences: [
      { side: 'v2', thread: 'conversation', part: 'a message', step: 'a reminder', text: 'Set.' },
    ],
    expected: [
      {
        what: 'v2 words the reminder result its own way',
        why: { kind: 'step', step: '8e' },
        parts: [
          { side: 'v2', thread: 'conversation', part: 'a message', digest: toDigest('Set.') },
        ],
      },
      {
        what: 'v1 sends the time',
        why: { kind: 'feature', feature: 'time' },
        parts: [
          { side: 'v1', thread: 'conversation', part: 'a message', digest: toDigest('18:00') },
        ],
      },
    ],
    doneSteps: ['8e'],
  });

  expect(report).toStrictEqual({
    unlisted: [],
    unmatched: [
      { side: 'v1', thread: 'conversation', part: 'a message', digest: toDigest('18:00') },
    ],
    removedByDoneSteps: ['v2 words the reminder result its own way'],
  });
});

test('#toDigest gives the start of the text’s SHA-256', () => {
  expect(toDigest('abc')).toStrictEqual('ba7816bf8f01');
});
