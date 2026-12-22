import { expect, mock, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { CLIFlags } from '../types';
import { runServe } from './run-serve';

function setupTest() {
  const flags: CLIFlags = {
    config: '/nonexistent/config.yaml',
    manifest: '/nonexistent/manifest.json',
    needed: false,
    sops: 'sops',
    encoder: '',
    live: false,
    'keep-sessions': false,
    yes: false,
    'dry-run': false,
  };

  const io = { log: mock(), print: mock(), waitForSignal: mock() };

  return { flags, io };
}

test('it refuses to serve when main passes no fetch', async () => {
  const ctx = setupTest();

  await expect(runServe(ctx.flags, { ...ctx.io, clock: createFakeClock() })).rejects.toThrow(
    'the serve command runs with the fetch that main passes',
  );
});

test('it refuses to serve when main passes no clock', async () => {
  const ctx = setupTest();

  await expect(runServe(ctx.flags, { ...ctx.io, fetch })).rejects.toThrow(
    'the serve command runs with the clock that main passes',
  );
});
