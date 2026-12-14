import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { buildProviderOrder } from '@heynixie/wire/gateway';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import { isRecord } from '@zgeoff/std';
import type { ModelAdapter } from '../types';
import { defineAnthropicModel } from './define-anthropic-model';
import { requestThroughPackage } from './request-through-package';

// The package uses x-api-key for Messages. A pinned OpenRouter route takes the broker's
// bearer stand-in instead and forbids fallback to an endpoint with a different price.
export const anthropicKeyAdapter: ModelAdapter = {
  request: (input, profile, signal, output) =>
    requestThroughPackage(
      {
        provider: anthropicProvider(),
        outputAPI: 'anthropic-messages',
        defineModel: defineAnthropicModel,
        send: (url, init) => {
          const pin = profile.providerPin;

          if (pin === undefined) {
            return fetch(url, init);
          }

          if (typeof init.body !== 'string') {
            throw new TypeError('expected a JSON Messages request');
          }

          const body: unknown = JSON.parse(init.body);

          if (!isRecord(body)) {
            throw new TypeError('expected a Messages request object');
          }

          // The package adds a deferred placeholder even if every real tool is loaded.
          // The pinned route accepts only ordinary tool declarations.
          const tools = body['tools'];

          if (Array.isArray(tools)) {
            body['tools'] = tools.filter(
              (tool: unknown) =>
                !isRecord(tool) ||
                tool['name'] !== '__pi_deferred_placeholder__' ||
                tool['defer_loading'] !== true,
            );
          }

          const headers = new Headers(init.headers);

          headers.delete('x-api-key');
          headers.set('authorization', `Bearer ${brokerPlaceholder}`);

          return fetch(url, {
            ...init,
            headers,
            body: JSON.stringify({
              ...body,
              model: profile.model,
              ...buildProviderOrder(pin.endpoint),
            }),
          });
        },
        apiKey: brokerPlaceholder,
      },
      { input, profile, signal, ...(output === undefined ? {} : { output }) },
    ),
};
