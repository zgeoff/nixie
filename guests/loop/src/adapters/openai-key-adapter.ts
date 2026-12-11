import type { Api, Model } from '@earendil-works/pi-ai';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { brokerPlaceholder } from '@heynixie/wire/guest';
import type { ModelAdapter } from '../types';
import { requestThroughPackage } from './request-through-package';

// An OpenAI API key: the base URL and the plain stand-in as the key, which the package sends in a
// bearer header. The package sends store: false on every Responses request.
export const openaiKeyAdapter: ModelAdapter = {
  request: (input, profile, signal, output) =>
    requestThroughPackage(
      {
        provider: openaiProvider(),
        outputAPI: 'openai-responses',
        defineModel: defineOpenAIModel,
        send: fetch,
        apiKey: brokerPlaceholder,
      },
      { input, profile, signal, ...(output === undefined ? {} : { output }) },
    ),
};

function defineOpenAIModel(listed: Model<Api>, baseURL: string): Model<Api> {
  return { ...listed, baseUrl: baseURL };
}
