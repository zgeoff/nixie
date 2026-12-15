import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { buildMockLogRecord } from '../test-utils/build-mock-log-record';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
import { renderHook } from '../test-utils/render-hook';
import { useThreadApprovals } from './use-thread-approvals';

test('it reads the state of every card in a thread with more than 100 cards', async () => {
  await createDeviceSession();

  const rows = await Promise.all(
    Array.from({ length: 101 }, () => store.approvalRows.create({ state: 'pending' })),
  );

  const records = rows.map((row, index) =>
    buildMockLogRecord({
      sequence: index + 1,
      proposal: { proposalID: row.proposalID, shortID: row.shortID },
    }),
  );

  const hook = renderHook(() => useThreadApprovals(records));

  await waitFor(() => {
    expect(hook.result.current.reads.size).toBe(101);
  });

  expect([...hook.result.current.reads.keys()].toSorted()).toStrictEqual(
    rows.map((row) => row.proposalID).toSorted(),
  );
});

test('it keeps the cards it read while a newer proposal loads', async () => {
  await createDeviceSession();

  const older = await store.approvalRows.create({ state: 'pending' });
  const newer = await store.approvalRows.create({ state: 'pending' });

  const olderRecord = buildMockLogRecord({
    sequence: 1,
    proposal: { proposalID: older.proposalID, shortID: older.shortID },
  });

  const newerRecord = buildMockLogRecord({
    sequence: 2,
    proposal: { proposalID: newer.proposalID, shortID: newer.shortID },
  });

  let records = [olderRecord];
  const sizes: number[] = [];

  const hook = renderHook(() => {
    const approvals = useThreadApprovals(records);

    sizes.push(approvals.reads.size);

    return approvals;
  });

  await waitFor(() => {
    expect(hook.result.current.reads.size).toBe(1);
  });

  records = [olderRecord, newerRecord];

  hook.rerender();

  await waitFor(() => {
    expect(hook.result.current.reads.size).toBe(2);
  });

  expect(sizes.slice(sizes.indexOf(1))).not.toContain(0);
});
