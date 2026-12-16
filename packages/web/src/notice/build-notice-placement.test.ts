import { expect, test } from 'bun:test';
import { buildMockMemoryNotice } from '../test-utils/build-mock-memory-notice.ts';
import { buildNoticePlacement } from './build-notice-placement.ts';

test('it places a notice after the replies of the turn it happened in', () => {
  const messages = [
    { messageID: 'm1', atMs: 1000, from: 'owner' as const },
    { messageID: 'm2', atMs: 3000, from: 'assistant' as const },
    { messageID: 'm3', atMs: 5000, from: 'owner' as const },
  ];

  const notice = buildMockMemoryNotice({ noticeID: 'n1', atMs: 2000 });

  expect(buildNoticePlacement(messages, [notice])).toStrictEqual(new Map([['m2', [notice]]]));
});

test('it places a notice made after the last message under that message', () => {
  const messages = [{ messageID: 'm1', atMs: 1000, from: 'owner' as const }];
  const notice = buildMockMemoryNotice({ noticeID: 'n1', atMs: 9000 });

  expect(buildNoticePlacement(messages, [notice])).toStrictEqual(new Map([['m1', [notice]]]));
});

test('it leaves out a notice older than every message shown', () => {
  const messages = [{ messageID: 'm1', atMs: 5000, from: 'owner' as const }];
  const notice = buildMockMemoryNotice({ noticeID: 'n1', atMs: 1000 });

  expect(buildNoticePlacement(messages, [notice])).toStrictEqual(new Map());
});

test('it groups the notices of one turn oldest first', () => {
  const messages = [{ messageID: 'm1', atMs: 1000, from: 'owner' as const }];
  const newer = buildMockMemoryNotice({ noticeID: 'n2', atMs: 3000 });
  const older = buildMockMemoryNotice({ noticeID: 'n1', atMs: 2000 });

  expect(buildNoticePlacement(messages, [newer, older])).toStrictEqual(
    new Map([['m1', [older, newer]]]),
  );
});
