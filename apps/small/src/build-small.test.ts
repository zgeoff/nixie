import { expect, onTestFinished, test } from 'bun:test';
import { countCalls, createTestIDs, manualClock, readOutside } from '@heynixie/kernel/test-utils';
import { buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { waitFor } from '@zgeoff/testing';
import { buildSmall } from './build-small.ts';
import { listSmallSurfaces } from './surfaces/list-small-surfaces.ts';
import { startPickedSmall } from './test-utils/start-picked-small.ts';

test('it builds the distribution with no file, process or network', () => {
  const before = readOutside();

  const calls = countCalls(() => {
    buildSmall(
      {
        owner: { id: 'you', label: 'you' },
        assistant: { id: 'assistant', label: 'the assistant' },
        host: { id: 'host', label: 'the host' },
        'sign-in': { id: 'sign-in', label: 'sign-in' },
      },
      {
        log: () => {},
        clock: manualClock(0),
        ids: createTestIDs(),
        homeZone: 'UTC',
        origin: null,
        model: null,
        network: null,
        openKeywordIndex: buildFakeKeywordIndex,
        mountedSecrets: new Set(),
        checks: [],
      },
      listSmallSurfaces,
    );
  });

  const after = readOutside();

  // A file that an earlier test left open can close meanwhile, so only what opened counts.
  const opened = after.open.filter((file) => !before.open.includes(file));

  expect({ opened, children: after.children, calls }).toStrictEqual({
    opened: [],
    children: before.children,
    calls: 0,
  });
});

test('it shows you a turn that gave up as a platform issue', async () => {
  const ctx = await startPickedSmall({ listSurfaces: listSmallSurfaces, hasScripts: true });

  onTestFinished(async () => {
    await ctx.dispose();
  });

  ctx.script({ fail: { error: 'invalid_request', detail: 'no such tool' } });

  await ctx.tell('Book the parcel.');

  await waitFor(async () => {
    const read = await ctx.readIssuesLater();

    expect(read).toMatchObject({ issues: [{ part: 'turns', page: '/health' }] });
  });
});
