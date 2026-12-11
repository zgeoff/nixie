import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import type { ModelAdapter } from '../types';
import { defineAnthropicModel } from './define-anthropic-model';
import { requestThroughPackage } from './request-through-package';

// An Anthropic API key: the base URL and the plain stand-in as the key, which the package sends in
// the x-api-key header.
export const anthropicKeyAdapter: ModelAdapter = {
  request: (input, profile, signal, output) =>
    requestThroughPackage(
      {
        provider: anthropicProvider(),
        outputAPI: 'anthropic-messages',
        defineModel: defineAnthropicModel,
        send: fetch,
        apiKey: brokerPlaceholder,
      },
      { input, profile, signal, ...(output === undefined ? {} : { output }) },
    ),
};
