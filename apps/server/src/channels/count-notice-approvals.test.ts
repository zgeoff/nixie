import { expect, test } from 'bun:test';
import { countNoticeApprovals } from './count-notice-approvals';

test('it counts the pending proposal and leaves out the deferred one', () => {
  const count = countNoticeApprovals({
    items: [{ group: 'always_ask' }, { group: 'deferred' }],
    unknownOutcomes: [],
  });

  expect(count).toBe(1);
});

test('it counts a deferred proposal again once it has returned', () => {
  const count = countNoticeApprovals({
    items: [{ group: 'always_ask' }, { group: 'routine' }],
    unknownOutcomes: [],
  });

  expect(count).toBe(2);
});

test('it counts an unknown outcome', () => {
  const count = countNoticeApprovals({
    items: [{ group: 'deferred' }],
    unknownOutcomes: [{}],
  });

  expect(count).toBe(1);
});
