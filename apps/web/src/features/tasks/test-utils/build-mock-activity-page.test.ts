import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockActivityPage } from './build-mock-activity-page.ts';

test('it gives the records on a page that no other follows', () => {
  const record = buildMockActionRecord();

  expect(buildMockActivityPage([record])).toStrictEqual({
    records: [record],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });
});
