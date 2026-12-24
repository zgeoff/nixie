import { expect, test } from 'bun:test';
import { createAnthropicKey } from './create-anthropic-key.ts';
import { createOpenRouter } from './create-open-router.ts';
import { createOpenaiKey } from './create-openai-key.ts';
import { pickListedAddress } from './pick-listed-address.ts';

test.each([
  {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    credential: undefined,
    address: 'https://api.anthropic.com',
  },
  {
    api: 'anthropic-messages',
    model: 'claude-haiku-5-5',
    credential: 'claude_plan',
    address: 'https://api.anthropic.com',
  },
  {
    api: 'openai-responses',
    model: 'gpt-5.5',
    credential: 'api_key',
    address: 'https://api.openai.com/v1',
  },
  {
    api: 'openai-responses',
    model: 'anthropic/claude-haiku-5.5',
    credential: 'api_key',
    address: 'https://openrouter.ai/api',
  },
])('it finds $address for $model over $api with the credential $credential', (row) => {
  expect(pickListedAddress({ api: row.api, model: row.model, credential: row.credential })).toBe(
    row.address,
  );
});

test.each([
  {
    name: 'a model that no provider lists',
    asked: { api: 'anthropic-messages', model: 'garden-model-1', credential: undefined },
  },
  {
    name: 'a model over an API that its provider does not answer',
    asked: { api: 'openai-responses', model: 'claude-haiku-5-5', credential: undefined },
  },
  {
    name: 'a plan token for a model of OpenRouter',
    asked: {
      api: 'anthropic-messages',
      model: 'anthropic/claude-haiku-5.5',
      credential: 'claude_plan',
    },
  },
])('it finds no address for $name', (row) => {
  expect(pickListedAddress(row.asked)).toBeNull();
});

test('it can take each model from one provider alone, because no two that take a key share an ID', () => {
  const ids = [createAnthropicKey(), createOpenaiKey(), createOpenRouter()].flatMap((provider) =>
    provider.models.map((model) => model.id),
  );

  expect(new Set(ids).size).toBe(ids.length);
});
