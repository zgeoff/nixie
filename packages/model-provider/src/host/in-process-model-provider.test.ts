import { expect, test } from 'bun:test';
import { buildMessagesStream } from '../test-utils/build-messages-stream.ts';
import { buildScriptedFetch } from '../test-utils/build-scripted-fetch.ts';
import type { ScriptedAnswer } from '../test-utils/build-scripted-fetch.ts';
import type { ProviderEvent } from '../types.ts';
import { inProcessModelProvider } from './in-process-model-provider.ts';

function setupTest(answers: readonly ScriptedAnswer[]) {
  const secret = 'garden-secret-value';
  const scripted = buildScriptedFetch(answers);

  const provider = inProcessModelProvider({
    profile: {
      api: 'anthropic-messages',
      model: 'claude-haiku-5-5',
      baseURL: 'https://model.test',
      credential: { kind: 'api_key' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    readSecret: () => Promise.resolve(secret),
    send: scripted.send,
  });

  const readEvents = async (): Promise<ProviderEvent[]> => {
    const events: ProviderEvent[] = [];

    const request = {
      cacheKey: 'thread-garden',
      system: 'You help with the garden.',
      tools: [],
      messages: [{ role: 'user' as const, text: 'What should I plant?' }],
    };

    for await (const event of provider.stream(request, new AbortController().signal)) {
      events.push(event);
    }

    return events;
  };

  return { secret, scripted, readEvents };
}

test('it sends the secret only in the key header, and no event holds it', async () => {
  const ctx = setupTest([
    buildMessagesStream({ blocks: [{ type: 'text', text: 'Peas.' }], stopReason: 'end_turn' }),
  ]);

  const events = await ctx.readEvents();

  const [request] = ctx.scripted.requests;

  const headersWithSecret = Object.entries(request?.headers ?? {}).filter(([, value]) =>
    value.includes(ctx.secret),
  );

  expect({
    headersWithSecret,
    bodyHasSecret: request?.body.includes(ctx.secret),
    eventsHaveSecret: JSON.stringify(events).includes(ctx.secret),
    last: events.at(-1),
  }).toMatchObject({
    headersWithSecret: [['x-api-key', ctx.secret]],
    bodyHasSecret: false,
    eventsHaveSecret: false,
    last: { kind: 'answer', stop: 'end' },
  });
});

test('it turns an error the guest throws into one failed event', async () => {
  const ctx = setupTest([]);

  const provider = inProcessModelProvider({
    profile: {
      api: 'openai-responses',
      model: 'gpt-5',
      baseURL: 'https://model.test',
      credential: { kind: 'claude_plan' },
      effort: 'medium',
      cacheLifetime: 'short',
    },
    readSecret: () => Promise.resolve(ctx.secret),
    send: ctx.scripted.send,
  });

  const events: ProviderEvent[] = [];

  for await (const event of provider.stream(
    { cacheKey: 'k', system: '', tools: [], messages: [] },
    new AbortController().signal,
  )) {
    events.push(event);
  }

  expect(events).toMatchObject([
    {
      kind: 'failed',
      error: 'unknown',
      detail: expect.stringContaining('no route sends a claude_plan credential'),
    },
  ]);
});
