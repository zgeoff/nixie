import { expect, test } from 'bun:test';
import type { ProviderProfile } from '../types.ts';
import { pickProviderID } from './pick-provider-id.ts';

test.each([
  ['anthropic-key', 'anthropic-messages', 'https://api.anthropic.com/', { kind: 'api_key' }],
  ['claude-plan', 'anthropic-messages', 'https://api.anthropic.com', { kind: 'claude_plan' }],
  ['openai-key', 'openai-responses', 'https://api.openai.com/v1', { kind: 'api_key' }],
  ['openrouter', 'anthropic-messages', 'https://openrouter.ai/api', { kind: 'api_key' }],
  ['openrouter', 'openai-responses', 'https://openrouter.ai/api/v1', { kind: 'api_key' }],
  [
    'chatgpt-plan',
    'openai-responses',
    'https://gateway.orchard.test/v1',
    { kind: 'chatgpt_plan', accountID: 'orchard-1', planType: 'plus' },
  ],
  ['home', 'anthropic-messages', 'http://192.168.1.20:8080', { kind: 'api_key' }],
  ['home', 'openai-responses', 'https://gateway.orchard.test/v1', { kind: 'api_key' }],
  ['home', 'anthropic-messages', 'https://api.anthropic.com/shed', { kind: 'claude_plan' }],
] satisfies [string, ProviderProfile['api'], string, ProviderProfile['credential']][])(
  'it picks %s for %s at %s',
  (provider, api, baseURL, credential) => {
    expect(pickProviderID({ api, baseURL, credential })).toBe(provider);
  },
);
