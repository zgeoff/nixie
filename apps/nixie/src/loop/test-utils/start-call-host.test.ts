import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelProvider } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { PROBE_TOOL_NAME, startCallHost } from './start-call-host.ts';

function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-call-'));
  const requests: string[] = [];

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // The first request is held open, as a service that never answers before nixie stops; any later
  // one is answered, so a tool use the restart ran again would end and show here.
  const answerRequest = async (request: Request): Promise<Response> => {
    requests.push(new URL(request.url).pathname);

    if (requests.length === 1) {
      await new Promise<never>(() => {});
    }

    return new Response('north is cold');
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  stack.defer(async () => {
    await server.stop(true);
  });

  return {
    requests,
    start: async (provider: ModelProvider) => {
      const started = await startCallHost({
        dataPath: join(folder, 'nixie.db'),
        serviceURL: server.url.href,
        provider,
        fetch,
      });

      stack.defer(async () => {
        await started.host.stop({ graceMs: 0 });
      });

      return started;
    },
  };
}

test('it ends a tool use a clean stop cut during its prepare as unknown, runs it no more, and answers once after the restart', async () => {
  const ctx = setupTest();

  const calling = buildScriptedProvider([
    { toolUses: [{ name: PROBE_TOOL_NAME, input: { word: 'north' } }] },
  ]);

  const first = await ctx.start(calling.provider);

  await first.post('Probe north for me.');

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });

  await first.host.stop({ graceMs: 0 });

  const resumed = buildScriptedProvider([{ text: 'I could not tell whether the probe ran.' }]);

  const second = await ctx.start(resumed.provider);

  await waitFor(async () => {
    const read = await second.readState();

    expect(read.entries.some((entry) => entry.kind === 'turn-ended')).toBe(true);
  });

  const state = await second.readState();

  expect({
    requests: ctx.requests,
    texts: state.texts,
    toolUses: state.entries.flatMap((entry) =>
      entry.kind === 'tool-use-ended' && isRecord(entry.detail) ? [entry.detail['outcome']] : [],
    ),
    results: resumed.requests.flatMap((request) =>
      request.messages.filter((message) => message.role === 'result'),
    ),
  }).toStrictEqual({
    requests: ['/words/north'],
    texts: ['Probe north for me.', 'I could not tell whether the probe ran.'],
    toolUses: ['unknown'],
    results: [
      {
        role: 'result',
        toolUseID: 'call-1',
        name: 'probe_wait',
        isError: true,
        text: "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
      },
    ],
  });
});
