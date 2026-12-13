import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { buildLinkSession } from './build-link-session';

test('it keys the session by the newest opening, and follows an opening the step writes later', () => {
  const records: LogRecord[] = [
    buildMockLogRecord({ kind: 'model.transcript_opened', sequence: 4 }),
    buildMockLogRecord({ kind: 'model.message', sequence: 6 }),
  ];

  const session = buildLinkSession({
    records,
    fallbackKey: 'run-1',
    invalidatedThrough: 2,
    drawPreviewBytes: 8,
    endSilently: () => 'ended',
  });

  const before = session.key;

  records.push(buildMockLogRecord({ kind: 'model.transcript_opened', sequence: 9 }));

  expect({
    before,
    after: session.key,
    invalidatedThrough: session.invalidatedThrough,
  }).toStrictEqual({ before: 'opening-4', after: 'opening-9', invalidatedThrough: 2 });
});

test('it keys the session by the fallback key before any opening', () => {
  const session = buildLinkSession({
    records: [],
    fallbackKey: 'run-1',
    invalidatedThrough: 0,
    drawPreviewBytes: 8,
    endSilently: () => 'ended',
  });

  expect(session.key).toBe('run-1');
});

test('it grants each image and each hold for an image that a tool asks for', () => {
  const session = buildLinkSession({
    records: [],
    fallbackKey: 'run-1',
    invalidatedThrough: 0,
    drawPreviewBytes: 8,
    endSilently: () => 'ended',
  });

  expect({
    isReserved: session.reserveImages?.([
      { mediaType: 'image/png', bytes: new Uint8Array(6).fill(1) },
    ]),
    isHeld: session.holdImageRoom?.('call-1'),
    room: session.readImageRoom?.(),
    drawPreviewBytes: session.drawPreviewBytes,
  }).toStrictEqual({ isReserved: true, isHeld: true, room: undefined, drawPreviewBytes: 8 });
});
