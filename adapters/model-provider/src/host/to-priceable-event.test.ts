import { expect, test } from 'bun:test';
import type { ModelEvent, ProviderProfile } from '../types.ts';
import { toPriceableEvent } from './to-priceable-event.ts';

function setupTest() {
  const profile: ProviderProfile = {
    api: 'anthropic-messages',
    model: 'orchard-large',
    baseURL: 'https://model.test',
    credential: { kind: 'api_key' },
    effort: 'medium',
    cacheLifetime: 'short',
  };

  return {
    profile,
    usage: { inputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 20 },
  };
}

test.each([
  { api: 'anthropic-messages', provider: 'anthropic' },
  { api: 'openai-responses', provider: 'openai' },
] as const)("it names the profile's model on a failure of the $api API with usage", (row) => {
  const ctx = setupTest();

  const failed = {
    kind: 'failed',
    error: 'server_error',
    detail: 'down',
    usage: ctx.usage,
  } as const;

  expect(toPriceableEvent(failed, { ...ctx.profile, api: row.api })).toStrictEqual({
    ...failed,
    source: { provider: row.provider, api: row.api, model: 'orchard-large' },
  });
});

test.each<{ title: string; event: ModelEvent }>([
  {
    title: 'a failure with no usage',
    event: { kind: 'failed', error: 'server_error', detail: 'down' },
  },
  { title: 'a delta', event: { kind: 'text-delta', text: 'Peas.' } },
])('it leaves $title as it is', (row) => {
  const ctx = setupTest();

  expect(toPriceableEvent(row.event, ctx.profile)).toStrictEqual(row.event);
});
