import { expect, onTestFinished, test } from 'bun:test';
import { buildTestClient, createDeviceSession } from '@heynixie/api/test-utils';
import { buildMockGatewayStatus } from '@heynixie/models/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { startTestSpendAPI } from '../test-utils/start-test-spend-api';
import { startSpendWatcher } from '../watch/start-spend-watcher';

async function setupTest() {
  const api = await startTestSpendAPI();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token);

  return {
    ...api,

    // opens a page stream, and reads the changed event that the next write sends it
    follow: async () => {
      const stream = await client.live.follow({});

      await stream.next();

      return {
        readChanged: async () => {
          const next = await stream.next();

          await stream.return(undefined);

          return next.value;
        },
      };
    },
  };
}

test('it sends a changed event with the spend topic when the gateway stops answering', async () => {
  const ctx = await setupTest();
  const changes = await ctx.follow();

  const stopping = new AbortController();

  onTestFinished(() => {
    stopping.abort();
  });

  ctx.spendGateway.readStatus.mockResolvedValue({ kind: 'ok', value: buildMockGatewayStatus() });

  startSpendWatcher({
    context: ctx.spend,
    log: () => {},
    intervalMs: 20,
    signal: stopping.signal,
    isStartUnreachable: false,
  });

  // the first poll set what the next one compares to, so a poll that starts after the first has
  // ended reads the change
  await waitForCondition(() => ctx.spendGateway.readStatus.mock.calls.length >= 2);

  // no stop is written for 30 s of no answer, so only the watcher's own notice tells the stream
  ctx.spendGateway.readStatus.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const changed = await changes.readChanged();

  expect(changed).toStrictEqual({ kind: 'changed', topics: ['spend'] });
});
