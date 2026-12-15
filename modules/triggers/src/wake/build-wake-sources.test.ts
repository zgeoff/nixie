import { expect, test } from 'bun:test';
import { buildTestTextSource } from '../test-utils/build-test-text-source';
import { buildWakeSources } from './build-wake-sources';

test('it refuses mailbox keys containing the separator of a connection or text source', () => {
  expect(() =>
    buildWakeSources([{ source: 'library', key: 'library:returns' }], []),
  ).toThrowWithMessage(Error, /no colon/u);
});

test('it refuses two mail sources that claim the same key', () => {
  const first = { source: 'box', key: 'dispatch' };
  const second = { source: 'desk', key: 'dispatch' };

  expect(() => buildWakeSources([first, second], [])).toThrowWithMessage(Error, /repeats/u);
});

test('it refuses two text sources that claim the same ID', () => {
  const first = buildTestTextSource();
  const second = buildTestTextSource();

  expect(() => buildWakeSources([], [first.source, second.source])).toThrowWithMessage(
    Error,
    /repeats/u,
  );
});
