import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildToolStep } from '../loop/test-utils/build-tool-step.ts';
import { rememberOffered } from './remember-offered.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [] });

  const capability = testHost.capability();
  const listings: string[] = [];

  const step = rememberOffered(
    buildToolStep({
      threadID: 'thread-1',
      capability: {
        ...capability,
        listOffered: (wired) => {
          listings.push('listed');

          return capability.listOffered(wired);
        },
      },
    }),
  );

  return { host: testHost.host, capability, listings, step };
}

test('it lists what is offered once for one read of the store', async () => {
  const ctx = await setupTest();

  const listed = await ctx.host.readPorts(async (wired) => ({
    first: await ctx.step.capability.listOffered(wired),
    second: await ctx.step.capability.listOffered(wired),
    direct: await ctx.capability.listOffered(wired),
  }));

  expect(ctx.listings).toStrictEqual(['listed']);
  expect(listed.first).not.toBeEmpty();
  expect(listed.second).toBe(listed.first);

  expect(listed.first.map((entry) => entry.operation)).toStrictEqual(
    listed.direct.map((entry) => entry.operation),
  );
});

test('it lists what is offered again for the next read of the store', async () => {
  const ctx = await setupTest();

  await ctx.host.readPorts((wired) => ctx.step.capability.listOffered(wired));
  await ctx.host.readPorts((wired) => ctx.step.capability.listOffered(wired));

  expect(ctx.listings).toStrictEqual(['listed', 'listed']);
});
