import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import type { ModelAdapter } from '../types';
import { defineAnthropicModel } from './define-anthropic-model';
import { requestThroughPackage } from './request-through-package';

// The package reads a key that holds this prefix as a Claude plan token, and sends the plan's
// request shape with the key in a bearer header, where the broker puts the plan token.
const claudePlanStandIn = `sk-ant-oat-${brokerPlaceholder}`;

// A Claude plan login: the base URL, and the plan stand-in as the key.
export const anthropicPlanAdapter: ModelAdapter = {
  request: (input, profile, signal, output) =>
    requestThroughPackage(
      {
        provider: anthropicProvider(),
        outputAPI: 'anthropic-messages',
        defineModel: defineAnthropicModel,
        send: fetch,
        apiKey: claudePlanStandIn,
      },
      { input, profile, signal, ...(output === undefined ? {} : { output }) },
    ),
};
