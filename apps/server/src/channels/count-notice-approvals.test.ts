import { expect, test } from 'bun:test';
import type { ListedApprovals } from './count-notice-approvals';
import { countNoticeApprovals } from './count-notice-approvals';

test.each<{ name: string; listed: ListedApprovals; expected: number }>([
  {
    name: 'leaves out a deferred proposal',
    listed: { items: [{ group: 'always_ask' }, { group: 'deferred' }], unknownOutcomes: [] },
    expected: 1,
  },
  {
    name: 'counts a proposal again once it has returned from deferral',
    listed: { items: [{ group: 'always_ask' }, { group: 'routine' }], unknownOutcomes: [] },
    expected: 2,
  },
  {
    name: 'counts an unknown outcome',
    listed: { items: [{ group: 'deferred' }], unknownOutcomes: [{}] },
    expected: 1,
  },
])('it $name', (row) => {
  expect(countNoticeApprovals(row.listed)).toBe(row.expected);
});
