import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { openUserPage } from '../test-utils/open-user-page.ts';
import { USER, startComputerHost } from '../test-utils/start-computer-host.ts';
import type { ComputerHostOptions } from '../test-utils/start-computer-host.ts';

interface WatchRequest {
  readonly preview?: true;
}

async function setupTest(options: ComputerHostOptions = {}) {
  const host = await startComputerHost(options);

  const owner = host.host.capability(USER, ['computer.watch', 'kernel.activity'], {
    inspection: true,
  });

  const open = async (request: WatchRequest) => {
    const watched = await owner.act('computer.watch', request);

    invariant(watched.kind === 'done', 'the connection opens');

    return openUserPage(host.computer.watch, watched.value);
  };

  const readWatches = async () => {
    const activity = await owner.act('kernel.activity', {});

    invariant(activity.kind === 'done', 'the owner can read activity');

    return activity.value.records
      .filter((record) => record.operation === 'computer.watch')
      .map((record) => record.result);
  };

  return { ...host, owner, open, readWatches };
}

test('it lists only the deliberate watch when two previews find no computer', async () => {
  const ctx = await setupTest({ computer: { image: null } });
  const first = await ctx.open({ preview: true });
  const second = await ctx.open({ preview: true });
  const watched = await ctx.owner.act('computer.watch', {});
  const activity = await ctx.readWatches();

  expect(watched).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-computer', message: 'This nixie has no computer to watch.' },
  });

  expect({
    news: [first.news, second.news],
    closed: [first.readIsClosed(), second.readIsClosed()],
    starts: ctx.desktop.hellos.length,
    activity,
  }).toStrictEqual({
    news: [[{ kind: 'unavailable' }], [{ kind: 'unavailable' }]],
    closed: [true, true],
    starts: 0,
    activity: ['refused'],
  });
});

test('it lists the deliberate watch and leaves out previews of both idle and active desktops', async () => {
  const ctx = await setupTest();
  const waiting = await ctx.open({ preview: true });

  waiting.close();

  const watch = await ctx.open({});
  const active = await ctx.open({ preview: true });
  const activity = await ctx.readWatches();

  active.close();
  watch.close();

  expect({ idle: waiting.news, active: active.news, activity }).toStrictEqual({
    idle: [{ kind: 'idle' }],
    active: [{ kind: 'preview', generation: 1 }],
    activity: ['done'],
  });
});

test('it keeps a policy denial of an automatic preview visible', async () => {
  const ctx = await setupTest({
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.effects.includes('computer.watch') ? 'deny' : 'allow',
        reason: { text: 'No screen sharing', credits: [] },
      }),
  });

  const watched = await ctx.owner.act('computer.watch', { preview: true });
  const activity = await ctx.readWatches();

  expect([watched.kind, activity, ctx.desktop.hellos.length]).toStrictEqual([
    'denied',
    ['denied'],
    0,
  ]);
});
