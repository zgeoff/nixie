import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { requirePinnedText } from './require-pinned-text';

test('it returns a text that has the pinned SHA-256', () => {
  const pinned = createHash('sha256').update('Permission is granted').digest('hex');
  const text = requirePinnedText('Permission is granted', 'LICENSE', pinned);

  expect(text).toBe('Permission is granted');
});

test('it refuses a text that was cut short, and names it', () => {
  const pinned = createHash('sha256').update('Permission is granted').digest('hex');

  expect(() => requirePinnedText('Permission is', 'LICENSE', pinned)).toThrowWithMessage(
    Error,
    /^LICENSE has SHA-256 .*, not the pinned /u,
  );
});
