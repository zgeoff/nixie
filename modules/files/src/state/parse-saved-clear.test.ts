import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSavedClear } from './parse-saved-clear.ts';

test('it reads a file that is shared and not listed', () => {
  const clear = {
    feature: 'shed',
    mediaType: 'audio/wav',
    ruleType: 'audio/wav',
    bytes: 44,
    threadIDs: ['potting'],
    isShared: true,
    isListed: false,
  };

  expect(parseSavedClear(clear)).toStrictEqual({
    feature: 'shed',
    mediaType: 'audio/wav',
    ruleType: 'audio/wav',
    bytes: 44,
    threadIDs: ['potting'],
    isShared: true,
    isListed: false,
  });
});

test('it reads a file that says neither as not shared and listed, and drops a field it does not know', () => {
  const clear = {
    feature: 'files',
    mediaType: 'image/webp',
    ruleType: 'image/png',
    bytes: 44,
    threadIDs: [],
  };

  expect(parseSavedClear({ ...clear, stale: true })).toStrictEqual({
    ...clear,
    isShared: false,
    isListed: true,
  });
});

test.each([
  [{ mediaType: 'text/csv', ruleType: 'text/csv', bytes: 1, threadIDs: [] }, 'feature'],
  [{ feature: 'shed', ruleType: 'text/csv', bytes: 1, threadIDs: [] }, 'mediaType'],
  [{ feature: 'shed', mediaType: 'text/csv', bytes: 1, threadIDs: [] }, 'ruleType'],
  [
    { feature: 'shed', mediaType: 'text/csv', ruleType: 'text/csv', bytes: 0.5, threadIDs: [] },
    'bytes',
  ],
  [
    { feature: 'shed', mediaType: 'text/csv', ruleType: 'text/csv', bytes: 1, threadIDs: [7] },
    'threadIDs.0',
  ],
  [
    {
      feature: 'shed',
      mediaType: 'text/csv',
      ruleType: 'text/csv',
      bytes: 1,
      threadIDs: [],
      isShared: 1,
    },
    'isShared',
  ],
  [
    {
      feature: 'shed',
      mediaType: 'text/csv',
      ruleType: 'text/csv',
      bytes: 1,
      threadIDs: [],
      isListed: 0,
    },
    'isListed',
  ],
])('it refuses %o, and names the kind and the field', (stored, field) => {
  expect(() => parseSavedClear(stored)).toThrowWithMessage(
    UnreadableEventError,
    `files.saved has no usable ${field}`,
  );
});
