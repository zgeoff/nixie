import { expect, mock, test } from 'bun:test';
import { startTestLog } from '../test-utils/start-test-log';
import type { CommitSummary } from '../types';
import { subscribeToCommits } from './subscribe-to-commits';
import { writeRecords } from './write-records';

test('it calls back once for each write transaction the writer commits', async () => {
  const started = await startTestLog();

  const onCommit = mock<() => void>();

  subscribeToCommits(started.writer, onCommit);

  await writeRecords(started.log, [
    { kind: 'owner_message', definitions: { snapshotHash: 'sha256:aa11' } },
    { kind: 'turn_finished', definitions: { snapshotHash: 'sha256:aa11' } },
  ]);

  await writeRecords(started.log, [
    { kind: 'owner_message', definitions: { snapshotHash: 'sha256:aa11' } },
  ]);

  expect(onCommit).toHaveBeenCalledTimes(2);
});

test('it stops calling back once unsubscribed', async () => {
  const started = await startTestLog();

  const onCommit = mock<() => void>();

  subscribeToCommits(started.writer, onCommit)();

  await writeRecords(started.log, [
    { kind: 'owner_message', definitions: { snapshotHash: 'sha256:aa11' } },
  ]);

  expect(onCommit).not.toHaveBeenCalled();
});

test('it hands the filter the tables, record kinds and threads that the commit wrote', async () => {
  const started = await startTestLog();

  const seen: CommitSummary[] = [];

  subscribeToCommits(
    started.writer,
    () => {},
    (commit) => {
      seen.push(commit);

      return true;
    },
  );

  await writeRecords(started.log, [
    { kind: 'owner_message', definitions: { snapshotHash: 'sha256:aa11' }, thread: 'conversation' },
    { kind: 'turn_finished', definitions: { snapshotHash: 'sha256:aa11' }, thread: 'conversation' },
  ]);

  expect(seen).toStrictEqual([
    {
      tables: new Set(['records', 'threads', 'projection_changes']),
      kinds: new Set(['owner_message', 'turn_finished']),
      threads: new Set(['conversation']),
    },
  ]);
});

test('it calls back nothing for a commit that the filter refuses', async () => {
  const started = await startTestLog();

  const onCommit = mock<() => void>();

  subscribeToCommits(started.writer, onCommit, (commit) => commit.kinds.has('turn_finished'));

  await writeRecords(started.log, [
    { kind: 'owner_message', definitions: { snapshotHash: 'sha256:aa11' } },
  ]);

  expect(onCommit).not.toHaveBeenCalled();
});
