import { expect, test } from 'bun:test';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import { setupTestRuntime } from '@heynixie/sandbox-docker/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { ModelHostPlan } from './test-utils/start-model-host.ts';
import { startModelHost } from './test-utils/start-model-host.ts';

async function setupTest(
  answers: readonly ScriptedAnswer[],
  plan: Pick<ModelHostPlan, 'readGuestScript'> = {},
) {
  const docker = await setupTestRuntime();

  const api = buildScriptedFetch(answers);

  // The signal of each request to the provider, which ends when nixie cuts it.
  const signals: (AbortSignal | null | undefined)[] = [];

  const host = await startModelHost({
    ...plan,
    runtime: docker.runtime,
    send: (url, init) => {
      signals.push(init.signal);

      return api.send(url, init);
    },
  });

  return {
    ...host,
    api,
    signals,
    made: docker.made,
    waitForRetryWait: () =>
      waitFor(async () => {
        const wait = await host.readRetryWait();

        invariant(wait?.kind === 'retry-wait', 'the turn does not wait yet');

        return wait;
      }),

    // The model's program in a sandbox, or null once the sandbox is gone.
    listGuestProcesses: async (id: string) => {
      const top = await Bun.$`docker top nixie-sandboxes-${id} -eo pid,args`.quiet().nothrow();

      if (top.stderr.toString().includes('No such container')) {
        return null;
      }

      invariant(top.exitCode === 0, `docker top failed: ${top.stderr.toString()}`);

      return top.stdout
        .toString()
        .split('\n')
        .filter((line) => line.includes('model-guest.js'));
    },
    killSandbox: async (id: string) => {
      await Bun.$`docker kill nixie-sandboxes-${id}`.quiet();
    },
    chooseConversationModel: async (model: string) => {
      const profile = await host.you.act('models.set-profile', {
        profileID: 'chosen',
        model,
        effort: 'low',
        contextWindow: 200_000,
        prices: null,
      });

      invariant(profile.kind === 'done', `the profile write ended ${profile.kind}`);

      const chosen = await host.you.act('models.set-roles', { conversation: 'chosen' });

      invariant(chosen.kind === 'done', `the role choice ended ${chosen.kind}`);
    },
  };
}

test("it answers from a sandbox on the role's profile, in a new one in place of the old once the model changes, and adds the provider's key only on the way out", async () => {
  const ctx = await setupTest([
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Sow the peas in March.' }],
      stopReason: 'end_turn',
    }),
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Plant the onions in April.' }],
      stopReason: 'end_turn',
    }),
  ]);

  await ctx.post('When should I sow the peas?');

  await waitFor(async () => {
    const texts = await ctx.readTexts();

    expect(texts).toHaveLength(2);
  });

  await ctx.chooseConversationModel('claude-sonnet-5-5');
  await ctx.post('And the onions?');

  const texts = await waitFor(async () => {
    const read = await ctx.readTexts();

    expect(read).toHaveLength(4);

    return read;
  });

  // The old sandbox goes soon after the new transcript opens.
  const guestsLeft = await waitFor(async () => {
    const left = await Promise.all([...ctx.made].map((id) => ctx.listGuestProcesses(id)));

    expect(left[0]).toBeNull();

    return left;
  });

  expect({
    texts,
    guestsLeft,
    requests: ctx.api.requests.map((request) => ({
      url: request.url,
      key: request.headers['x-api-key'],
      model: z.object({ model: z.string() }).parse(JSON.parse(request.body)).model,
    })),
  }).toStrictEqual({
    texts: [
      'When should I sow the peas?',
      'Sow the peas in March.',
      'And the onions?',
      'Plant the onions in April.',
    ],
    guestsLeft: [null, []],
    requests: [
      {
        url: 'https://models.example.test/anthropic/v1/messages?beta=true',
        key: 'orchard-secret-key',
        model: 'claude-haiku-5-5',
      },
      {
        url: 'https://models.example.test/anthropic/v1/messages?beta=true',
        key: 'orchard-secret-key',
        model: 'claude-sonnet-5-5',
      },
    ],
  });
});

test('it cuts the request of a sandbox that dies, says why it waits, and answers from a new sandbox', async () => {
  const ctx = await setupTest([
    { kind: 'stream', events: [{ type: 'ping' }], isHeldOpen: true },
    buildMessagesStream({
      blocks: [{ type: 'text', text: 'Sow the peas in March.' }],
      stopReason: 'end_turn',
    }),
  ]);

  await ctx.post('When should I sow the peas?');

  await waitFor(() => {
    expect(ctx.signals).toHaveLength(1);
  });

  const [first] = ctx.made;

  invariant(first !== undefined, 'the request made a sandbox');

  await ctx.killSandbox(first);

  const wait = await ctx.waitForRetryWait();

  const wasCut = ctx.signals[0]?.aborted;

  ctx.clock.advance(30_000);

  const texts = await waitFor(async () => {
    const read = await ctx.readTexts();

    expect(read).toHaveLength(2);

    return read;
  });

  expect({ reason: wait.reason, wasCut, texts, sandboxes: ctx.made.size }).toStrictEqual({
    reason: 'sandbox',
    wasCut: true,
    texts: ['When should I sow the peas?', 'Sow the peas in March.'],
    sandboxes: 2,
  });
});

test('it tells you that the guest ran out of memory once a memory limit ends each try', async () => {
  const ctx = await setupTest([], {
    readGuestScript: () =>
      Promise.resolve(
        new TextEncoder().encode(
          'const kept = []; while (true) kept.push(new Uint8Array(16 * 1024 * 1024).fill(1));',
        ),
      ),
  });

  await ctx.post('When should I sow the peas?');

  const first = await ctx.waitForRetryWait();

  ctx.clock.advance(30_000);

  const second = await ctx.waitForRetryWait();

  ctx.clock.advance(60_000);

  const texts = await waitFor(async () => {
    const read = await ctx.readTexts();

    expect(read).toHaveLength(2);

    return read;
  });

  expect({ waits: [first.reason, second.reason], texts }).toStrictEqual({
    waits: ['out_of_memory', 'out_of_memory'],
    texts: [
      'When should I sow the peas?',
      'nixie could not answer: the guest ran out of memory in its 512 MiB sandbox. Write again to retry.',
    ],
  });
});
