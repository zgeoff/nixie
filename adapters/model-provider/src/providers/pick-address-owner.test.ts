import { expect, test } from 'bun:test';
import { pickAddressOwner } from './pick-address-owner.ts';

test.each([
  ['https://api.anthropic.com', 'anthropic-key'],
  ['https://api.anthropic.com/v1', 'anthropic-key'],
  ['https://api.openai.com', 'openai-key'],
  ['HTTPS://API.OpenAI.com:443/v1/', 'openai-key'],
  ['https://openrouter.ai/api/v1', 'openrouter'],
  ['https://chatgpt.com/backend-api/codex', 'chatgpt-plan'],
  ['https://auth.openai.com', 'chatgpt-plan'],
])('it names the provider that a key sent to %s would reach', (baseURL, owner) => {
  expect(pickAddressOwner(baseURL)).toBe(owner);
});

test.each([
  'https://models.orchard.test/v1',
  'https://api.anthropic.com.orchard.test',
  'https://orchard.test/api.anthropic.com',
  'http://192.168.1.20:8080',
])('it names no provider for %s', (baseURL) => {
  expect(pickAddressOwner(baseURL)).toBeNull();
});
